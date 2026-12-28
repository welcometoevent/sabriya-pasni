# Welcome To Event — production release gates and operating runbook

Status: engineering checkpoint only. Main remains the original production baseline; hosted staging exists with limited synthetic provider rehearsals. No commercial production release approval. This is not a claim of regulatory compliance or completed independent security assessment.

## Environment separation and release order

1. Preserve the legacy site and private source archive. Inventory the existing database, guest records, policies, public assets, repo history and hosting settings. Take an authorized encrypted export of legacy records and access controls; verify record counts and restore to a dedicated private test environment. Record backup location and who can access it, not guest data or credentials. Never use those records in development.
2. Provision a separate hosted staging project and staging domain only after owner approval. Use synthetic accounts, exact HTTPS CORS/auth redirect origins, unique project secrets and separate provider test accounts. Never link migrations or a reset command to production. The isolated GitHub test runner is not a hosted stage.
3. Rehearse every migration from a verified backup/clone; check RLS and cross-owner access, release-gate assertions, domain/auth configuration, rollback and restoration. Establish recovery objectives with the owner and run a timed recovery drill. No irreversible schema rollback or production reset.
4. Before any commercial public sign-up: test real confirmation/recovery, access revocation, limits under concurrency, dependency security and hosting response headers (CSP, HSTS, frame restrictions, referrer and cache controls). Pin/review CDN and build-time dependencies; verify actual browser network requests and no token leakage. Apply upstream DDoS/rate-limit protection to API and Auth; current database limits are not an edge firewall. Document accessibility and physical QR camera acceptance. Review retention/deletion, privacy/terms, support/refunds, notification consent and billing with appropriate advisors.
5. Real email/SMS remains blocked on verified contact ownership, scoped invitation/preference capability, provider callback authenticity and global suppression, opt-out and bounce behavior, cost limits, registration/domain verification, scheduling and controlled recipients. Mock email/SMS cannot be reported as delivered. Do not activate a provider until acceptance and explicit approval.
6. Real Stripe sandbox remains blocked on account onboarding and staging HTTPS origin; validate card test flow, webhook replay/outage, ambiguous creations and expired sessions, refunds/disputes and reconciliation. Confirm fee/tax/payout policy. Current source rejects live keys and never issues live tickets. Paid commercial release needs separately reviewed live implementation; launch free events first only if approved.
7. Stage go/no-go: verify exact commit and workflow, hosted acceptance, recovery drill, privacy/legacy review, active monitoring, provider gates, configuration and owner approval. Keep public config blank until the intended isolated target is deliberately configured. Review the release diff and production migration plan before merge/deploy.
8. Release observation: record deployment SHA, migration version, smoke-test organizer and guest using synthetic accounts, verify no live notifications or charges until specifically approved. Keep the last known-good frontend artifact and tested database recovery plan. Stop rollout on auth/tenant isolation, privacy, payment mismatch or unexplained error.

## Operational status (server only)

The `ops-status` Edge Function is disabled unless supplied a distinct random 32+ character `WTE_OPS_SECRET`; it must differ from `WTE_NOTIFICATION_WORKER_SECRET`. Configure only through the environment's secret manager. Never put it in client code, screenshots, logs, commits or chat. The endpoint is POST, authenticated by bearer secret, no public CORS, no customer or provider identifiers returned. Poll at a modest operational cadence from a trusted runner; no polling schedule or external monitoring service has been configured.

Response is aggregate counts only: due mock schedules/jobs, stale mock leases, failed jobs, active sandbox holds, ambiguous checkout creates, overdue open sessions, review-required reservations and minute admission counters. HTTP 401 means absent/wrong secret; 503 means snapshot unavailable. Do not interpret a successful response as full system health or live payment readiness.

Suggested triage (initial defaults, adjust after staging load measurements):
- Any ambiguous create, overdue session or review-required reservation: investigate provider evidence and account/session/amount match. Keep capacity held unless authoritative provider expiry is confirmed; never manually issue paid tickets based on browser return. No automatic recovery worker or sandbox refund endpoint currently exists.
- Stale leases or growing due backlog: check scheduler/worker availability, retry/eligibility decisions. Never bypass consent or switch from mock mode as a remediation shortcut.
- Failed jobs: inspect sanitized error class and fix cause; never expose guest destinations or resend indiscriminately.
- Repeated admission saturation or 429: review perimeter traffic and capacity; do not simply increase limits. The fixed auth and sandbox lanes are shared budgets and can be saturated by abusive callers. Add external perimeter protection before public launch.
- Credential/security incident: disable relevant feature, secure evidence without guest PII, rotate affected secret, revoke sessions/capabilities as appropriate, verify access and restore from known-good release. Escalate to owner and appropriate response contact.

## Mandatory launch evidence tracker (Sprint 9E review, 2026-12-23)

| Gate | Evidence required | Current status |
|---|---|---|
| Isolated CI | unit, DB, local HTTP and browser | 10B passed in isolated run 51513010559; 10C acceptance pending |
| Hosted staging | dedicated domain/project, real auth and network checks | separate project and hosted staging exist; latest frontend and Edge deployment, real hosted auth and headers pending |
| Backup/restore | legacy export, verified private restore, recovery exercise | synthetic core RSVP restore passed; legacy database export/full restore and storage/Auth coverage pending |
| Threat model + independent security review | auth, tenant isolation, service secrets, abuse and dependency tests | catalog access and isolation regressions passed; perimeter and independent review open |
| Provider sandbox | controlled Stripe and notification acceptance | allowlisted email and Stripe sandbox happy path previously verified; SMS, replay/outage and reconciliation gates open |
| Privacy/legal/operations | retention/deletion, terms, consent, support, fees/tax/refund policy | open |
| Production release | explicit owner approval, reviewed config and rollback plan | blocked |

No secret values or guest data belong in this document.

See [Sprint 9E recovery scope and staged release checklist](SPRINT9E_RECOVERY_RELEASE.md) for the explicit table inventory, restore boundaries and owner decisions.

The roadmap is frozen at Sprint 11. See [final MVP release checklist](SPRINT11_LAUNCH_CHECKLIST.md) for observed hosted preflight and remaining release gates; optional paid features do not expand the pre-launch sprint count.
