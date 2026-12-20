// The device replay across two devices that made records with the same
// numbers (setup accounts, children, holdings, transfers), an acknowledgement that comes early or mid-replay, a lost
// create answer, a short or failed write, and a copy moved during a bank update. Where a change can't be pointed at the
// right record it is held and shown as not kept, and the other device's record stays as it was.
// Throwaway Ledgers and stand-in services on this machine only.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {startLedger} from './helpers.mjs';
import {sample,ok,dbRun,service,json,set,stamped} from './overlaphelp.mjs';
const local={LEDGER_LOCAL_SECRET:'q'.repeat(40), LEDGER_REPLAY_NEXT: '1' };
const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms));
const journal=L=>path.join(L.dir,'unsent.jsonl');
const batch=L=>path.join(L.dir,'unsent.replaying.json');
const read=L=>fs.readFileSync(journal(L),'utf8').split('\n').filter(Boolean).map(x=>JSON.parse(x));
const write=(L,a)=>fs.writeFileSync(journal(L),stamped(L.dir,a).map(x=>JSON.stringify(x)+'\n').join(''));
const replay=(L,since=0)=>L.call('POST','/api/local/replay',{since});
const sent=(L,upto)=>ok(L,'POST','/api/local/sent',{upto});
const query=(L,sql,...p)=>dbRun(L,d=>d.prepare(sql).all(...p).map(x=>Object.values(x)));
const value=(L,sql,...p)=>query(L,sql,...p)[0][0];
const items=L=>query(L,"SELECT merchant,amount FROM transactions WHERE merchant LIKE 'P7 %' ORDER BY id");
const purchase=(L,name='P7 Local',amount=12.34)=>({merchant:name,date:'2026-12-01',amount,
 category_id:value(L,"SELECT min(id) FROM categories WHERE kind='expense'"),
 // Cash: a purchase typed onto a bank account waits for the bank's own entry, and an edit of it is held.
 account_id:value(L,"SELECT min(id) FROM accounts WHERE type='cash'")});
const entry=(L,name='P7 Local',id=value(L,'SELECT max(id) FROM transactions'))=>
 ({m:'POST',p:'/transactions',t:1001,id,b:purchase(L,name)});
const cycle=async(L)=>{const r=await replay(L);assert.equal(r.status,200,r.text);return r.body};
const stopAfter=(t,L)=>{t.after(()=>L.stop());return L};
const preload=(script)=>({args:['--import','data:text/javascript,'+encodeURIComponent(script)]});
async function settled(L){
 for(let i=0;i<200;i++){
  if(!fs.existsSync(batch(L))||JSON.parse(fs.readFileSync(batch(L),'utf8')).done)return;
  await sleep(25);
 }
 assert.fail('unfinished batch after restart');
}

