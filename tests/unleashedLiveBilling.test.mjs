import test from 'node:test';
import assert from 'node:assert/strict';
import {readFile} from 'node:fs/promises';
import {resolve} from 'node:path';
import {build} from 'esbuild';
const source=(await readFile('base44/functions/unleashedBilling/entry.ts','utf8')).replace(/^import .*createClientFromRequest.*;\n/,'');
const built=await build({stdin:{contents:source,loader:'ts',resolveDir:resolve('base44/functions/unleashedBilling')},bundle:true,write:false,platform:'node',format:'esm'});
const {handleRequest}=await import('data:text/javascript;base64,'+Buffer.from(built.outputFiles[0].text).toString('base64'));
const app='69faa8a3ff7324c96aef6556';
const member={id:'member',email:'member@example.com',role:'user'};
const owner={id:'69faa8a3ff7324c96aef6557',email:'owner@example.com',role:'admin'};
const price={id:'price_1UlLhnL8jTbSrOuVw2lNR2K5',active:true,livemode:true,unit_amount:599,currency:'usd',recurring:{interval:'month',interval_count:1}};
const grant={id:'grant_paid',user_id:member.id,source:'stripe',livemode:true,plan:'unleashed',status:'active',expires_at:'2099-01-01T00:00:00Z',stripe_price_id:price.id,stripe_customer_id:'cus_member',stripe_subscription_id:'sub_member',stripe_session_id:'cs_live_paid',stripe_status:'active',billing_revision:0};
const customer={id:'cus_member',livemode:true,metadata:{app_id:app,user_id:member.id}};
const sub={id:'sub_member',livemode:true,status:'active',customer:'cus_member',metadata:{app_id:app,user_id:member.id,plan:'unleashed',entitlement_id:grant.id},
 items:{data:[{quantity:1,price:{id:price.id},current_period_end:4070908800}],has_more:false},
 latest_invoice:{livemode:true,status:'paid',currency:'usd',amount_paid:599,parent:{subscription_details:{subscription:'sub_member'}}}};
const session={id:'cs_live_paid',livemode:true,status:'complete',payment_status:'paid',mode:'subscription',client_reference_id:member.id,
 metadata:{app_id:app,user_id:member.id,plan:'unleashed',entitlement_id:grant.id},subscription:sub};
