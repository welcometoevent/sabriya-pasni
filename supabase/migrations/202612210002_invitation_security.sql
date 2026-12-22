-- Server-only token operations: no browser grants to invitation/RSVP tables.
-- Serialize submissions with invitation revocation and event publication changes.
create function public.submit_platform_rsvp(p_hash text,p_name text,p_attending boolean,p_count integer)
returns boolean language plpgsql security invoker set search_path='' as $$
declare i public.invitations%rowtype;
begin
 select inv.* into i from public.invitations inv
 join public.events ev on ev.id=inv.event_id
 where inv.token_hash=p_hash and inv.revoked_at is null
 and inv.expires_at>now() and ev.status='published'
 for update of inv,ev;
 if not found then return false; end if;
 if p_count is null or p_attending is null or p_name is null or
    length(btrim(p_name)) not between 1 and 120 or p_count<0 or p_count>i.max_guests
    or (p_attending and p_count<1) or (not p_attending and p_count<>0)
 then return false; end if;
 insert into public.event_rsvps(event_id,invitation_id,guest_name,attending,guest_count)
 values(i.event_id,i.id,p_name,p_attending,p_count)
 on conflict(invitation_id) do update set guest_name=excluded.guest_name,
 attending=excluded.attending, guest_count=excluded.guest_count, updated_at=now();
 return true;
end;
$$;
revoke all on function public.submit_platform_rsvp(text,text,boolean,integer) from public,anon,authenticated;
grant execute on function public.submit_platform_rsvp(text,text,boolean,integer) to service_role;

-- Durable per-minute global and caller limits. Global bucket serializes admission;
-- bounded cleanup avoids indefinite growth from random invalid token hashes.
create table public.platform_rate_buckets (
 bucket text not null, window_start timestamptz not null, hits integer not null,
 primary key(bucket,window_start)
);
alter table public.platform_rate_buckets enable row level security;
revoke all on public.platform_rate_buckets from public,anon,authenticated;
grant all on public.platform_rate_buckets to service_role;
create function public.platform_admit(p_bucket text,p_limit integer)
returns boolean language plpgsql security invoker set search_path='' as $$
declare t timestamptz:=date_trunc('minute',now()); g integer; n integer;
begin
 if p_bucket is null or p_bucket !~ '^(guest|owner):[a-f0-9-]{36,64}$'
 or p_limit is null or p_limit not between 1 and 120 then return false; end if;
 insert into public.platform_rate_buckets values('global',t,1)
 on conflict(bucket,window_start) do update set hits=public.platform_rate_buckets.hits+1
 where public.platform_rate_buckets.hits<600 returning hits into g;
 if g is null then return false; end if;
 insert into public.platform_rate_buckets values(p_bucket,t,1)
 on conflict(bucket,window_start) do update set hits=public.platform_rate_buckets.hits+1
 where public.platform_rate_buckets.hits<p_limit returning hits into n;
 if g=1 then delete from public.platform_rate_buckets where window_start<t-interval '2 minutes'; end if;
 return n is not null;
end;
$$;
revoke all on function public.platform_admit(text,integer) from public,anon,authenticated;
grant execute on function public.platform_admit(text,integer) to service_role;