// Two independent copies. Generate the source journal through normal UI routes.
async function pair(t){
 const A=await sample(t,local), B=await sample(t,local);
 return {A,B,merge:async()=>{await sleep(200);write(B,read(A));return cycle(B)}};
}
// Accounts, children, holdings and transfers are not made again by itself (server/replayroutes.js, REPLAY): held and
// listed, and the other device's own record at the same number is untouched.
test('setup account followed by rename must preserve the other device’s account',async t=>{
 const {A,B,merge}=await pair(t);
 const account=(L,name)=>ok(L,'POST','/api/setup/account',{type:'checking',name,balance:50});
 const a=await account(A,'P7 Local'), b=await account(B,'P7 Remote');
 assert.equal(a.id,b.id);
 await ok(A,'PATCH','/api/accounts/'+a.id+'/name',{name:'P7 Renamed'});
 const result=await merge();
 assert.deepEqual(query(B,"SELECT name FROM accounts WHERE name LIKE 'P7 %' ORDER BY id"),
   [['P7 Remote']],JSON.stringify(result));
 assert.deepEqual([result.done,result.failed],[0,2],JSON.stringify(result));
});
test('allowance: a new child and a later edit must stay together',async t=>{
 const {A,B,merge}=await pair(t);
 for(const L of [A,B])await ok(L,'PUT','/api/allowance',{on:true});
 const kid=(L,name)=>ok(L,'POST','/api/allowance/kids',{name,weekly:4});
 await kid(A,'P7 First'); await kid(B,'P7 Second');
 const id=value(A,"SELECT id FROM kids WHERE name='P7 First'");
 assert.equal(id,value(B,"SELECT id FROM kids WHERE name='P7 Second'"));
 await ok(A,'PATCH','/api/allowance/kids/'+id,{weekly:15});
 const result=await merge();
 assert.deepEqual(query(B,"SELECT name,weekly FROM kids WHERE name LIKE 'P7 %' ORDER BY id"),
   [['P7 Second',4]],JSON.stringify(result));
 assert.deepEqual([result.done,result.failed],[0,3],JSON.stringify(result));
});
test('one holding must never redirect a later account address with the same number',async t=>{
 const {A,B,merge}=await pair(t);
 // Make two shared investment accounts, with an unused gap so the next local holding can have the first account's ID.
 const n=Math.max(...[A,B].flatMap(L=>[value(L,'SELECT max(id) FROM accounts'),value(L,'SELECT coalesce(max(id),0) FROM holdings')]))+3;
 for(const L of [A,B]){
   dbRun(L,d=>{
    const ins=d.prepare("INSERT INTO accounts(id,name,institution,type,balance,manual) VALUES(?,?,'','investment',0,1)");
    ins.run(n,'P7 A');ins.run(n+1,'P7 B');
    d.prepare("INSERT INTO holdings(id,account_id,key,name,symbol,shares,value,cost,manual,updated) VALUES (?,?,'fixture','Seed','',1,1,1,1,0)").run(n-1,n);
   });
 }
 const add=(L,name)=>ok(L,'POST','/api/investments/'+n+'/holdings',{name,value:25});
 assert.equal((await add(A,'P7 First')).id,n);
 assert.equal((await add(B,'P7 Other')).id,n);
 await add(A,'P7 Second');
 const result=await merge();
 assert.deepEqual(query(B,"SELECT name,account_id FROM holdings WHERE name LIKE 'P7 %' ORDER BY id"),
   [['P7 Other',n]],JSON.stringify(result));
 assert.deepEqual([result.done,result.failed],[0,2],JSON.stringify(result));
});
test('an older upload acknowledgement cannot discard the reply to a newer replay',async t=>{
 const L=await sample(t,local);write(L,[entry(L)]);
 const result=await cycle(L);
 const fresh=read(L)[0];
 assert.ok(fresh.t>2000);
 await sent(L,2000); // This upload predates the newly written replay note.
 const retry=await cycle(L);
 assert.deepEqual(items(L),[['P7 Local',-12.34]],JSON.stringify({result,retry}));
});
test('a move while the first bank window is pending must stop subsequent windows',async t=>{
 const bank=await service(t,(res,hold,n)=>{
   const done=()=>json(res,{errors:[],connections:[],accounts:[]});
   if(n===1)hold(done);else done();
 });
 const L=await sample(t);
 set(L,{simplefin_access:'http://u:p@127.0.0.1:'+new URL(bank.url).port+'/simplefin',simplefin_last_sync:'0'});
 const reading=L.call('POST','/api/simplefin/sync',{});
 const release=await bank.wait();
 const moved=await ok(L,'POST','/api/moved',{on:true});assert.ok(moved.moved);
 release();const r=await reading;
 assert.equal(bank.hits(),1,'bank requests including the first: '+bank.hits()+', HTTP '+r.status);
});

