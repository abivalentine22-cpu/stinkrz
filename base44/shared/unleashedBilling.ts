export const BILLING_APP_ID = '69faa8a3ff7324c96aef6556';
export const TEST_PRICE_ID = 'price_1UlK5yRUuJygTlgaC6JHLCJR';
export async function billingIdempotencyKey(kind, userId, cycle = 'initial') {
  const digest = await crypto.subtle.digest('SHA-256', new TextEncoder().encode(JSON.stringify([BILLING_APP_ID, kind, userId, cycle])));
  const hash = [...new Uint8Array(digest)].map(byte => byte.toString(16).padStart(2, '0')).join('');
  return 'unleashed-' + kind + '-v2-' + hash;
}

export const BILLING_EVENTS = [
  'checkout.session.completed', 'checkout.session.async_payment_succeeded',
  'customer.subscription.created', 'customer.subscription.updated', 'customer.subscription.deleted',
  'invoice.paid', 'invoice.payment_failed',
];
const epoch = '1970-01-01T00:00:00.000Z';
const objectId = value => typeof value === 'string' ? value : value?.id;
export function subscriptionIdFromEvent(event) {
  const object = event?.data?.object;
  if (event?.type?.startsWith('customer.subscription.')) return object?.id;
  return objectId(object?.subscription) || objectId(object?.parent?.subscription_details?.subscription);
}

export async function prepareBillingGrant(entities, me, attempt, livemode, priceId) {
  const query = { user_id: me.id, source: livemode ? 'stripe' : 'stripe_test', checkout_attempt: attempt };
  let rows = await entities.PremiumEntitlement.filter(query, 'created_date', 1);
  if (!rows.length) {
    await entities.PremiumEntitlement.create({
      ...query, plan: 'unleashed', status: 'inactive', expires_at: epoch,
      livemode, stripe_price_id: priceId, billing_revision: 0,
    });
    // A retry uses the same binding and therefore the same Stripe request.
    rows = await entities.PremiumEntitlement.filter(query, 'created_date', 1);
  }
  if (!rows[0]?.id || rows[0].user_id !== me.id) throw new Error('Billing binding unavailable');
  return rows[0];
}

export const prepareTestGrant = (entities, me, attempt) => prepareBillingGrant(entities, me, attempt, false, TEST_PRICE_ID);

function validateSubscription(sub, grant, expectedLive, priceId) {
  const meta = sub?.metadata;
  const items = sub?.items?.data;
  return sub && /^sub_[a-zA-Z0-9]+$/.test(sub.id) &&
    sub.livemode === expectedLive && meta?.app_id === BILLING_APP_ID &&
    meta?.plan === 'unleashed' && meta?.user_id === grant.user_id && meta?.entitlement_id === grant.id &&
    grant.plan === 'unleashed' && grant.source === (expectedLive ? 'stripe' : 'stripe_test') &&
    grant.livemode === expectedLive && grant.stripe_price_id === priceId &&
    (!grant.stripe_subscription_id || grant.stripe_subscription_id === sub.id) &&
    (!grant.stripe_customer_id || grant.stripe_customer_id === objectId(sub.customer)) &&
    Array.isArray(items) && items.length === 1 && !sub.items.has_more &&
    items[0].price?.id === priceId && items[0].quantity === 1;
}

