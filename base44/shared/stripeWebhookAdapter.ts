import { createClientFromRequest } from 'npm:@base44/sdk@0.8.52';
import { handleRequest } from './unleashedWebhookHandler.ts';
import { verifyStripeWebhook } from './stripeWebhook.ts';
import { createStripeApi } from './stripeApi.ts';

export async function handleStripeWebhook(req, config) {
  const { key, signingSecret, livemode, priceId } = config;
  const mode = livemode ? 'live' : 'test';
  const expectedKey = livemode ? /^(sk|rk)_live_/ : /^(sk|rk)_test_/;
  if (typeof livemode !== 'boolean' || !key || !expectedKey.test(key) ||
      !signingSecret || !/^whsec_[a-zA-Z0-9]+$/.test(signingSecret) || !priceId) {
    return Response.json({ error: 'Stripe ' + mode + ' webhook setup is not complete.' }, {
      status: 503, headers: { 'Cache-Control': 'no-store' },
    });
  }
  // Signature and environment checks precede provider calls and service-role access.
  return handleRequest(req, {
    clientFactory: createClientFromRequest,
    verifyEvent: (body, signature) => verifyStripeWebhook(body, signature, signingSecret),
    api: createStripeApi(key),
    expectedLive: livemode,
    priceId,
  });
}
