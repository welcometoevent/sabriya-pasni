-- Preserve the existing total budget and reserve organizer capacity under guest bursts.
create or replace function public.platform_admit(p_bucket text,p_limit integer)
returns boolean language plpgsql security invoker set search_path='' as $$
declare t timestamptz:=date_trunc('minute',now()); g integer; n integer; max_limit integer;
begin
 if p_bucket is null or p_limit is null or p_limit not between 1 and 120 then return false;end if;
 max_limit:=case p_bucket when 'stripe-test:global' then 60 when 'auth:invitations' then 120 when 'auth:notifications' then 120 when 'auth:ticketing' then 120 else null end;
 if max_limit is not null then
  if p_limit>max_limit then return false;end if;
  insert into public.platform_rate_buckets values(p_bucket,t,1)
  on conflict(bucket,window_start) do update set hits=public.platform_rate_buckets.hits+1
  where public.platform_rate_buckets.hits<p_limit returning hits into n;
  if n=1 then delete from public.platform_rate_buckets where bucket=p_bucket and window_start<t-interval '2 minutes';end if;
  return n is not null;
 end if;
 -- Enforce per-caller maximums even if an adapter accidentally requests more.
 if (p_bucket like 'guest:%' and p_limit>20) or (p_bucket like 'owner:%' and p_limit>60) then return false;end if;
 if p_bucket !~ '^(guest:[a-f0-9]{64}|owner:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$' then return false;end if;
 insert into public.platform_rate_buckets values('global',t,1)
 on conflict(bucket,window_start) do update set hits=public.platform_rate_buckets.hits+1
 -- Reserve the final 120 of the existing 600 shared admissions for authenticated owners.
 -- Counting all earlier traffic against the guest ceiling is conservative; no extra lock or budget.
 where public.platform_rate_buckets.hits < case when p_bucket like 'guest:%' then 480 else 600 end returning hits into g;
 if g is null then return false;end if;
 insert into public.platform_rate_buckets values(p_bucket,t,1)
 on conflict(bucket,window_start) do update set hits=public.platform_rate_buckets.hits+1
 where public.platform_rate_buckets.hits<p_limit returning hits into n;
 -- The global cleanup excludes fixed lanes to avoid cross-lane lock cycles.
 if g=1 then delete from public.platform_rate_buckets where window_start<t-interval '2 minutes' and (bucket='global' or bucket like 'guest:%' or bucket like 'owner:%');end if;
 return n is not null;
end;
$$;
revoke all on function public.platform_admit(text,integer) from public,anon,authenticated;
grant execute on function public.platform_admit(text,integer) to service_role;
