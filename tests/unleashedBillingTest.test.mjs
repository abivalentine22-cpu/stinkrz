import test from 'node:test';
import assert from 'node:assert/strict';
import { readFile } from 'node:fs/promises';
import { build } from 'esbuild';
import { resolve } from 'node:path';
const source = (await readFile('base44/functions/unleashedBillingTest/entry.ts', 'utf8')).replace(/^import .*createClientFromRequest.*;\n/, '');
const built = await build({ stdin: { contents: source, loader: 'ts', resolveDir: resolve('base44/functions/unleashedBillingTest') }, bundle: true, write: false, format: 'esm', platform: 'node' });
const code = built.outputFiles[0].text;
const { handleRequest } = await import('data:text/javascript;base64,' + Buffer.from(code).toString('base64'));
const owner = { id: '69faa8a3ff7324c96aef6557', role: 'admin', email: 'owner@example.com' };
const price = { id: 'price_1UlK5yRUuJygTlgaC6JHLCJR', livemode: false, active: true, unit_amount: 599, currency: 'usd', recurring: { interval: 'month', interval_count: 1 } };
const meta = { user_id: owner.id, app_id: '69faa8a3ff7324c96aef6556', plan: 'unleashed' };
const subscription = { id: 'sub_test123', livemode: false, status: 'active', metadata: meta, items: { data: [{ quantity: 1, price: { id: price.id } }] } };
const session = { id: 'cs_test_example', livemode: false, mode: 'subscription', client_reference_id: owner.id, metadata: meta, status: 'complete', payment_status: 'paid', subscription };
function fixture({ user = owner, key = 'sk_test_example', pricePatch = {}, sessionPatch = {}, subPatch = {}, failure = false, existingWebhook = false } = {}) {
  const calls = [];
  const grants = [];
  const entity = {
    filter: async query => grants.filter(row => Object.entries(query).every(([k,v]) => row[k] === v)),
    create: async data => { grants.push({ ...data, id: 'grant-test' }); return grants.at(-1); },
    update: async (id, patch) => Object.assign(grants.find(row => row.id === id), patch),
  };
  return { calls, async call(input) {
    const api = async (path, method = 'GET', values = {}, idempotency = null) => {
      calls.push({ path, method, values, idempotency });
      if (failure) throw Error('sensitive Stripe error with credentials');
      if (path === '/webhook_endpoints') {
        if (method === 'GET') return { data: existingWebhook ? [{url:'https://stinkrz.com/functions/unleashedStripeWebhook',livemode:false,status:'enabled'}] : [] };
        return { url: values.url, livemode: false, secret: 'whsec_unitTestOnly' };
      }
      if (path.startsWith('/prices/')) return { ...price, ...pricePatch };
      if (path === '/checkout/sessions') return { id: session.id, livemode: false, url: 'https://checkout.stripe.com/c/pay/cs_test_example' };
      if (path.startsWith('/checkout/sessions/')) return { ...session, subscription: { ...subscription, ...subPatch }, ...sessionPatch };
      if (path.startsWith('/subscriptions/')) return { ...subscription, status: 'canceled' };
      throw Error('Unexpected call');
    };
    const r = await handleRequest(new Request('https://test.invalid', { method: 'POST', body: JSON.stringify(input) }), { clientFactory: () => ({ auth: { me: async () => user }, asServiceRole: { entities: { PremiumEntitlement: entity } } }), key, api });
    return { status: r.status, body: await r.json() };
  } };
}
test('only authenticated owner admins may use test checkout; live keys always fail closed', async () => {
  for (const user of [null, { ...owner, id: 'another-admin' }, { ...owner, role: 'user' }]) {
    const f = fixture({ user }); const r = await f.call({ action: 'status' });
    assert.equal(r.status, user ? 403 : 401); assert.equal(f.calls.length, 0);
  }
  for (const key of ['', 'sk_live_example', 'rk_live_example']) {
    const f = fixture({ key }); assert.equal((await f.call({ action: 'checkout' })).status, 503); assert.equal(f.calls.length, 0);
  }
});
test('checkout always uses fixed verified $5.99 monthly test price and authenticated identity', async () => {
  const f = fixture(); const r = await f.call({ action: 'checkout', attempt: '12345678-1234-1234-1234-123456789012', price: 'forged', amount: 1, user_id: 'other', success_url: 'https://evil.invalid' });
  assert.equal(r.status, 200); assert.equal(r.body.test_mode, true);
  const c = f.calls[1]; assert.equal(c.values['line_items[0][price]'], price.id); assert.equal(c.values.client_reference_id, owner.id);
  assert.equal(c.values.customer_email, owner.email); assert.equal(c.values['subscription_data[metadata][user_id]'], owner.id);
  assert.ok(c.values.success_url.startsWith('https://stinkrz.com/settings?')); assert.ok(c.idempotency.includes(owner.id));
  assert.equal(JSON.stringify(r.body).includes('sk_test'), false);
});
test('invalid price, currency, cadence or live catalog cannot start checkout', async () => {
  for (const pricePatch of [{ livemode: true }, { active: false }, { unit_amount: 499 }, { currency: 'eur' }, { recurring: { interval: 'year', interval_count: 1 } }]) {
    const f = fixture({ pricePatch }); assert.equal((await f.call({ action: 'checkout', attempt: '1234567890123456' })).status, 503); assert.equal(f.calls.length, 1);
  }
});
test('verification requires Stripe payment plus active subscription; a redirect alone is insufficient', async () => {
  assert.equal((await fixture().call({ action: 'verify', session_id: session.id })).body.verified, true);
  for (const patch of [{ status: 'open' }, { payment_status: 'unpaid' }]) {
    const r = await fixture({ sessionPatch: patch }).call({ action: 'verify', session_id: session.id });
    assert.equal(r.body.verified, false);
  }
  for (const status of ['past_due', 'unpaid', 'incomplete', 'canceled', 'trialing']) {
    const r = await fixture({ subPatch: { status } }).call({ action: 'verify', session_id: session.id });
    assert.equal(r.body.verified, false);
  }
});
test('foreign sessions, live sessions, foreign subscriptions and different plans are rejected', async () => {
  for (const sessionPatch of [{ livemode: true }, { client_reference_id: 'victim' }, { metadata: { ...meta, user_id: 'victim' } }, { metadata: { ...meta, app_id: 'other-app' } }]) {
    assert.equal((await fixture({ sessionPatch }).call({ action: 'verify', session_id: session.id })).status, 403);
  }
  for (const subPatch of [{ livemode: true }, { metadata: { ...meta, user_id: 'victim' } }, { items: { data: [{ quantity: 1, price: { id: 'other-price' } }] } }]) {
    assert.equal((await fixture({ subPatch }).call({ action: 'cancel', session_id: session.id })).status, 403);
  }
  const f = fixture(); assert.equal((await f.call({ action: 'verify', session_id: 'cs_live_forged' })).status, 400);
  assert.equal(f.calls.some(c => c.path.startsWith('/checkout')), false);
});
test('cancellation only cancels verified caller-owned test subscription and confirms Stripe response', async () => {
  const f = fixture(); const r = await f.call({ action: 'cancel', session_id: session.id, subscription_id: 'sub_victim' });
  assert.equal(r.body.status, 'canceled'); assert.equal(r.body.verified, false);
  assert.equal(f.calls.at(-1).path, '/subscriptions/' + subscription.id); assert.equal(f.calls.at(-1).method, 'DELETE');
  const unpaid = fixture({ sessionPatch: { payment_status: 'unpaid' } });
  assert.equal((await unpaid.call({ action: 'cancel', session_id: session.id })).status, 409);
  assert.equal(unpaid.calls.some(c => c.method === 'DELETE'), false);
});
test('invalid input and provider failures return errors without revealing credentials', async () => {
  const f = fixture(); assert.equal((await f.call({ action: 'other' })).status, 400); assert.equal(f.calls.length, 0);
  assert.equal((await f.call({ action: 'checkout', attempt: '' })).status, 400);
  const r = await fixture({ failure: true }).call({ action: 'status' });
  assert.equal(r.status, 502); assert.equal(JSON.stringify(r.body).includes('sensitive'), false);
});
test('Stripe errors without a code preserve the reason and redact credential and contact values', async () => {
  const originalFetch = globalThis.fetch;
  globalThis.fetch = async () => Response.json({ error: { type: 'invalid_request_error', message: 'Set a business name at https://dashboard.stripe.com/settings for owner@example.com with sk_test_example.' } }, { status: 400 });
  try {
    const r = await handleRequest(new Request('https://test.invalid', { method: 'POST', body: JSON.stringify({ action: 'status' }) }), {
      clientFactory: () => ({ auth: { me: async () => owner } }), key: 'sk_test_example', api: null,
    });
    const body = await r.json();
    assert.equal(r.status, 502);
    assert.match(body.error, /HTTP 400/);
    assert.match(body.error, /business name/);
    assert.equal(body.error.includes('owner@example.com'), false);
    assert.equal(body.error.includes('sk_test_example'), false);
    assert.equal(body.error.includes('https://dashboard'), false);
  } finally { globalThis.fetch = originalFetch; }
});
test('real HTTP transport sends form-encoded checkout data with idempotency and no live keys', async () => {
  const originalFetch = globalThis.fetch;
  const calls = [];
  const grants = [];
  const entity = {
    filter: async () => grants,
    create: async data => { grants.push({ ...data, id: 'transport-grant' }); return grants[0]; },
    update: async (id, data) => Object.assign(grants[0], data),
  };
  globalThis.fetch = async (url, options) => {
    calls.push({ url: String(url), options });
    return Response.json(calls.length === 1 ? price : { id: session.id, livemode: false, url: 'https://checkout.stripe.com/c/pay/test' });
  };
  try {
    const r = await handleRequest(new Request('https://test.invalid', { method: 'POST', body: JSON.stringify({ action: 'checkout', attempt: 'transport-test-123456' }) }), {
      clientFactory: () => ({ auth: { me: async () => owner }, asServiceRole: { entities: { PremiumEntitlement: entity } } }), key: 'sk_test_example', api: null,
    });
    assert.equal(r.status, 200);
    const call = calls[1];
    assert.equal(call.options.method, 'POST');
    assert.equal(call.options.headers['Content-Type'], 'application/x-www-form-urlencoded');
    const form = new URLSearchParams(call.options.body);
    assert.equal(form.get('line_items[0][price]'), price.id);
    assert.equal(form.get('mode'), 'subscription');
    assert.equal(form.get('allowed_payment_method_types[0]'), 'card');
    assert.equal(form.has('payment_method_types[0]'), false);
    assert.match(call.options.headers['Idempotency-Key'], /transport-test/);
  } finally { globalThis.fetch = originalFetch; }
});

