-- Sprint 5B: mock order cancellation and refund accounting. No real money.
alter table public.ticket_orders add column voided_at timestamptz;
create function public.ticket_void_order(p_event uuid,p_owner uuid,p_order uuid)
returns text language plpgsql security invoker set search_path='' as $$
declare o public.ticket_orders%rowtype;
begin
 perform 1 from public.events where id=p_event and owner_id=p_owner for update;
 if not found then return 'unavailable';end if;
 select * into o from public.ticket_orders where id=p_order and event_id=p_event for update;
 if not found then return 'unavailable';end if;
 if o.voided_at is not null then return 'already_voided';end if;
 if exists(select 1 from public.event_tickets where order_id=o.id and checked_in_at is not null) then return 'checked_in';end if;
 update public.ticket_orders set voided_at=now() where id=o.id;
 return 'voided';
end;
$$;
revoke all on function public.ticket_void_order(uuid,uuid,uuid) from public,anon,authenticated;
grant execute on function public.ticket_void_order(uuid,uuid,uuid) to service_role;


create or replace function public.ticket_catalog(p_hash text)
returns jsonb language sql security invoker set search_path='' as $$
 select jsonb_build_object('title',e.title,'starts_at',e.starts_at,'timezone',e.timezone,'venue',e.venue,
 'mode','mock','types',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'price_cents',t.price_cents,
 'remaining',greatest(0,t.capacity-coalesce((select sum(o.quantity) from public.ticket_orders o where o.type_id=t.id and o.voided_at is null),0)))) from public.ticket_types t where t.event_id=e.id and t.active),'[]'::jsonb))
 from public.ticket_storefronts s join public.events e on e.id=s.event_id where s.token_hash=p_hash and e.status='published' and e.starts_at>now()
$$;

create or replace function public.ticket_receipt(p_hash text)
returns jsonb language sql security invoker set search_path='' as $$
 select jsonb_build_object('order_id',o.id,'title',e.title,'event_status',e.status,'starts_at',e.starts_at,'timezone',e.timezone,'type_name',t.name,
 'voided',o.voided_at is not null,'quantity',o.quantity,'total_cents',o.total_cents,'state',o.state,'mode','mock','tickets',
 coalesce((select jsonb_agg(jsonb_build_object('code',k.id,'checked_in',k.checked_in_at is not null) order by k.id) from public.event_tickets k where k.order_id=o.id),'[]'::jsonb))
 from public.ticket_orders o join public.events e on e.id=o.event_id join public.ticket_types t on t.id=o.type_id where o.token_hash=p_hash
$$;

create or replace function public.create_ticket_order(p_store_hash text,p_order_hash text,p_type uuid,p_quantity integer,p_expected_price integer)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare ev public.events%rowtype; t public.ticket_types%rowtype; existing public.ticket_orders%rowtype; issued_id uuid; sold bigint;
begin
 if p_order_hash is null or p_order_hash!~'^[a-f0-9]{64}$' or p_quantity is null or p_quantity not between 1 and 10 or p_expected_price is null then return null;end if;
 -- Retrying a prior submission may recover receipt only if the exact request matches.
 select * into existing from public.ticket_orders where token_hash=p_order_hash;
 if found then
  if existing.type_id=p_type and existing.quantity=p_quantity and existing.unit_cents=p_expected_price then return public.ticket_receipt(p_order_hash);end if;
  return null;
 end if;
 select e.* into ev from public.events e where e.id=(select event_id from public.ticket_storefronts where token_hash=p_store_hash) and e.status='published' and e.starts_at>now() for update;
 if not found then return null;end if;
 if not exists(select 1 from public.ticket_storefronts where event_id=ev.id and token_hash=p_store_hash) then return null;end if;
 select * into t from public.ticket_types where id=p_type and event_id=ev.id and active for update;
 if not found or t.price_cents<>p_expected_price then return null;end if;
 select * into existing from public.ticket_orders where token_hash=p_order_hash;
 if found then
  if existing.type_id=p_type and existing.quantity=p_quantity and existing.unit_cents=p_expected_price then return public.ticket_receipt(p_order_hash);end if;
  return null;
 end if;
 select coalesce(sum(quantity),0) into sold from public.ticket_orders where type_id=t.id and voided_at is null;
 if sold+p_quantity>t.capacity then return null;end if;
 insert into public.ticket_orders(event_id,type_id,token_hash,quantity,unit_cents,state)
 values(ev.id,t.id,p_order_hash,p_quantity,t.price_cents,case when t.price_cents=0 then 'free_test' else 'simulated_paid' end)
 on conflict(token_hash) do nothing returning id into issued_id;
 if issued_id is null then return null;end if;
 insert into public.event_tickets(event_id,order_id) select ev.id,issued_id from generate_series(1,p_quantity);
 return public.ticket_receipt(p_order_hash);
end;
$$;

create or replace function public.ticket_check_in(p_event uuid,p_owner uuid,p_code uuid)
returns text language plpgsql security invoker set search_path='' as $$
declare checked timestamptz;
begin
 perform 1 from public.events where id=p_event and owner_id=p_owner and status='published' for update;
 if not found then return 'unavailable';end if;
 select k.checked_in_at into checked from public.event_tickets k join public.ticket_orders o on o.id=k.order_id
 where k.id=p_code and k.event_id=p_event and o.voided_at is null for update of k;
 if not found then return 'unavailable';end if;
 if checked is not null then return 'already_checked_in';end if;
 update public.event_tickets set checked_in_at=now() where id=p_code and event_id=p_event;
 return 'checked_in';
end;
$$;

create or replace function public.ticket_summary(p_event uuid,p_owner uuid)
returns jsonb language sql security invoker set search_path='' as $$
 select jsonb_build_object('title',e.title,'status',e.status,'mode','mock',
 'storefront_active',exists(select 1 from public.ticket_storefronts s where s.event_id=e.id),
 'types',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'price_cents',t.price_cents,'capacity',t.capacity,'active',t.active,
 'sold',coalesce((select sum(o.quantity) from public.ticket_orders o where o.type_id=t.id and o.voided_at is null),0))) from public.ticket_types t where t.event_id=e.id),'[]'::jsonb),
 'orders',(select count(*) from public.ticket_orders o where o.event_id=e.id),
 'test_gross_cents',coalesce((select sum(o.total_cents) from public.ticket_orders o where o.event_id=e.id),0),
 'test_refunded_cents',coalesce((select sum(o.total_cents) from public.ticket_orders o where o.event_id=e.id and o.voided_at is not null),0),
 'recent_orders',coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'quantity',x.quantity,'total_cents',x.total_cents,'state',x.state,'voided',x.voided_at is not null,'created_at',x.created_at) order by x.created_at desc,x.id desc) from (select o.* from public.ticket_orders o where o.event_id=e.id order by o.created_at desc,o.id desc limit 50) x),'[]'::jsonb),
 'checked_in',(select count(*) from public.event_tickets k where k.event_id=e.id and k.checked_in_at is not null))
 from public.events e where e.id=p_event and e.owner_id=p_owner
$$;
