# Sprint 9A — security and recovery acceptance
Status: staging-only security remediation and disposable CI recovery rehearsal. No production deployment or access to family RSVP records.

## Security evidence
- Hosted staging audit: all 25 public application tables have RLS. Browser roles have no direct service-only table access or application routine execution. Event access is owner-constrained; creation and update grants are restricted to explicit editable columns. Security-definer application functions have an empty search path. Event-cover storage is private.
- Discovered the consent audit identity sequence inherited default USAGE, SELECT and UPDATE privileges for anon/authenticated. The audit table was protected, but direct sequence reads/advances were unnecessarily allowed. Revoked all privileges for public/anon/authenticated on this one sequence; retained service-role usage/select. Applied only to staging; migration version 20261223150608 was assigned by the hosted migration tool and is recorded verbatim in this branch. Hosted catalog regression passed after remediation.
- CI verifies table and column grants, RLS, application routine execute privileges and locked definer search paths, client view/sequence access and private cover bucket, in addition to existing cross-owner functional fixtures. Future policy expansion requires an explicit reviewed regression update.
- Supabase advisor identified leaked-password protection disabled. Review supported plan/features and existing auth flow before changing security settings. Do not upgrade the plan without approval.

## Recovery rehearsal
Run only in the disposable local Supabase database after all migrations and rollback fixtures. The rehearsal requires explicit local acceptance opt-in, a loopback PostgreSQL URL on port 54322, postgres user and database, and empty auth/users and core event tables. It seeds a fictional organizer/event/invitation/RSVP, writes a data-only logical dump of the three core tables in a temporary private directory, simulates loss of the exact synthetic event, restores in a single transaction, verifies counts and a full-row digest and reruns the access regression. It removes only its own synthetic data on success and always removes the temporary dump. CI runs it before HTTP/browser tests. No hosted database credentials or data are used.

This is **not** a full disaster recovery test. It deliberately excludes auth restoration, other commercial ledgers, storage objects, secrets, configuration, extensions, infrastructure and legacy Pasni records. If it fails, discard the disposable local DB, not a hosted database. Record duration as rehearsal timing only, not a production RTO.

## Remaining gates
- Confirm application-facing password recovery and second-account isolation on hosted staging; independently review rate limits, security headers, dependency integrity, privacy/retention, account deletion and provider permissions.
- Approve a separate private legacy backup/export location and retention policy; authorized export and independently verified restore, including auth/storage/configuration where applicable. Do not move family data into commercial staging.
- Define acceptable recovery time and data loss; exercise a complete restored environment with all providers disabled, verify backups and access controls before public rollout.
- Production deployment, DNS, payment live mode, SMS activation and spending require separate release approval.