test('webhook setup is test-only, registers expected events and returns the secret only to the authenticated owner', async () => {
  const f=fixture(); const r=await f.call({action:'setupWebhook',url:'https://evil.invalid'});
  assert.equal(r.status,200);assert.equal(r.body.test_mode,true);
  assert.equal(r.body.signing_secret,'whsec_unitTestOnly');
  const write=f.calls.find(c=>c.path==='/webhook_endpoints'&&c.method==='POST');
  assert.equal(write.values.url,'https://stinkrz.com/functions/unleashedStripeWebhook');
  assert.ok(Object.values(write.values).includes('invoice.paid'));
  assert.ok(Object.values(write.values).includes('customer.subscription.deleted'));
  assert.match(write.idempotency,/unleashed-test-webhook/);
  const member=fixture({user:{id:'regular',email:'member@example.com',role:'user'}});
  assert.equal((await member.call({action:'setupWebhook'})).status,403);
  assert.equal(member.calls.length,0);
});
test('existing webhook is reused without creating duplicates or pretending its signing secret is retrievable', async () => {
  const f=fixture({existingWebhook:true});
  const r=await f.call({action:'setupWebhook'});
  assert.equal(r.body.endpoint_exists,true);assert.equal(r.body.signing_secret,undefined);
  assert.equal(f.calls.some(c=>c.method==='POST'),false);
});
