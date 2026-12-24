# Welcome To Event — Sprint 11 commercial release checklist

Roadmap frozen at Sprint 11. This is release verification, not an additional feature-development roadmap. Correct release-blocking defects inside Sprint 11; defer optional enhancements until post-launch.

## Scope

Owner-approved scope (2026-12-24): initial commercial release includes organizer accounts, invitation design, guest links, RSVP, attendance and analytics, email and SMS reminders, free and paid ticketing with QR check-in, and premium subscriptions. SMS, paid ticketing and subscriptions are now release requirements inside Sprint 11, not post-launch backlog items. Do not advertise or enable them until their acceptance gates pass. Do not add pre-launch sprints. No owner approval of specific prices, paid provider commitments, real charges, DNS changes or production deployment has been given by this scope decision.

## Preflight (observed 2026-12-23)

- GitHub isolated run 51513010559 passed 133 unit tests, sixteen SQL fixtures, synthetic core RSVP recovery, local HTTP and Chromium. Sprint 10C revision needs its own successful run.
- Read-only hosted staging inventory: existing dedicated Supabase project has 16 applied migration entries, ending with the consent audit and privacy request migrations. The repository's subsequent organizer-admission reserve migration is not recorded there. Earlier migrations were applied by connector with generated versions; reconcile by known mapping and SQL content rather than reapplying earlier migrations by filename. Do not change the production legacy database.
- Hosted staging has eight active Edge Functions; deployed invitations and notifications versions predate the latest source changes. Verify closure of imports and deploy reviewed changed functions (including shared billing catalog) only against the isolated project. Keep explicit provider and dispatch gates off.
- Netlify staging site welcometoevent-staging.netlify.app reports team-login required for all deploys, with a ready current deploy. Preserve access control and existing domain. Do not equate the current staging deployment with the tested branch SHA; deploy and evidence the exact accepted artifact. No production domain or hosting change in this preflight.
- Previous staged provider rehearsals: allowlisted email delivery and Stripe sandbox happy path accepted. Production enablement, SMS registration, live Stripe and subscription processing are not accepted. The source deliberately contains no live billing route.
- Core synthetic RSVP restore accepted; complete Auth/storage/ledger restoration and private legacy database export/restore are not yet verified.

## Sprint 11 execution order

1. Verify exact accepted commit and isolated CI results; record release candidate SHA. Inspect staging migration history, apply only missing accepted migration using a documented version mapping, verify catalog and RLS (no hosted saturation test); verify all provider gates remain disabled.
2. Deploy changed backend functions to existing staging, package the configured frontend for the exact accepted commit and deploy only to existing team-login-protected Netlify site. Verify auth redirect, HTTP headers, no public indexing, no provider charges, and correct project origin.
3. Hosted synthetic customer smoke: desktop/mobile sign-in, signup/confirmation and recovery, publish and edit a test event, personal and shared links, first RSVP, update/reload, decline and acceptance counts, invalid/revoked capability, foreign organizer denial, sign-out, manual sharing. Test privacy request intake only. Confirm no live email/SMS/payment and no customer data in staging. Record outcomes and remaining blockers.
4. Preserve daughter's original Pasni family history: owner-approved private encrypted backup destination, export and independently verify recovery of the legacy database and relevant source/assets, retain private access. No legacy record deletion, public history rewrite or reuse in staging. Review real production data, separate commercial target and DNS/hosting plan; do not promote staging credentials/artifact to production.
5. Complete approved policy/support, retention/fulfillment workflow, perimeter/security review and recovery readiness; verify safe customer-facing copy and fail-closed provider controls until activation. Document go/no-go and evidence. If any blocking item fails, fix within this sprint or defer public release; never claim completed recovery or compliance without evidence.
6. Obtain explicit owner approval for the exact production target and release scope. No paid service, live payment activation, DNS change or production deployment without separate approval. Deploy approved production artifact/configuration and run synthetic smoke, verify observability and fix-forward/stop conditions. Final report must distinguish tested staging from activated production. If any approved commercial feature remains unavailable, report no-go or request an explicit owner decision to alter release scope.

Optional post-launch backlog: additional invitation designs and advanced features not in the approved commercial scope.


## Sprint 11 evidence — 2026-12-24

