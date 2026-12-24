# Sprint 10A — commercial offer and customer experience

Status: development-only plan preview; no checkout, subscription, prices or commercial entitlements activated.

## Proposed product structure

- Free RSVP: acquire customers through invitation design, link sharing and guest response management; use beta to measure guest volume and organizer demand. Establish reasonable limits only after load and abuse testing.
- Event Pass: optional one-time upgrade for occasional hosts (weddings, birthdays, community gatherings, business events). Candidate additions are expanded customization, reporting and a capped reminder allowance. Feature scope and price require owner approval.
- Organizer: recurring plan for associations, businesses and frequent hosts, with proposed recurring-event tools, branding and higher usage allowances. Do not advertise team permissions, unlimited messaging or other unimplemented entitlements as available.
- Ticketing: separate paid-event business model, independent of platform subscriptions. Existing sandbox checkout is not production billing. Before any launch, define seller eligibility, platform fees, processing fee handling, refund/dispute treatment, reconciliation and customer support.
- SMS/email: offer capped allowances or prepaid credits only after provider registration, delivery acceptance, measured cost and consent/suppression safeguards. Do not promise unlimited sends or charge for messages that never reach the provider under the documented billing rules.

## Decisions required before implementation of billing

Start with the no-charge beta and test demand for a one-time upgrade. Pricing is intentionally not set in code; review real cost per event, provider expenses, payment processing and support effort before approving initial price points. Implement product identifiers, server-authoritative entitlements, billing webhook verification, retries/idempotency, cancellation and expiry behavior in sandbox only after the commercial terms are accepted. Do not infer subscription entitlement from a client-side field or a browser checkout return. No live Stripe keys, payment activation or notification spending authorized.

## Customer journey

The commercial homepage includes a plan comparison and direct navigation to the existing organizer portal. All three offerings are explicitly proposed; the only CTA explores the free beta. No upgrade or subscription button, payment route, new account storage or provider request is introduced. Browser acceptance includes mobile landing page, plan navigation, absence of purchase flow and transition to the organizer sign-in page.

## Release gates

- Successful Sprint 9E CI rerun (passed in run 51504405522) and hosted staging verification; production and legacy archive remain unchanged.
- Owner-approved pricing, capabilities and limits; privacy/legal, support and cancellation/refund policies.
- Customer usability feedback; accessibility and mobile checks, independent security review, restore rehearsal and provider limits.
- Separately approved commercial rollout and payment/notification activation.


## Sprint 10B — billing boundary and initial pricing hypothesis

- Implemented a versioned server response for authenticated organizers with three stable product identifiers: free_rsvp (account beta), event_pass (one event), organizer (account monthly). No paid price, provider identifier, entitlement, checkout or subscription state is persisted. All users remain on the free beta and the service endpoint accepts status requests only.
- Dashboard verifies the explicit beta-only response, clears account data on sign-out/session change and fails closed if the response format is unexpected. No payment URL or mutation exists. Existing guest ticketing and provider gates are unaffected.
- Initial discussion anchor only: Free RSVP $0; Event Pass $9 one-time; Organizer $29/month. These are hypotheses, not externally validated prices, published offers, approved terms or implemented prices. Measure event size, usage, conversion and support cost before setting actual terms. Keep SMS costs separate until registrations and measured costs are known. Compare net contribution after payment fees, message delivery, storage/egress, support and refund reserves; do not promise unlimited sends.

### Future reviewed sandbox billing design (not implemented)

| Component | Proposed constraint |
|---|---|
| Product / price versions | Immutable internal offer IDs mapped to owner-approved Stripe platform price IDs, amount, currency, cadence and entitlement limits; server resolves price, never accepts client amounts. |
| Platform billing account | One organizer account per mapped provider customer; separate from Stripe Connect merchant mapping used by event ticketing. RLS/service-only ledgers, no raw payment method data. |
| One-time purchase | Freeze event ID and ownership plus approved price version and unique request ID before provider call. Hold ambiguous attempts for reconciliation. Grant only from verified paid provider result matching owner, event, amount, currency and offer; never trust redirect. |
| Organizer subscription | Separate account entitlement and period from event-pass purchase. Require authoritative verified provider state and approved invoice/payment evidence. Apply cancellation, expiry, delinquency and refund rules server-side. Do not revoke existing guest responses or customer data on lapse. |
| Lifecycle processing | Dedicated signed platform webhook secret and gated environment; idempotent event ledger, signature validation, provider API version pin, duplicate/out-of-order event reconciliation from authoritative state. Current Stripe connected-account ticket webhook must not be reused for platform billing. |
| Paid feature enforcement | Check current entitlement and event ownership in server/DB operations, not plan UI or untrusted profile claims. Keep no-charge features usable; atomic quota accounting and delivery consent/cost caps. |
| Recovery and audit | New ledgers require classification in recovery inventory, rollback fixtures, cross-account access tests, synthetic signed callback replay, reconciliation and verified restore before activation. |

References for later implementation: https://docs.stripe.com/billing/subscriptions/webhooks and https://docs.stripe.com/webhooks. The provider's subscription item billing-period fields changed in Basil; verify exact selected API version and payload before designing reconciliation (https://docs.stripe.com/changelog/basil/2025-03-31/deprecate-subscription-current-period-start-and-end). No Stripe products, price IDs or subscriptions have been created.
