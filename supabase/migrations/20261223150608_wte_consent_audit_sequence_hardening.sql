-- Restrict consent audit sequencing to trusted database roles.
revoke all on sequence public.notice_consent_audit_id_seq from public, anon, authenticated;
grant usage, select on sequence public.notice_consent_audit_id_seq to service_role;