function fixture({user=member,grants=[],liveEnabled=true,webhookReady=true,key='sk_live_unitOnly',pricePatch={},customerPatch={},sessionPatch={},subPatch={},enforceIdempotency=false,recoveredSessions=[],privateUserIds=[],privateUntil='2099-01-01T00:00:00Z'}={}) {
 const rows=structuredClone(grants),calls=[],writes=[],reads=[],providerSessions=new Map();
 const matches=(row,q)=>Object.entries(q).every(([k,v])=>typeof v==='object'&&v!==null?'$exists'in v?(row[k]!==undefined)===v.$exists:false:row[k]===v);
 const entity={
  filter:async(q,sort,limit=100,skip=0)=>{reads.push(q);return rows.filter(row=>matches(row,q)).slice(skip,skip+limit).map(row=>({...row}))},
  create:async(data)=>{const row={...data,id:rows.length?'grant_new'+rows.length:'grant_new'};rows.push(row);writes.push(data);return {...row}},
  update:async(id,patch)=>{writes.push(patch);return Object.assign(rows.find(row=>row.id===id),patch)},
  updateMany:async(q,patch)=>{const found=rows.filter(row=>matches(row,q));for(const row of found)Object.assign(row,patch.$set);writes.push(patch);return {success:true,updated:found.length}},
 };
 const api=async(path,method='GET',values={},idempotency=null)=>{
  calls.push({path,method,values,idempotency});
  if(path.startsWith('/prices/'))return {...price,...pricePatch};
  if(path==='/customers')return {...customer,metadata:{app_id:app,user_id:user.id},...customerPatch};
  if(path.startsWith('/customers/'))return {...customer,...customerPatch};
  if(path.startsWith('/subscriptions/'))return {...structuredClone(sub),...subPatch};
  if(path==='/checkout/sessions') {
   if(method==='GET')return {data:recoveredSessions,has_more:false};
   if(enforceIdempotency&&providerSessions.has(idempotency)) {
    if(providerSessions.get(idempotency)!==JSON.stringify(values))throw Object.assign(new Error('conflict'),{providerType:'idempotency_error'});
   }
   providerSessions.set(idempotency,JSON.stringify(values));
   return {id:'cs_live_created',livemode:true,url:'https://checkout.stripe.com/c/pay/cs_live_created'};
  }
  if(path.startsWith('/checkout/sessions/'))return {...structuredClone(session),...sessionPatch};
  if(path==='/billing_portal/configurations')return method==='GET'?{data:[]}:{id:'bpc_config',livemode:true};
  if(path==='/billing_portal/sessions')return {customer:values.customer,livemode:true,url:'https://billing.stripe.com/p/session/live_test'};
  if(path==='/webhook_endpoints')return method==='GET'?{data:[]}:{url:values.url,livemode:true,secret:'whsec_unitOnly'};
  throw Error('Unexpected endpoint '+path);
 };
 return{calls,writes,reads,rows,async call(input){
  const r=await handleRequest(new Request('https://test.invalid',{method:'POST',body:JSON.stringify(input)}),{
   clientFactory:()=>({auth:{me:async()=>user},asServiceRole:{entities:{PremiumEntitlement:entity,User:{filter:async()=>[{id:member.id}]}}}}),
   key,api,liveEnabled,webhookReady,privateUserIds,privateUntil,
  });
  return {status:r.status,body:await r.json()};
 }};
}
test('public checkout remains blocked before any provider or entity operations unless both server gates are enabled',async()=>{
 for(const flags of [{liveEnabled:false},{webhookReady:false},{liveEnabled:false,webhookReady:false}]){
  const f=fixture(flags);const r=await f.call({action:'checkout',attempt:'attempt-123456789'});
  assert.equal(r.status,409);assert.equal(f.calls.length,0);assert.equal(f.reads.length,0);
 }
 const config=await readFile('base44/shared/unleashedLiveConfig.ts','utf8');
 assert.match(config,/LIVE_CHECKOUT_ENABLED = true/);assert.match(config,/LIVE_WEBHOOK_READY = true/);
});
test('signed-out callers and other members cannot configure live billing or provide customer/price/identity overrides',async()=>{
 const absent=fixture({user:null});assert.equal((await absent.call({action:'status'})).status,401);assert.equal(absent.reads.length,0);
 const regular=fixture();assert.equal((await regular.call({action:'prepareLive'})).status,403);assert.equal(regular.calls.length,0);
 for(const fields of [{customer:'cus_victim'},{price:'price_fake'},{amount:1},{user_id:'victim'}]){
  const f=fixture();assert.equal((await f.call({action:'checkout',attempt:'attempt-123456789',...fields})).status,400);assert.equal(f.calls.length,0);
 }
});
test('membership status is private, contains no provider identifiers and makes no Stripe requests',async()=>{
 const f=fixture({grants:[grant,{...grant,id:'foreign',user_id:'victim'}]});const r=await f.call({action:'status'});
 assert.equal(r.body.active,true);assert.equal(r.body.can_manage,true);assert.equal(f.calls.length,0);
 assert.equal(JSON.stringify(r.body).includes('cus_member'),false);assert.equal(JSON.stringify(r.body).includes('sub_member'),false);
 assert.equal(f.reads[0].user_id,member.id);
});
test('checkout uses fixed live price, bound user/customer/grant metadata and stable idempotency',async()=>{
 const f=fixture();const r=await f.call({action:'checkout',attempt:'attempt-123456789'});
 assert.equal(r.status,200);assert.match(r.body.url,/checkout.stripe.com/);
 const call=f.calls.find(c=>c.path==='/checkout/sessions'&&c.method==='POST');
 assert.equal(call.values['line_items[0][price]'],price.id);
 assert.equal(call.values['allowed_payment_method_types[0]'],'card');
 assert.equal(call.values.client_reference_id,member.id);
 assert.equal(call.values['subscription_data[metadata][user_id]'],member.id);
 assert.equal(call.values['subscription_data[metadata][entitlement_id]'],'grant_new');
 assert.equal(call.values.customer,'cus_member');
 assert.ok(call.values.success_url.startsWith('https://stinkrz.com/settings?unleashed_session='));
 assert.equal(f.rows[0].status,'inactive');assert.equal(f.rows[0].source,'stripe');assert.equal(f.rows[0].livemode,true);
 assert.equal(f.rows[0].stripe_session_id,'cs_live_created');
});
test('test keys and mismatched prices cannot create a live session',async()=>{
 const key=fixture({key:'sk_test_unitOnly'});assert.equal((await key.call({action:'checkout',attempt:'attempt-123456789'})).status,503);assert.equal(key.calls.length,0);
 for(const pricePatch of [{livemode:false},{unit_amount:499},{currency:'eur'},{active:false},{recurring:{interval:'year',interval_count:1}}]){
  const f=fixture({pricePatch});assert.equal((await f.call({action:'checkout',attempt:'attempt-123456789'})).status,503);
  assert.equal(f.calls.some(c=>c.method==='POST'),false);
 }
});
test('existing memberships are managed instead of duplicated; open owned checkout sessions are reused',async()=>{
 const active=fixture({grants:[grant]});
 assert.equal((await active.call({action:'checkout',attempt:'attempt-123456789'})).status,409);
 assert.equal(active.calls.some(c=>c.path==='/checkout/sessions'&&c.method==='POST'),false);
 const pending={...grant,status:'inactive',stripe_subscription_id:undefined};
 const open=fixture({grants:[pending],sessionPatch:{status:'open',url:'https://checkout.stripe.com/c/pay/cs_live_paid'}});
 assert.equal((await open.call({action:'checkout',attempt:'attempt-123456789'})).status,200);
 assert.equal(open.calls.some(c=>c.method==='POST'),false);
});
test('customer ownership mismatch fails without creating checkout or exposing provider errors',async()=>{
 const f=fixture({customerPatch:{metadata:{app_id:app,user_id:'victim'}}});
 const r=await f.call({action:'checkout',attempt:'attempt-123456789'});
 assert.equal(r.status,502);assert.equal(f.calls.some(c=>c.path==='/checkout/sessions'),false);
 assert.equal(JSON.stringify(r.body).includes('victim'),false);
});
test('portal is available while sales are closed and is independent of archived price validation',async()=>{
 const f=fixture({grants:[grant],liveEnabled:false,webhookReady:false,pricePatch:{active:false}});
 const r=await f.call({action:'portal'});
 assert.equal(r.status,200);assert.match(r.body.url,/billing.stripe.com/);
 assert.equal(f.calls.some(c=>c.path.startsWith('/prices/')),false);
 const configuration=f.calls.find(c=>c.path==='/billing_portal/configurations'&&c.method==='POST');
 assert.equal(configuration.values['features[subscription_cancel][mode]'],'at_period_end');
 const portal=f.calls.find(c=>c.path==='/billing_portal/sessions');
 assert.equal(portal.values.customer,'cus_member');
 const foreign=fixture({grants:[{...grant,user_id:'victim'}]});
 assert.equal((await foreign.call({action:'portal'})).status,404);
});
test('checkout return alone never grants access; verification checks identity and provider payment before synchronizing',async()=>{
 const unpaid=fixture({grants:[{...grant,status:'inactive'}],sessionPatch:{payment_status:'unpaid'}});
 const r=await unpaid.call({action:'verify',session_id:session.id});
 assert.equal(r.body.payment_verified,false);assert.equal(unpaid.writes.length,0);
 const foreign=fixture({grants:[grant],sessionPatch:{client_reference_id:'victim'}});
 assert.equal((await foreign.call({action:'verify',session_id:session.id})).status,403);
 const paid=fixture({grants:[{...grant,status:'inactive'}]});
 assert.equal((await paid.call({action:'verify',session_id:session.id})).body.payment_verified,true);
 assert.equal(paid.rows[0].status,'active');
});
test('owner preparation creates live portal and webhook only, returns a private signing secret and leaves checkout closed',async()=>{
 const f=fixture({user:owner,liveEnabled:false,webhookReady:false});
 const r=await f.call({action:'prepareLive'});
 assert.equal(r.status,200);assert.equal(r.body.portal_ready,true);assert.equal(r.body.checkout_available,false);
 assert.equal(r.body.signing_secret,'whsec_unitOnly');
 assert.equal(f.calls.some(c=>c.path==='/checkout/sessions'),false);
 const webhook=f.calls.find(c=>c.path==='/webhook_endpoints'&&c.method==='POST');
 assert.equal(webhook.values.url,'https://stinkrz.com/functions/unleashedLiveWebhook');
});

