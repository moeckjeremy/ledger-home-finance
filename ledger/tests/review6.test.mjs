// Work that waits on something outside, or a replay, across another Ledger brought in: the device replay's numbering,
// its last answer and one run at a time; Remove's Undo; prices; Home Assistant's check; a stopped logo lookup;
// the AI routes' 409; a moved copy's bank. Made-up Ledgers and stand-in services on this machine only.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {fileURLToPath} from 'node:url';
import {startLedger} from './helpers.mjs';
import {dbRun, stamped, set, ok, sample, backup, restore, service, json, dump} from './overlaphelp.mjs';
const here = path.dirname(fileURLToPath(import.meta.url));
const local = {LEDGER_LOCAL_SECRET:'r'.repeat(40), LEDGER_REPLAY_NEXT: '1' };
const file = L=>path.join(L.dir,'unsent.jsonl');
const write = (L,arr)=>(stamped(L.dir,arr),fs.writeFileSync(file(L),arr.map(e=>JSON.stringify(e)+'\n').join('')));
const read=L=>fs.readFileSync(file(L),'utf8').trim().split('\n').filter(Boolean).map(s=>JSON.parse(s));
const replay=L=>L.call('POST','/api/local/replay',{since:0});
const row = (L,merchant,amount=12.34)=>dbRun(L,d=>({
  date:'2026-12-01',merchant,amount,
  category_id:d.prepare("SELECT id FROM categories WHERE kind='expense' ORDER BY id LIMIT 1").get().id,
  // Cash: a purchase typed onto a bank account waits for the bank's own entry, and an edit of it is held.
  account_id:d.prepare("SELECT id FROM accounts WHERE type='cash' ORDER BY id LIMIT 1").get().id
}));
const maxid=L=>dbRun(L,d=>d.prepare('SELECT max(id) n FROM transactions').get().n);
const purchases=L=>dbRun(L,d=>d.prepare("SELECT merchant,amount FROM transactions WHERE merchant LIKE 'P6 %' ORDER BY id").all().map(r=>[r.merchant,r.amount]));
const add=(L,name,id,t=1001)=>({t,m:'POST',p:'/transactions',b:row(L,name),id});

test('replay: two consecutive new IDs must not redirect the first edit to the second purchase',async t=>{
 const L=await sample(t,local);
 const n=maxid(L);
 const list=[add(L,'P6 First',n),add(L,'P6 Second',n+1,1002),
 {t:1003,m:'PATCH',p:'/transactions/'+n,b:{amount:27.89}}];
 write(L,list);
 const r=await replay(L);
 assert.equal(r.status,200,r.text);
 assert.equal(r.body.done,3,r.text);
 assert.deepEqual(purchases(L),[['P6 First',-27.89],['P6 Second',-12.34]]);
});

test('a pending Remove → Undo action from the previous household expires on replacement', async t=>{
 const A=await sample(t), B=await sample(t);
 const data=await backup(A);
 const created=await ok(B,'POST','/api/transactions',row(B,'P6 Previous household'));
 const removed=await ok(B,'DELETE','/api/transactions/'+created.id);
 assert.ok(removed.undo);
 await restore(B,data);
 assert.deepEqual(purchases(B),[]);
 const undo=await B.call('POST','/api/undo',{token:removed.undo});
 assert.deepEqual(purchases(B),[],'old purchase restored across replacement: '+JSON.stringify(purchases(B)));
 assert.ok(undo.status>=400,undo.text);
});

test('Home Assistant: replacement during the task list must cancel the check before it goes out',async t=>{
 const s=await service(t,(res,hold,n)=>n===1?hold(()=>json(res,[{entity_id:'ai_task.sample_ai',state:'unknown',attributes:{friendly_name:'Sample AI'}}])):json(res,{service_response:{data:'ready'}}));
 const A=await sample(t), B=await sample(t,{LEDGER_HA_URL:s.url,LEDGER_HA_TOKEN:'made-up-ha-token'});
 const data=await backup(A);
 const pending=B.call('PUT','/api/ai/ha',{entity:'ai_task.sample_ai'});
 const release=await s.wait();
 await restore(B,data);
 const after=dump(B);
 release();
 const r=await pending;
 assert.deepEqual(dump(B),after);
 assert.equal(s.hits(),1,'requests including the task list: '+s.hits()+', status '+r.status);
 assert.equal(r.status,409,r.text);
});

