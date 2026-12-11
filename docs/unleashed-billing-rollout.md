# Unleashed Stripe checkout preparation

Membership price: USD 5.99 per month.

Live catalog:
- Product: prod_VmvYH5KBZ4HQ0x
- Price: price_1UlLhnL8jTbSrOuVw2lNR2K5

Public checkout is disabled by LIVE_CHECKOUT_ENABLED in base44/shared/unleashedLiveConfig.ts. A browser payload cannot override these switches. Preparing a portal and webhook does not enable purchases.

The owner can use Settings > Unleashed > Owner: prepare live billing to register the live webhook and subscription-management portal. Its signing secret must be saved only in Base44 Dashboard > Secrets as STRIPE_LIVE_WEBHOOK_SECRET. The test signing secret is a different entry. The live webhook runtime adapter is connected to STRIPE_LIVE_WEBHOOK_SECRET and rejects missing/invalid signatures and test-environment events. Actual Stripe delivery must still be verified before opening public purchases.

Implemented:
- Authenticated, server-priced subscription checkout with identity-bound metadata.
- Pending inactive access records; no access from the success redirect alone.
- Server verification of payment and subscription state.
- Hosted customer portal with future-renewal cancellation at the end of the billing period.
- Customer and subscription ownership checks.
- Reuse of pending checkouts and refusal to start another purchase for known existing memberships.
- Owner-only preparation; management remains available when new sales are disabled.
- Test and live billing records remain isolated.

Before enabling public purchases:
- Confirm provider eligibility for Stinkrz's actual business model.
- Verify actual Stripe delivery to the live webhook using the separately saved live signing secret.
- Exercise the real member checkout and portal flow, including failed payment, cancellation, expiry, refunds/disputes, and deleting an account with a pending or active subscription.
- Confirm policy wording and support contact for billing.
- Test end-to-end with a regular account. The existing Stripe test checkout is owner-only and its test grants intentionally do not activate real premium features.

Automated tests cover server controls and lifecycle behavior. They do not establish merchant approval or replace a live end-to-end checkout test.
