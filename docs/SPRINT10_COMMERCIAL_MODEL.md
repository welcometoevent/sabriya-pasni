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

- Successful Sprint 9E CI rerun and hosted staging verification; production and legacy archive remain unchanged.
- Owner-approved pricing, capabilities and limits; privacy/legal, support and cancellation/refund policies.
- Customer usability feedback; accessibility and mobile checks, independent security review, restore rehearsal and provider limits.
- Separately approved commercial rollout and payment/notification activation.
