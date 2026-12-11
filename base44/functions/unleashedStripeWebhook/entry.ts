import { createClientFromRequest } from 'npm:@base44/sdk@0.8.52';
import { handleRequest } from '../../shared/unleashedWebhookHandler.ts';
import { verifyStripeWebhook } from '../../shared/stripeWebhook.ts';
import { createStripeApi } from '../../shared/stripeApi.ts';
import { TEST_PRICE_ID } from '../../shared/unleashedBilling.ts';

export default async function(req) {
  const key = Deno.env.get('STRIPE_TEST_SECRET_KEY');
  const signingSecret = Deno.env.get('STRIPE_TEST_WEBHOOK_SECRET');
  if (!key || !/^(sk|rk)_test_/.test(key) || !signingSecret || !/^whsec_[a-zA-Z0-9]+$/.test(signingSecret)) {
    return Response.json({ error: 'Stripe test webhook setup is not complete.' }, {
      status: 503, headers: { 'Cache-Control': 'no-store' },
    });
  }
  // No provider requests or privileged entity access occur before verification.
  return handleRequest(req, {
    clientFactory: createClientFromRequest,
    verifyEvent: (body, signature) => verifyStripeWebhook(body, signature, signingSecret),
    api: createStripeApi(key),
    expectedLive: false,
    priceId: TEST_PRICE_ID,
  });
}
