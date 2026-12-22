# Hosted staging setup — approval required, not provisioned

The isolated CI run produces a downloadable static preview artifact with blank backend configuration. It is NOT a hosted preview; the application needs its own Supabase project and an HTTPS static host. Do not deploy this ZIP to the current production site.

## Owner decisions
- Approve a separate staging project and domain (e.g. staging.welcometoevent.com only after verifying DNS control), and any associated cost. Existing production DNS, GitHub Pages and database remain unchanged.
- Approve dedicated test accounts for Stripe, Resend and Twilio as needed. Use synthetic test users and only explicitly controlled test recipients. No production keys or legacy RSVP records.
- Keep real commercial payment processing disabled; no live Stripe implementation is registered.
- Approve fees, messaging budget, registration/sender domain, privacy and retention requirements before enabling live functionality.

## Rehearsal
1. Download the exact successful workflow artifact; record its SHA from PREVIEW.json. Serve the static files from a dedicated HTTPS host with root paths intact. It excludes CNAME, database files, repository metadata, docs and secrets. A blank app/config.mjs intentionally blocks functional backend access.
2. Create a fresh isolated Supabase environment. Inventory the existing production project separately; never link to it. Apply versioned migrations in the new environment, verify privileges and endpoint runtime, configure auth confirmation and recovery redirects and exact WTE_ALLOWED_ORIGINS. Use only intended staging publishable key in app/config.mjs; never service-role key.
3. Configure separate high-entropy worker/operator secrets in the secret manager. Run mock notifications and existing browser/HTTP acceptance first. Establish backups, restore exercise, security headers, access protection, monitoring and DNS/HTTPS checks.
4. Stripe test mode requires the explicit gate, trusted staging return origin, sk_test key, webhook signing secret and service-managed test connected account mapping. Test against controlled sandbox only.
5. Provider callback configuration is independent of senders:
   - Resend: WTE_RESEND_CALLBACKS_ENABLED=true, WTE_RESEND_WEBHOOK_SECRET; endpoint /functions/v1/notice-provider-webhook/resend. Subscribe to the supported email.sent/delivered/failed/bounced/complained/suppressed events and validate actual payloads.
   - Twilio: WTE_TWILIO_CALLBACKS_ENABLED=true, WTE_TWILIO_AUTH_TOKEN, WTE_TWILIO_ACCOUNT_SID, WTE_TWILIO_SERVICE_SID, exact HTTPS WTE_TWILIO_STATUS_URL and WTE_TWILIO_INBOUND_URL ending in /notice-provider-webhook/twilio-status and /twilio-inbound. Enable Advanced Opt-Out for the dedicated messaging service. START never clears platform suppression automatically. Validate real provider examples against the restricted form parser; it rejects duplicate fields, query strings, missing service/account identity and unsupported payloads. Do not relax these checks without mapping the provider's actual contract.
   - The provider outbox is not wired to a sending worker. Daily reservation limits count attempts, not actual billed dollars/segments; no retries after uncertain submissions. Do not interpret callbacks as sent or delivered until correlated with a persisted outbound message ID and destination. Unknown IDs return retryable status. Use dedicated provider accounts and review unexpected callbacks.
6. Before sending test messages, complete trusted dispatch with proof destination binding, reusable recipient-specific unsubscribe links, secure invitation access, verified preference and fresh lease recheck, provider cost/segment limits, provider status reconciliation and safe recovery. Current mock worker is intentionally unchanged.
7. Obtain owner acceptance of hosted browser, auth/recovery, legacy history privacy/backup, physical QR camera, provider acceptance and release checklist. No automatic production deployment.

Official implementation references: https://resend.com/docs/webhooks/verify-webhooks-requests ; https://docs.svix.com/receiving/verifying-payloads/how-manual ; https://www.twilio.com/docs/usage/security ; https://help.twilio.com/articles/31560110671259-How-to-Track-Opt-Out-Opt-In-and-Help-Messages-Using-the-OptOutType-Parameter . Revalidate real provider contracts and consider official SDK validation before activation.
