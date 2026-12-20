// The device replay against the part 7 review's cases: record numbers wherever a change carries them (in an address,
// a field, a nested list, a comma list or a setting), a number freed and given to a new record, older notes, and
// storage faults (a list of changes that can't be read or has a damaged line, a fresh note that can't be written, a
// final save that fails). Throwaway Ledgers only; storage faults come from a hook loaded into the throwaway engine, and
// the one bank is a stand-in on this machine.
import {test} from 'node:test';
import assert from 'node:assert/strict';
import fs from 'node:fs';
import path from 'node:path';
import {sample,ok,dbRun,setting} from './overlaphelp.mjs';
import {startLedger} from './helpers.mjs';

const local={LEDGER_LOCAL_SECRET:'x'.repeat(40), LEDGER_REPLAY_NEXT: '1' };
const journal=L=>path.join(L.dir,'unsent.jsonl');
const batch=L=>path.join(L.dir,'unsent.replaying.json');
const notes=L=>fs.readFileSync(journal(L),'utf8').split('\n').filter(Boolean).map(x=>JSON.parse(x));
const write=(L,list)=>fs.writeFileSync(journal(L),list.map(x=>JSON.stringify(x)+'\n').join(''));
const q=(L,sql,...p)=>dbRun(L,d=>d.prepare(sql).all(...p).map(r=>Object.values(r)));
const v=(L,sql,...p)=>q(L,sql,...p)[0]?.[0];
const cat=L=>v(L,"SELECT min(id) FROM categories WHERE kind='expense'");
const other=L=>v(L,"SELECT max(id) FROM categories WHERE kind='expense'");
const checking=L=>v(L,"SELECT min(id) FROM accounts WHERE type='checking'");
// Cash: a purchase typed onto a bank account waits for the bank's own entry, and a change to it is held.
const cash=L=>v(L,"SELECT min(id) FROM accounts WHERE type='cash'");
const pay=(L,merchant,category_id=cat(L))=>ok(L,'POST','/api/transactions',{merchant,category_id,date:'2026-12-01',account_id:cash(L),amount:15});
const rows=L=>q(L,"SELECT merchant,amount FROM transactions WHERE merchant LIKE 'RF %' ORDER BY id");
const replay=L=>L.call('POST','/api/local/replay',{since:0});
async function pair(t){
 const A=await sample(t,local), B=await sample(t,local);
 return {A,B,merge:async(old=false)=>{
   // A change's note is written just after its answer goes out: wait until the list stops growing.
   for(let i=0,last=-1;i<50;i++){const n=notes(A).length;if(n===last&&n)break;last=n;await new Promise(r=>setTimeout(r,60));}
   const list=notes(A);assert.ok(list.length);
   if(old)for(const e of list){delete e.top;delete e.was}
   write(B,list);
   return ok(B,'POST','/api/local/replay',{since:0});
 }};
}
test('a purchase edited on A must not overwrite the replacement at its old ID on B',async t=>{
 const {A,B,merge}=await pair(t);
 const {id}=await pay(A,'RF Original');
 assert.equal((await pay(B,'RF Original')).id,id);
 write(A,[]);write(B,[]); // shared starting snapshot
 await ok(A,'PATCH','/api/transactions/'+id,{amount:89});
 await ok(B,'DELETE','/api/transactions/'+id);
 const replacement=await pay(B,'RF Replacement');
 assert.equal(replacement.id,id,'fixture must exercise row number reuse');
 const out=await merge();
 assert.deepEqual(rows(B),[['RF Replacement',-15]],JSON.stringify({out,rows:rows(B)}));
});
test('a single purchase deduction cannot follow an unrelated row with the old number',async t=>{
 const {A,B,merge}=await pair(t);
 const {id}=await pay(A,'RF Supplies');assert.equal((await pay(B,'RF Dinner')).id,id);
 await ok(A,'POST','/api/transactions/deduct',{id,pct:70,kind:'teaching'});
 const out=await merge();
 const got=q(B,"SELECT merchant,deduct_pct FROM transactions WHERE merchant LIKE 'RF %' ORDER BY id");
 assert.equal(got[0][1],0,JSON.stringify({out,got}));
 assert.ok(out.failed||got[1][1]===70);
});
test('a tax hint for all purchases cannot teach a rule for the wrong shop',async t=>{
 const {A,B,merge}=await pair(t);
 const {id}=await pay(A,'RF Books');assert.equal((await pay(B,'RF Grocery')).id,id);
 await ok(A,'POST','/api/tax/hints/answer',{id,kind:'teaching',yes:true,always:true});
 const out=await merge();
 const got=q(B,"SELECT merchant,pct FROM deduct_rules WHERE merchant LIKE 'RF %'");
 assert.ok(!got.some(r=>r[0]==='RF Grocery'),JSON.stringify({out,got}));
});
test('undoing a category change remaps the nested transaction number',async t=>{
 const {A,B,merge}=await pair(t);
 const {id}=await pay(A,'RF Local'); assert.equal((await pay(B,'RF Other',other(B))).id,id);
 const changed=await ok(A,'POST','/api/transactions/categorize',{ids:[id],category_id:other(A)});
 await ok(A,'POST','/api/transactions/restore',changed.undo);
 const out=await merge();
 const got=q(B,"SELECT merchant,category_id FROM transactions WHERE merchant LIKE 'RF %' ORDER BY id");
 assert.equal(got[0][1],other(B),JSON.stringify({out,got,original:other(B)}));
});
test('Setup budgets cannot apply the amount to a different category',async t=>{
 const {A,B,merge}=await pair(t);
 const add=(L,name)=>ok(L,'POST','/api/categories',{name,icon:'*',budget:5});
 const {id}=await add(A,'RF Local');assert.equal((await add(B,'RF Other')).id,id);
 await ok(A,'POST','/api/setup/budgets/apply',{budgets:[{id,amount:90}]});
 const out=await merge();
 const got=q(B,"SELECT name,budget FROM categories WHERE name LIKE 'RF %' ORDER BY id");
 assert.equal(got[0][1],5,JSON.stringify({out,got}));
});
test('a numeric category list means a group, not its old number',async t=>{
 const {A,B,merge}=await pair(t);
 const add=(L,name)=>ok(L,'POST','/api/category-groups',{name});
 const {id}=await add(A,'RF Local');assert.equal((await add(B,'RF Other')).id,id);
 await ok(A,'POST','/api/categories/'+cat(A)+'/place',{list:String(id)});
 const out=await merge();
 const got=v(B,'SELECT g.name FROM categories c JOIN cat_groups g ON c.group_id=g.id WHERE c.id=?',cat(B));
 assert.notEqual(got,'RF Other',JSON.stringify({out,got}));
});
test('renaming a bill cannot change the other device’s bill',async t=>{
 const {A,B,merge}=await pair(t);
 for(const [L,name] of [[A,'RF Rent'],[B,'RF Phone']])await ok(L,'POST','/api/recurrings',{name,amount:25,day:3,category_id:cat(L)});
 const id=v(A,"SELECT id FROM recurrings WHERE name='RF Rent'");
 assert.equal(id,v(B,"SELECT id FROM recurrings WHERE name='RF Phone'"));
 await ok(A,'POST','/api/bills/rename',{current:'RF Rent',name:'RF Lease',id,amount:25});
 const out=await merge();
 const got=q(B,"SELECT name FROM recurrings WHERE name LIKE 'RF %' ORDER BY id");
 assert.equal(got[0][0],'RF Phone',JSON.stringify({out,got}));
});
for(const old of [true,false])test('mark paid then remove, '+(old?'older notes':'current notes'),async t=>{
 const {A,B,merge}=await pair(t);
 await ok(A,'POST','/api/cashflow/pending',{name:'RF Rent',amount:30,account_id:checking(A)});
 const id=v(A,"SELECT id FROM transactions WHERE merchant='RF Rent'");
 assert.equal(id,(await pay(B,'RF Other')).id);
 await ok(A,'DELETE','/api/transactions/'+id);
 const out=await merge(old);
 assert.equal(v(B,"SELECT count(*) FROM transactions WHERE merchant='RF Other'"),1,JSON.stringify({out,rows:rows(B)}));
});