// Hold response bodies or a journal operation at one precise boundary in a throwaway server.
const controls=String.raw`
import fs from 'node:fs';
import path from 'node:path';
const dir=process.env.LEDGER_DATA_DIR, mode=process.env.P7_EDGE;
const flag=s=>path.join(dir,'p7-'+s);
const mark=s=>fs.writeFileSync(flag(s),'yes');
const fetch0=globalThis.fetch;
globalThis.fetch=async function(url,init){
 const tag=init?.headers?.['x-ledger-replay'];
 if(!tag)return fetch0(url,init);
 const pos=tag.split(':')[2];
 if(mode==='ack-during' && pos==='1'){
  mark('wait');
  while(!fs.existsSync(flag('go')))await new Promise(f=>setTimeout(f,10));
  process.kill(process.pid,'SIGKILL');
 }
 const res=await fetch0(url,init);
 if(mode==='body' && pos==='0'){
  await res.arrayBuffer();
  mark('body');res.json=async()=>{throw new Error('test response ended before the ID could be read')};
 }
 return res;
};
const realRename=fs.renameSync;
fs.renameSync=function(a,b,...other){
 if(mode==='restore-io' && String(b).endsWith('/unsent.jsonl') && fs.existsSync(flag('fail'))){
  mark('failed');throw Object.assign(new Error('simulated failed journal rename'),{code:'ENOSPC'});
 }
 return realRename(a,b,...other);
};
const realWrite=fs.writeSync;
fs.writeSync=function(fd,...a){
 const text=Buffer.isBuffer(a[0])?a[0].toString('utf8'):a[0];
 if(mode==='short'&& typeof text==='string' && text.startsWith('{"batch":') && text.includes('"done":false')){
   mark('short');realWrite(fd,text.slice(0,12));return Buffer.byteLength(text);
 }
 return realWrite(fd,...a);
};
`;
const hinged=async mode=>startLedger({...local,P7_EDGE:mode},preload(controls));
const flag=(L,name)=>path.join(L.dir,'p7-'+name);
const waitFor=async fn=>{for(let i=0;i<300;i++){if(fn())return;await sleep(20)}assert.fail('expected test point not reached')};
test('a lost create response cannot send its edit to another purchase',async t=>{
 const L=stopAfter(t,await hinged('body'));
 const other=await ok(L,'POST','/api/transactions',purchase(L,'P7 Other',15));
 write(L,[entry(L,'P7 Local',other.id),{m:'PATCH',p:'/transactions/'+other.id,t:1002,b:{amount:99}}]);
 const outcome=await replay(L);
 assert.ok(fs.existsSync(flag(L,'body')));
 assert.equal(value(L,"SELECT amount FROM transactions WHERE merchant='P7 Other'"),-15,JSON.stringify({outcome:outcome.body,rows:items(L)}));
});
test('a failed put-back must retain a recoverable copy of the original batch',async t=>{
 const L=stopAfter(t,await hinged('restore-io'));
 const all=[entry(L)];
 const stale={batch:'previous-ledger',since:0,all,mine:all,done:false};
 fs.writeFileSync(batch(L),JSON.stringify(stale));
 write(L,[]);
 fs.writeFileSync(flag(L,'fail'),'yes');
 const result=await replay(L);
 assert.ok(fs.existsSync(flag(L,'failed')));
 const original=fs.existsSync(batch(L))?JSON.parse(fs.readFileSync(batch(L),'utf8')).all:[];
 assert.ok([...original,...read(L)].some(e=>e.b?.merchant==='P7 Local')||items(L).length,
   'original lost after failed rename: '+result.text);
});
test('an acknowledgement during replay must not erase restart evidence',async t=>{
 const L=await hinged('ack-during');
 let current=L;
 t.after(()=>current.stop());
 const n=value(L,'SELECT max(id) FROM transactions');
 write(L,[entry(L,'P7 First',n),{...entry(L,'P7 Second',n+1),t:1002}]);
 const running=replay(L).catch(()=>null);
 await waitFor(()=>fs.existsSync(flag(L,'wait')));
 assert.equal(items(L).length,1);
 const first=read(L)[0];
 assert.equal(first.k,0);
 await L.call('POST','/api/local/sent',{upto:first.t});
 fs.writeFileSync(flag(L,'go'),'yes');
 await running;
 await waitFor(()=>{try{process.kill(L.pid,0);return false}catch{return true}});
 current=await startLedger(local,{dir:L.dir});
 await settled(current);
 assert.deepEqual(items(current),[['P7 First',-12.34],['P7 Second',-12.34]]);
});
test('a short batch write cannot erase the unstarted tail',async t=>{
 // End at dispatch, the same boundary as the supplied restart case.
 const kill=`
 const next=globalThis.fetch;
 globalThis.fetch=(url,init)=>{
  if(init?.headers?.['x-ledger-replay'])process.kill(process.pid,'SIGKILL');
  return next(url,init);
 };`;
 let current=await startLedger({...local,P7_EDGE:'short'},preload(controls+kill));
 t.after(()=>current.stop());
 const one=entry(current);
 write(current,[one]);
 const result=await replay(current).catch(()=>null);
 assert.ok(fs.existsSync(flag(current,'short')));
 if(result){assert.deepEqual(read(current),[one]);return;}
 const {dir,pid}=current;
 await waitFor(()=>{try{process.kill(pid,0);return false}catch{return true}});
 current=await startLedger(local,{dir});
 const remaining=read(current);
 assert.ok(items(current).length || remaining.length,'no saved purchase or unsent note after a partial write and restart');
});
test('a failed creation must stop dependent edits to an unrelated ID',async t=>{
 const {A,B,merge}=await pair(t);
 const add=(L,name)=>ok(L,'POST','/api/categories',{name,icon:'*',budget:5});
 const a=await add(A,'P7 Shared');
 const b=await add(B,'P7 Other');
 assert.equal(a.id,b.id);
 await add(B,'P7 Shared');
 await ok(A,'PATCH','/api/categories/'+a.id,{budget:45});
 assert.equal(value(A,'SELECT budget FROM categories WHERE id=?',a.id),45);
 const result=await merge();
 assert.equal(value(B,'SELECT budget FROM categories WHERE id=?',b.id),5,JSON.stringify(result));
});

