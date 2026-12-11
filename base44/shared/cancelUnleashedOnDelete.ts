import { BILLING_APP_ID } from './unleashedBilling.ts';
const idOf=value=>typeof value==='string'?value:value?.id;
const ownedMeta=(object,user)=>object?.livemode===true&&object.metadata?.app_id===BILLING_APP_ID&&object.metadata?.user_id===user.id;
async function allStripe(api,path,values) {
  const rows=[];let cursor;
  for(let page=0;page<100;page++) {
    const result=await api(path,'GET',{...values,limit:100,...(cursor?{starting_after:cursor}:{})});
    if(!Array.isArray(result.data))throw new Error('Incomplete billing list');
    rows.push(...result.data);
    if(!result.has_more)return rows;
    cursor=result.data.at(-1)?.id;
    if(!cursor)throw new Error('Incomplete billing page');
  }
  throw new Error('Billing history too large');
}
export async function cancelUnleashedOnDelete(grants,user,api) {
  const owned=grants.filter(grant=>grant.user_id===user.id&&grant.source==='stripe'&&grant.livemode===true);
  const customers=new Set(),subscriptions=new Set(),sessions=new Set();
  for(const grant of owned) {
    if(grant.stripe_customer_id) {
      if(!/^cus_[a-zA-Z0-9]+$/.test(grant.stripe_customer_id))throw new Error('Invalid billing customer');
      customers.add(grant.stripe_customer_id);
    }
    if(grant.stripe_subscription_id) {
      if(!/^sub_[a-zA-Z0-9]+$/.test(grant.stripe_subscription_id))throw new Error('Invalid subscription');
      subscriptions.add(grant.stripe_subscription_id);
    }
    if(grant.stripe_session_id) {
      if(!/^cs_live_[a-zA-Z0-9_]+$/.test(grant.stripe_session_id))throw new Error('Invalid checkout');
      sessions.add(grant.stripe_session_id);
    }
  }
  const pending=new Map();
  for(const customerId of customers) {
    const customer=await api('/customers/'+customerId);
    if(customer.id!==customerId||!ownedMeta(customer,user)||customer.deleted)throw new Error('Billing customer mismatch');
    // Discover successful provider requests whose local response was lost.
    for(const session of await allStripe(api,'/checkout/sessions',{customer:customerId})) {
      if(ownedMeta(session,user)&&session.metadata?.plan==='unleashed'&&session.client_reference_id===user.id)pending.set(session.id,session);
    }
    for(const sub of await allStripe(api,'/subscriptions',{customer:customerId,status:'all'})) {
      if(ownedMeta(sub,user)&&sub.metadata?.plan==='unleashed')subscriptions.add(sub.id);
    }
  }
  for(const sessionId of sessions)if(!pending.has(sessionId))pending.set(sessionId,await api('/checkout/sessions/'+sessionId));
  for(const [sessionId,session]of pending) {
    if(!/^cs_live_[a-zA-Z0-9_]+$/.test(sessionId)||session.id!==sessionId||!ownedMeta(session,user)||
      session.metadata?.plan!=='unleashed'||session.client_reference_id!==user.id)throw new Error('Checkout mismatch');
    if(session.status==='open') {
      const expired=await api('/checkout/sessions/'+sessionId+'/expire','POST');
      if(expired.id!==sessionId||expired.livemode!==true||expired.status!=='expired')throw new Error('Checkout expiration unconfirmed');
    } else if(session.status==='complete'&&idOf(session.subscription)) {
      subscriptions.add(idOf(session.subscription));
    } else if(session.status!=='expired')throw new Error('Unknown checkout state');
  }
  for(const subId of subscriptions) {
    if(typeof subId!=='string'||!/^sub_[a-zA-Z0-9]+$/.test(subId))throw new Error('Invalid subscription');
    const sub=await api('/subscriptions/'+subId);
    if(sub.id!==subId||!ownedMeta(sub,user)||sub.metadata?.plan!=='unleashed')throw new Error('Subscription mismatch');
    if(['canceled','incomplete_expired'].includes(sub.status))continue;
    const canceled=await api('/subscriptions/'+subId,'DELETE');
    if(canceled.id!==subId||canceled.livemode!==true||canceled.status!=='canceled')throw new Error('Subscription cancellation unconfirmed');
  }
}