// Faults affect only the disposable engine. Fixtures use actual notes from the source copy.
const preload=String.raw`
import fs from 'node:fs';
import path from 'node:path';
const dir=process.env.LEDGER_DATA_DIR;
const flag=s=>path.join(dir,'rf-'+s);
function fault(name){
 if(!fs.existsSync(flag(name)))return;
 fs.unlinkSync(flag(name));
 fs.writeFileSync(flag(name+'-seen'),'yes');
 throw Object.assign(new Error('temporary '+name+' error'),{code:'EIO'});
}
const read=fs.readFileSync,open=fs.openSync,rename=fs.renameSync;
fs.readFileSync=function(p,...rest){
 if(String(p).endsWith('/unsent.jsonl'))fault('read');
 if(String(p).endsWith('/unsent.replaying.json') && fs.existsSync(p) && rest.length===0)fault('verify');
 return read(p,...rest);
};
// A note is appended by opening the notes for adding: that opening fails.
fs.openSync=function(p,how,...rest){
 if(String(p).endsWith('/unsent.jsonl')&&how==='a')fault('append');
 return open(p,how,...rest);
};
fs.renameSync=function(a,b,...rest){
 if(String(b).endsWith('/unsent.replaying.json')&&read(a,'utf8').includes('"done":true'))fault('finish');
 return rename(a,b,...rest);
};
`;
async function fixture(t){
 const A=await sample(t,local);
 await pay(A,'RF Once');
 const L=await startLedger(local,{args:['--import','data:text/javascript,'+encodeURIComponent(preload)]});
 t.after(()=>L.stop());
 write(L,notes(A));
 return L;
}
const fault=(L,name)=>fs.writeFileSync(path.join(L.dir,'rf-'+name),'yes');
const seen=(L,name)=>assert.ok(fs.existsSync(path.join(L.dir,'rf-'+name+'-seen')),name+' hook did not run');
const sent=(L,upto=0)=>L.call('POST','/api/local/sent',{upto});
for(const action of ['replay','sent'])test('failed journal read during '+action+' must preserve the pending purchase',async t=>{
 const L=await fixture(t), before=notes(L);
 fault(L,'read');
 const r=await (action==='sent'?sent(L):replay(L)); seen(L,'read');
 const after=notes(L);
 assert.deepEqual(after,before,JSON.stringify({status:r.status,reply:r.body,after}));
 assert.equal(r.status,503);
 assert.equal((await replay(L)).status,200);
 assert.deepEqual(rows(L),[['RF Once',-15]]);
});
test('damage to one journal line must be reported before replacing the journal',async t=>{
 const L=await fixture(t);
 fs.appendFileSync(journal(L),'{"t":12,"m":"POST","p":"/trans');
 const before=fs.readFileSync(journal(L),'utf8');
 const r=await sent(L);
 assert.equal(fs.readFileSync(journal(L),'utf8'),before,JSON.stringify({status:r.status}));
 assert.equal(r.status,503);
});
test('recovery after a failed final save cannot replay the successful prefix on a read error',async t=>{
 const L=await fixture(t);
 fault(L,'finish');assert.equal((await replay(L)).status,503);seen(L,'finish');
 assert.deepEqual(rows(L),[['RF Once',-15]]);
 assert.equal(notes(L)[0].k,0);
 fault(L,'read');const r=await replay(L);seen(L,'read');
 assert.equal((await replay(L)).status,200);
 assert.deepEqual(rows(L),[['RF Once',-15]],JSON.stringify({status:r.status,rows:rows(L)}));
});
test('lost append plus unsuccessful final save must not duplicate a committed purchase',async t=>{
 const L=await fixture(t);
 fault(L,'append');fault(L,'finish');
 const first=await replay(L);seen(L,'append');
 assert.equal(first.status,503);
 const retry=await replay(L);
 assert.deepEqual(rows(L),[['RF Once',-15]],JSON.stringify({status:retry.status,rows:rows(L)}));
});
test('a missing fresh note must not be reported as upload-ready',async t=>{
 const L=await fixture(t);fault(L,'append');
 const r=await replay(L);seen(L,'append');
 assert.ok(r.status!==200||notes(L).some(e=>e.k===0&&e.r),JSON.stringify({status:r.status,reply:r.body,notes:notes(L)}));
});
test('a failed final save followed by full acknowledgement cannot remove recovery evidence',async t=>{
 const L=await fixture(t);
 fault(L,'finish');assert.equal((await replay(L)).status,503);seen(L,'finish');
 const first=notes(L)[0];assert.equal(first.k,0);
 assert.equal(JSON.parse(fs.readFileSync(batch(L),'utf8')).done,false);
 const ack=await sent(L,first.t);
 const result=await replay(L);
 assert.deepEqual(rows(L),[['RF Once',-15]],JSON.stringify({ack:ack.status,retry:result.status,rows:rows(L)}));
});
test('control: a failed final save alone recovers exactly once',async t=>{
 const L=await fixture(t);
 fault(L,'finish');assert.equal((await replay(L)).status,503);seen(L,'finish');
 assert.equal((await replay(L)).status,200);
 assert.deepEqual(rows(L),[['RF Once',-15]]);
 assert.equal(notes(L).length,1);
 assert.equal(notes(L)[0].r,setting(L,'replay_batch'));
});


