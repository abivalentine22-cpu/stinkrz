import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { transform, build } from 'esbuild';
import { resolve } from 'node:path';
const { code } = await transform(await readFile('base44/shared/unleashedBilling.ts','utf8'), { loader: 'ts', format: 'esm' });
const { syncSubscription, paidSubscriptionState, processBillingEvent, subscriptionIdFromEvent, TEST_PRICE_ID, BILLING_APP_ID } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const built = await build({ entryPoints: [resolve('base44/shared/unleashedWebhookHandler.ts')], bundle: true, write: false, format: 'esm', platform: 'node' });
const { handleRequest } = await import('data:text/javascript;base64,' + Buffer.from(built.outputFiles[0].text).toString('base64'));
const now = Date.parse('2026-12-11T12:00:00Z');
const end = Math.floor(now / 1000) + 30 * 86400;
const baseGrant = { id: 'grant1', user_id: 'member1', plan: 'unleashed', source: 'stripe_test', livemode: false, stripe_price_id: TEST_PRICE_ID, billing_revision: 0, status: 'inactive', expires_at: '1970-01-01T00:00:00Z' };
const baseSub = {
  id: 'sub_example', livemode: false, customer: 'cus_example', status: 'active', cancel_at_period_end: false,
  metadata: { user_id: 'member1', entitlement_id: 'grant1', app_id: BILLING_APP_ID, plan: 'unleashed' },
  items: { data: [{ quantity: 1, current_period_end: end, price: { id: TEST_PRICE_ID } }], has_more: false },
  latest_invoice: { id: 'in_paid', livemode: false, status: 'paid', currency: 'usd', amount_paid: 599, parent: { subscription_details: { subscription: 'sub_example' } } },
};
function fixture({ grant = structuredClone(baseGrant), sub = structuredClone(baseSub), userExists = true, loseFirstWrite = false, failWrite = false } = {}) {
  let writes = 0, reads = 0;
  const entities = {
    User: { filter: async () => userExists ? [{ id: 'member1' }] : [] },
    PremiumEntitlement: {
      filter: async query => grant && query.id === grant.id ? [structuredClone(grant)] : [],
      updateMany: async (query, patch) => {
        writes++;
        if (failWrite) return { success: false, updated: 0 };
        if (loseFirstWrite && writes === 1) {
          grant.billing_revision++;
          sub.status = 'canceled';
          return { success: true, updated: 0 };
        }
        if (query.billing_revision !== grant.billing_revision) return { success: true, updated: 0 };
        Object.assign(grant, patch.$set);
        return { success: true, updated: 1 };
      },
    },
  };
  const api = async path => {
    assert.equal(path, '/subscriptions/sub_example');
    reads++;
    return structuredClone(sub);
  };
  return { entities, api, get grant() { return grant; }, sub, get writes() { return writes; }, get reads() { return reads; } };
}
test('verified paid subscription activates a test record and renewal extends its paid-through date', async () => {
  const f = fixture();
  const result = await syncSubscription(f.entities,f.api,'sub_example',false,TEST_PRICE_ID,'evt_one',now);
  assert.equal(result.access_active,true); assert.equal(f.grant.source,'stripe_test');
  assert.equal(f.grant.livemode,false); assert.equal(f.grant.stripe_subscription_id,'sub_example');
  f.sub.items.data[0].current_period_end += 30 * 86400;
  await syncSubscription(f.entities,f.api,'sub_example',false,TEST_PRICE_ID,'evt_renewal',now);
  assert.equal(Date.parse(f.grant.expires_at),(end + 30 * 86400) * 1000);
});
test('end-of-period cancellation keeps paid access; ended, failed, trial and expired subscriptions do not', () => {
  assert.equal(paidSubscriptionState({...baseSub,cancel_at_period_end:true},now).status,'active');
  for (const status of ['canceled','past_due','unpaid','incomplete','trialing','paused']) {
    assert.equal(paidSubscriptionState({...baseSub,status},now).status,'inactive');
  }
  assert.equal(paidSubscriptionState(baseSub,(end+1)*1000).status,'inactive');
  for (const invoice of [{...baseSub.latest_invoice,status:'open'},{...baseSub.latest_invoice,amount_paid:0},{...baseSub.latest_invoice,livemode:true},{...baseSub.latest_invoice,parent:{subscription_details:{subscription:'sub_foreign'}}}]) {
    assert.equal(paidSubscriptionState({...baseSub,latest_invoice:invoice},now).status,'inactive');
  }
});
test('metadata, price, quantity, customer and environment cannot redirect or forge access', async () => {
  const mutations = [
    s => s.metadata.user_id = 'victim',
    s => s.metadata.app_id = 'other-app',
    s => s.items.data[0].price.id = 'other-price',
    s => s.items.data[0].quantity = 2,
    s => s.livemode = true,
    s => s.items.has_more = true,
  ];
  for (const mutate of mutations) {
    const f=fixture();mutate(f.sub);
    await assert.rejects(syncSubscription(f.entities,f.api,'sub_example',false,TEST_PRICE_ID,'evt',now));
    assert.equal(f.writes,0);
  }
  const f=fixture({grant:{...baseGrant,stripe_customer_id:'cus_victim'}});
  await assert.rejects(syncSubscription(f.entities,f.api,'sub_example',false,TEST_PRICE_ID,'evt',now));
  assert.equal(f.writes,0);
});
test('stale or replayed events use the current Stripe state instead of the event snapshot', async () => {
  const f=fixture();f.sub.status='canceled';
  const event={id:'evt_old_paid',type:'checkout.session.completed',livemode:false,data:{object:{subscription:'sub_example',payment_status:'paid'}}};
  await processBillingEvent(event,f.entities,f.api,false,TEST_PRICE_ID);
  assert.equal(f.grant.status,'inactive');
  await processBillingEvent(event,f.entities,f.api,false,TEST_PRICE_ID);
  assert.equal(f.grant.status,'inactive');
});
test('concurrent writes reread Stripe and cannot restore canceled access using an older snapshot', async () => {
  const f=fixture({loseFirstWrite:true});
  const result=await syncSubscription(f.entities,f.api,'sub_example',false,TEST_PRICE_ID,'evt',now);
  assert.equal(result.access_active,false); assert.equal(f.writes,2); assert.equal(f.reads,4);
});
test('deleted accounts and missing bindings are ignored without creating replacement identities or grants', async () => {
  for(const f of [fixture({grant:null}),fixture({userExists:false})]) {
    assert.equal((await syncSubscription(f.entities,f.api,'sub_example',false,TEST_PRICE_ID,'evt',now)).ignored,true);
    assert.equal(f.writes,0);
  }
});
test('legacy and current invoice event shapes resolve only their subscription id', () => {
  assert.equal(subscriptionIdFromEvent({type:'invoice.paid',data:{object:{subscription:'sub_legacy'}}}),'sub_legacy');
  assert.equal(subscriptionIdFromEvent({type:'invoice.paid',data:{object:{parent:{subscription_details:{subscription:'sub_new'}}}}}),'sub_new');
});
test('webhook rejects missing, invalid and wrong-environment signatures before privileged entity access', async () => {
  let accessed=false;
  const options={verifyEvent:async()=>{throw Error('bad signature')},clientFactory:()=>{accessed=true;throw Error('must not access')},api:async()=>({}),expectedLive:false,priceId:TEST_PRICE_ID};
  const req=signature=>new Request('https://test.invalid',{method:'POST',headers:signature?{'stripe-signature':signature}:{},body:'{}'});
  assert.equal((await handleRequest(req(),options)).status,400);
  assert.equal((await handleRequest(req('forged'),options)).status,400);
  options.verifyEvent=async()=>({livemode:true});
  assert.equal((await handleRequest(req('signed'),options)).status,400);
  assert.equal(accessed,false);
});
test('webhook is disabled until configured and failed writes remain retryable', async () => {
  const req=()=>new Request('https://test.invalid',{method:'POST',headers:{'stripe-signature':'signed'},body:'{}'});
  assert.equal((await handleRequest(req(),null)).status,503);
  const f=fixture({failWrite:true});
  const options={verifyEvent:async()=>({type:'invoice.paid',id:'evt',livemode:false,data:{object:{subscription:'sub_example'}}}),clientFactory:()=>({asServiceRole:{entities:f.entities}}),api:f.api,expectedLive:false,priceId:TEST_PRICE_ID};
  assert.equal((await handleRequest(req(),options)).status,503);
  assert.equal(f.grant.status,'inactive');
});
test('valid signed payment synchronization is acknowledged only after the access write succeeds', async () => {
  const f=fixture();
  const r=await handleRequest(new Request('https://test.invalid',{method:'POST',headers:{'stripe-signature':'signed'},body:'{}'}),{
    verifyEvent:async()=>({type:'invoice.paid',id:'evt',livemode:false,data:{object:{subscription:'sub_example'}}}),
    clientFactory:()=>({asServiceRole:{entities:f.entities}}),api:f.api,expectedLive:false,priceId:TEST_PRICE_ID,
  });
  assert.equal(r.status,200);assert.equal(f.writes,1);
});
test('webhook receipts survive manual verification and identify the state written by Stripe notifications', async () => {
  const f=fixture();
  await syncSubscription(f.entities,f.api,'sub_example',false,TEST_PRICE_ID,'evt_paid',now);
  assert.equal(f.grant.last_webhook_status,'active');
  assert.equal(f.grant.last_stripe_event_id,'evt_paid');
  f.sub.status='canceled';
  await syncSubscription(f.entities,f.api,'sub_example',false,TEST_PRICE_ID,'',now);
  assert.equal(f.grant.status,'inactive');
  assert.equal(f.grant.last_webhook_status,'active');
  assert.equal(f.grant.last_stripe_event_id,'evt_paid');
  await syncSubscription(f.entities,f.api,'sub_example',false,TEST_PRICE_ID,'evt_canceled',now);
  assert.equal(f.grant.last_webhook_status,'inactive');
  assert.equal(f.grant.last_stripe_event_id,'evt_canceled');
});
test('scheduled cancellation timestamps cap access and are displayed as ending rather than renewing',()=>{
 const cancelAt=baseSub.items.data[0].current_period_end-3600;
 const state=paidSubscriptionState({...baseSub,cancel_at_period_end:false,cancel_at:cancelAt},now);
 assert.equal(state.cancel_at_period_end,true);
 assert.equal(Date.parse(state.expires_at),cancelAt*1000);
 assert.equal(paidSubscriptionState({...baseSub,cancel_at:cancelAt},(cancelAt+1)*1000).status,'inactive');
});
