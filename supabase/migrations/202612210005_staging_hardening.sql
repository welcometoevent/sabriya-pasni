-- Sprint 4: write-boundary ownership and publication check. Disposable stage first.
-- Lock the event before issuing a capability, serializing with publication changes.
create function public.create_platform_invitation(p_event uuid,p_owner uuid,p_name text,p_email text,p_phone text,p_max integer,p_hash text)
 returns table(id uuid,expires_at timestamptz)
 language plpgsql security invoker set search_path='' as $$
declare ev public.events%rowtype;
begin
 select * into ev from public.events e where e.id=p_event and e.owner_id=p_owner and e.status='published' for update;
 if not found or p_name is null or length(btrim(p_name)) not between 1 and 120
 or p_max is null or p_max not between 1 and 30 or p_hash is null or p_hash !~ '^[a-f0-9]{64}$'
 or (p_email is not null and (length(p_email)>254 or p_email !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$'))
 or (p_phone is not null and p_phone !~ '^\+[1-9][0-9]{7,14}$') then return; end if;
 return query insert into public.invitations(event_id,household_name,email,phone,max_guests,token_hash,expires_at)
 values(ev.id,btrim(p_name),p_email,p_phone,p_max,p_hash,greatest(now(),ev.starts_at)+interval '7 days')
 returning invitations.id,invitations.expires_at;
end;
$$;
revoke all on function public.create_platform_invitation(uuid,uuid,text,text,text,integer,text) from public,anon,authenticated;
grant execute on function public.create_platform_invitation(uuid,uuid,text,text,text,integer,text) to service_role;

-- Only the columns required by the event creation form can be supplied by clients.
-- Owner ID, timestamps, generated ID and notification state use database defaults.
revoke insert on public.events from authenticated;
grant insert(title,slug,description,venue,starts_at,timezone) on public.events to authenticated;
