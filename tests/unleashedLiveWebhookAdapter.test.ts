import handler from '../base44/functions/unleashedLiveWebhook/entry.ts';
const keyName = 'STRIPE_SECRET_KEY';
const secretName = 'STRIPE_LIVE_WEBHOOK_SECRET';
Deno.test('live adapter rejects missing credentials, test keys, unsigned events and forged signatures', async () => {
  const oldKey=Deno.env.get(keyName),oldSecret=Deno.env.get(secretName);
  const request=(signature='')=>new Request('https://test.invalid',{method:'POST',headers:signature?{'stripe-signature':signature}:{},body:'{}'});
  try {
    Deno.env.delete(secretName);Deno.env.set(keyName,'sk_live_unitOnly');
    if((await handler(request())).status!==503)throw Error('Missing secret accepted');
    Deno.env.set(secretName,'whsec_unitOnly');Deno.env.set(keyName,'sk_test_unitOnly');
    if((await handler(request())).status!==503)throw Error('Test key accepted');
    Deno.env.set(keyName,'sk_live_unitOnly');
    if((await handler(request())).status!==400)throw Error('Unsigned request accepted');
    if((await handler(request('t=1,v1=forged'))).status!==400)throw Error('Forged signature accepted');
  } finally {
    if(oldKey===undefined)Deno.env.delete(keyName);else Deno.env.set(keyName,oldKey);
    if(oldSecret===undefined)Deno.env.delete(secretName);else Deno.env.set(secretName,oldSecret);
  }
});
Deno.test('live adapter refuses a correctly signed test-environment event before any provider requests',async()=>{
  const oldKey=Deno.env.get(keyName),oldSecret=Deno.env.get(secretName);
  const secret='whsec_unitOnly';
  const body=JSON.stringify({id:'evt_test',type:'invoice.paid',livemode:false,data:{object:{subscription:'sub_example'}}});
  const timestamp=Math.floor(Date.now()/1000);
  const key=await crypto.subtle.importKey('raw',new TextEncoder().encode(secret),{name:'HMAC',hash:'SHA-256'},false,['sign']);
  const digest=await crypto.subtle.sign('HMAC',key,new TextEncoder().encode(timestamp+'.'+body));
  const signature='t='+timestamp+',v1='+[...new Uint8Array(digest)].map(b=>b.toString(16).padStart(2,'0')).join('');
  try {
    Deno.env.set(keyName,'sk_live_unitOnly');Deno.env.set(secretName,secret);
    const r=await handler(new Request('https://test.invalid',{method:'POST',headers:{'stripe-signature':signature},body}));
    if(r.status!==400||(await r.json()).error!=='Wrong Stripe environment.')throw Error('Test event accepted by live adapter');
  } finally {
    if(oldKey===undefined)Deno.env.delete(keyName);else Deno.env.set(keyName,oldKey);
    if(oldSecret===undefined)Deno.env.delete(secretName);else Deno.env.set(secretName,oldSecret);
  }
});
