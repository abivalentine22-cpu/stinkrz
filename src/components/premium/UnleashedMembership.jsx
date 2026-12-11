import React, { useEffect, useRef, useState } from "react";
import { useQuery, useQueryClient } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { base44 } from "@/api/base44Client";
import { Link } from "react-router-dom";
import { useAuth } from "@/lib/AuthContext";
import { createCheckoutAttempt, checkoutErrorMessage } from "@/lib/unleashedCheckout";

async function invoke(payload) {
  const response=await base44.functions.invoke("unleashedBilling",payload);
  if(response.data?.error)throw Object.assign(new Error("Billing request failed"),{response:{data:response.data}});
  return response.data;
}
export default function UnleashedMembership() {
  const {user}=useAuth();
  const queryClient=useQueryClient();
  const attempt=useRef(null);
  const [busy,setBusy]=useState(false);
  const [error,setError]=useState("");
  const [setup,setSetup]=useState(null);
  const [copied,setCopied]=useState(false);
  const [reveal,setReveal]=useState(false);
  const session=new URLSearchParams(window.location.search).get("unleashed_session");
  const cancelled=new URLSearchParams(window.location.search).has("unleashed_cancelled");
  const portalReturn=new URLSearchParams(window.location.search).has("unleashed_return");
  const billingKey=["unleashed-membership",user?.id,session,portalReturn];
  const billing=useQuery({
    queryKey:billingKey,enabled:!!user?.id,
    queryFn:()=>invoke(session?{action:"verify",session_id:session}:{action:portalReturn?"refresh":"status"}),
    staleTime:30000,retry:false,refetchOnWindowFocus:false,
  });
  useEffect(()=>{
    if(billing.data?.payment_verified||(portalReturn&&billing.data?.active!==undefined))queryClient.invalidateQueries({queryKey:["discovery-preferences",user?.id]});
  },[billing.data?.payment_verified,billing.data?.active,portalReturn,queryClient,user?.id]);
  const run=async(action)=>{
    setBusy(true);setError("");
    try {
      if(action==="refresh") {
        queryClient.setQueryData(billingKey,await invoke({action}));
        queryClient.invalidateQueries({queryKey:["discovery-preferences",user?.id]});
        setBusy(false);return;
      }
      if(action==="prepareLive") {
        setSetup(await invoke({action}));setBusy(false);return;
      }
      if(action==="checkout"&&!attempt.current)attempt.current=createCheckoutAttempt();
      const result=await invoke(action==="checkout"?{action,attempt:attempt.current}:{action});
      const url=new URL(result.url);
      const expected=action==="portal"?"https://billing.stripe.com":"https://checkout.stripe.com";
      if(url.origin!==expected)throw new Error("Unexpected checkout.");
      window.location.assign(url.href);
    } catch(failure) {if(failure?.response?.data?.restart_checkout)attempt.current=null;setError(checkoutErrorMessage(failure));setBusy(false);}
  };
  if(billing.isPending)return <p role="status" className="text-sm">Loading membership…</p>;
  if(billing.isError)return <div role="alert" className="text-sm"><p>Your membership could not load.</p><Button variant="outline" onClick={()=>billing.refetch()}>Retry</Button></div>;
  const data=billing.data;
  return <div className="rounded-xl border border-border p-4 space-y-3">
    <p className="font-heading font-semibold">$5.99 USD / month</p>
    {data?.private_live_test&&<p className="text-sm font-semibold">Private live test: this charges a real $5.99 and renews monthly until canceled. Only your selected test account can purchase while public sales are closed.</p>}
    <p className="text-sm text-muted-foreground">Private interest exclusions, Giving / Receiving / Both interest roles, and role-specific discovery filters.</p>
    {data?.active?<p className="text-sm text-primary">Unleashed is active. {data.cancel_at_period_end?"Access ends":"Renews"} {data.expires_at?new Date(data.expires_at).toLocaleDateString():"at the end of your billing period"}.</p>
      :<p className="text-sm">{data?.checkout_available?"Billed monthly. Renews automatically until canceled. Cancel future renewals through Manage subscription; paid access lasts through the billing period.":"Subscriptions are coming soon."}</p>}
    {session&&data?.payment_verified===false&&<p role="status" className="text-sm">Payment has not been confirmed yet. <button className="underline" onClick={()=>billing.refetch()}>Check again</button></p>}
    {cancelled&&!session&&<p className="text-sm">Checkout was closed without starting a membership.</p>}
    <div className="flex flex-wrap gap-2">
      {!data?.active&&data?.checkout_available&&<Button disabled={busy} onClick={()=>run("checkout")}>{busy?"Opening…":"Subscribe — $5.99/month"}</Button>}
      {data?.can_manage&&<>
        <Button variant="outline" disabled={busy} onClick={()=>run("portal")}>Manage subscription</Button>
        <Button variant="outline" disabled={busy} onClick={()=>run("refresh")}>Refresh membership</Button>
      </>}
    </div>
    <Link to="/report?topic=billing" className="inline-block text-xs text-primary underline">Billing help and refund requests</Link>
    {data?.is_owner&&<details className="text-sm border-t border-border pt-3 space-y-3">
      <summary className="cursor-pointer font-semibold">Owner: prepare live billing</summary>
      <p className="text-xs text-muted-foreground mt-3">Creates subscription-management settings and registers the live payment webhook. This does not open purchases or charge a card.</p>
      <Button variant="outline" disabled={busy||!!setup} onClick={()=>run("prepareLive")}>{busy?"Preparing…":"Prepare live connection"}</Button>
      {setup?.portal_ready&&<p className="text-xs text-primary">Subscription management is configured. Public checkout remains off.</p>}
      {setup?.signing_secret&&<div className="space-y-2">
        <p className="text-xs">Copy this signing secret into Base44 Dashboard → Secrets as <strong>STRIPE_LIVE_WEBHOOK_SECRET</strong>. Keep the existing test secrets unchanged and keep this value private.</p>
        <input aria-label="Live webhook signing secret" type={reveal?"text":"password"} readOnly autoComplete="off" value={setup.signing_secret} className="w-full rounded border border-border bg-background p-2" />
        <div className="flex flex-wrap gap-2">
          <Button variant="outline" onClick={async()=>{try{await navigator.clipboard.writeText(setup.signing_secret);setCopied(true)}catch{setReveal(true)}}}>{copied?"Copied":"Copy signing secret"}</Button>
          <Button variant="outline" onClick={()=>setReveal(!reveal)}>{reveal?"Hide":"Reveal"}</Button>
        </div>
      </div>}
      {setup?.endpoint_exists&&<p className="text-xs">The live webhook already exists. Copy its signing secret from Stripe → Workbench → Webhooks into Base44 Secrets as STRIPE_LIVE_WEBHOOK_SECRET.</p>}
    </details>}
    {error&&<p role="alert" className="text-sm text-destructive">{error}</p>}
  </div>;
}
