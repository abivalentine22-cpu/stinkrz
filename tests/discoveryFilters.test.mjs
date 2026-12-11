import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {transform} from 'esbuild';
import {FETISH_OPTIONS,SEX_KINK_TAG_GROUPS} from '../src/lib/demoData.js';
import {normalizeInterestTags} from '../src/lib/interestTags.js';
let source=await readFile('base44/functions/secureEntities/entry.ts','utf8');
source=source.replace(/^import .*createClientFromRequest.*;\n/,'').replace('Deno.serve((req) => handleRequest(req));','');
const {code}=await transform(source,{loader:'ts',format:'esm'});
const {handleRequest}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const member={id:'self',email:'self@example.com',role:'user'};
const owner={id:'69faa8a3ff7324c96aef6557',email:'owner@example.com',role:'admin'};
const grant={id:'grant',user_id:'self',plan:'unleashed',status:'active',expires_at:'2099-01-01T00:00:00Z'};
function matches(row,query){return Object.entries(query).every(([k,v])=>k==='$or'?v.some(q=>matches(row,q)):k==='$and'?v.every(q=>matches(row,q)):typeof v==='object'?v.$in.includes(row[k]):row[k]===v);}
function fixture({user=member,entitlements=[grant],preferences=[{id:'prefs',user_id:'self',enabled:true,excluded_tags:['Body Hair']}],blocks=[]}={}){
 const base={location_lat:45.123456,location_lng:-122.123456,last_active:new Date().toISOString()};
 const data={PremiumEntitlement:entitlements,DiscoveryPreference:preferences,BlockedUser:blocks,
 ScentProfile:[{...base,id:'mine',user_email:user?.email,fetishes:['Body Hair']},{...base,id:'hair',user_email:'hair@example.com',fetishes:['Hairy Body']},{...base,id:'plain',user_email:'plain@example.com',fetishes:[]},{...base,id:'tagged',user_email:'tags@example.com',sex_kink_tags:['Body Hair']},{...base,id:'invisible',user_email:'invisible',invisible_mode:true}],
 ChatMessage:[{id:'message',sender_email:'hair@example.com',receiver_email:'self@example.com',content:'Existing chat'}]};
 const writes=[];let reads=0;
 const entities=new Proxy({}, {get:(_,name)=>({
 filter:async(query,sort,limit=1000,skip=0)=>{reads++;return (data[name]||[]).filter(row=>matches(row,query)).slice(skip,skip+limit);},
 create:async patch=>{writes.push([name,patch]);const row={id:'new',...patch};data[name].push(row);return row;},
 update:async(id,patch)=>{writes.push([name,patch]);Object.assign(data[name].find(r=>r.id===id),patch);return {id,...patch};},
 })});
 const client={auth:{me:async()=>user},asServiceRole:{entities}};
 return {data,writes,get reads(){return reads;},async invoke(action,payload={}){
  const r=await handleRequest(new Request('https://test.invalid',{method:'POST',body:JSON.stringify({entity:'ScentProfile',action,...payload})}),()=>client);
  return {status:r.status,body:await r.json()};
 }};
}
test('signed-out discovery and preferences fail before storage access',async()=>{
 const f=fixture({user:null});
 for(const action of ['discoveryList','mapList','discoveryPreferences','saveDiscoveryPreferences'])assert.equal((await f.invoke(action)).status,401);
 assert.equal(f.reads,0);
});
test('map and Whiffs discovery filter legacy aliases in either profile tag field and keep self',async()=>{
 const f=fixture();
 for(const action of ['mapList','discoveryList']){
  const r=await f.invoke(action);assert.equal(r.status,200);
  const rows=action==='mapList'?r.body.result.profiles:r.body.result;
  assert.deepEqual(rows.map(p=>p.id),['mine','plain']);
  assert.equal(JSON.stringify(r.body).includes('excluded_tags'),false);
 }
});
test('filtering remains optional and unlisted interests do not imply a match',async()=>{
 const f=fixture();f.data.DiscoveryPreference[0].enabled=false;
 let r=await f.invoke('discoveryList');assert.ok(r.body.result.some(p=>p.id==='hair'));
 f.data.DiscoveryPreference[0].enabled=true;f.data.DiscoveryPreference[0].excluded_tags=[];
 r=await f.invoke('discoveryList');assert.ok(r.body.result.some(p=>p.id==='hair'));
});
test('expiry, revocation, malformed entitlement and client claims cannot grant premium',async()=>{
 for(const entitlements of [[],[{...grant,status:'inactive'}],[{...grant,expires_at:'2000-01-01T00:00:00Z'}],[{...grant,expires_at:'invalid'}],[{...grant,user_id:'victim'}]]){
  const f=fixture({user:{...member,premium:true,unleashed:true},entitlements});
  const saved=await f.invoke('saveDiscoveryPreferences',{active:true,role:'admin',data:{enabled:true,excluded_tags:['Feet']}});
  assert.equal(saved.status,403);assert.equal(f.writes.length,0);
  assert.ok((await f.invoke('mapList')).body.result.profiles.some(p=>p.id==='hair'));
  const prefs=(await f.invoke('discoveryPreferences')).body.result;
  assert.equal(prefs.active,false);assert.deepEqual(prefs.excluded_tags,['Body Hair']);
 }
});
test('private choices are scoped to authenticated identity and never placed in public profile',async()=>{
 const f=fixture();f.data.DiscoveryPreference.push({id:'victim-prefs',user_id:'victim',excluded_tags:['Scat'],enabled:true});
 const r=await f.invoke('discoveryPreferences',{user_id:'victim',id:'victim-prefs'});
 assert.deepEqual(r.body.result.excluded_tags,['Body Hair']);
 assert.equal((await f.invoke('get',{entity:'DiscoveryPreference',id:'victim-prefs'})).status,400);
 assert.equal((await f.invoke('update',{id:'mine',data:{excluded_tags:['Feet']}})).status,400);
 assert.equal(f.writes.length,0);
});
test('saving validates input, canonicalizes aliases and permits off/clear without losing choices',async()=>{
 const f=fixture();
 let r=await f.invoke('saveDiscoveryPreferences',{data:{enabled:true,excluded_tags:['Hairy Body','Body Hair','Dom','Sweat']}});
 assert.equal(r.status,200);assert.deepEqual(r.body.result.excluded_tags,['Body Hair','Dominant','Body Sweat']);
 r=await f.invoke('saveDiscoveryPreferences',{data:{enabled:false,excluded_tags:['Feet']}});
 assert.equal(r.body.result.enabled,false);assert.deepEqual(r.body.result.excluded_tags,['Feet']);
 r=await f.invoke('saveDiscoveryPreferences',{data:{enabled:true,excluded_tags:[]}});assert.deepEqual(r.body.result.excluded_tags,[]);
 assert.ok(f.writes.every(([name,patch])=>name==='DiscoveryPreference'&&patch.user_id==='self'));
 for(const data of [{enabled:true,excluded_tags:['unknown']},{enabled:true,excluded_tags:Array(101).fill('Feet')},{enabled:true,excluded_tags:[{}]},{enabled:'true',excluded_tags:[]},{enabled:true,excluded_tags:[],user_id:'victim'}])assert.equal((await f.invoke('saveDiscoveryPreferences',{data})).status,400);
});
test('only the existing owner-admin gets launch preview and no entitlement can be self-created',async()=>{
 const f=fixture({user:owner,entitlements:[],preferences:[]});
 const r=await f.invoke('discoveryPreferences');assert.equal(r.body.result.preview,true);assert.equal(r.body.result.active,true);
 const saved=await f.invoke('saveDiscoveryPreferences',{data:{enabled:true,excluded_tags:['Feet']}});assert.equal(saved.status,200);
 assert.equal(f.writes[0][0],'DiscoveryPreference');assert.equal(f.writes[0][1].user_id,owner.id);
 assert.equal((await fixture({user:{...owner,id:'other-admin'},entitlements:[]}).invoke('discoveryPreferences')).body.result.active,false);
});
test('ordinary profile lookups and existing conversations remain available to premium users',async()=>{
 const f=fixture();
 const profile=await f.invoke('get',{id:'hair'});assert.equal(profile.status,200);assert.equal(profile.body.result.id,'hair');
 const messages=await f.invoke('list',{entity:'ChatMessage'});assert.equal(messages.status,200);assert.equal(messages.body.result[0].content,'Existing chat');
});
test('discovery does not bypass blocks or invisible mode, including owner preview',async()=>{
 const f=fixture({user:owner,entitlements:[],preferences:[],blocks:[{blocker_email:owner.email,blocked_email:'plain@example.com'}]});
 const r=await f.invoke('discoveryList');assert.ok(!r.body.result.some(p=>p.id==='plain'||p.id==='invisible'));
});
test('new private schemas deny all direct access, and server choices match canonical profile catalog',async()=>{
 for(const name of ['DiscoveryPreference','PremiumEntitlement']){
  const schema=JSON.parse(await readFile(`base44/entities/${name}.jsonc`,'utf8'));
  assert.deepEqual(schema.rls,{read:false,create:false,update:false,delete:false});
 }
 const options=(await fixture().invoke('discoveryPreferences')).body.result.available_tags;
 assert.deepEqual(options,normalizeInterestTags([...FETISH_OPTIONS,...SEX_KINK_TAG_GROUPS.flatMap(g=>g.tags)]).sort());
});