// The test preload simulates the app's replacement notification at a precise await.
// As in tests/unsent.test.mjs, remove any completed test purchase in the outgoing copy.
const preload=String.raw`
import {DatabaseSync} from 'node:sqlite';
import path from 'node:path';
const orig=globalThis.fetch;
let replaced=false;
function swap(){
  replaced=true;
  const d=new DatabaseSync(path.join(process.env.LEDGER_DATA_DIR,'ledger.db'));
  d.prepare("DELETE FROM transactions WHERE merchant LIKE 'P6 %'").run(); d.close();
  process.emit('ledger-data-replaced');
}
globalThis.fetch=async function(url,init){
 if(replaced || !init?.headers?.['x-ledger-replay'])return orig(url,init);
 const point=process.env.P6_POINT;
 if(point==='before')swap();
 const r=await orig(url,init);
 if(point==='headers')swap();
 if(point==='body'){
  const body=r.json.bind(r);
  r.json=async()=>{const value=await body();swap();return value};
 }
 if(point==='rejected'){swap();throw new Error('test transport interrupted');}
 return r;
};`;
for(const point of ['before','headers','body','rejected']){
 test('replay must stop and put the original list back on last item at '+point,async t=>{
  const L=await startLedger({...local,P6_POINT:point},{args:['--import','data:text/javascript,'+encodeURIComponent(preload)]});
  t.after(()=>L.stop());
  const n=maxid(L);
  const list=[add(L,'P6 Final',n)];
  write(L,list);
  const r=await replay(L);
  assert.deepEqual(purchases(L),[],'no old purchase in replacement');
  assert.equal(r.status,409,JSON.stringify({reply:r.body,notes:read(L)}));
  assert.deepEqual(read(L),list);
  const again=await replay(L);
  assert.equal(again.status,200,again.text);
  assert.deepEqual(purchases(L),[['P6 Final',-12.34]]);
 });
}

// A replay waiting part-way, on the second of three purchases (tests/replaywait.mjs holds its request).
const waitHook={NODE_OPTIONS:`--import=${path.join(here,'replaywait.mjs')}`,REPLAY_WAIT_AT:'1'};
const waitFor=async L=>{for(let i=0;i<400&&!fs.existsSync(path.join(L.dir,'replay-waiting'));i++)await new Promise(r=>setTimeout(r,20));assert.ok(fs.existsSync(path.join(L.dir,'replay-waiting')),'the replay began waiting');};
const go=L=>fs.writeFileSync(path.join(L.dir,'replay-go'),'');
async function waitingReplay(t) {
 const L=await sample(t,{...local,...waitHook});
 const n=maxid(L);
 const list=[add(L,'P6 Before',n+1),add(L,'P6 Middle',n+2,1002),add(L,'P6 After',n+3,1003)];
 write(L,list);
 const pending=replay(L).catch(()=>null);
 await waitFor(L);
 assert.deepEqual(purchases(L),[['P6 Before',-12.34]]);
 return {L,pending,release:()=>go(L),list};
}
// A replay left part-way (the app ended while a look-up waited) is finished when the engine starts again: each change
// once in the Ledger, none left to be made again. Its fresh notes stay, as after any replay, until iCloud has them.
const batchLeft=L=>{try{return !JSON.parse(fs.readFileSync(path.join(L.dir,'unsent.replaying.json'),'utf8')).done}catch{return false}};
const settled=async L=>{for(let i=0;i<100&&batchLeft(L);i++)await new Promise(r=>setTimeout(r,50));assert.equal(batchLeft(L),false,'the replay left part-way was finished');};
test('restart while a replay is waiting must preserve the unstarted purchase',async t=>{
 const {L,pending,release}=await waitingReplay(t);
 await L.restart();
 release();await pending;
 await settled(L);
 assert.deepEqual(purchases(L),[['P6 Before',-12.34],['P6 Middle',-12.34],['P6 After',-12.34]]);
 assert.ok(read(L).every(e=>!/^P6 /.test(e.b?.merchant||'')||e.r),'nothing of the batch is left waiting to be made again');
});
test('overlapping local replay requests cannot repeat the successful prefix',async t=>{
 const {L,pending,release}=await waitingReplay(t);
 // The second is refused while the first waits: the app asks again later only for an answer other than 200.
 const second=await replay(L);
 assert.equal(second.status,409,'a second replay while one runs is refused: '+second.text);
 release();const first=await pending;
 assert.equal(first.status,200,first.text);
 assert.deepEqual(purchases(L),[['P6 Before',-12.34],['P6 Middle',-12.34],['P6 After',-12.34]]);
 // Asked again once the first has finished, it is answered with the first's result and makes nothing more.
 const again=await replay(L);
 assert.equal(again.status,200,again.text);
 assert.deepEqual(again.body,first.body);
 assert.deepEqual(purchases(L),[['P6 Before',-12.34],['P6 Middle',-12.34],['P6 After',-12.34]]);
});
test('the app\'s word that changes reached iCloud is refused while a replay runs, and taken once it is done',async t=>{
 const {L,pending,release}=await waitingReplay(t);
 const during=await L.call('POST','/api/local/sent',{upto:Date.now()+1000});
 assert.equal(during.status,409,'refused at once, never left waiting: '+during.text);
 release();await pending;
 assert.equal((await L.call('POST','/api/local/sent',{upto:Date.now()+1000})).status,200);
 assert.deepEqual(purchases(L),[['P6 Before',-12.34],['P6 Middle',-12.34],['P6 After',-12.34]]);
});
test('category suggestions: a late Claude answer must give the replacement status',async t=>{
 const s=await service(t,(res,hold)=>hold(()=>json(res,{id:'m',type:'message',role:'assistant',content:[],usage:{input_tokens:1,output_tokens:1}})));
 const A=await sample(t),B=await sample(t,{ANTHROPIC_BASE_URL:s.url,LEDGER_AI_KEY:'sample-test-key'});
 const data=await backup(A);
 dbRun(B,d=>d.prepare("UPDATE transactions SET category_id=(SELECT id FROM categories WHERE COALESCE(key,name)='Other'), merchant='P6 Grocery',waiting=0 WHERE id=(SELECT min(id) FROM transactions WHERE amount<0)").run());
 const pending=B.call('POST','/api/categories/suggest',{});
 const release=await s.wait();
 await restore(B,data);
 const after=dump(B);
 release();const r=await pending;
 assert.deepEqual(dump(B),after);assert.equal(s.hits(),1);
 assert.equal(r.status,409,r.text);
});
test('stopping a direct logo lookup must not cache cancellation as a month-long miss',async t=>{
 const s=await service(t,(res,hold)=>hold(()=>json(res,{},404)));
 const L=await sample(t,{LEDGER_LOGODEV_URL:s.url,LEDGER_LOGODEV_KEY:'sample-test-key'});
 const pending=L.call('GET','/api/logo/p6.example');
 const release=await s.wait();
 await ok(L,'PUT','/api/settings',{logos_off:'1'});
 release();await pending;
 assert.equal(s.hits(),1);
 const found=dbRun(L,d=>d.prepare("SELECT domain,fetched,image FROM logos WHERE domain='p6.example'").get());
 assert.equal(found,undefined,JSON.stringify(found));
});

