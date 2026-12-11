import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {transform} from 'esbuild';
import {interestLabel} from '../src/lib/interestTags.js';
let source=(await readFile('base44/functions/secureEntities/entry.ts','utf8')).replace(/^import .*createClientFromRequest.*;\n/,'').replace('Deno.serve((req) => handleRequest(req));','');
const {code}=await transform(source,{loader:'ts',format:'esm'});
const {handleRequest}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const member={id:'self',email:'self@example.com',role:'user'};
const owner={id:'69faa8a3ff7324c96aef6557',email:'owner@example.com',role:'admin'};
const grant=user_id=>({id:'grant-'+user_id,user_id,plan:'unleashed',status:'active',expires_at:'2099-01-01T00:00:00Z'});
function fixture({user=member,grants=[grant('self')]}={}){
 const rows={ScentProfile:[{id:'mine',user_email:'self@example.com',display_name:'Self',fetishes:['Water Sports','Body Hair','Body Sweat'],interest_roles:[{tag:'Water Sports',role:'receiving'}],interest_roles_user_id:'self'},{id:'owner-profile',user_email:owner.email,fetishes:['Water Sports'],interest_roles:[{tag:'Water Sports',role:'both'}],interest_roles_user_id:owner.id}],PremiumEntitlement:grants,DiscoveryPreference:[],BlockedUser:[],User:[owner]};
 const reads=[],writes=[];
 const match=(row,query)=>Object.entries(query).every(([key,v])=>key==='$or'?v.some(q=>match(row,q)):typeof v==='object'?v.$in.includes(row[key]):row[key]===v);
 const entities=new Proxy({}, {get:(_,name)=>({
 filter:async(query,sort,limit=500,skip=0)=>{reads.push(name);return(rows[name]||[]).filter(row=>match(row,query)).slice(skip,skip+limit).map(row=>({...row}));},
 update:async(id,patch)=>{writes.push(patch);Object.assign(rows[name].find(r=>r.id===id),patch);return {...rows[name].find(r=>r.id===id)};},
 })});
 return{rows,reads,writes,async call(action,data={},extra={}){
  const client={auth:{me:async()=>user},asServiceRole:{entities}};
  const r=await handleRequest(new Request('https://test.invalid',{method:'POST',body:JSON.stringify({entity:'ScentProfile',action,id:'mine',data,...extra})}),()=>client);
  return{status:r.status,body:await r.json()};
 }};
}
test('active members can save roles for selected applicable interests and the server owns their identity',async()=>{
 const f=fixture();const r=await f.call('update',{interest_roles:[{tag:'Water Sports',role:'giving'},{tag:'Sweat',role:'both'}]});
 assert.equal(r.status,200);assert.equal(r.body.result.interest_roles_active,true);
 assert.deepEqual(r.body.result.interest_roles,[{tag:'Water Sports',role:'giving'},{tag:'Body Sweat',role:'both'}]);
 assert.equal(f.writes[0].interest_roles_user_id,'self');assert.equal(r.body.result.interest_roles_user_id,undefined);
});
test('free, expired and revoked accounts cannot add roles, even with client premium flags',async()=>{
 for(const grants of [[],[{...grant('self'),expires_at:'2000-01-01T00:00:00Z'}],[{...grant('self'),status:'inactive'}]]){
  const f=fixture({user:{...member,premium:true},grants});
  assert.equal((await f.call('update',{interest_roles:[{tag:'Water Sports',role:'both'}]})).status,403);
  assert.equal(f.writes.length,0);
 }
});
test('roles reject unsupported interests, missing selections, invalid choices, duplicate tags and forged identity',async()=>{
 const f=fixture();
 for(const data of [{interest_roles:[{tag:'Body Hair',role:'both'}]},{interest_roles:[{tag:'Massage',role:'giving'}]},{interest_roles:[{tag:'Water Sports',role:'invalid'}]},{interest_roles:[{tag:'Water Sports',role:'giving'},{tag:'Water Sports',role:'both'}]},{interest_roles:{tag:'Water Sports',role:'both'}},{interest_roles:[],interest_roles_user_id:'victim'},{interest_roles:[],interest_roles_active:true}])assert.equal((await f.call('update',data)).status,400);
 assert.equal(f.writes.length,0);
 assert.equal((await f.call('update',{interest_roles:[]},{id:'owner-profile'})).status,403);
});
test('free viewers can see active members roles; expired roles stay saved but stop displaying',async()=>{
 const viewer={id:'viewer',email:'viewer@example.com',role:'user'};
 const f=fixture({user:viewer});
 let r=await f.call('get');assert.equal(r.body.result.interest_roles[0].role,'receiving');assert.equal(r.body.result.interest_roles_user_id,undefined);
 assert.equal(interestLabel('Water Sports',r.body.result),'Water Sports · Receiving');
 f.rows.PremiumEntitlement[0].expires_at='2000-01-01T00:00:00Z';
 r=await f.call('get');assert.deepEqual(r.body.result.interest_roles,[]);assert.equal(r.body.result.interest_roles_active,false);
 assert.equal(f.rows.ScentProfile[0].interest_roles[0].role,'receiving');
});
test('expired owners can edit ordinary profile fields and clear stored roles without premium',async()=>{
 const f=fixture({grants:[]});
 let r=await f.call('get');assert.equal(r.body.result.interest_roles[0].role,'receiving');assert.equal(r.body.result.interest_roles_active,false);
 assert.equal(interestLabel('Water Sports',r.body.result),'Water Sports');
 r=await f.call('update',{bio:'Updated'});assert.equal(r.status,200);assert.equal(r.body.result.bio,'Updated');
 r=await f.call('update',{interest_roles:[]});assert.equal(r.status,200);assert.deepEqual(f.rows.ScentProfile[0].interest_roles,[]);
});
test('owner preview can publish roles but other admins do not get preview access',async()=>{
 const f=fixture({user:owner,grants:[]});
 assert.equal((await f.call('update',{interest_roles:[{tag:'Water Sports',role:'giving'}]},{id:'owner-profile'})).status,200);
 const other=fixture({user:{id:'admin2',email:'self@example.com',role:'admin'},grants:[]});
 assert.equal((await other.call('update',{interest_roles:[{tag:'Water Sports',role:'giving'}]})).status,403);
 const publicView=fixture({user:{id:'viewer',email:'viewer@example.com',role:'user'},grants:[]});
 assert.equal((await publicView.call('get',{}, {id:'owner-profile'})).body.result.interest_roles[0].role,'both');
 publicView.rows.User[0]={...owner,role:'user'};
 assert.deepEqual((await publicView.call('get',{}, {id:'owner-profile'})).body.result.interest_roles,[]);
});
test('roles are hidden when their interest is removed; labels require server confirmation',async()=>{
 const f=fixture({user:{id:'viewer',email:'viewer@example.com',role:'user'}});
 f.rows.ScentProfile[0].fetishes=['Body Hair'];
 assert.deepEqual((await f.call('get')).body.result.interest_roles,[]);
 assert.equal(interestLabel('Water Sports',{interest_roles:[{tag:'Water Sports',role:'both'}]}),'Water Sports');
});
test('role entitlement lookups are batched for profile lists and cannot be probed by query or sort',async()=>{
 const f=fixture();
 for(let i=0;i<100;i++)f.rows.ScentProfile.push({...f.rows.ScentProfile[0],id:'clone'+i,user_email:'person'+i});
 const r=await f.call('list');assert.equal(r.status,200);
 assert.equal(f.reads.filter(name=>name==='PremiumEntitlement').length,1);
 assert.equal((await f.call('list',{}, {query:{interest_roles:'giving'}})).status,400);
 assert.equal((await f.call('list',{}, {sort:'interest_roles'})).status,400);
});
