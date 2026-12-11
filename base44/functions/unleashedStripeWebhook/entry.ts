import { handleStripeWebhook } from '../../shared/stripeWebhookAdapter.ts';
import { TEST_PRICE_ID } from '../../shared/unleashedBilling.ts';

export default async function(req) {
  return handleStripeWebhook(req, {
    key: Deno.env.get('STRIPE_TEST_SECRET_KEY'),
    signingSecret: Deno.env.get('STRIPE_TEST_WEBHOOK_SECRET'),
    livemode: false,
    priceId: TEST_PRICE_ID,
  });
}