test('a moved copy must make no manual bank request until explicitly resumed',async t=>{
 const s=await service(t,res=>json(res,{errors:[],connections:[],accounts:[]}));
 const L=await sample(t);
 set(L,{simplefin_access:'http://u:p@127.0.0.1:'+new URL(s.url).port+'/simplefin',simplefin_last_sync:String(Math.floor(Date.now()/1000))});
 const file=await backup(L,false);
 const moved=await ok(L,'POST','/api/moved',{on:true});
 assert.ok(moved.moved);
 await restore(L,file);
 const result=await L.call('POST','/api/simplefin/sync',{});
 const observed=s.hits();
 const saved=dbRun(L,d=>d.prepare("select value from settings where key='moved_to_app'").get().value);
 assert.equal(saved,moved.moved);
 await ok(L,'POST','/api/moved',{on:false});
 await ok(L,'POST','/api/simplefin/sync',{});
 assert.ok(s.hits()>observed,'positive control: the resumed bank should be reachable');
 assert.equal(observed,0,'calls while moved: '+observed+', status '+result.status);
});
test('same-copy Undo restores the old password even if the user edits it after import',async t=>{
 const L=await sample(t);
 const pw=()=>dbRun(L,d=>d.prepare("select value from settings where key='mail_password'").get()?.value);
 await ok(L,'DELETE','/api/mail/password');
 const file=await backup(L,true);
 await ok(L,'PUT','/api/mail',{user:'team@example.com',password:'abcd efgh ijkl mnop'});
 const before=pw();
 assert.ok(before);
 await restore(L,file);
 assert.equal(pw(),before);
 await ok(L,'PUT','/api/mail',{user:'team@example.com',password:'qrst uvwx yzab cdef'});
 assert.notEqual(pw(),before);
 await ok(L,'POST','/api/import/ledger/undo',{});
 assert.equal(pw(),before);
});
test('interrupted replay retains a new independent user change after all original notes',async t=>{
 const L=await startLedger({...local,...waitHook},{args:['--import',path.join(here,'replacehook.mjs')]});
 t.after(()=>L.stop());
 const first=add(L,'P6 First',maxid(L)+1);
 const list=[first,add(L,'P6 Middle',first.id+1,1002),add(L,'P6 Last',first.id+2,1003)];
 write(L,list);
 const result=replay(L);
 await waitFor(L);
 await ok(L,'POST','/api/transactions',row(L,'P6 During'));
 const extra=read(L).find(e=>e.b?.merchant==='P6 During');
 assert.ok(extra);
 dbRun(L,d=>d.prepare("DELETE FROM transactions WHERE merchant LIKE 'P6 %'").run());
 process.kill(L.pid,'SIGUSR2');
 const flag=path.join(L.dir,'replaced-by-test');
 for(let i=0;i<100&&!fs.existsSync(flag);i++)await new Promise(r=>setTimeout(r,20));
 assert.ok(fs.existsSync(flag));
 go(L);
 assert.equal((await result).status,409);
 assert.deepEqual(read(L),[...list,extra]);
});
test('turning on prices across device replacement cannot report success or journal a late success',async t=>{
 const s=await service(t,(res,hold,n)=>{
   const send=()=>json(res,{chart:{result:[{meta:{regularMarketPrice:120,currency:'USD'}}]}});
   if(n===1)hold(send);else send();
 });
 const L=await startLedger({...local,LEDGER_PRICES_URL:s.url},{args:['--import',path.join(here,'replacehook.mjs')]});
 t.after(()=>L.stop());
 dbRun(L,d=>{
   const acct=d.prepare("SELECT id FROM accounts ORDER BY id LIMIT 1").get().id;
   d.prepare("INSERT INTO holdings (account_id,key,name,symbol,shares,value,cost,manual,updated) VALUES (?,?,?,?,1,10,10,1,0)").run(acct,'P6X','P6 Quote','P6X');
 });
 const pending=L.call('PUT','/api/prices',{on:true});
 const release=await s.wait();
 // Replace the relevant setting as a new snapshot with prices off would do.
 set(L,{prices_on:'0'});
 process.kill(L.pid,'SIGUSR2');
 const flag=path.join(L.dir,'replaced-by-test');
 for(let i=0;i<100&&!fs.existsSync(flag);i++)await new Promise(r=>setTimeout(r,20));
 assert.ok(fs.existsSync(flag));
 const after=dump(L);
 release();
 const r=await pending;
 assert.deepEqual(dump(L),after);
 const journal=fs.existsSync(file(L))?read(L):[];
 const before=s.hits();
 await replay(L);
 const on=(await ok(L,'GET','/api/prices')).on;
 // The change is noted at its write, before the replacement, so one note stays to be listed; its refused answer marks it
 // "check whether it was saved", and replay holds such a note: nothing fetched again, prices stay off.
 const notes=journal.filter(e=>e.p==='/prices');
 const marked=notes.length===1&&journal.some(e=>e.of===notes[0].w&&e.st===409);
 assert.deepEqual({status:r.status,notes:notes.length,marked,extraRequests:s.hits()-before,on},
                  {status:409,notes:1,marked:true,extraRequests:0,on:false});
});

test('Undo restores an empty password when a password was added after the import',async t=>{
 const L=await sample(t);
 await ok(L,'DELETE','/api/mail/password');
 const noKey=await backup(L,true);
 await restore(L,noKey);
 await ok(L,'PUT','/api/mail',{user:'team@example.com',password:'abcd efgh ijkl mnop'});
 assert.equal((await ok(L,'GET','/api/mail')).hasPassword,true);
 await ok(L,'POST','/api/import/ledger/undo',{});
 assert.equal((await ok(L,'GET','/api/mail')).hasPassword,false);
});

test('keep names that extend or shorten a valid waiting Undo filename',async t=>{
 const L=await sample(t);
 const stem='ledger-before-restore.db.new-', value='0123456789abcdef01234567';
 const keep=[stem+value+'.notes',stem+value.slice(0,-1),stem+value+'a',stem+'z'.repeat(24)];
 for(const name of [...keep,stem+value])fs.writeFileSync(path.join(L.dir,name),'test');
 await L.restart();
 for(const name of keep)assert.equal(fs.readFileSync(path.join(L.dir,name),'utf8'),'test');
 assert.equal(fs.existsSync(path.join(L.dir,stem+value)),false);
});

