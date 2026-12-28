-- Fixed, service-only admission lanes; preserve original per-owner/guest budget.
-- Fixed auth lanes limit expensive Auth calls even for invalid bearer tokens.
-- Stripe test checkout previously requested an unsupported key, denying every attempt.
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
 if p_bucket !~ '^(guest:[a-f0-9]{64}|owner:[a-f0-9]{8}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{4}-[a-f0-9]{12})$' then return false;end if;
 insert into public.platform_rate_buckets values('global',t,1)
 on conflict(bucket,window_start) do update set hits=public.platform_rate_buckets.hits+1
 where public.platform_rate_buckets.hits<600 returning hits into g;
 if g is null then return false;end if;
 insert into public.platform_rate_buckets values(p_bucket,t,1)
 on conflict(bucket,window_start) do update set hits=public.platform_rate_buckets.hits+1
 where public.platform_rate_buckets.hits<p_limit returning hits into n;
 -- The global cleanup excludes fixed lanes to avoid cross-lane lock cycles.
 if g=1 then delete from public.platform_rate_buckets where window_start<t-interval '2 minutes' and (bucket='global' or bucket like 'guest:%' or bucket like 'owner:%');end if;
 return n is not null;
end;
$$;
-- Read-only incident triage, no customer identifiers, contact details or raw capabilities.
create function public.platform_ops_snapshot() returns jsonb
language sql security invoker set search_path='' as $$
 select jsonb_build_object(
 'observed_at',now(),
 'notifications',jsonb_build_object(
 'mode','mock',
 'due_schedules',(select count(*) from public.notification_schedules where status='scheduled' and due_at<=now()),
 'due_jobs',(select count(*) from public.notification_jobs where status='queued' and due_at<=now()),
 'stale_leases',(select count(*) from public.notification_jobs where status='processing' and lease_until<=now()),
 'failed_jobs',(select count(*) from public.notification_jobs where status='failed')),
 'sandbox',jsonb_build_object(
 'held',(select count(*) from public.stripe_test_reservations where state='held' and held_until>now()),
 'ambiguous_creates',(select count(*) from public.stripe_test_reservations where state='creating' and held_until<=now()),
 'overdue_sessions',(select count(*) from public.stripe_test_reservations where state='open' and checkout_expires_at<=now()),
 'review_required',(select count(*) from public.stripe_test_reservations r where r.state='review' or exists(select 1 from public.stripe_test_events e where e.reservation_id=r.id and e.result like 'review%'))),
 'admission',jsonb_build_object(
 'window_start',date_trunc('minute',now()),
 'guest_owner_requests',coalesce((select hits from public.platform_rate_buckets where bucket='global' and window_start=date_trunc('minute',now())),0),
 'sandbox_requests',coalesce((select hits from public.platform_rate_buckets where bucket='stripe-test:global' and window_start=date_trunc('minute',now())),0)))
$$;
revoke all on function public.platform_ops_snapshot() from public,anon,authenticated;
grant execute on function public.platform_ops_snapshot() to service_role;
