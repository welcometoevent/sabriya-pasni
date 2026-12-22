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
