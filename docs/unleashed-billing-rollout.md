# Unleashed Stripe billing launch

Membership: USD 5.99 per month, with automatic renewal until canceled.

Live catalog:
- Product: prod_VmvYH5KBZ4HQ0x
- Price: price_1UlLhnL8jTbSrOuVw2lNR2K5

LIVE_CHECKOUT_ENABLED and LIVE_WEBHOOK_READY are enabled in base44/shared/unleashedLiveConfig.ts. The temporary test-account exception has been cleared. The user explicitly requested public launch after discussing Stripe's business-eligibility concerns; successful payments do not establish Stripe business approval.

Verified:
- A regular account completed a real purchase.
- The live webhook wrote an active entitlement for that purchase.
- The user confirmed Stripe's portal displayed cancellation/end rather than renewal.
- Manual tests previously confirmed test purchase, verification, automatic test activation and cancellation.
- Automated server tests cover payment verification, ownership, price and environment checks, duplicate/replayed events, revision conflicts, cancellation timestamps, expiry and failed payment states.

Member flow:
- Settings > Stinkrz Unleashed > Subscribe.
- Checkout uses the fixed server-owned price and authenticated account identity.
- Verified payment plus a paid active subscription grants access.
- Manage subscription opens the member's own Stripe customer portal.
- Cancellation preserves the paid-through period.
- Return from the portal and Refresh membership can reconcile Stripe state without waiting for a notification.
- Help and Unleashed contain a private billing/refund request form. These requests appear in Admin Reports marked as billing support.

Deletion:
- Before removing account data, expire pending checkout sessions and confirm cancellation of live subscriptions.
- Discover provider-side sessions/subscriptions even if a checkout response was lost locally.
- Provider failures stop deletion so account data and the login remain available for retry.

Operations:
- Secrets stay in Base44 Dashboard > Secrets. Test and live signing secrets are separate.
- Live notifications reject unsigned, forged and test-mode events.
- Set LIVE_CHECKOUT_ENABLED to false and republish to stop new purchases; existing subscription management remains available.
- Refund requests and dispute handling remain manual in Stripe. Do not claim that changing a billing request's status issues a refund.
- Actual subsequent renewals, failed live charges and full refunds/disputes have not been exercised end-to-end. Monitor the first production billing cycles.
