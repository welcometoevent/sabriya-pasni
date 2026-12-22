# Welcome To Event — Sprint 1 checkpoint (2026-12-21)

## Baseline and scope
- Production baseline main: d0c9ea0d81864fb657a7d85a61ca4db3db842a4e.
- Recovered MVP source: feature/platform-mvp at dd3fa08e2df026f6d65210f5fcb3607da1c939e6 (draft PR #1).
- The old branch diverged from main (9 ahead, 43 behind). Selectively adapted its portal, invitation manager, guest UI and SQL/API concepts into new commercial routes. No legacy page, workflow, CNAME, asset or production config is changed.
- No automatic historical data migration, owner assignment, real messages or production deployment.
- Only invite-only mode is exposed. Draft/publish/unpublish and revocation are implemented; editing, shared links, template builder, photo uploads and automated notifications are Sprint 2/3 work.

## Implemented (not live)
- /app/ organizer signup/login/logout, recovery flow and owner-specific draft event creation/list/publish/unpublish; /app/invitations/?event=UUID owner-specific invitation manager; /invite/#TOKEN guest page.
- Source-only disabled config. Local/staging connection must be explicitly configured in app/config.mjs.
- Versioned fresh-staging migrations with RLS, immutable owner column for browser users, service-only invitation/response/delivery tables, composite event/invitation FK, draft/published state and expiration/revocation.
- Edge Function validates organizer JWT using Supabase Auth; verifies event ownership before service queries. Guest requests use random 256-bit tokens, hashes at rest, fragment URLs, limited response fields, atomic RSVP upsert with expiry/publication/revocation/count checks. Per-minute global and caller DB admission limits; no provider secrets or real data.
- CSV formula neutralization and manual copy/email/text sharing. Notification provider integration and persistent safe link recovery are deferred.

## Evidence
- Run from repo root: node --test tests/invitations.test.mjs (21 passing on Node v24.24.0).
- All .mjs files passed node --check.
- Tests use mocked persistence/auth at the HTTP handler boundary; they do NOT prove Postgres RLS, Supabase gateway, real auth flows or browser compatibility.
- tests/database_acceptance.sql is written but NOT executed; requires disposable Supabase/Postgres with auth schema and roles.
- No Supabase CLI, Docker, Deno or psql available in implementation environment. Edge Function TypeScript runtime and database migrations unverified.
- Existing production source preserved by adding files only. Actual browser regression testing pending.
- No CI workflow added yet; existing main-only social preview workflow kept unchanged.

## Staging acceptance (required)
1. Provision a **new disposable local/staging** Supabase project. Do not link the existing production project. The migrations intentionally fail if platform tables already exist; existing staged installations need a separately reviewed inventory and upgrade plan.
2. For local CLI, from repo root run supabase start and supabase db reset ONLY after confirming the local project. Use the CLI-reported local DB URL to run psql -v ON_ERROR_STOP=1 -f tests/database_acceptance.sql.
3. Set app/config.mjs locally to the local/staging HTTPS URL (localhost HTTP supported) and public anon/publishable key only. For hosted stage, set WTE_ALLOWED_ORIGINS to the exact staging origin; configure Auth redirect allowlist and confirmation/recovery mail. Verify function env vars SUPABASE_URL, SUPABASE_ANON_KEY and SUPABASE_SERVICE_ROLE_KEY in the actual runtime; map newer key variables if necessary.
4. Run supabase functions serve invitations locally (config.toml explicitly disables gateway JWT verification for guest tokens; organizer auth is verified by handler).
5. Serve static files with python -m http.server 8000 and visit http://localhost:8000/app/. Use synthetic organizers A/B, confirm email, test recovery, create/publish draft, create/revoke private invitation, submit/update RSVP, test export and mobile views.
6. Verify denied cross-account API and direct RLS queries, invalid/expired/revoked token requests, repeat submissions, limit behavior and legacy marketing/Pasni/admin routes. Check CORS and HTTPS before hosted use.
7. Review global rate-limit capacity and denial-of-service exposure before launch; use gateway rate limiting and abuse monitoring. Add pagination beyond 1000 invitations, event editor and template/media features. Do not enable notifications until consent, suppression, safe reminder-link strategy, provider registration and delivery tests are complete.

## Release gate
Not commercially ready. Branch is a source checkpoint. No merge/deploy/production migration or provider activation until staging verification and owner approval. Keep legacy draft PR #1 unmerged while reviewing this integration branch.

## Commercial-only cleanup checkpoint
The proposed commercial tree now removes legacy invitation/admin pages, family artwork and old spreadsheet scripts after verifying a private tracked-source archive. Generic homepage messaging now includes businesses, community organizations and private hosts while clearly labeling the platform as in development. See LEGACY_RETIREMENT.md. This source cleanup has not been deployed. Guest database export and public history privacy remediation remain required before retiring the original site.

## Sprint 2 — Event editor, templates and sharing (2026-12-21)
Base: commercial cleanup checkpoint 30633492219f4d85af34c149558b58f0914cda00. Sprint 1 staging gates remain open.

Implemented on development branch:
- /app/editor/?event=UUID: edit title, description, venue, event date/time/timezone, access mode and shared RSVP party cap; archive (disables access). Owner RLS and scoped updates remain required.
- Five original reusable designs (Classic, Summit, Garden, Celebration, Midnight), customizable color and typography, desktop/mobile-width preview. The same safe text renderer is used on guest invitation pages. Time-zone conversion rejects DST gaps/ambiguous times rather than silently changing the event.
- Optional JPG/PNG/WebP cover with 5 MB limit, browser file signature checks, event-scoped private bucket policies and short-lived guest signed URLs. No SVG uploads; private orphan media retention/cleanup still needed. Hosted storage integration and image delivery unverified.
- Shared-link access mode: owner-scoped creation/rotation/revocation, hashed capabilities, unpublished/disabled link invalidation, per-guest private response token, transaction-scoped RSVP creation/update. Shared link alone never returns a guest's private RSVP. Existing personal links survive shared-link rotation; archive blocks guest access. Guest retry key is tab-local and removed after a successful response. Multiple devices can make distinct RSVPs via an open shared link; identity verification and broader anti-abuse are later work.
- Manual copy/email/SMS/WhatsApp share buttons; no automated messages sent. Guest list pages of 100, loaded-only totals/search/export clearly identified. Offset paging can shift if new invitations arrive; refresh reconciles it.
- Fresh-staging migration 202612210003_event_design_and_sharing.sql. Additional staging SQL tests in tests/sprint2_database_acceptance.sql.

Evidence:
- node --test tests/*.test.mjs: 38/38 passed, including 21 preceding tests and 17 new tests (design allowlist/text safe rendering, timezone/DST, media metadata, shared tokens/ownership/limits and paging).
- All MJS syntax checks, TypeScript syntax via Node stripTypeScriptTypes (not Deno typecheck), static HTML script/style paths and JS element ID references passed.
- Browser binary is unusable in this environment, so actual mobile/desktop rendering and browser flows still need verification. No disposable Supabase/Deno/Postgres available; all SQL tests and actual API/storage/Auth integration remain unexecuted. Tests of service API handlers use mocked persistence/auth, not real RLS.
- New staging gate: apply all three migrations in a fresh local/staging project, run both SQL acceptance scripts, then test two organizers against DB and API, actual cover upload/sign/delete, all 5 invitations at mobile and desktop widths, date/time editing, shared-link rotate/revoke/unpublish, shared RSVP retry and individual update, guest pagination/CSV and session clearing.
- No deployment, production data migration, real messages or account/provider activation. Do not merge until staging evidence and private legacy database archive/repository privacy review.

Next: Sprint 3 notification job schema, provider-neutral adapters and mock-based scheduling/consent tests. Actual Resend/Twilio configuration, messaging registration and live delivery are later gated steps.

## Sprint 3 — Email and SMS notifications (2026-12-21)
Base: Sprint 2 e0d9688243b7428369efceb0c5cf20fe552c8471. **Mock only; no real delivery.**
- Organizer Notifications screen: choose one or both channels, audience, kind and now or relative reminder timing (7/3/1 days or 2 hours before); bounded aggregate history, cancel schedules, per-channel idempotency keys. API also accepts an absolute UTC due time; UI does not expose it.
- Personal invitation preference page: explicit per-channel opt-in, normalized destination, independent opt-out even after expiry/cancellation/revocation, no contact disclosure. Shared RSVP guests can use the personal response link afterward. Organizer-entered contact fields do not imply consent. Contact ownership verification remains unimplemented; verified_at is never set by guest APIs.
- Migration 004 adds server-only preferences, suppression, schedules, job results, version invalidation, automatic RSVP-change confirmation and event update/cancellation schedules, terminal cancelled/archived states, bounded materialization, eligibility rechecks, leases and retry limits. Only opted-in recipients are eligible. Worker is explicitly mock-only; provider receives neither a real destination nor real invitation link. History distinguishes simulated from delivery. Previously queued stale jobs are suppressed on next worker claim; cancellation schedules are separate from archiving.
- Candidate Resend email and Twilio SMS adapters are isolated, disabled without explicit configuration, tested with fake fetch only; not registered in worker. Candidate secondary HMAC capability derivation is not integrated into data/guest API. Manual initial invitation sharing remains supported.
- Node test suite: 50/50 passed (38 prior + 12 notification tests), including ownership, consent, opt-out, fake provider request shapes, simulated status, worker secret, failure and link validation. Handler persistence/Auth are stubs; SQL acceptance script is written, not executed.
- No Deno/Supabase/Postgres/browser runtime available: migration execution, true RLS, concurrency, worker service, actual browser UX, cron all unverified. No provider account or credentials configured, real notification sent, purchase or production deployment.
- Stage next: apply four migrations only in disposable Supabase; run all three SQL fixtures; serve invitations, notifications, notification-worker locally with exact allowed origin and random 32+ character worker secret held outside source; invoke worker POST manually with bearer secret; verify two-account separation, eligibility, simultaneous workers, retry recovery, cancellation, event edits and history. Then validate actual browser flows. No scheduled cron configured yet.
- Before live sending: verify email/phone ownership and proof of consent, implement signed delivery/STOP/bounce callbacks and global suppression, safe secondary invitation/preferences capability and rotation/revocation, provider acceptance/delivery states and ambiguous-send reconciliation, secret management, quotas/cost controls and abuse testing. Confirm sending-domain DNS, SMS registration/number and provider trial/paid requirements. Begin with controlled test recipients only after approval. The existing legacy database export and privacy review remain release blockers.

## Sprint 4 — staging acceptance and security hardening (2026-12-21)
Base: 921fe987bad5f8ddd395f076f064e9a6934384fc. No production changes.
- Sprint 3 baseline: all 50 tests passed again. Added guarded household invitation issuance (migration 005) checking owner and published status inside a locking database transaction; the response expiry comes from the database. Restrict organizer event INSERT grants to user-editable columns; database supplies system fields. Correct synthetic SQL fixtures to seed fixed IDs as privileged test setup and publish through organizer updates.
- Portal/editor cross-session changes hide prior account UI; editor rechecks session before rendering. Added regression for invitation issuance when event status changes between API check and write.
- Four SQL acceptance fixtures include issued invitation, browser insert defaults, denied direct capability issuance, cross-owner/draft/cancelled writes, and terminal state. **Not executed** in this environment.
- Added local-only real HTTP integration runner (two synthetic authenticated accounts, direct RLS and API checks, private/shared RSVP, notification consent, concurrent mock workers, opt-out, cancellation, cleanup). Explicit opt-in, loopback-only URL, no redirects; no provider or production actions. Guard tests pass. Real integration run **not executed** (local Docker/Supabase/Postgres/Deno unavailable). The checked-in browser config remains blank. Chromium wrapper exists but its executable is missing; mobile and desktop rendering remain **blocked**.
- 54/54 Node tests passed. Static syntax and HTML dependency/ID checks passed. See docs/STAGING_ACCEPTANCE.md for reproducible local acceptance and checklist. No live provider costs or sends; no merge/deploy.
- Sprint 4 implementation and locally feasible verification complete; database, browser and hosted acceptance still open. Do not interpret this as release-ready or move to production. Ticket/payment work can proceed independently with mock adapters only if desired, but staging acceptance should be completed first.

## Sprint 5A — ticketing test-mode checkpoint
Base: 37ecd17a8c67a61d25e7e04129148db2bba069e5; Sprint 4 staging run 50966506803 succeeded (54 tests, database/HTTP, real Chromium and cleanup).
- Added migration 006, separate opt-in test sales storefront capability, 20 bounded categories per event, immutable USD integer prices, quantity/capacity bounds, atomic event-locked reservations, retry-safe order capabilities, free-test or simulated-paid receipts, per-ticket UUID codes and scoped idempotent organizer check-in. Event cancellation/unpublication removes storefront, retains receipts, and prevents check-in. No raw order/sales tokens stored.
- Organizer test ticket studio and mobile buyer flow; revenue is explicitly simulated gross, not real revenue, no fees charged, no payment details requested. Existing RSVP/invitation system preserved.
- 62 local Node tests passed (8 added), new real SQL and browser assertions wired to disposable runner. Actual updated staging run required; local DB/browser not available.
- This is an initial Sprint 5 checkpoint, not full monetization. Remaining: Stripe Connect onboarding/hosted Checkout and verified webhook lifecycle (test then live), explicit fee policy, payouts/refunds/disputes/tax requirements, expiration/holds, receipt delivery, QR rendering and camera scanning, real payment reconciliation, cancellation/refund flow, production release gates. No financial provider account/configuration/charges.

## Sprint 5B — QR check-in, simulated refunds, Stripe test boundary
Base: 6b800897d6da71e3b8244bbbff6e53711a00a125; Sprint 5A staging run 50967740654 succeeded.
- Render scannable versioned UUID-only QR tickets locally in the browser with pinned qrcode-generator; decode images and camera frames locally with pinned jsQR. Manual code fallback remains. Camera is explicitly requested, stops on scan, page exit or session change, and never auto-checks in a ticket. CDN availability and dependency integrity remain release considerations; actual physical camera test still required.
- Migration 007: owner-only full mock order void, no void after any check-in, repeat void idempotent, inventory released, invalidated tickets rejected on check-in, prior receipt marked void. Organizer shows recent test orders and simulated gross/refunds/net. No refund API or actual money moved.
- Added isolated Stripe test-only checkout request builder, fee preview (default zero), transport with explicit gate, sk_test key requirement and injected network transport, connected-account + idempotency header and validated test checkout URL. Added raw-body timestamp/HMAC verification and candidate classification with exact account/session/amount/currency/reservation matching. The module is unregistered and not called by current checkout; tests use fake responses only. No Stripe account, credential, webhook endpoint, external provider call or financial transaction. Before integration: persist server-owned checkout reservation and provider IDs, expiration/reconciliation and durable unique webhook event handling, actual Stripe sandbox Connect account/onboarding and verified test-mode webhook delivery, tax/fees/refund/dispute policy, provider and dependency review. No live mode accepted.
- 70 local unit/handler tests pass. Added sixth SQL fixture and expanded real browser acceptance to scan rendered QR from image and void an unused order. Updated isolated staging run required.

## Sprint 5C — sandbox reservation and reconciliation checkpoint
Base e2d5f66e1db345199f102e4117722f1f6151aeee; Sprint 5B staging run 51073477530 passed all 70 unit tests, six SQL fixtures, local HTTP and Chromium including QR image decoding and simulated refunds.
- Migration 008: service-only sandbox account allowlist, frozen server quote, stock holds shared with existing mock inventory under event lock, five-minute unattempted hold, one-hour provider checkout expiry. Claim before external create, fixed idempotency key, persist unique session, retain capacity on ambiguous requests; release only after independently confirmed provider expiration. Paid fulfillment reuses existing order/ticket/check-in transaction, unique provider event/session/payment intent/order, segregated sandbox accounting, late/conflicting settlement recorded for manual review. Mock refund cannot void sandbox payments; mock receipt never exposes sandbox orders.
- Unregistered server-only lifecycle + Supabase adapter validate signatures, exact account/session/amount/reservation, retrieve current session in connected account before atomic reconciliation, fail closed on mismatched or unavailable provider evidence. No buyer checkout route, webhook route, credentials, provider calls, real transactions, account onboarding or live mode. Fee remains zero pending explicit business policy. Unattempted holds are excluded after expiry; ambiguous attempted holds remain reserved, requiring operator resolution. No public sandbox receipt UI, automated recovery worker, or provider refunds yet.
- 76 Node tests pass locally. Seventh SQL rollback fixture exercises access, shared capacity, claim, binding, confirmed expiration, late payment, duplicate fulfillment, isolated accounting and existing check-in. Full isolated staging rerun required. Real Stripe sandbox account/onboarding, signed test delivery, recovery under connection loss, provider refunds/disputes, fees/tax/payout policy and buyer/organizer UX remain acceptance gates. Production untouched.