// Route effects and recovery messages.
async function twoGigs(L,label){
 await ok(L,'PUT','/api/gig',{on:true,name:'RF Main'});
 write(L,[]);
 await ok(L,'POST','/api/gigs',{name:label});
 return v(L,'SELECT id FROM extra_gigs WHERE name=?',label);
}
test('side gig mileage stays off the other device’s business',async t=>{
 const {A,B,merge}=await pair(t);
 const gig=await twoGigs(A,'RF Tutor');assert.equal(gig,await twoGigs(B,'RF Repairs'));
 await ok(A,'POST','/api/gig-miles',{gig,date:'2026-12-01',miles:20,note:'RF trip'});
 const out=await merge();
 const got=q(B,"SELECT g.name,m.miles FROM gig_miles m JOIN extra_gigs g ON g.id=m.gig_id WHERE m.note='RF trip'");
 assert.ok(!got.some(r=>r[0]==='RF Repairs'),JSON.stringify({out,got}));
});
test('legacy extra gig creates a category, never post the income to another category',async t=>{
 const {A,B,merge}=await pair(t);
 const g=await twoGigs(A,'RF Tutor');await twoGigs(B,'RF Repairs');
 const cid=v(A,'SELECT category_id FROM extra_gigs WHERE id=?',g);
 assert.equal(cid,v(B,"SELECT category_id FROM extra_gigs WHERE name='RF Repairs'"));
 await pay(A,'RF Payer',cid);
 const out=await merge(true);
 const got=q(B,"SELECT c.name,t.amount FROM transactions t JOIN categories c ON c.id=t.category_id WHERE t.merchant='RF Payer'");
 assert.ok(!got.some(r=>r[0]==='RF Repairs'),JSON.stringify({out,got}));
});
test('job and deposit match cannot settle the remote job',async t=>{
 const {A,B,merge}=await pair(t);
 async function make(L,name){
  const gig=await twoGigs(L,'RF Gig');
  write(L,[]);
  await ok(L,'POST','/api/gig/jobs',{gig,name,date:'2026-12-01',amount:123});
  const job=v(L,'SELECT id FROM gig_jobs WHERE name=?',name);
  const {id:tx}=await pay(L,name,v(L,"SELECT min(id) FROM categories WHERE kind='income'"));
  return {tx,job};
 }
 const a=await make(A,'RF A');assert.deepEqual(a,await make(B,'RF B'));
 await ok(A,'POST','/api/gig/jobs/match',a);
 const out=await merge();
 const got=q(B,"SELECT name,done,paid_tx FROM gig_jobs WHERE name LIKE 'RF %' ORDER BY id");
 assert.equal(got[0][1],0,JSON.stringify({out,got}));
});
test('held edit identifies the correct purchase without showing the amount',async t=>{
 const {A,B,merge}=await pair(t);
 await ok(A,'POST','/api/cashflow/pending',{name:'RF Grocer',amount:30,account_id:checking(A)}); const id=v(A,"SELECT id FROM transactions WHERE merchant='RF Grocer'");
 await ok(A,'PATCH','/api/transactions/'+id,{amount:78.91});
 const out=await merge();
 // A pending purchase is not made again by itself, and the edit of it is held with it.
 assert.equal(out.failed,2,JSON.stringify(out));
 assert.ok(out.what.some(w=>w.includes('RF Grocer'))&&!out.what.some(w=>w.includes('78.91')),JSON.stringify(out));
});
test('legacy categorization alone creates no transactions and should reach the shared row',async t=>{
 const {A,B,merge}=await pair(t);
 const {id}=await pay(A,'RF Shared');assert.equal((await pay(B,'RF Shared')).id,id);
 write(A,[]);write(B,[]);
 await ok(A,'POST','/api/transactions/categorize',{ids:[id],category_id:other(A)});
 const out=await merge(true);
 assert.equal(v(B,'SELECT category_id FROM transactions WHERE id=?',id),other(B),JSON.stringify(out));
});

