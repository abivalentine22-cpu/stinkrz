import { handleStripeWebhook } from '../../shared/stripeWebhookAdapter.ts';
import { LIVE_PRICE_ID } from '../../shared/unleashedLiveConfig.ts';

export default async function(req) {
  return handleStripeWebhook(req, {
    key: Deno.env.get('STRIPE_SECRET_KEY'),
    signingSecret: Deno.env.get('STRIPE_LIVE_WEBHOOK_SECRET'),
    livemode: true,
    priceId: LIVE_PRICE_ID,
  });
}
