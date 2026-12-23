-- Read-only catalog regression for a disposable migrated database.
-- No policies, grants or customer records are changed.
begin read only;
do $$
declare t record; f record; col record; role_name text;
begin
 if (select count(*) from pg_class c join pg_namespace n on n.oid=c.relnamespace
     where n.nspname='public' and c.relkind in ('r','p')) < 25 then
  raise exception 'Missing application tables';
 end if;
 for t in select c.oid,c.relname,c.relrowsecurity from pg_class c
  join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind in ('r','p')
 loop
  if not t.relrowsecurity then raise exception 'RLS disabled: %',t.relname;end if;
  foreach role_name in array array['anon','authenticated'] loop
   if role_name='authenticated' and t.relname='events' then
    if not has_table_privilege(role_name,t.oid,'SELECT')
       or has_table_privilege(role_name,t.oid,'INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER') then
     raise exception 'Unexpected event table grants';
    end if;
    for col in select attnum,attname from pg_attribute where attrelid=t.oid and attnum>0 and not attisdropped loop
     if has_column_privilege(role_name,t.oid,col.attnum,'INSERT') is distinct from
       (col.attname=any(array['title','slug','description','venue','starts_at','timezone'])) then
      raise exception 'Unexpected event insert grant: %',col.attname;
     end if;
     if has_column_privilege(role_name,t.oid,col.attnum,'UPDATE') is distinct from
       (col.attname=any(array['title','slug','description','venue','starts_at','timezone','status','access_mode','template_id','accent_color','font_key','cover_path','shared_max_guests'])) then
      raise exception 'Unexpected event update grant: %',col.attname;
     end if;
    end loop;
   elsif has_table_privilege(role_name,t.oid,'SELECT,INSERT,UPDATE,DELETE,TRUNCATE,REFERENCES,TRIGGER')
      or has_any_column_privilege(role_name,t.oid,'SELECT,INSERT,UPDATE,REFERENCES') then
    raise exception 'Unexpected direct access: % on %',role_name,t.relname;
   end if;
  end loop;
 end loop;
 -- Extension-owned routines are not managed by our migrations.
 for f in select p.oid,p.proname,p.prosecdef,p.proconfig from pg_proc p
  join pg_namespace n on n.oid=p.pronamespace
  where n.nspname='public' and not exists(select 1 from pg_depend d
   where d.classid='pg_proc'::regclass and d.objid=p.oid and d.deptype='e')
 loop
  if has_function_privilege('anon',f.oid,'EXECUTE') or has_function_privilege('authenticated',f.oid,'EXECUTE') then
   raise exception 'Client executable routine: %',f.proname;
  end if;
  if f.prosecdef and not coalesce(f.proconfig @> array['search_path=""'],false) then
   raise exception 'Definer routine search path not locked: %',f.proname;
  end if;
 end loop;
 for t in select c.oid,c.relname,c.relkind from pg_class c join pg_namespace n on n.oid=c.relnamespace
  where n.nspname='public' and c.relkind in ('v','m','S')
    and not exists(select 1 from pg_depend d where d.classid='pg_class'::regclass and d.objid=c.oid and d.deptype='e')
 loop
  foreach role_name in array array['anon','authenticated'] loop
   if t.relkind='S' then
    if has_sequence_privilege(role_name,t.oid,'USAGE,SELECT,UPDATE') then raise exception 'Client sequence access: %',t.relname;end if;
   elsif has_table_privilege(role_name,t.oid,'SELECT,INSERT,UPDATE,DELETE')
      or has_any_column_privilege(role_name,t.oid,'SELECT,INSERT,UPDATE,REFERENCES') then
    raise exception 'Client view access requires explicit review: %',t.relname;
   end if;
  end loop;
 end loop;
 if not has_sequence_privilege('service_role','public.notice_consent_audit_id_seq','USAGE')
    or not has_sequence_privilege('service_role','public.notice_consent_audit_id_seq','SELECT') then
  raise exception 'Consent audit service grant missing';
 end if;
 if not exists(select 1 from storage.buckets where id='event-covers' and public=false) then
  raise exception 'Event cover storage is missing or public';
 end if;
end $$;
rollback;
