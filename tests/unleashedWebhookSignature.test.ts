import { verifyStripeWebhook } from '../base44/shared/stripeWebhook.ts';
const secret = 'whsec_unit_test_only';
const body = JSON.stringify({ id: 'evt_test', object: 'event', livemode: false, type: 'invoice.paid', data: { object: {} } });
async function sign(payload, timestamp) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(secret), { name: 'HMAC', hash: 'SHA-256' }, false, ['sign']);
  const digest = await crypto.subtle.sign('HMAC', key, new TextEncoder().encode(timestamp + '.' + payload));
  return 't=' + timestamp + ',v1=' + [...new Uint8Array(digest)].map(b => b.toString(16).padStart(2, '0')).join('');
}
Deno.test('official Stripe verification accepts the original signed body', async () => {
  const signature = await sign(body, Math.floor(Date.now()/1000));
  const event = await verifyStripeWebhook(body, signature, secret);
  if (event.id !== 'evt_test') throw Error('Wrong event');
});
Deno.test('official Stripe verification rejects forged, changed and stale payloads', async () => {
  const timestamp = Math.floor(Date.now()/1000);
  const signature = await sign(body, timestamp);
  for (const [payload, header] of [[body + ' ', signature], [body, 't=' + timestamp + ',v1=forged'], [body, await sign(body, timestamp-600)]]) {
    let rejected = false;
    try { await verifyStripeWebhook(payload, header, secret); } catch { rejected = true; }
    if (!rejected) throw Error('Invalid signature accepted');
  }
});
