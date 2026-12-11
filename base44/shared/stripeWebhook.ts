import Stripe from 'npm:stripe@23.3.0';

// Signature verification is local; this client never makes an API request.
export async function verifyStripeWebhook(body, signature, signingSecret) {
  const stripe = new Stripe('webhook-verification-only');
  return stripe.webhooks.constructEventAsync(
    body, signature, signingSecret, 300, Stripe.createSubtleCryptoProvider(),
  );
}
