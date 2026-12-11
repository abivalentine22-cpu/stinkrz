import { processBillingEvent } from '../../shared/unleashedBilling.ts';

// The runtime adapter remains disabled until its Stripe signing secret is set.
// No unverified request may reach service-role entities.
export async function handleRequest(req, options) {
  const headers = { 'Cache-Control': 'no-store' };
  const reply = (body, status = 200) => Response.json(body, { status, headers });
  if (req.method !== 'POST') return reply({ error: 'Use POST.' }, 405);
  if (!options?.verifyEvent || !options?.clientFactory || !options?.api)
    return reply({ error: 'Stripe webhook setup is not complete.' }, 503);
  const signature = req.headers.get('stripe-signature');
  if (!signature) return reply({ error: 'Missing Stripe signature.' }, 400);
  const body = await req.text();
  if (body.length > 1000000) return reply({ error: 'Event too large.' }, 413);
  let event;
  try { event = await options.verifyEvent(body, signature); }
  catch { return reply({ error: 'Invalid Stripe signature.' }, 400); }
  if (event?.livemode !== options.expectedLive)
    return reply({ error: 'Wrong Stripe environment.' }, 400);
  try {
    const client = options.clientFactory(req);
    await processBillingEvent(event, client.asServiceRole.entities, options.api, options.expectedLive, options.priceId);
    return reply({ received: true });
  } catch {
    // A non-2xx response makes Stripe retry. Never acknowledge a failed write.
    return reply({ error: 'Billing synchronization is temporarily unavailable.' }, 503);
  }
}

export default async function(req) {
  return handleRequest(req, null);
}
