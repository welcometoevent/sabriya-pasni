# Legacy retirement — commercial transition

Status: staged only, not deployed.

- The original tracked source at main commit d0c9ea0d81864fb657a7d85a61ca4db3db842a4e was privately archived and all 13 tracked files were verified against their Git blob hashes. The archive includes the invitation artwork. It is not part of the commercial tree.
- This development change removes legacy family-specific invitation/admin routes, old spreadsheet integrations and family-specific social assets from the proposed commercial tree. The generic homepage is repositioned for business, community and private events. The production homepage and historic branches remain unchanged.
- The archive is a source snapshot, NOT a Supabase guest database export or a full Git history backup. Do not delete guest data or retire production access until the owner verifies a private export and backup.
- Before production release: inventory legacy database policies and private data; export RSVP records through authorized administration to private storage, verify the export, remove legacy public routes and review public repository history, branches, releases, caches and social previews for personal information. Decide whether to create a clean private commercial repo and repoint deployment or use a reviewed history cleanup. Public Git history is not erased by removing files in a new commit. Do not force-push or change repository visibility without an explicit owner-approved migration plan.
- Never copy historical guest data into commercial staging/test fixtures. Keep the legacy application archive private. Real notification sending and commercial launch remain disabled pending staging acceptance.
