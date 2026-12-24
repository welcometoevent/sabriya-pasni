-- Read-only recovery scope contract: every application table must be classified.
-- This is an inventory check, not a restore test or proof of a backup.
begin read only;
do $$
declare
 durable text[]:=array[
  'events','invitations','event_rsvps','invitation_deliveries','event_share_links',
  'notification_preferences','notification_suppressions','notification_schedules','notification_jobs',
  'notice_consent_audit','notice_contact_capabilities','notice_provider_attempts','notice_provider_events',
  'ticket_storefronts','ticket_types','ticket_orders','event_tickets','stripe_test_reservations','stripe_test_events',
  'notice_staging_dispatches','account_privacy_requests','platform_billing_test_customers','platform_billing_test_attempts','platform_billing_test_events'];
 config text[]:=array['notice_provider_limits','notice_staging_policy','notice_staging_recipients','stripe_test_accounts','platform_billing_test_offers'];
 transient text[]:=array['platform_rate_buckets'];
 expected text[];
 actual text[];
 missing text[];
 unexpected text[];
begin
 select array_agg(name order by name collate "C") into expected from unnest(durable||config||transient) as t(name);
 if cardinality(expected)<>(select count(distinct name) from unnest(expected) as t(name)) then
  raise exception 'Duplicate recovery classification';
 end if;
 select array_agg(c.relname::text order by c.relname::text collate "C") into actual
 from pg_class c join pg_namespace n on n.oid=c.relnamespace
 where n.nspname='public' and c.relkind in ('r','p')
  and not exists(select 1 from pg_depend d where d.classid='pg_class'::regclass and d.objid=c.oid and d.deptype='e');
 -- Compare sets, not database-specific ordering/collation of catalog names.
 select array(select unnest(expected) collate "C" except select unnest(coalesce(actual,array[]::text[])) collate "C") into missing;
 select array(select unnest(coalesce(actual,array[]::text[])) collate "C" except select unnest(expected) collate "C") into unexpected;
 if cardinality(missing)>0 or cardinality(unexpected)>0 then
  raise exception 'Recovery inventory drift: missing %, unexpected %',missing,unexpected;
 end if;
 if exists(select 1 from pg_class c join pg_namespace n on n.oid=c.relnamespace where n.nspname='public' and c.relname::text=any(expected) and not c.relrowsecurity) then
  raise exception 'Recovery inventory contains application tables without RLS';
 end if;
 if not exists(select 1 from storage.buckets where id='event-covers' and public=false) then
  raise exception 'Expected private cover bucket missing';
 end if;
end$$;
rollback;
