import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {transform} from 'esbuild';
let source=await readFile('base44/functions/secureEntities/entry.ts','utf8');
source=source.replace(/^import .*createClientFromRequest.*;\n/,'').replace('Deno.serve((req) => handleRequest(req));','');
const {code}=await transform(source,{loader:'ts',format:'esm'});
const {handleRequest}=await import('data:text/javascript;base64,'+Buffer.from(code).toString('base64'));
const ownerId='69faa8a3ff7324c96aef6557';
const old={id:'old',user_email:'other',location_lat:45.12345,location_lng:-122.12345,last_active:'2020-01-01T00:00:00Z'};
async function load(user,payload={}){
 const client={auth:{me:async()=>user},asServiceRole:{entities:{DiscoveryPreference:{filter:async()=>[]},PremiumEntitlement:{filter:async()=>[]},BlockedUser:{filter:async()=>[]},ScentProfile:{filter:async()=>[old,{...old,id:'hidden',invisible_mode:true},{...old,id:'active',last_active:new Date().toISOString()}]}}}};
 const response=await handleRequest(new Request('https://test.invalid',{method:'POST',body:JSON.stringify({entity:'ScentProfile',action:'mapList',...payload})}),()=>client);
 return {status:response.status,body:await response.json()};
}
test('map access requires login before reading private storage',async()=>{assert.equal((await load(null)).status,401);});
test('owner map capability requires the server-authenticated owner and admin role',async()=>{
 for(const user of [{id:'member',role:'user',email:'member'},{id:'another-admin',role:'admin',email:'admin'},{id:ownerId,role:'user',email:'owner'}]){
  const r=await load(user,{ownerMapView:true,id:ownerId,data:{role:'admin'}});
  assert.equal(r.status,200);assert.equal(r.body.result.ownerMapView,false);
  assert.deepEqual(r.body.result.profiles.map(p=>p.id),['active']);
 }
 const r=await load({id:ownerId,role:'admin',email:'owner'});
 assert.equal(r.body.result.ownerMapView,true);
 assert.deepEqual(r.body.result.profiles.map(p=>p.id),['old','active']);
 assert.equal(r.body.result.profiles[0].location_lat,45.12);
});
test('owner account identifier is absent from shipped frontend source',async()=>{
 for(const path of ['src/lib/mapVisibility.js','src/pages/ScentBlock.jsx'])assert.ok(!(await readFile(path,'utf8')).includes(ownerId));
});
