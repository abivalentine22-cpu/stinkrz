import { BILLING_APP_ID, BILLING_EVENTS } from './unleashedBilling.ts';
export function webhookUrl(req, functionName) {
  let origin = 'https://stinkrz.com';
  const appUrl = req.headers.get('X-Base44-App-Url');
  if (appUrl) {
    const candidate = new URL(appUrl).origin;
    if (['https://stinkrz.com','https://find-your-stink.base44.app'].includes(candidate)) origin = candidate;
  }
  return origin + '/functions/' + functionName;
}
export async function ensureWebhook(api, endpointUrl, livemode) {
  const existing = await api('/webhook_endpoints', 'GET', { limit: 100 });
  if (!Array.isArray(existing.data)) throw new Error('Webhook lookup failed');
  const match = existing.data.find(endpoint => endpoint.url === endpointUrl && endpoint.livemode === livemode && endpoint.status === 'enabled');
  if (match) return { test_mode: !livemode, endpoint_exists: true, endpoint_url: endpointUrl };
  if (existing.has_more) throw new Error('Please configure the webhook from Stripe');
  const values = { url: endpointUrl, 'metadata[app_id]': BILLING_APP_ID, 'metadata[purpose]': livemode ? 'unleashed_live' : 'unleashed_test' };
  BILLING_EVENTS.forEach((event,index) => { values['enabled_events[' + index + ']'] = event; });
  const endpoint = await api('/webhook_endpoints', 'POST', values, 'unleashed-' + (livemode ? 'live' : 'test') + '-webhook-setup-v1-' + new URL(endpointUrl).hostname);
  if (endpoint.livemode !== livemode || endpoint.url !== endpointUrl || typeof endpoint.secret !== 'string' || !/^whsec_[a-zA-Z0-9]+$/.test(endpoint.secret))
    throw new Error('Webhook signing secret was not returned');
  return { test_mode: !livemode, endpoint_exists: false, endpoint_url: endpointUrl, signing_secret: endpoint.secret };
}
export async function ensurePortalConfiguration(api) {
  let cursor;
  for (let page=0;page<10;page++) {
    const result = await api('/billing_portal/configurations','GET',{limit:100,...(cursor?{starting_after:cursor}:{})});
    if (!Array.isArray(result.data)) throw new Error('Portal configuration lookup failed');
    const match=result.data.find(config=>config.active && config.livemode === true && config.metadata?.app_id === BILLING_APP_ID && config.metadata?.purpose === 'unleashed_live_v1');
    if(match) return match.id;
    if(!result.has_more) {
      const config=await api('/billing_portal/configurations','POST',{
        'business_profile[headline]':'Manage your Stinkrz Unleashed subscription',
        'features[payment_method_update][enabled]':true,
        'features[invoice_history][enabled]':true,
        'features[subscription_cancel][enabled]':true,
        'features[subscription_cancel][mode]':'at_period_end',
        'features[subscription_cancel][proration_behavior]':'none',
        default_return_url:'https://stinkrz.com/settings#discovery-filters',
        'metadata[app_id]':BILLING_APP_ID,
        'metadata[purpose]':'unleashed_live_v1',
      },'unleashed-live-portal-config-v1');
      if(!config.id || config.livemode !== true)throw new Error('Live portal configuration not confirmed');
      return config.id;
    }
    cursor=result.data.at(-1)?.id;
    if(!cursor) throw new Error('Incomplete portal configuration page');
  }
  throw new Error('Too many portal configurations');
}
