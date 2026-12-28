# Sprint 4 — disposable staging acceptance

**Do not run against production or link the existing Supabase project.** All five migrations and the API/UI tests are intended for a new disposable local Supabase environment using synthetic data. Real notifications remain disabled. No hosted resources or provider purchases are required for this runbook.

## Environment and commands

Prerequisites: Node 22+, Python 3, working Docker/compatible local container runtime, Supabase CLI, PostgreSQL client, working desktop/mobile-capable browser. Begin with a fresh checkout of the integration branch in its own directory. Confirm no production project is linked and no production credentials are present. Start the local project using `supabase start`. Confirm the reported DB host is loopback and the project is disposable. If the local DB needs rebuilding, use `supabase db reset --local` **only after confirming it is disposable**. Never run a linked reset.

1. Run `node --test tests/*.test.mjs` (these are unit/handler tests with stubs, not the live checks).
2. Use the local DB URL reported by the CLI, confirm the host is loopback and port 54322. Use `psql -v ON_ERROR_STOP=1 "$LOCAL_DB_URL" -f tests/database_acceptance.sql`, followed by the same command for `tests/sprint2_database_acceptance.sql`, `tests/sprint3_database_acceptance.sql`, and `tests/sprint4_database_acceptance.sql`. These fixtures use transactions and roll back. Do not run them on a database containing real events.
3. Create a local-only environment file **outside source control** for the Edge Functions with `WTE_ALLOWED_ORIGINS=http://localhost:8000` and a fresh random `WTE_NOTIFICATION_WORKER_SECRET` of 32+ characters. Run `supabase functions serve --env-file /absolute/path/to/local-only.env` in the local project (all three functions). Verify runtime-provided SUPABASE_URL, SUPABASE_ANON_KEY, SUPABASE_SERVICE_ROLE_KEY. Do not copy any key from production.
4. In a second shell, set `WTE_LOCAL_ACCEPTANCE=1`, `WTE_LOCAL_URL=http://127.0.0.1:54321`, `WTE_LOCAL_ANON_KEY`, `WTE_LOCAL_SERVICE_KEY` from the **local** CLI output and the same worker secret. Run `node tests/local-integration.mjs`. The script refuses non-loopback URLs, redirects and absent opt-in. It creates two synthetic accounts and one event and attempts cleanup at the end. Use a fresh isolated database: the worker processes due mock schedules globally. Never paste credentials in chat, commits or logs. If cleanup reports failure, discard the local database.
5. In a temporary local copy only, populate `app/config.mjs` with the loopback API URL and anon/publishable key (never a service key). Serve with `python -m http.server 8000 --bind 127.0.0.1`. Restore the blank configuration before committing. The current checked-in config must remain blank. Verify the pinned CDN JS dependency is accessible in the test browser.

## Browser acceptance checklist (not run in Sprint 4)

- 360/390px phone, 768px tablet, 1440px desktop: navigation, no unintended horizontal page scroll, labels, focus, keyboard-only input, date controls, errors, readable guest cards; invitation-table inner scrolling is intentional.
- Organizer A: sign up/confirm through the local mail catcher, sign in, password reset, create event, publish/unpublish, edit all five invitation templates, upload/sign/remove a synthetic image; verify guest link preview.
- Organizer B in separate browser session: no A events, cannot read/edit A's event, invite list, notification history or storage even with a copied organizer URL. Switch accounts/sign out in another tab and verify private content disappears. Verify network requests don't disclose service-role keys or raw token hashes.
- Personal household and shared guest: submit/modify RSVP; exceed party limit; refresh personal link; reject invalid, rotated, revoked, expired and cancelled links; verify shared URLs do not expose private RSVP data.
- Opt in separately to email and SMS; verify mock-only labels, unverified contact status and independent opt-out, including cancelled event. Queue both channels and inspect counts; double-click/retry; cancel a reminder; move event date; ensure mock worker processes exactly eligible jobs. No actual text/email dispatch.
- Verify guest CSV and share buttons, mobile layout, browser console, page refresh, and session privacy. Check old Pasni/admin URLs only on staging; preserve private archive and do not expose family data.

## Release decision

Record exact commit, environment, all SQL/HTTP/browser test outcomes and any defects. A missing runtime or skipped test is BLOCKED, not PASS. Before commercial launch, complete legacy database backup/export and public history privacy review, hosted staging, provider verification/consent/webhook/STOP/secure link work, cost limits, production migration review and owner approval. No actual provider or deployment should be activated from this runbook.