test('the tax reserve must reference the new account, not its old number',async t=>{
 const {A,B,merge}=await pair(t);
 const account=(L,name,balance)=>ok(L,'POST','/api/setup/account',{type:'savings',name,balance});
 const {id}=await account(A,'RF Tax savings',200);
 assert.equal((await account(B,'RF Other savings',4400)).id,id);
 await ok(A,'PUT','/api/settings',{tax_account:String(id)});
 const out=await merge();
 const got=q(B,"SELECT name,balance FROM accounts WHERE id=(SELECT value FROM settings WHERE key='tax_account')");
 assert.ok(!got.some(r=>r[0]==='RF Other savings'),JSON.stringify({out,got}));
});
test('when two new accounts would have the same number, mapped URL rename still works',async t=>{
 const {A,B,merge}=await pair(t);
 const account=(L,name)=>ok(L,'POST','/api/setup/account',{type:'checking',name,balance:50});
 const {id}=await account(A,'RF Local');
 assert.equal((await account(B,'RF Remote')).id,id);
 await ok(A,'PATCH','/api/accounts/'+id+'/name',{name:'RF Renamed'});
 const out=await merge();
 // An account is not made again by itself: both held, B's own account at that number untouched.
 assert.deepEqual(q(B,"SELECT name FROM accounts WHERE name LIKE 'RF %' ORDER BY id"),[['RF Remote']],JSON.stringify(out));
 assert.deepEqual([out.done,out.failed],[0,2],JSON.stringify(out));
});
test('category change alone on a newly remapped transaction uses the replacement number',async t=>{
 const {A,B,merge}=await pair(t);
 const {id}=await pay(A,'RF Local');
 assert.equal((await pay(B,'RF Remote')).id,id);
 await ok(A,'POST','/api/transactions/categorize',{ids:[id],category_id:other(A)});
 const out=await merge();
 assert.deepEqual(q(B,"SELECT merchant,category_id FROM transactions WHERE merchant LIKE 'RF %' ORDER BY id"),
  [['RF Remote',cat(B)],['RF Local',other(B)]],JSON.stringify(out));
});
test('post-rename read failure on first batch leaves original notes recoverable',async t=>{
 const L=await fixture(t);const original=notes(L);
 fault(L,'verify');
 const r=await replay(L);seen(L,'verify');
 assert.equal(r.status,503);
 assert.deepEqual(notes(L),original);
 assert.deepEqual(rows(L),[]);
 assert.equal((await replay(L)).status,200);
 assert.deepEqual(rows(L),[['RF Once',-15]]);
});
test('move during the only bank window must discard the late response',async t=>{
 const {service,json,set}=await import('./overlaphelp.mjs');
 const day=Math.floor(Date.now()/1000)-86400;
 const bank=await service(t,(res,hold)=>hold(()=>json(res,{errors:[],connections:[],accounts:[
   {id:'RF-NEW',name:'RF Checking',currency:'USD',balance:'100.00','balance-date':day,transactions:[]}
 ]})));
 const L=await sample(t);
 set(L,{simplefin_access:'http://u:p@127.0.0.1:'+new URL(bank.url).port+'/simplefin',simplefin_last_sync:String(day)});
 const pending=L.call('POST','/api/simplefin/sync',{});
 const release=await bank.wait();
 await ok(L,'POST','/api/moved',{on:true});
 release();const r=await pending;
 assert.equal(bank.hits(),1);
 assert.equal(v(L,"SELECT count(*) FROM accounts WHERE sfin_id='RF-NEW'"),0,JSON.stringify({status:r.status}));
});