test('map refreshes use filtered results, remove newly excluded profiles, and keep message profile reads independent',async()=>{
 const {secureClient}=await import('../src/api/secureClient.js');
 const oldDocument=globalThis.document;
 const handlers=new Set();
 globalThis.document={visibilityState:'visible',addEventListener(_,fn){handlers.add(fn);},removeEventListener(_,fn){handlers.delete(fn);}};
 let rows=[{id:'hair',user_email:'hair@example.com'}];const calls=[];
 const client=secureClient({entities:{},functions:{invoke:async(_name,payload)=>{
  calls.push(payload.action);
  return {data:{result:payload.action==='mapList'?{profiles:rows,ownerMapView:false}:[{id:'hair',user_email:'hair@example.com'}]}};
 }}});
 const events=[];const stop=client.entities.ScentProfile.subscribeMap(event=>events.push(event));
 try{
  await new Promise(r=>setTimeout(r,0));
  assert.equal(events[0].type,'create');assert.deepEqual(calls,['mapList']);
  rows=[];events.length=0;
  for(const refresh of handlers)await refresh();
  assert.ok(events.some(e=>e.type==='delete'&&e.id==='hair'));
  assert.equal((await client.entities.ScentProfile.list())[0].id,'hair');
  assert.deepEqual(calls,['mapList','mapList','list']);
 }finally{stop();globalThis.document=oldDocument;}
});