test('temporary live checkout is limited to the server-selected account and cannot be enabled from a browser payload',async()=>{
 const selected=fixture({liveEnabled:false,privateUserIds:['member']});
 const allowed=await selected.call({action:'status'});
 assert.equal(allowed.body.checkout_available,true);assert.equal(allowed.body.private_live_test,true);
 assert.equal((await selected.call({action:'checkout',attempt:'private-live-test-12345'})).status,200);
 for(const settings of [
  {privateUserIds:['someone-else']},
  {privateUserIds:['member'],privateUntil:'2000-01-01T00:00:00Z'},
  {privateUserIds:['member'],privateUntil:'invalid'},
  {privateUserIds:['member'],webhookReady:false},
 ]){
  const f=fixture({liveEnabled:false,...settings});
  assert.equal((await f.call({action:'checkout',attempt:'private-live-test-12345'})).status,409);
  assert.equal(f.calls.length,0);
 }
 const forged=fixture({liveEnabled:false});
 assert.equal((await forged.call({action:'checkout',attempt:'private-live-test-12345',privateUserIds:['member']})).status,400);
});
test('membership refresh reconciles only the signed-in account and works while purchases are closed',async()=>{
 const f=fixture({grants:[grant],liveEnabled:false,subPatch:{cancel_at_period_end:true}});
 const r=await f.call({action:'refresh'});
 assert.equal(r.status,200);assert.equal(r.body.cancel_at_period_end,true);assert.equal(r.body.active,true);
 assert.equal(f.calls.some(c=>c.path.startsWith('/prices/')),false);
 assert.equal(f.calls.filter(c=>c.path.startsWith('/subscriptions/')).every(c=>c.path==='/subscriptions/sub_member'),true);
});

