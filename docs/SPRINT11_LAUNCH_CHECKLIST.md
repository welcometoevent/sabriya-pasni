# Welcome To Event — final MVP release checklist

Roadmap frozen at Sprint 11. This is release verification, not an additional feature-development roadmap. Correct release-blocking defects inside Sprint 11; defer optional enhancements until post-launch.

## Scope

Initial commercial release candidate: free organizer accounts, invitation design, private and shared guest links, RSVP and attendance tracking, manual sharing and existing organizer controls. Keep paid platform plans, real paid ticketing and SMS disabled; retain mock/sandbox tooling only in private staging. Live email remains separately gated by actual delivery, consent, suppression, capacity, operational scheduling and owner approval; manual invite sharing is sufficient for free MVP. Do not advertise unavailable functionality as enabled. A free public beta also requires privacy, support, security and data-preservation gates below.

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
5. Complete approved policy/support, retention/fulfillment workflow, perimeter/security review and recovery readiness; verify safe customer-facing copy and disabled live features. Document go/no-go and evidence. If any blocking item fails, fix within this sprint or defer public release; never claim completed recovery or compliance without evidence.
6. Obtain explicit owner approval for the exact production target and release scope. No paid service, live payment activation, DNS change or production deployment without separate approval. Deploy approved production artifact/configuration and run synthetic smoke, verify observability and fix-forward/stop conditions. Final report must distinguish public MVP availability from unavailable provider features.

Optional post-launch backlog (not release blockers for a free MVP): live SMS, paid ticketing, premium subscriptions, additional invitation designs and advanced features. Do not build these merely to prolong launch.