function roleFilterFixture(){
 const f=fixture();
 f.data.PremiumEntitlement=f.data.PremiumEntitlement.map(grant=>({...grant}));
 f.data.DiscoveryPreference[0].excluded_tags=[];
 f.data.ScentProfile=f.data.ScentProfile.filter(p=>p.id==='mine');
 for(const role of ['giving','receiving','both','unspecified']){
  const id='role-'+role;
  f.data.ScentProfile.push({id,user_email:id+'@example.com',location_lat:45.1,location_lng:-122.1,last_active:new Date().toISOString(),fetishes:['Water Sports'],interest_roles_user_id:id,interest_roles:role==='unspecified'?[]:[{tag:'Water Sports',role}]});
  f.data.PremiumEntitlement.push({id:'grant-'+id,user_id:id,plan:'unleashed',status:'active',expires_at:'2099-01-01T00:00:00Z'});
 }
 return f;
}
test('role exclusions match published roles exactly across map and Whiffs; unspecified roles stay',async()=>{
 const f=roleFilterFixture();
 const saved=await f.invoke('saveDiscoveryPreferences',{data:{enabled:true,excluded_tags:[],excluded_roles:[{tag:'Water Sports',role:'giving'}]}});
 assert.equal(saved.status,200);
 for(const action of ['mapList','discoveryList']){
  const r=await f.invoke(action);assert.equal(r.status,200);
  const rows=action==='mapList'?r.body.result.profiles:r.body.result;
  assert.deepEqual(rows.map(p=>p.id),['mine','role-receiving','role-both','role-unspecified']);
  assert.equal(JSON.stringify(r.body).includes('excluded_roles'),false);
 }
});
test('multiple role choices and whole-interest exclusions combine predictably',async()=>{
 const f=roleFilterFixture();
 await f.invoke('saveDiscoveryPreferences',{data:{enabled:true,excluded_tags:[],excluded_roles:[{tag:'Water Sports',role:'giving'},{tag:'Water Sports',role:'both'}]}});
 let r=await f.invoke('discoveryList');assert.deepEqual(r.body.result.map(p=>p.id),['mine','role-receiving','role-unspecified']);
 await f.invoke('saveDiscoveryPreferences',{data:{enabled:true,excluded_tags:['Water Sports'],excluded_roles:[{tag:'Water Sports',role:'giving'}]}});
 r=await f.invoke('discoveryList');assert.deepEqual(r.body.result.map(p=>p.id),['mine']);
});
test('expired target roles cannot leak through discovery exclusion results',async()=>{
 const f=roleFilterFixture();
 await f.invoke('saveDiscoveryPreferences',{data:{enabled:true,excluded_tags:[],excluded_roles:[{tag:'Water Sports',role:'giving'}]}});
 f.data.PremiumEntitlement.find(g=>g.user_id==='role-giving').status='inactive';
 const row=(await f.invoke('discoveryList')).body.result.find(p=>p.id==='role-giving');
 assert.ok(row);assert.deepEqual(row.interest_roles,[]);
});
test('filter expiry and off switch suspend role exclusions while preserving saved choices',async()=>{
 const f=roleFilterFixture();const rule={tag:'Water Sports',role:'giving'};
 await f.invoke('saveDiscoveryPreferences',{data:{enabled:false,excluded_tags:[],excluded_roles:[rule]}});
 assert.ok((await f.invoke('discoveryList')).body.result.some(p=>p.id==='role-giving'));
 f.data.DiscoveryPreference[0].enabled=true;f.data.PremiumEntitlement.find(g=>g.user_id==='self').status='inactive';
 assert.ok((await f.invoke('discoveryList')).body.result.some(p=>p.id==='role-giving'));
 const state=(await f.invoke('discoveryPreferences')).body.result;assert.equal(state.active,false);assert.deepEqual(state.excluded_roles,[rule]);
});
test('old clients preserve new role choices and aliases normalize without duplicates',async()=>{
 const f=roleFilterFixture();
 await f.invoke('saveDiscoveryPreferences',{data:{enabled:true,excluded_tags:[],excluded_roles:[{tag:'Sweat',role:'receiving'},{tag:'Body Sweat',role:'receiving'}]}});
 let r=await f.invoke('discoveryPreferences');assert.deepEqual(r.body.result.excluded_roles,[{tag:'Body Sweat',role:'receiving'}]);
 await f.invoke('saveDiscoveryPreferences',{data:{enabled:false,excluded_tags:['Feet']}});
 r=await f.invoke('discoveryPreferences');assert.deepEqual(r.body.result.excluded_roles,[{tag:'Body Sweat',role:'receiving'}]);
 await f.invoke('saveDiscoveryPreferences',{data:{enabled:true,excluded_tags:[],excluded_roles:[]}});
 assert.deepEqual((await f.invoke('discoveryPreferences')).body.result.excluded_roles,[]);
});
test('role exclusion inputs reject malformed data and free callers cannot save them',async()=>{
 const f=roleFilterFixture();
 for(const roles of [null,{},[{tag:'Leather',role:'giving'}],[{tag:'Water Sports',role:'invalid'}],[{tag:'Water Sports',role:'giving',user_id:'victim'}],Array(101).fill({tag:'Water Sports',role:'giving'})]){
  assert.equal((await f.invoke('saveDiscoveryPreferences',{data:{enabled:true,excluded_tags:[],excluded_roles:roles}})).status,400);
 }
 assert.equal(f.writes.length,0);
 f.data.PremiumEntitlement=[];
 assert.equal((await f.invoke('saveDiscoveryPreferences',{data:{enabled:true,excluded_tags:[],excluded_roles:[{tag:'Water Sports',role:'giving'}]}})).status,403);
});
test('Stripe test grants never unlock real features, and canceling an older live subscription cannot revoke another active one',async()=>{
 const testGrant={...grant,source:'stripe_test',livemode:false,stripe_subscription_id:'sub_test'};
 assert.equal((await fixture({entitlements:[testGrant]}).invoke('discoveryPreferences')).body.result.active,false);
 const oldCanceled={...grant,id:'old',source:'stripe',livemode:true,stripe_subscription_id:'sub_old',status:'inactive'};
 const currentPaid={...grant,id:'new',source:'stripe',livemode:true,stripe_subscription_id:'sub_new'};
 assert.equal((await fixture({entitlements:[oldCanceled,currentPaid]}).invoke('discoveryPreferences')).body.result.active,true);
 assert.equal((await fixture({entitlements:[{...currentPaid,livemode:false}]}).invoke('discoveryPreferences')).body.result.active,false);
});
