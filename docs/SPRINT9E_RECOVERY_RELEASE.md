# Sprint 9E — recovery scope and staged release checklist

Status: read-only inventory and recovery planning. Not a production backup, restore or release authorization. Staging holds synthetic data only. The legacy family archive remains private and separate.

## Recovery scope contract

| Data class | Tables / assets | Recovery treatment |
|---|---|---|
| Event and invitation | events, invitations, event_rsvps, invitation_deliveries, event_share_links | Preserve relationships, access settings, expiries and statuses; verify counts, integrity and tenant isolation. |
| Notifications and consent | notification_preferences, notification_suppressions, notification_schedules, notification_jobs, notice_consent_audit, notice_contact_capabilities, notice_provider_attempts, notice_provider_events, notice_staging_dispatches | Preserve consent and suppression and delivery evidence. Freeze sending and worker scheduling before restoring; distinguish accepted/delivered/unknown jobs, reconcile external provider state before any reactivation. Do not automatically replay jobs or regenerate capabilities. Verify identity sequence after restoration. |
| Ticket and payment ledger | ticket_storefronts, ticket_types, ticket_orders, event_tickets, stripe_test_reservations, stripe_test_events | Preserve inventory and check-ins, reservations, verified provider events and order links. Freeze checkout and webhooks during restore; reconcile provider state and idempotency before resuming. Do not create or refund payment based solely on restored state. |
| Platform subscription sandbox | platform_billing_test_customers, platform_billing_test_attempts, platform_billing_test_events | Preserve owner-to-customer binding, immutable attempts, unique session/subscription IDs and event receipts. Freeze all billing calls and reconcile provider state; no automatic checkout replay or grant on restore. |
| Account privacy | account_privacy_requests | Preserve latest request IDs and status; never treat an intake record as fulfillment permission. |
| Provider/test configuration | notice_provider_limits, notice_staging_policy, notice_staging_recipients, stripe_test_accounts, platform_billing_test_offers | Inventory and restore only after review. Keep all delivery/checkout gates disabled and regenerate environment-specific configuration. Do not blindly restore recipient allowlists or account mappings across environments. |
| Transient admission | platform_rate_buckets | Not a durable customer ledger; do not replay historical minute counters. Retain relevant aggregate operational evidence separately if needed; start service with upstream protection and verified limits. |
| Auth and storage | auth schema, roles, grants/policies, storage object metadata and actual private cover object bytes | Separate verified recovery procedures; restore and verify auth identities and authorize sessions as appropriate. DB-only backups do not restore object bytes. Verify object checksums, access and expected bucket settings. |
| Configuration and source | Git history and release artifact, migrations, Auth/site settings, host/DNS, provider callbacks, secrets | Record versions and nonsecret configuration; recreate environment-specific secrets from approved secret storage, never from source or backup logs. |

The read-only SQL inventory contract enumerates 30 known application tables in the three table categories (24 durable, 5 configuration, 1 transient), including the new unseeded subscription sandbox ledger. It fails on scope drift, duplicate classifications, missing RLS, or a missing/private-cover bucket mismatch. It is not a full backup or a test of every RLS policy. The previously accepted disposable core RSVP recovery drill covers only events, invitations and RSVP records; other data classes above remain unverified.

## Observed hosted staging evidence (2026-12-23)

Metadata-only audit of the separate staging project: 26 public application tables, none without RLS, one storage bucket and zero public buckets, zero enabled Stripe test accounts and zero privacy request rows. No actual record fields, guest information, secrets, or legacy production data were read. No staging mutation. This is evidence for the current catalog and disabled account mapping only, not proof of complete runtime security or a full recovery.

Supabase documents database backups separately from stored objects, and plan-dependent backup availability. See https://supabase.com/docs/guides/platform/backups. Do not purchase a plan or create another hosted project without owner approval.

## Required recovery exercise before production release

1. Owner chooses private encrypted backup destination, retention and access rights, plus recovery time/data-loss objectives. Confirm which provider backup capability is available on the actual plan.
2. Record exact approved release SHA, staging and production refs, migrations, storage scope, configuration fingerprint (nonsecret) and UTC backup time. Establish a consistent data capture window; prevent writes during an approved cutover if necessary. Back up the legacy environment separately and keep its access unchanged.
3. Restore in a dedicated isolated disposable environment with sending, workers, checkout, webhooks and public access disabled. Recreate environment-specific secrets independently. Confirm database schema, object bytes, RLS and ownership checks; reconcile external provider state without sending or charging.
4. Compare counts, content digests, object checksums, foreign-key integrity, identities/sequences and application journeys using synthetic or explicitly authorized protected data. Record actual restore duration, validation failures and measured data-loss interval. Never upload unredacted dumps or logs to GitHub.
5. Only after owner approval, document cutover and rollback triggers, last-known-good deploy artifact, and recovery operator. If the release is halted, preserve originals and evidence; do not use destructive rollback commands on production.

## Owner decisions and outstanding gates

- Legacy private database export, verified private restore, history/privacy review and approved production transition.
- Full hosted restore rehearsal (including Auth, all durable ledgers and storage bytes); isolated CI is not a substitute.
- Staging frontend/Edge deployment from reviewed SHA, live hosted recovery/confirmation tests, response-header verification and perimeter protection.
- Privacy fulfillment workflow, secure export delivery, retention, cancellation and legal/business policies.
- Test-provider reconciliation and live payment/SMS activation remain separately gated. No new paid service authorized.