- Accepted application SHA: `36829c51baf38944185cac522dd38956c0e97dc6`. CI run 51513762067 passed (133 unit tests, 16 SQL fixtures, synthetic core RSVP restore, HTTP and Chromium). No new application code included in this documentation checkpoint.
- Staging only: migration `20261223160000_wte_reserve_organizer_admission.sql` applied as connector version `20261224053818` / `wte_reserve_organizer_admission`. 17 migration records; service-only execute and 480/600 admissions verified earlier. Invitations v18, notifications v18, ticketing v20 ACTIVE. Stripe test accounts, notice staging policy and provider limit enabled counts all zero.
- Exact accepted application artifact packaged and uploaded to existing Netlify staging. Deploy `6b2cb4799d1e1914629194fe` is current and ready. All deploys still require team login; previous deploy `6b2ac4ddc6939b43f2996646` retained. Archive SHA-256 `a7159c0f9b1963b0b9af9193c6cc57c6952c0c61725ed6958b3aca431d2ab1de`. Hosted browser end-to-end acceptance remains open.
- Legacy Pasni database was observed INACTIVE; verified backup/restore not yet possible. No legacy data or production configuration changed. Before cutover obtain approval for private preservation work and any reactivation cost.

## Commercial completion gates (all within Sprint 11)

| Workstream | Existing functionality to retain | Required before public activation |
|---|---|---|
| Email & SMS | Contact proof, consent audit, suppression, signed staging callbacks, dispatch budgets, controlled email delivery | Registered SMS sender and approved spend; verified controlled custom SMS delivery, STOP and callbacks; email sender/domain and controlled production configuration, scheduling, retry/reconciliation and rate/cost caps. |
| Paid ticketing | Stripe sandbox checkout, capacity reservation, signed callback, QR issuance/check-in | Approved fees/refund/dispute/payout terms; separate reviewed live-mode adapter and account mapping, seller onboarding, reconciliation, expiry, failed/ambiguous payments, duplicate and wrong-account events, refunds/disputes and access isolation. Never merely replace test credentials with live ones. |
| Premium subscriptions | Server-owned beta catalog and three stable product identifiers | Owner approves pricing/limits and offers; implement separate platform billing in sandbox first (customer/price mapping, signed webhook, subscription state, cancellation/expiry, server-authoritative entitlements, replay/idempotency, reconciliation). Do not reuse connected-account ticket webhook for platform billing. |
| Launch readiness | Existing private staging, security checks and synthetic core restore | Latest hosted journey, privacy and retention, legacy archive verification, independent review, production target, observability and release/rollback approval. |

No new prices or provider spending approved. No live transaction or notification to a customer until the relevant acceptance evidence and explicit activation approval. Design and test in private staging; record blockers individually instead of adding sprints.

### Subscription sandbox foundation — Sprint 11

- Separate platform Stripe checkout transport and signed reconciliation-trigger verification implemented, with exact private staging origin, test-key and test-object gates, fixed provider API version, immutable server-supplied price/customer/request binding, provider price validation, platform-only requests (no connected account), and bounded network operations. Narrow paid-period candidate evaluation requires current matching subscription, invoice and item period. Synthetic tests verify invalid prices, foreign objects, live keys/events, stale signatures, tampering, unpaid/expired periods and invalid checkout responses. Candidate eligibility is not a grant; refunds/disputes require separate authoritative verification.
- 139 local unit tests pass (6 new sandbox foundation tests). Uses mocked Stripe responses only. No endpoint, database ledger, paid entitlement, external provider call, actual Stripe product/price/subscription, or deployment. Next: persist service-only mappings and attempts, durable webhook replay/reconciliation, settlement checks, cancellation/portal and server enforcement, then controlled actual sandbox acceptance. Commercial price and feature limits still require owner approval. No provider activation.
- References: https://docs.stripe.com/billing/subscriptions/webhooks ; https://docs.stripe.com/changelog/basil/2025-03-31/deprecate-subscription-current-period-start-and-end ; https://docs.stripe.com/api/invoice-line-item/object?api-version=2025-06-30.basil . Exact pinned API request/response contract remains to be verified with real sandbox responses.

### Platform subscription ledger (Sprint 11)

- Foundation commit `c479b15b6a632e5e99bad43d27ebc66e7bca923c` passed isolated CI run 51527993703. Added migration `20261224100000_platform_billing_test_ledger.sql` with separate service-only, RLS-protected test offers, customers, checkout attempts and signed-event receipt ledger. No seed prices/accounts; no public endpoint, secrets, paid access or provider call. Offer/customer mappings are immutable apart from explicit enable switches; checkout claim is single-use and never creates a replacement attempt on uncertainty. Unique session/subscription binding and deduplicated early events are separate from fulfillment. One-attempt-per-organizer is deliberately conservative until verified closure/reconciliation is implemented.
- Recovery inventory now classifies 30 tables (24 durable, 5 configurations, 1 transient); added rollback-only database fixture (17 SQL fixtures total). 139 local unit tests still pass; SQL and full isolated CI for this revision pending. No hosted migration until accepted.
- Required next: service adapter and authenticated test-only endpoint, verified provider customer creation/mapping, durable reconciliation claims and authoritative settlement/refund/dispute evidence, verified closure/renewal/cancellation and server entitlements, owner-approved plans/price limits and real sandbox checkout. Signed event receipt is not processing completion.
