import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {transform} from 'esbuild';
import {secureClient} from '../src/api/secureClient.js';
let source=(await readFile('base44/functions/secureEntities/entry.ts','utf8')).replace(/^import .*createClientFromRequest.*;\n/,'').replace('Deno.serve((req) => handleRequest(req));','');
const {code}=await transform(source,{loader:'ts',format:'esm'});
const {handleRequest}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
function matches(row,q){return Object.entries(q).every(([k,v])=>k==='$or'?v.some(part=>matches(row,part)):k==='$and'?v.every(part=>matches(row,part)):typeof v==='object'?v.$in.includes(row[k]):row[k]===v);}
function fixture({blocks=[],email='self'}={}){
 const messages=Array.from({length:12005},(_,i)=>({id:'m'+i,sender_email:'self',receiver_email:'partner'}));
 messages.push({id:'foreign',sender_email:'other',receiver_email:'another'});
 const data={ChatMessage:messages,BlockedUser:blocks,MessageReaction:[{id:'r0',message_id:'m0',user_email:'partner',emoji:'👍'},{id:'r-old',message_id:'m12000',user_email:'partner',emoji:'👍'},{id:'foreign-reaction',message_id:'foreign',user_email:'other',emoji:'👍'}]};
 const reads=[];
 const entities=new Proxy({}, {get:(_,name)=>({filter:async(query,sort,limit=500,skip=0)=>{const rows=(data[name]||[]).filter(row=>matches(row,query)).slice(skip,skip+limit);reads.push({name,query,limit,returned:rows.length});return rows;}})});
 return{data,reads,async call(action='forMessages',extra={}){
  const response=await handleRequest(new Request('https://test.invalid',{method:'POST',body:JSON.stringify({entity:'MessageReaction',action,ids:['m0','m12000','foreign','missing'],...extra})}),()=>({auth:{me:async()=>email?{id:email,email}:null},asServiceRole:{entities}}));
  return{status:response.status,body:await response.json()};
 }};
}
test('scoped reactions load old and new messages in a 12,000+ inbox without scanning history',async()=>{
 const f=fixture();const r=await f.call();assert.equal(r.status,200);
 assert.deepEqual(r.body.result.rows.map(row=>row.id),['r0','r-old']);
 const reads=f.reads.filter(r=>r.name==='ChatMessage');assert.equal(reads.length,1);assert.equal(reads[0].returned,2);assert.ok(reads[0].query.$and[1].id.$in.includes('m12000'));
});
test('legacy reaction lists authorize only candidate parents and support pagination',async()=>{
 const f=fixture();let r=await f.call('list',{limit:1,skip:1});assert.equal(r.status,200);assert.deepEqual(r.body.result.map(row=>row.id),['r-old']);
 assert.ok(f.reads.filter(r=>r.name==='ChatMessage').every(r=>r.returned<=2));
 r=await f.call('get',{id:'foreign-reaction'});assert.equal(r.status,404);
});
test('scoped reaction reads deny anonymous, foreign, missing and both block directions',async()=>{
 assert.equal((await fixture({email:null}).call()).status,401);
 for(const blocks of [[{blocker_email:'self',blocked_email:'partner'}],[{blocker_email:'partner',blocked_email:'self'}]]){
  const f=fixture({blocks});const r=await f.call();assert.equal(r.status,200);assert.deepEqual(r.body.result.rows,[]);
  assert.equal(f.reads.filter(r=>r.name==='MessageReaction').length,0);
 }
 assert.deepEqual((await fixture().call('forMessages',{ids:['foreign','missing']})).body.result.rows,[]);
});
test('scoped requests reject malformed ids and pagination before storage',async()=>{
 for(const extra of [{ids:[]},{ids:['']},{ids:[{$ne:null}]},{ids:Array(501).fill('m0')},{ids:['x'.repeat(201)]},{skip:-1},{limit:1001},{entity:'ScentProfile'}]){
  const f=fixture();assert.equal((await f.call('forMessages',extra)).status,400);assert.equal(f.reads.length,0);
 }
});
test('scoped paging returns all reactions rather than silently truncating at one page',async()=>{
 const f=fixture();f.data.MessageReaction=Array.from({length:1205},(_,i)=>({id:'r'+i,message_id:'m0',user_email:'partner',emoji:'👍'}));
 const first=await f.call('forMessages',{ids:['m0'],limit:1000});assert.equal(first.body.result.rows.length,1000);assert.equal(first.body.result.nextSkip,1000);
 const second=await f.call('forMessages',{ids:['m0'],limit:1000,skip:first.body.result.nextSkip});assert.equal(second.body.result.rows.length,205);assert.equal(second.body.result.nextSkip,null);
});
test('subscriptions batch message ids, follow pages, refresh after writes, and drop removed reactions',async()=>{
 const original=globalThis.document;const handlers=new Set();
 globalThis.document={visibilityState:'visible',addEventListener(_,fn){handlers.add(fn);},removeEventListener(_,fn){handlers.delete(fn);}};
 const calls=[];let removed=false;
 const client=secureClient({entities:{},functions:{invoke:async(_name,payload)=>{
  calls.push(payload);
  if(payload.action==='create')return{data:{result:{id:'added'}}};
  return {data:{result:removed?{rows:[],nextSkip:null}:payload.skip?{rows:[{id:'r2',message_id:'m0'}],nextSkip:null}:{rows:[{id:'r1',message_id:'m0'}],nextSkip:1000}}};
 }}});
 const events=[];const stop=client.entities.MessageReaction.subscribeForMessages(['m0','m0'],e=>events.push(e));
 try{
  await new Promise(r=>setTimeout(r,0));assert.equal(events.length,2);
  assert.deepEqual(calls[0].ids,['m0']);assert.equal(calls[1].skip,1000);
  removed=true;events.length=0;
  await client.entities.MessageReaction.create({message_id:'m0',emoji:'👍'});await new Promise(r=>setTimeout(r,0));
  assert.deepEqual(events.map(e=>e.type),['delete','delete']);
 }finally{stop();assert.equal(handlers.size,0);globalThis.document=original;}
});
test('closing a reaction subscription prevents further paging and events from an in-flight request',async()=>{
 const original=globalThis.document;
 globalThis.document={visibilityState:'visible',addEventListener(){},removeEventListener(){}};
 let finish;let calls=0;
 const client=secureClient({entities:{},functions:{invoke:()=>{calls++;return new Promise(resolve=>{finish=resolve;});}}});
 const events=[];const stop=client.entities.MessageReaction.subscribeForMessages(['m0'],e=>events.push(e));
 stop();finish({data:{result:{rows:[{id:'late',message_id:'m0'}],nextSkip:1000}}});
 await new Promise(r=>setTimeout(r,0));assert.equal(calls,1);assert.equal(events.length,0);globalThis.document=original;
});

test('large conversations split into bounded subscriptions and release all timers when closed',async()=>{
 const original=globalThis.document;const handlers=new Set();const calls=[];
 globalThis.document={visibilityState:'visible',addEventListener(_,fn){handlers.add(fn);},removeEventListener(_,fn){handlers.delete(fn);}};
 const client=secureClient({entities:{},functions:{invoke:async(_name,payload)=>{calls.push(payload);return{data:{result:{rows:[],nextSkip:null}}};}}});
 const stop=client.entities.MessageReaction.subscribeForMessages(Array.from({length:501},(_,i)=>'m'+i),()=>{});
 try{await new Promise(r=>setTimeout(r,0));assert.deepEqual(calls.map(c=>c.ids.length),[500,1]);assert.equal(handlers.size,2);}
 finally{stop();assert.equal(handlers.size,0);globalThis.document=original;}
});