export function paidSubscriptionState(sub, now = Date.now()) {
  const item = sub.items?.data?.[0];
  const periodEnd = Number(item?.current_period_end ?? sub.current_period_end);
  const cancelAt = Number(sub.cancel_at);
  const end = Number.isFinite(cancelAt) && cancelAt > 0 ? Math.min(periodEnd, cancelAt) : periodEnd;
  const invoice = sub.latest_invoice;
  const invoiceSub = objectId(invoice?.subscription) || objectId(invoice?.parent?.subscription_details?.subscription);
  const paid = invoice && typeof invoice === 'object' && invoice.livemode === sub.livemode &&
    invoice.status === 'paid' && invoice.currency === 'usd' && invoiceSub === sub.id &&
    Number.isFinite(invoice.amount_paid) && invoice.amount_paid >= 599;
  const active = sub.status === 'active' && !!paid && Number.isFinite(end) && end * 1000 > now;
  return {
    status: active ? 'active' : 'inactive',
    expires_at: Number.isFinite(end) && end > 0 ? new Date(end * 1000).toISOString() : epoch,
    stripe_status: typeof sub.status === 'string' ? sub.status : 'unknown',
    cancel_at_period_end: sub.cancel_at_period_end === true || (Number.isFinite(cancelAt) && cancelAt > 0 && cancelAt <= periodEnd),
  };
}

// Always reread Stripe after reading the revision. A losing concurrent update
// retries both reads, so an older snapshot cannot overwrite a newer one.
export async function syncSubscription(entities, api, subscriptionId, expectedLive, priceId, eventId = '', now = Date.now()) {
  if (!/^sub_[a-zA-Z0-9]+$/.test(subscriptionId) || typeof expectedLive !== 'boolean' || !priceId)
    throw new Error('Invalid billing configuration');
  for (let attempt = 0; attempt < 3; attempt++) {
    const first = await api('/subscriptions/' + subscriptionId, 'GET', { 'expand[0]': 'latest_invoice' });
    const grantId = first?.metadata?.entitlement_id;
    if (!grantId) return { ignored: true }; // Pre-integration test subscriptions.
    const grants = await entities.PremiumEntitlement.filter({ id: grantId }, undefined, 1);
    const grant = grants[0];
    if (!grant) return { ignored: true }; // Deleted accounts must never be recreated.
    if (first.id !== subscriptionId || !validateSubscription(first, grant, expectedLive, priceId)) throw new Error('Subscription binding mismatch');
    const users = await entities.User.filter({ id: grant.user_id }, undefined, 1);
    if (users[0]?.id !== grant.user_id) return { ignored: true };
    const sub = await api('/subscriptions/' + subscriptionId, 'GET', { 'expand[0]': 'latest_invoice' });
    if (sub.id !== subscriptionId || !validateSubscription(sub, grant, expectedLive, priceId)) throw new Error('Subscription binding mismatch');
    const state = paidSubscriptionState(sub, now);
    const revision = Number.isInteger(grant.billing_revision) ? grant.billing_revision : 0;
    const update = await entities.PremiumEntitlement.updateMany({
      id: grant.id, user_id: grant.user_id,
      billing_revision: grant.billing_revision === undefined ? { $exists: false } : revision,
    }, { $set: {
      ...state, stripe_subscription_id: sub.id,
      stripe_customer_id: objectId(sub.customer) || '',
      billing_revision: revision + 1,
      ...(eventId ? {
        last_stripe_event_id: eventId,
        last_webhook_status: state.status,
        last_webhook_expires_at: state.expires_at,
        last_webhook_received_at: new Date().toISOString(),
      } : {}),
    } });
    if (update?.success && update.updated === 1) return {
      access_active: state.status === 'active', expires_at: state.expires_at, stripe_status: state.stripe_status,
      cancel_at_period_end: state.cancel_at_period_end, test_mode: !expectedLive,
    };
    if (!update?.success) throw new Error('Billing update failed');
  }
  throw new Error('Billing update is busy');
}

export async function processBillingEvent(event, entities, api, expectedLive, priceId) {
  if (!event || event.livemode !== expectedLive) throw new Error('Wrong Stripe environment');
  if (!BILLING_EVENTS.includes(event.type)) return { ignored: true };
  const subscriptionId = subscriptionIdFromEvent(event);
  if (!subscriptionId) return { ignored: true };
  return syncSubscription(entities, api, subscriptionId, expectedLive, priceId, event.id || '');
}
