import React, { useRef, useState } from "react";
import { useQuery } from "@tanstack/react-query";
import { Button } from "@/components/ui/button";
import { base44 } from "@/api/base44Client";
import { createCheckoutAttempt, checkoutErrorMessage } from "@/lib/unleashedCheckout";

async function invoke(payload) {
  const response = await base44.functions.invoke("unleashedBillingTest", payload);
  if (response.data?.error) throw Object.assign(new Error("Test request failed"), { response: { data: response.data } });
  return response.data;
}

export default function UnleashedBillingTest() {
  const attempt = useRef(null);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [result, setResult] = useState(null);
  const [webhook, setWebhook] = useState(null);
  const [automaticAccess, setAutomaticAccess] = useState(null);
  const [copied, setCopied] = useState(false);
  const [reveal, setReveal] = useState(false);
  const session = new URLSearchParams(window.location.search).get("unleashed_test_session");
  const cancelled = new URLSearchParams(window.location.search).has("unleashed_test_cancelled");
  const status = useQuery({
    queryKey: ["unleashed-billing-test", session],
    queryFn: () => invoke(session ? { action: "verify", session_id: session } : { action: "status" }),
    retry: false, staleTime: 30000, refetchOnWindowFocus: false,
  });
  const current = result || status.data;
  const run = async (action) => {
    setBusy(true);
    setError("");
    try {
      if (action === "access") {
        setAutomaticAccess(await invoke({ action, session_id: session }));
        setBusy(false);
      } else if (action === "setupWebhook") {
        setWebhook(await invoke({ action }));
        setBusy(false);
      } else if (action === "checkout") {
        if (!attempt.current) attempt.current = createCheckoutAttempt();
        const data = await invoke({ action, attempt: attempt.current });
        const url = new URL(data.url);
        if (!data.test_mode || url.origin !== "https://checkout.stripe.com") throw new Error("Unexpected checkout.");
        window.location.assign(url.href);
      } else {
        setResult(await invoke({ action, session_id: session }));
        setBusy(false);
      }
    } catch (failure) {
      setError(checkoutErrorMessage(failure));
      setBusy(false);
    }
  };
  return <div className="rounded-xl border border-primary/30 bg-primary/5 p-4 space-y-3">
    <h3 className="font-heading font-semibold">Owner-only Stripe test</h3>
    <p className="text-sm">Unleashed · $5.99 USD per month · Test payments only.</p>
    <p className="text-xs text-muted-foreground">Use test card 4242 4242 4242 4242, a future expiry, and any three-digit CVC. This checks payment and cancellation separately from your existing owner preview. It does not activate a paid membership.</p>
    {cancelled && !session && <p role="status" className="text-sm">Checkout was closed. You can try again.</p>}
    {status.isPending && <p role="status" className="text-sm">Checking the test connection…</p>}
    {status.isError && <p role="alert" className="text-sm text-destructive">{checkoutErrorMessage(status.error)} <button className="underline" onClick={() => status.refetch()}>Retry</button></p>}
    {current?.verified && <p role="status" className="text-sm text-primary">Stripe verified the test payment and an active $5.99 monthly subscription.</p>}
    {current?.access?.access_active && <p role="status" className="text-sm text-primary">Test access record is active through {new Date(current.access.expires_at).toLocaleDateString()}. Real memberships stay unchanged.</p>}
    {current?.access && !current.access.access_active && <p role="status" className="text-sm">Test access record is inactive.</p>}
    {current?.status === "canceled" && <p role="status" className="text-sm text-primary">Stripe confirmed the test subscription was canceled.</p>}
    {session && current && !current.verified && current.status !== "canceled" && <p role="status" className="text-sm">The test payment or active subscription has not been confirmed. You can check again.</p>}
    {automaticAccess && <p role="status" className="text-sm">{automaticAccess.webhook_access_active
      ? "Stripe notification confirmed: test access is active."
      : automaticAccess.webhook_received
        ? "Stripe notification confirmed: test access is inactive."
        : "Waiting for a Stripe notification for this test checkout. Try checking again shortly."}</p>}
    {error && <p role="alert" className="text-sm text-destructive">{error}</p>}
    <details className="rounded-lg border border-border p-3 text-sm space-y-3">
      <summary className="cursor-pointer font-semibold">Set up automatic payment notifications</summary>
      <p className="text-xs text-muted-foreground mt-3">Register the Stripe test webhook, then save its signing secret in Base44. Public subscriptions remain unavailable.</p>
      <Button type="button" variant="outline" disabled={busy || !!webhook} onClick={() => run("setupWebhook")}>Set up test webhook</Button>
      {webhook?.signing_secret && <div className="space-y-2">
        <p className="text-xs">Copy this value into Base44 Dashboard → Secrets as <strong>STRIPE_TEST_WEBHOOK_SECRET</strong>. Keep it private; do not send it in chat.</p>
        <input className="w-full rounded border border-border bg-background p-2" aria-label="Test webhook signing secret" type={reveal ? "text" : "password"} readOnly value={webhook.signing_secret} autoComplete="off" />
        <div className="flex flex-wrap gap-2">
          <Button type="button" variant="outline" onClick={async () => { try { await navigator.clipboard.writeText(webhook.signing_secret); setCopied(true); } catch { setReveal(true); } }}>{copied ? "Copied" : "Copy signing secret"}</Button>
          <Button type="button" variant="outline" onClick={() => setReveal(!reveal)}>{reveal ? "Hide" : "Reveal"}</Button>
        </div>
      </div>}
      {webhook?.endpoint_exists && <p className="text-xs">The test webhook already exists. In your Stripe test environment, open Workbench → Webhooks, select the Stinkrz endpoint, and copy its signing secret into Base44 Secrets as STRIPE_TEST_WEBHOOK_SECRET.</p>}
    </details>
    <div className="flex flex-wrap gap-2">
      <Button type="button" disabled={busy || status.isPending || status.isError || current?.verified} onClick={() => run("checkout")}>{busy ? "Working…" : "Open test checkout"}</Button>
      {session && <Button type="button" variant="outline" disabled={busy} onClick={() => run("verify")}>Check test payment</Button>}
      {session && <Button type="button" variant="outline" disabled={busy} onClick={() => run("access")}>Check automatic access</Button>}
      {session && current?.paid && current.status !== "canceled" && <Button type="button" variant="outline" disabled={busy} onClick={() => run("cancel")}>Cancel test subscription</Button>}
    </div>
  </div>;
}