test('public launch makes checkout available to regular members without enabling owner setup privileges',async()=>{
 const f=fixture({user:{id:'new-member',email:'new@example.com',role:'user'},liveEnabled:true});
 const r=await f.call({action:'status'});
 assert.equal(r.body.checkout_available,true);assert.equal(r.body.is_owner,false);assert.equal(r.body.private_live_test,false);
 assert.equal((await f.call({action:'prepareLive'})).status,403);
 const config=await readFile('base44/shared/unleashedLiveConfig.ts','utf8');
 assert.match(config,/LIVE_TEST_USER_IDS = \[\]/);
});

test('concurrent attempts in different tabs share one provider idempotency key',async()=>{
 const f=fixture({enforceIdempotency:true});
 const results=await Promise.all([
  f.call({action:'checkout',attempt:'first-attempt-123456'}),
  f.call({action:'checkout',attempt:'second-attempt-123456'}),
 ]);
 assert.deepEqual(results.map(r=>r.status).sort(),[200,409]);
 const requests=f.calls.filter(c=>c.path==='/checkout/sessions'&&c.method==='POST');
 assert.equal(requests.length,2);assert.equal(requests[0].idempotency,requests[1].idempotency);
 assert.ok(!requests[0].idempotency.includes(member.id));
 assert.match(results.find(r=>r.status===409).body.error,/already opening/);
});
test('incomplete subscriptions resume their owned open checkout without a second purchase',async()=>{
 const f=fixture({grants:[{...grant,status:'inactive'}],subPatch:{status:'incomplete'},sessionPatch:{status:'open',url:'https://checkout.stripe.com/c/pay/cs_live_paid'}});
 assert.equal((await f.call({action:'checkout',attempt:'another-attempt-12345'})).status,200);
 assert.equal(f.calls.some(c=>c.method==='POST'),false);
});
test('old expired subscriptions do not count as concurrent memberships',async()=>{
 const grants=Array.from({length:6},(_,i)=>({...grant,id:'expired'+i,stripe_subscription_id:'sub_old'+i,stripe_session_id:undefined,stripe_status:'incomplete_expired',status:'inactive'}));
 const f=fixture({grants});
 assert.equal((await f.call({action:'checkout',attempt:'another-attempt-12345'})).status,200);
 assert.equal(f.calls.some(c=>c.path.startsWith('/subscriptions/')),false);
});
test('completed checkout is reconciled before allowing another purchase',async()=>{
 const f=fixture({grants:[{...grant,status:'inactive',stripe_subscription_id:undefined}]});
 const r=await f.call({action:'checkout',attempt:'another-attempt-12345'});
 assert.equal(r.status,409);assert.equal(f.rows[0].status,'active');
 assert.equal(f.calls.some(c=>c.path==='/checkout/sessions'&&c.method==='POST'),false);
});
test('lost checkout creation response is recovered from owned provider metadata',async()=>{
 const pending={...grant,status:'inactive',stripe_subscription_id:undefined,stripe_session_id:undefined};
 const recovered={...session,customer:'cus_member',status:'open',subscription:null,url:'https://checkout.stripe.com/c/pay/cs_live_paid'};
 const f=fixture({grants:[pending],recoveredSessions:[recovered],sessionPatch:recovered});
 const r=await f.call({action:'checkout',attempt:'another-attempt-12345'});
 assert.equal(r.status,200);assert.equal(f.rows[0].stripe_session_id,session.id);
 assert.equal(f.calls.some(c=>c.method==='POST'),false);
});
test('recovery ignores sessions belonging to another account',async()=>{
 const pending={...grant,status:'inactive',stripe_subscription_id:undefined,stripe_session_id:undefined};
 const f=fixture({grants:[pending],recoveredSessions:[{...session,customer:'cus_member',client_reference_id:'victim'}]});
 assert.equal((await f.call({action:'checkout',attempt:'another-attempt-12345'})).status,200);
 assert.equal(f.calls.filter(c=>c.path==='/checkout/sessions'&&c.method==='POST').length,1);
});
