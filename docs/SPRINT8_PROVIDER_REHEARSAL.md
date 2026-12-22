# Sprint 8 — provider rehearsal, not production activation

## Scope
Existing mock event/RSVP, notification and ticket paths are verified in the private hosted rehearsal. Reuse the existing Resend, Twilio, Stripe test-mode handlers, signed callbacks, provider budgets and reservation ledger. No customer or legacy family data is required. Maintain the draft release PR; do not change production or archive data.

## 8A — staging origin readiness
- Exact permitted rehearsal origins: `https://welcometoevent-staging.netlify.app` (current private host) and `https://staging.welcometoevent.com` (future only if independently verified and approved). No arbitrary Netlify subdomain or alternate port is accepted. Supply the current exact origin to the existing configured artifact builder; no post-build substitution required. Origin allowlisting is not a replacement for Netlify access control, separate project identity, explicit provider/DB gates or operator authentication.
- The current hosted artifact and deployed edge functions remain on the previous accepted build unless redeployed explicitly. Require successful CI for the new SHA, clean configured build, private hosting and exact auth/CORS configuration before provider rehearsal. Verify the private staging tester can open the contact proof link and that unauthorized users cannot enter.
- Keep all delivery/Stripe flags disabled. Never put secret provider keys into frontend config or the repository.

## 8B — controlled email first
- Owner must approve a dedicated test provider account, any fees, sender address/domain or DNS changes, and one recipient they control. Do not assume trial permissions, quotas, domain verification, or callback formats; verify current official provider documentation and account state.
- Follow HOSTED_STAGING_SETUP.md Sprint 6D dispatcher controls. Use independent contact and dispatch secrets; retain proof token secret for the lifetime of issued links. Set `WTE_STAGING_DISPATCH_ORIGIN` exactly to the approved private host, provision provider-specific secrets, and allowlist only the hash of the approved test destination. Set explicit minimal daily limits and database policy. Keep SMS disabled.
- Preserve mock testing evidence before enabling the separate staged dispatch mode; never run the mock worker alongside the rehearsal dispatcher. With a fresh synthetic preference revision, send one verification message; tester clicks the link, then schedule one reminder and invoke the dispatcher manually. Confirm persistence of accepted provider ID and signed delivered callback, consent verification, unsubscribe, suppression and rejection of unapproved recipient. Test invalid callback signatures and uncertain results without retrying real messages. Stop and disable gates after controlled rehearsal; do not automatically schedule worker or replay jobs.

## 8C — controlled SMS
- Owner must approve dedicated Twilio account/messaging service, required registration or sender verification, trial restrictions, explicit fees and one controlled test number. Configure signed inbound/status callbacks for exactly the staging project and messaging service; verification, STOP, no duplicate/ambiguous resend, unit/cost allowances and recipient control are acceptance gates. Do not use anyone's family phone number.
- Exercise a single verification and reminder only within the approved limit; confirm opt-out and provider suppression. Disable stage gates upon completion. No commercial SMS rollout authorized.

## 8D — Stripe test checkout
- Owner-approved Stripe test environment only, dedicated connected account mapping, test secret and webhook signing secret, exact staging return origin. No live keys/accounts, external payout or real customer charge. Reuse existing Stripe test-mode reservation, checkout, signed webhook, order/reconciliation, QR and check-in flows.
- Verify success, failure/expiration, duplicate callback, cancellation/refund handling defined by the existing sandbox, capacity release, and admission integrity. Real payments, fees, refunds/disputes and tax obligations remain separate business and release decisions.

## Open release gates
- Sprint 7 residual: actual signup/confirmation/password recovery, two-account HTTP isolation, camera check-in, manual backup/restore and separate verified legacy archive recovery, leaked-password protection review, monitoring schedule.
- Production readiness and actual provider economics/contract, messaging registration/consent, sender authentication, privacy and retention, security review and owner launch approval. Consider free-event-only first release if real payment or messaging acceptance remains blocked. No live payment or outbound provider traffic enabled by Sprint 8A.
