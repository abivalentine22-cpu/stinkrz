import { createClientFromRequest } from 'npm:@base44/sdk@0.8.52';
import { createStripeApi } from '../../shared/stripeApi.ts';
import { prepareBillingGrant, syncSubscription, billingIdempotencyKey, BILLING_APP_ID } from '../../shared/unleashedBilling.ts';
import { ensurePortalConfiguration, ensureWebhook, webhookUrl } from '../../shared/stripeSetup.ts';
import { LIVE_PRICE_ID, LIVE_CHECKOUT_ENABLED, LIVE_WEBHOOK_READY, LIVE_TEST_USER_IDS, LIVE_TEST_UNTIL, BILLING_RETURN_URL, BILLING_OWNER_ID } from '../../shared/unleashedLiveConfig.ts';

const idOf=value=>typeof value==='string'?value:value?.id;
const validCheckout=session=>session?.livemode===true && /^cs_live_[a-zA-Z0-9_]+$/.test(session.id) && typeof session.url==='string' && new URL(session.url).origin==='https://checkout.stripe.com';
async function ownGrants(entities,userId) {
  const result=[];
  for(let skip=0;skip<5000;skip+=100) {
    const page=await entities.PremiumEntitlement.filter({user_id:userId,source:'stripe',livemode:true},'-updated_date',100,skip);
    result.push(...page);
    if(page.length<100)return result;
  }
  throw new Error('Billing history is too large');
}
function safeStatus(grants, owner, enabled, privateTest=false) {
  const active=grants.find(grant=>grant.status==='active'&&Date.parse(grant.expires_at)>Date.now());
  const selected=active||grants[0];
  return {amount:599,currency:'usd',interval:'month',checkout_available:enabled,is_owner:owner,private_live_test:privateTest,
    active:!!active,expires_at:active?.expires_at||null,cancel_at_period_end:active?.cancel_at_period_end===true,
    can_manage:grants.some(grant=>/^cus_[a-zA-Z0-9]+$/.test(grant.stripe_customer_id||'')),
    payment_state:selected?.stripe_status||null};
}
function assertCustomer(customer, me) {
  if(customer?.livemode!==true || customer.deleted || customer.metadata?.user_id!==me.id || customer.metadata?.app_id!==BILLING_APP_ID)
    throw new Error('Billing customer mismatch');
}
export async function handleRequest(req,options={clientFactory:null,api:null,key:undefined,liveEnabled:LIVE_CHECKOUT_ENABLED,webhookReady:LIVE_WEBHOOK_READY,privateUserIds:LIVE_TEST_USER_IDS,privateUntil:LIVE_TEST_UNTIL}) {
  const reply=(body,status=200)=>Response.json(body,{status,headers:{'Cache-Control':'no-store'}});
  let ownerSetup = false;
  try {
    const client=(options.clientFactory||createClientFromRequest)(req);
    const me=await client.auth.me().catch(error=>{if((error.status??error.response?.status)===401)return null;throw error});
    if(!me?.id||!me?.email)return reply({error:'Please sign in to manage Unleashed.'},401);
    if(req.method!=='POST')return reply({error:'Use POST.'},405);
    const input=await req.json().catch(()=>null);
    if(!input||!['status','checkout','verify','portal','prepareLive','refresh'].includes(input.action) ||
      Object.keys(input).some(key=>!['action','attempt','session_id'].includes(key)))
      return reply({error:'Invalid billing request.'},400);
    const owner=me.id===BILLING_OWNER_ID&&me.role==='admin';
    if(input.action==='prepareLive'&&!owner)return reply({error:'Owner setup only.'},403);
    ownerSetup = input.action==='prepareLive' && owner;
    const privateTest=Array.isArray(options.privateUserIds)&&options.privateUserIds.includes(me.id)&&Date.parse(options.privateUntil)>Date.now();
    const enabled=(options.liveEnabled===true||privateTest)&&options.webhookReady===true;
    if(input.action==='checkout'&&!enabled)return reply({error:'Unleashed purchases are not open yet.'},409);
    const entities=client.asServiceRole.entities;
    let grants=await ownGrants(entities,me.id);
    if(input.action==='status')return reply(safeStatus(grants,owner,enabled,privateTest));
    const key=options.key??Deno.env.get('STRIPE_SECRET_KEY');
    if(!key||!/^(sk|rk)_live_/.test(key))return reply({error:'Live billing is not configured.'},503);
    const api=options.api||createStripeApi(key);
    if(input.action==='checkout'||input.action==='prepareLive') {
    const price=await api('/prices/'+LIVE_PRICE_ID);
    if(price.id!==LIVE_PRICE_ID||price.livemode!==true||price.active!==true||price.unit_amount!==599||price.currency!=='usd'||
      price.recurring?.interval!=='month'||price.recurring?.interval_count!==1)
      return reply({error:'The $5.99 monthly membership price could not be verified.'},503);
    }
    if(input.action==='refresh') {
      const subscriptions=[...new Set(grants.filter(grant=>grant.stripe_subscription_id&&!['canceled','incomplete_expired'].includes(grant.stripe_status)).map(grant=>grant.stripe_subscription_id))];
      if(subscriptions.length>5)return reply({error:'Please contact Stinkrz support to refresh this billing history.'},409);
      for(const subscriptionId of subscriptions)await syncSubscription(entities,api,subscriptionId,true,LIVE_PRICE_ID);
      grants=await ownGrants(entities,me.id);
      return reply(safeStatus(grants,owner,enabled,privateTest));
    }
    if(input.action==='prepareLive') {
      await ensurePortalConfiguration(api);
      const webhook=await ensureWebhook(api,webhookUrl(req,'unleashedLiveWebhook'),true);
      return reply({...webhook,portal_ready:true,checkout_available:enabled});
    }
    if(input.action==='portal') {
      const grant=grants.find(item=>item.status==='active'&&Date.parse(item.expires_at)>Date.now()&&/^cus_[a-zA-Z0-9]+$/.test(item.stripe_customer_id||'')) || grants.find(item=>/^cus_[a-zA-Z0-9]+$/.test(item.stripe_customer_id||''));
      if(!grant)return reply({error:'No paid membership was found for this account.'},404);
      const customer=await api('/customers/'+grant.stripe_customer_id);
      assertCustomer(customer,me);
      const configuration=await ensurePortalConfiguration(api);
      const portal=await api('/billing_portal/sessions','POST',{
        customer:customer.id,configuration,return_url:BILLING_RETURN_URL+'?unleashed_return=1#discovery-filters',
      });
      if(portal.customer!==customer.id||portal.livemode===false||typeof portal.url!=='string'||new URL(portal.url).origin!=='https://billing.stripe.com')
        throw new Error('Unexpected subscription management URL');
      return reply({url:portal.url});
    }
    if(input.action==='verify') {
      if(typeof input.session_id!=='string'||!/^cs_live_[a-zA-Z0-9_]{1,240}$/.test(input.session_id))return reply({error:'Invalid checkout session.'},400);
      const session=await api('/checkout/sessions/'+input.session_id,'GET',{'expand[0]':'subscription'});
      if(session.id!==input.session_id||session.livemode!==true||session.client_reference_id!==me.id||session.mode!=='subscription'||
        session.metadata?.app_id!==BILLING_APP_ID||session.metadata?.user_id!==me.id||session.metadata?.plan!=='unleashed')
        return reply({error:'This checkout is unavailable.'},403);
      const subscriptionId=idOf(session.subscription);
      if(session.status!=='complete'||session.payment_status!=='paid'||!subscriptionId)
        return reply({...safeStatus(grants,owner,enabled,privateTest),payment_verified:false});
      const binding=grants.find(grant=>grant.id===session.metadata.entitlement_id);
      if(!binding||binding.stripe_session_id!==session.id)return reply({error:'This checkout is unavailable.'},403);
      const access=await syncSubscription(entities,api,subscriptionId,true,LIVE_PRICE_ID);
      grants=await ownGrants(entities,me.id);
      return reply({...safeStatus(grants,owner,enabled,privateTest),payment_verified:access.access_active===true});
    }
    if(typeof input.attempt!=='string'||!/^[a-zA-Z0-9-]{16,80}$/.test(input.attempt))return reply({error:'Invalid checkout attempt.'},400);
    // Recover a provider session if its creation succeeded but the local response was lost.
    const unbound=grants.filter(grant=>grant.stripe_customer_id&&!grant.stripe_session_id&&!grant.stripe_subscription_id);
    const customers=[...new Set(unbound.map(grant=>grant.stripe_customer_id))];
    if(customers.length>5)return reply({error:'Please contact billing support to recover this checkout.'},409);
    for(const customerId of customers) {
      const customer=await api('/customers/'+customerId);
      assertCustomer(customer,me);
      const sessions=await api('/checkout/sessions','GET',{customer:customerId,limit:100});
      if(!Array.isArray(sessions.data)||sessions.has_more)throw new Error('Checkout history requires support');
      for(const session of sessions.data) {
        const binding=unbound.find(grant=>grant.id===session.metadata?.entitlement_id&&grant.stripe_customer_id===customerId);
        if(!binding||session.livemode!==true||idOf(session.customer)!==customerId||session.mode!=='subscription'||
          session.client_reference_id!==me.id||session.metadata?.app_id!==BILLING_APP_ID||
          session.metadata?.user_id!==me.id||session.metadata?.plan!=='unleashed'||!/^cs_live_[a-zA-Z0-9_]+$/.test(session.id))continue;
        await entities.PremiumEntitlement.update(binding.id,{stripe_session_id:session.id});
        binding.stripe_session_id=session.id;
      }
    }
    // One provider checkout per billing cycle, including concurrent browser tabs.
    const terminal = new Set(['canceled','incomplete_expired']);
    const ordered = [...grants].sort((a,b)=>(Date.parse(b.created_date)||0)-(Date.parse(a.created_date)||0));
    let cycle='initial', cycleIndex=Infinity;
    const markCycle=(index,id)=>{if(index<cycleIndex){cycleIndex=index;cycle=id;}};
    ordered.forEach((grant,index)=>{
      if(grant.stripe_subscription_id&&terminal.has(grant.stripe_status))markCycle(index,grant.stripe_subscription_id);
      else if(grant.stripe_session_id&&grant.stripe_status==='checkout_expired')markCycle(index,grant.stripe_session_id);
    });
    const possible=grants.filter(grant=>grant.stripe_subscription_id&&!terminal.has(grant.stripe_status));
    const subscriptionIds=[...new Set(possible.map(grant=>grant.stripe_subscription_id))];
    if(subscriptionIds.length>5)return reply({error:'Please manage your existing membership.'},409);
    const states=new Map();
    for(const subId of subscriptionIds) {
      const sub=await api('/subscriptions/'+subId);
      if(sub.id!==subId||sub.livemode!==true||sub.metadata?.user_id!==me.id||sub.metadata?.app_id!==BILLING_APP_ID||sub.metadata?.plan!=='unleashed')throw new Error('Subscription ownership mismatch');
      states.set(subId,sub.status);
      if(terminal.has(sub.status)) {
        markCycle(ordered.findIndex(grant=>grant.stripe_subscription_id===subId),subId);
      } else if(sub.status!=='incomplete') {
        return reply({error:'You already have a membership. Choose Manage subscription.'},409);
      }
    }
    const pending=ordered.map((grant,index)=>({grant,index})).filter(({grant})=>
      grant.stripe_session_id&&grant.stripe_status!=='checkout_expired'&&
      (!grant.stripe_subscription_id||states.get(grant.stripe_subscription_id)==='incomplete'));
    if(pending.length>10)return reply({error:'Please refresh membership or contact billing support before opening another checkout.'},409);
    for(const {grant,index} of pending) {
      const open=await api('/checkout/sessions/'+grant.stripe_session_id);
      if(open.id!==grant.stripe_session_id||open.livemode!==true||open.client_reference_id!==me.id||
        open.metadata?.entitlement_id!==grant.id||open.metadata?.app_id!==BILLING_APP_ID||
        open.metadata?.user_id!==me.id||open.metadata?.plan!=='unleashed')throw new Error('Checkout ownership mismatch');
      if(open.status==='open'&&validCheckout(open))return reply({url:open.url});
      if(open.status==='expired') {
        await entities.PremiumEntitlement.update(grant.id,{stripe_status:'checkout_expired'});
        markCycle(index,open.id);
      } else if(open.status==='complete') {
        const subId=idOf(open.subscription);
        if(!subId)return reply({error:'Your payment is being confirmed. Please refresh membership.'},409);
        const access=await syncSubscription(entities,api,subId,true,LIVE_PRICE_ID);
        if(terminal.has(access.stripe_status)) {
          states.set(subId,access.stripe_status);
          markCycle(index,subId);
        } else {
          return reply({error:'Your checkout is complete. Refresh membership or choose Manage subscription.'},409);
        }
      } else throw new Error('Unexpected checkout state');
    }
    if([...states.values()].some(state=>!terminal.has(state)))
      return reply({error:'Please finish or manage your existing membership before purchasing again.'},409);
    const grant=await prepareBillingGrant(entities,me,input.attempt,true,LIVE_PRICE_ID);
    if(grant.stripe_session_id)return reply({error:'This checkout expired. Please try again.',restart_checkout:true},409);
    const previous=grants.find(item=>/^cus_[a-zA-Z0-9]+$/.test(item.stripe_customer_id||''));
    let customer;
    if(grant.stripe_customer_id||previous?.stripe_customer_id) {
      customer=await api('/customers/'+(grant.stripe_customer_id||previous.stripe_customer_id));
    } else {
      customer=await api('/customers','POST',{
        email:me.email,'metadata[user_id]':me.id,'metadata[app_id]':BILLING_APP_ID,
      },await billingIdempotencyKey('customer',me.id));
    }
    assertCustomer(customer,me);
    await entities.PremiumEntitlement.update(grant.id,{stripe_customer_id:customer.id});
    const session=await api('/checkout/sessions','POST',{
      mode:'subscription',customer:customer.id,client_reference_id:me.id,
      'allowed_payment_method_types[0]':'card','line_items[0][price]':LIVE_PRICE_ID,'line_items[0][quantity]':1,
      'metadata[app_id]':BILLING_APP_ID,'metadata[user_id]':me.id,'metadata[plan]':'unleashed','metadata[entitlement_id]':grant.id,
      'subscription_data[metadata][app_id]':BILLING_APP_ID,'subscription_data[metadata][user_id]':me.id,
      'subscription_data[metadata][plan]':'unleashed','subscription_data[metadata][entitlement_id]':grant.id,
      success_url:BILLING_RETURN_URL+'?unleashed_session={CHECKOUT_SESSION_ID}#discovery-filters',
      cancel_url:BILLING_RETURN_URL+'?unleashed_cancelled=1#discovery-filters',
    },await billingIdempotencyKey('checkout',me.id,cycle));
    if(!validCheckout(session))throw new Error('Unexpected live checkout');
    await entities.PremiumEntitlement.update(grant.id,{stripe_session_id:session.id});
    return reply({url:session.url});
  } catch (error) {
    if(error?.providerType==='idempotency_error'||error?.providerCode==='idempotency_key_in_use')
      return reply({error:'A checkout is already opening for this account. Please wait a moment and try again.'},409);
    if(ownerSetup && typeof error?.providerMessage==='string') {
      return reply({error:('Stripe setup: '+error.providerMessage).slice(0,300)},502);
    }
    return reply({error:'Billing could not finish. Please try again or contact Stinkrz support.'},502);
  }
}
export default async function(req) {return handleRequest(req);}
