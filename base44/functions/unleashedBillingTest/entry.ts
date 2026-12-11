import { createClientFromRequest } from 'npm:@base44/sdk@0.8.52';
import { prepareTestGrant, syncSubscription, BILLING_EVENTS } from '../../shared/unleashedBilling.ts';

const OWNER_ID = '69faa8a3ff7324c96aef6557';
const PRICE_ID = 'price_1UlK5yRUuJygTlgaC6JHLCJR';
const APP_ID = '69faa8a3ff7324c96aef6556';
const RETURN_URL = 'https://stinkrz.com/settings';
const headers = { 'Cache-Control': 'no-store' };

export async function handleRequest(req, options = { clientFactory: null, key: undefined, api: null }) {
  const reply = (body, status = 200) => Response.json(body, { status, headers });
  let phase = 'authentication';
  try {
    const client = (options.clientFactory || createClientFromRequest)(req);
    const me = await client.auth.me().catch(error => {
      if (error.status === 401 || error.response?.status === 401) return null;
      throw error;
    });
    if (!me?.id || !me?.email) return reply({ error: 'Sign in to continue.' }, 401);
    if (me.id !== OWNER_ID || me.role !== 'admin') return reply({ error: 'Owner testing only.' }, 403);
    if (req.method !== 'POST') return reply({ error: 'Use POST.' }, 405);
    const input = await req.json().catch(() => null);
    if (!input || !['status', 'checkout', 'verify', 'cancel', 'setupWebhook'].includes(input.action))
      return reply({ error: 'Invalid action.' }, 400);
    const key = options.key ?? Deno.env.get('STRIPE_TEST_SECRET_KEY');
    if (!key || !/^(sk|rk)_test_/.test(key))
      return reply({ error: 'Stripe test credentials are unavailable. Live payments are disabled here.' }, 503);
    const api = options.api || (async (path, method = 'GET', values = {}, idempotencyKey = null) => {
      const url = new URL('https://api.stripe.com/v1' + path);
      const params = new URLSearchParams();
      for (const [name, value] of Object.entries(values)) params.set(name, String(value));
      if (method === 'GET') url.search = params.toString();
      const requestHeaders = { Authorization: 'Bearer ' + key };
      if (idempotencyKey) requestHeaders['Idempotency-Key'] = idempotencyKey;
      if (method === 'POST') requestHeaders['Content-Type'] = 'application/x-www-form-urlencoded';
      const response = await fetch(url, {
        method, headers: requestHeaders,
        ...(method === 'POST' ? { body: params.toString() } : {}),
        signal: AbortSignal.timeout(15000),
      });
      if (!response.ok) {
        const details = await response.json().catch(() => ({}));
        const safeCode = typeof details.error?.code === 'string' && /^[a-z_]{1,80}$/.test(details.error.code) ? details.error.code : 'request_failed';
        const safeMessage = typeof details.error?.message === 'string' ? details.error.message
          .replace(/(?:sk|rk|pk)_(?:test|live)_[A-Za-z0-9]+/g, '[redacted key]')
          .replace(/[A-Z0-9._%+-]+@[A-Z0-9.-]+\.[A-Z]{2,}/gi, '[redacted email]')
          .replace(/https?:\/\/[^\s]+/g, '[Stripe dashboard]')
          .slice(0, 240) : '';
        throw Object.assign(new Error('Stripe test request failed'), { providerStatus: response.status, providerCode: safeCode, providerMessage: safeMessage });
      }
      return response.json();
    });
    phase = 'price_lookup';
    const price = await api('/prices/' + PRICE_ID);
    if (price.id !== PRICE_ID || price.livemode !== false || price.active !== true ||
        price.unit_amount !== 599 || price.currency !== 'usd' ||
        price.recurring?.interval !== 'month' || price.recurring?.interval_count !== 1)
      return reply({ error: 'The $5.99 monthly test price could not be verified.' }, 503);
    if (input.action === 'status') return reply({ test_mode: true, amount: 599, currency: 'usd', interval: 'month' });
    if (input.action === 'setupWebhook') {
      phase = 'webhook_setup';
      const appUrl = req.headers.get('X-Base44-App-Url');
      let origin = new URL(RETURN_URL).origin;
      if (appUrl) {
        const candidate = new URL(appUrl).origin;
        if (['https://stinkrz.com', 'https://find-your-stink.base44.app'].includes(candidate)) origin = candidate;
      }
      const endpointUrl = origin + '/functions/unleashedStripeWebhook';
      const existing = await api('/webhook_endpoints', 'GET', { limit: 100 });
      if (!Array.isArray(existing.data)) throw new Error('Webhook lookup failed');
      const match = existing.data.find(endpoint => endpoint.url === endpointUrl && endpoint.livemode === false && endpoint.status === 'enabled');
      if (match) return reply({ test_mode: true, endpoint_exists: true, endpoint_url: endpointUrl });
      if (existing.has_more) return reply({ error: 'Please configure the webhook from your Stripe dashboard.' }, 409);
      const values = { url: endpointUrl, 'metadata[app_id]': APP_ID, 'metadata[purpose]': 'unleashed_test' };
      BILLING_EVENTS.forEach((event, index) => { values['enabled_events[' + index + ']'] = event; });
      const endpoint = await api('/webhook_endpoints', 'POST', values, 'unleashed-test-webhook-setup-v1-' + new URL(endpointUrl).hostname);
      if (endpoint.livemode !== false || endpoint.url !== endpointUrl || typeof endpoint.secret !== 'string' || !/^whsec_[a-zA-Z0-9]+$/.test(endpoint.secret))
        return reply({ error: 'The test webhook signing secret was not returned. Open Stripe to copy its signing secret.' }, 502);
      // Returned only to the authenticated owner over HTTPS; never logged or persisted in the browser.
      return reply({ test_mode: true, endpoint_exists: false, endpoint_url: endpointUrl, signing_secret: endpoint.secret });
    }
    if (input.action === 'checkout') {
      if (typeof input.attempt !== 'string' || !/^[a-zA-Z0-9-]{16,80}$/.test(input.attempt))
        return reply({ error: 'Invalid checkout attempt.' }, 400);
      phase = 'billing_binding';
      const grant = await prepareTestGrant(client.asServiceRole.entities, me, input.attempt);
      phase = 'checkout_creation';
      const session = await api('/checkout/sessions', 'POST', {
        mode: 'subscription',
        'allowed_payment_method_types[0]': 'card',
        'line_items[0][price]': PRICE_ID,
        'line_items[0][quantity]': 1,
        customer_email: me.email,
        client_reference_id: me.id,
        'metadata[app_id]': APP_ID,
        'metadata[plan]': 'unleashed',
        'metadata[user_id]': me.id,
        'metadata[entitlement_id]': grant.id,
        'subscription_data[metadata][app_id]': APP_ID,
        'subscription_data[metadata][plan]': 'unleashed',
        'subscription_data[metadata][user_id]': me.id,
        'subscription_data[metadata][entitlement_id]': grant.id,
        success_url: RETURN_URL + '?unleashed_test_session={CHECKOUT_SESSION_ID}#discovery-filters',
        cancel_url: RETURN_URL + '?unleashed_test_cancelled=1#discovery-filters',
      }, 'unleashed-test-v3-' + me.id + '-' + input.attempt);
      if (session.livemode !== false || !/^cs_test_/.test(session.id) ||
          typeof session.url !== 'string' || new URL(session.url).origin !== 'https://checkout.stripe.com')
        return reply({ error: 'Stripe did not return a test checkout.' }, 502);
      await client.asServiceRole.entities.PremiumEntitlement.update(grant.id, { stripe_session_id: session.id });
      return reply({ test_mode: true, url: session.url });
    }
    if (typeof input.session_id !== 'string' || !/^cs_test_[a-zA-Z0-9_]{1,240}$/.test(input.session_id))
      return reply({ error: 'Invalid test session.' }, 400);
    phase = 'payment_verification';
    const session = await api('/checkout/sessions/' + encodeURIComponent(input.session_id), 'GET', { 'expand[0]': 'subscription' });
    if (session.id !== input.session_id || session.livemode !== false ||
        session.mode !== 'subscription' || session.client_reference_id !== me.id ||
        session.metadata?.user_id !== me.id || session.metadata?.app_id !== APP_ID ||
        session.metadata?.plan !== 'unleashed')
      return reply({ error: 'This test checkout is unavailable.' }, 403);
    const sub = session.subscription;
    if (!sub || typeof sub !== 'object') return reply({ test_mode: true, verified: false, status: 'incomplete' });
    const items = sub.items?.data;
    if (sub.livemode !== false || !/^sub_[a-zA-Z0-9]+$/.test(sub.id) ||
        sub.metadata?.user_id !== me.id || sub.metadata?.app_id !== APP_ID ||
        sub.metadata?.plan !== 'unleashed' || !Array.isArray(items) || items.length !== 1 ||
        items[0].price?.id !== PRICE_ID || items[0].quantity !== 1)
      return reply({ error: 'This test subscription is unavailable.' }, 403);
    const paid = session.status === 'complete' && session.payment_status === 'paid';
    if (input.action === 'cancel') {
      if (!paid) return reply({ error: 'Complete the test payment first.' }, 409);
      if (sub.status !== 'canceled') {
        phase = 'test_cancellation';
        const canceled = await api('/subscriptions/' + sub.id, 'DELETE');
        if (canceled.id !== sub.id || canceled.livemode !== false || canceled.status !== 'canceled')
          return reply({ error: 'Test cancellation has not been confirmed. Check again.' }, 502);
      }
      const access = sub.metadata?.entitlement_id ? await syncSubscription(client.asServiceRole.entities, api, sub.id, false, PRICE_ID) : null;
      return reply({ test_mode: true, verified: false, paid, status: 'canceled', access });
    }
    const access = sub.metadata?.entitlement_id ? await syncSubscription(client.asServiceRole.entities, api, sub.id, false, PRICE_ID) : null;
    return reply({ test_mode: true, verified: paid && sub.status === 'active', paid, status: sub.status, access });
  } catch (error) {
    // Never log keys, payloads, URLs, email addresses or raw provider errors.
    const providerStatus = Number.isInteger(error?.providerStatus) ? error.providerStatus : null;
    const providerCode = typeof error?.providerCode === 'string' && /^[a-z_]{1,80}$/.test(error.providerCode) ? error.providerCode : 'request_failed';
    console.warn('Unleashed test failure', JSON.stringify({ phase, providerStatus, providerCode }));
    const providerMessage = typeof error?.providerMessage === 'string' ? error.providerMessage.slice(0, 240) : '';
    return reply({ error: ('The Stripe test could not finish (' + phase + ': ' + providerCode + ', HTTP ' + (providerStatus || 'unavailable') + '). ' + providerMessage).slice(0, 300) }, 502);
  }
}

export default async function(req) {
  return handleRequest(req);
}
