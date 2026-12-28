-- Capability-scoped sandbox status, and organizer-only aggregate dashboard.
-- No actual sandbox account is created or enabled by this migration.
create function public.stripe_test_available(p_store_hash text) returns boolean
language sql security invoker set search_path='' as $$
 select exists(select 1 from public.ticket_storefronts s join public.events e on e.id=s.event_id
 join public.stripe_test_accounts a on a.owner_id=e.owner_id
 where s.token_hash=p_store_hash and e.status='published' and e.starts_at>now()+interval '1 hour' and a.enabled)
$$;
create function public.stripe_test_receipt(p_hash text) returns jsonb
language sql security invoker set search_path='' as $$
 select jsonb_build_object('mode','stripe_test','title',e.title,'event_status',e.status,'type_name',r.name,
 'quantity',r.quantity,'total_cents',r.total_cents,'state',case when r.state='held' and r.held_until<=now() then 'expired' else r.state end,
 'tickets',case when r.state='paid' then coalesce((select jsonb_agg(jsonb_build_object('code',k.id,'checked_in',k.checked_in_at is not null) order by k.id)
 from public.event_tickets k where k.order_id=r.order_id),'[]'::jsonb) else '[]'::jsonb end)
 from public.stripe_test_reservations r join public.events e on e.id=r.event_id where r.token_hash=p_hash
$$;
create function public.stripe_test_dashboard(p_event uuid,p_owner uuid) returns jsonb
language sql security invoker set search_path='' as $$
 select jsonb_build_object(
 'account_ready',exists(select 1 from public.stripe_test_accounts a where a.owner_id=e.owner_id and a.enabled),
 'paid_cents',coalesce((select sum(total_cents) from public.stripe_test_reservations where event_id=e.id and state='paid'),0),
 'fee_cents',coalesce((select sum(fee_cents) from public.stripe_test_reservations where event_id=e.id and state='paid'),0),
 'paid_orders',(select count(*) from public.stripe_test_reservations where event_id=e.id and state='paid'),
 'pending_orders',(select count(*) from public.stripe_test_reservations where event_id=e.id and (state in ('creating','open') or (state='held' and held_until>now()))),
 'review_orders',(select count(*) from public.stripe_test_reservations r where r.event_id=e.id and (r.state='review' or exists(select 1 from public.stripe_test_events x where x.reservation_id=r.id and x.result like 'review%'))),
 'recent',coalesce((select jsonb_agg(jsonb_build_object('quantity',x.quantity,'total_cents',x.total_cents,'state',case when x.state='held' and x.held_until<=now() then 'expired' else x.state end,'created_at',x.created_at) order by x.created_at desc,x.id desc)
 from (select * from public.stripe_test_reservations where event_id=e.id order by created_at desc,id desc limit 50) x),'[]'::jsonb))
 from public.events e where e.id=p_event and e.owner_id=p_owner
$$;
revoke all on function public.stripe_test_available(text),public.stripe_test_receipt(text),public.stripe_test_dashboard(uuid,uuid) from public,anon,authenticated;
grant execute on function public.stripe_test_available(text),public.stripe_test_receipt(text),public.stripe_test_dashboard(uuid,uuid) to service_role;
