import handler from '../base44/functions/unleashedStripeWebhook/entry.ts';
const keyName = 'STRIPE_TEST_SECRET_KEY';
const secretName = 'STRIPE_TEST_WEBHOOK_SECRET';
Deno.test('runtime adapter rejects absent or live credentials and refuses unsigned or forged requests', async () => {
  const oldKey = Deno.env.get(keyName), oldSecret = Deno.env.get(secretName);
  const request = (signature = '') => new Request('https://test.invalid', {
    method:'POST', headers:signature ? {'stripe-signature':signature} : {}, body:'{}',
  });
  try {
    Deno.env.delete(secretName);
    Deno.env.set(keyName, 'sk_test_unitOnly');
    if ((await handler(request())).status !== 503) throw Error('Missing secret accepted');
    Deno.env.set(secretName, 'whsec_unitOnly');
    Deno.env.set(keyName, 'sk_live_unitOnly');
    if ((await handler(request())).status !== 503) throw Error('Live key accepted');
    Deno.env.set(keyName, 'sk_test_unitOnly');
    if ((await handler(request())).status !== 400) throw Error('Unsigned event accepted');
    if ((await handler(request('t=1,v1=forged'))).status !== 400) throw Error('Forged signature accepted');
  } finally {
    if (oldKey === undefined) Deno.env.delete(keyName); else Deno.env.set(keyName, oldKey);
    if (oldSecret === undefined) Deno.env.delete(secretName); else Deno.env.set(secretName, oldSecret);
  }
});