test('deleting a transfer made on A must not remove a purchase on B',async t=>{
 const {A,B,merge}=await pair(t);
 const [[from],[to]]=query(A,"SELECT id FROM accounts WHERE type NOT IN ('insurance','property') ORDER BY id LIMIT 2");
 const pay=await ok(B,'POST','/api/transactions',purchase(B,'P7 Remote',31));
 await ok(A,'POST','/api/transfers',{from,to,date:'2026-12-01',amount:123.45});
 const out=value(A,"SELECT id FROM transactions WHERE pair IS NOT NULL AND amount=-123.45 ORDER BY id DESC LIMIT 1");
 assert.equal(out,pay.id);
 const del=await ok(A,'DELETE','/api/transactions/'+out);
 assert.equal(del.both,true);
 const result=await merge();
 const left=query(B,"SELECT merchant,amount FROM transactions WHERE id>=? ORDER BY id",out);
 // Neither the transfer nor the removal of its half is made again; B's purchase at that number stays.
 assert.deepEqual(left,[['P7 Remote',-31]],JSON.stringify({result,left}));
 assert.deepEqual([result.done,result.failed,result.still?.length],[0,2,1],JSON.stringify(result));
});

test('completed replay keeps both fresh notes with positions, generated ID and new edit target',async t=>{
 const L=await sample(t,local);
 const old=value(L,'SELECT max(id) FROM transactions');
 write(L,[entry(L,'P7 Local',old),{m:'PATCH',p:'/transactions/'+old,t:1002,b:{amount:27}}]);
 const result=await cycle(L);
 assert.equal(result.done,2);
 const id=value(L,"SELECT id FROM transactions WHERE merchant='P7 Local'");
 assert.notEqual(id,old);
 const b=JSON.parse(fs.readFileSync(batch(L),'utf8'));
 assert.equal(b.done,true);
 const notes=read(L);
 assert.equal(notes.length,2);
 assert.deepEqual(notes.map(n=>[n.r,n.k,n.m,n.p]),[[b.batch,0,'POST','/transactions'],[b.batch,1,'PATCH','/transactions/'+id]]);
 assert.equal(notes[0].id,id);
 assert.deepEqual(items(L),[['P7 Local',-27]]);
});
