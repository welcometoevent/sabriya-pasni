-- Sprint 2: apply after foundation migrations, on disposable staging only.
alter table public.events
 drop constraint events_access_mode_check,
 add constraint events_access_mode_check check(access_mode in ('invite_only','shared_link')),
 add column template_id text not null default 'classic' check(template_id in ('classic','summit','garden','celebration','midnight')),
 add column accent_color text not null default '#86536b' check(accent_color ~ '^#[0-9a-fA-F]{6}$'),
 add column font_key text not null default 'serif' check(font_key in ('serif','sans','modern')),
 add column cover_path text check(cover_path is null or cover_path ~ ('^'||id::text||'/[a-f0-9-]{36}\.(jpg|png|webp)$')),
 add column shared_max_guests integer not null default 5 check(shared_max_guests between 1 and 30);
grant update(access_mode,template_id,accent_color,font_key,cover_path,shared_max_guests) on public.events to authenticated;

-- Private media bucket. Authenticated organizers can only access their own
-- event folder, with randomly named objects. Guests receive short-lived signed URLs.
insert into storage.buckets(id,name,public,file_size_limit,allowed_mime_types)
 values('event-covers','event-covers',false,5242880,array['image/jpeg','image/png','image/webp']);
create policy event_cover_owner_read on storage.objects for select to authenticated
 using(bucket_id='event-covers' and exists(select 1 from public.events e where e.id::text=split_part(name,'/',1) and e.owner_id=(select auth.uid())));
create policy event_cover_owner_insert on storage.objects for insert to authenticated
 with check(bucket_id='event-covers' and name ~ '^[a-f0-9-]{36}/[a-f0-9-]{36}\.(jpg|png|webp)$'
 and exists(select 1 from public.events e where e.id::text=split_part(name,'/',1) and e.owner_id=(select auth.uid())));
create policy event_cover_owner_delete on storage.objects for delete to authenticated
 using(bucket_id='event-covers' and exists(select 1 from public.events e where e.id::text=split_part(name,'/',1) and e.owner_id=(select auth.uid())));

alter table public.invitations add column source text not null default 'household' check(source in ('household','shared'));
create table public.event_share_links (
 event_id uuid primary key references public.events(id) on delete cascade,
 token_hash text not null unique check(token_hash ~ '^[a-f0-9]{64}$'),
 expires_at timestamptz not null
);
alter table public.event_share_links enable row level security;
revoke all on public.event_share_links from public,anon,authenticated;
grant all on public.event_share_links to service_role;

-- Disabling shared access or publishing state invalidates the former shared link
-- so re-enabling access does not unexpectedly reactivate a previously issued link.
create function public.invalidate_share_link() returns trigger
 language plpgsql security definer set search_path='' as $$
begin
 if (new.status<>'published' or new.access_mode<>'shared_link') then
  delete from public.event_share_links where event_id=new.id;
 end if;
 return new;
end;
$$;
revoke all on function public.invalidate_share_link() from public,anon,authenticated;
create trigger invalidate_share_link after update of status,access_mode on public.events
 for each row execute function public.invalidate_share_link();

-- Retry-safe RSVP creation. Each browser generates a private response token;
-- the server stores only its hash. A shared event token never reads other RSVPs.
create function public.submit_shared_rsvp(p_share_hash text,p_response_hash text,p_name text,p_attending boolean,p_count integer)
 returns boolean language plpgsql security invoker set search_path='' as $$
declare ev public.events%rowtype; inv public.invitations%rowtype;
begin
 if p_response_hash is null or p_response_hash !~ '^[a-f0-9]{64}$'
    or p_response_hash=p_share_hash or p_name is null or length(btrim(p_name)) not between 1 and 120
    or p_attending is null or p_count is null or p_count<0
    or (p_attending and p_count<1) or (not p_attending and p_count<>0) then return false; end if;
 -- Lock event first, then share row; same order as invalidation trigger.
 select e.* into ev from public.events e
 where e.id=(select event_id from public.event_share_links where token_hash=p_share_hash)
 and e.status='published' and e.access_mode='shared_link' for update;
 if not found or p_count>ev.shared_max_guests then return false; end if;
 perform 1 from public.event_share_links where event_id=ev.id and token_hash=p_share_hash and expires_at>now() for update;
 if not found then return false; end if;
 insert into public.invitations(event_id,household_name,token_hash,max_guests,expires_at,source)
 values(ev.id,p_name,p_response_hash,ev.shared_max_guests,greatest(now(),ev.starts_at)+interval '7 days','shared')
 on conflict(token_hash) do nothing;
 select * into inv from public.invitations where token_hash=p_response_hash and event_id=ev.id and source='shared'
 and revoked_at is null and expires_at>now() for update;
 if not found or p_count>inv.max_guests then return false; end if;
 insert into public.event_rsvps(event_id,invitation_id,guest_name,attending,guest_count)
 values(ev.id,inv.id,p_name,p_attending,p_count)
 on conflict(invitation_id) do update set guest_name=excluded.guest_name,attending=excluded.attending,guest_count=excluded.guest_count,updated_at=now();
 return true;
end;
$$;
revoke all on function public.submit_shared_rsvp(text,text,text,boolean,integer) from public,anon,authenticated;
grant execute on function public.submit_shared_rsvp(text,text,text,boolean,integer) to service_role;

-- Issue/rotate links with owner and lifecycle checks at the write boundary.
create function public.rotate_event_share(p_event uuid,p_owner uuid,p_hash text)
 returns timestamptz language plpgsql security invoker set search_path='' as $$
declare ev public.events%rowtype; expiry timestamptz;
begin
 select * into ev from public.events where id=p_event and owner_id=p_owner
 and status='published' and access_mode='shared_link' for update;
 if not found or p_hash is null or p_hash !~ '^[a-f0-9]{64}$' then return null; end if;
 expiry:=greatest(now(),ev.starts_at)+interval '7 days';
 insert into public.event_share_links(event_id,token_hash,expires_at) values(ev.id,p_hash,expiry)
 on conflict(event_id) do update set token_hash=excluded.token_hash,expires_at=excluded.expires_at;
 return expiry;
end;
$$;
revoke all on function public.rotate_event_share(uuid,uuid,text) from public,anon,authenticated;
grant execute on function public.rotate_event_share(uuid,uuid,text) to service_role;
