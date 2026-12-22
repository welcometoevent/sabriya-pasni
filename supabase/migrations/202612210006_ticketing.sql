-- Sprint 5A: isolated test ticketing. No real charge or provider credential.
create table public.ticket_storefronts(
 event_id uuid primary key references public.events(id) on delete cascade,
 token_hash text not null unique check(token_hash~'^[a-f0-9]{64}$')
);
create table public.ticket_types(
 id uuid primary key default gen_random_uuid(), event_id uuid not null references public.events(id) on delete cascade,
 name text not null check(length(btrim(name)) between 1 and 80),
 price_cents integer not null check(price_cents between 0 and 1000000),
 capacity integer not null check(capacity between 1 and 10000),
 active boolean not null default true, created_at timestamptz not null default now(),
 unique(event_id,id),unique(event_id,name)
);
create table public.ticket_orders(
 id uuid primary key default gen_random_uuid(), event_id uuid not null references public.events(id) on delete cascade,
 type_id uuid not null, token_hash text not null unique check(token_hash~'^[a-f0-9]{64}$'),
 quantity integer not null check(quantity between 1 and 10),
 unit_cents integer not null check(unit_cents between 0 and 1000000),
 total_cents integer generated always as (quantity*unit_cents) stored,
 state text not null check(state in ('free_test','simulated_paid')),
 created_at timestamptz not null default now(),
 foreign key(event_id,type_id) references public.ticket_types(event_id,id),
 unique(event_id,id),check((unit_cents=0 and state='free_test') or (unit_cents>0 and state='simulated_paid'))
);
create index ticket_orders_type_idx on public.ticket_orders(type_id);
create table public.event_tickets(
 id uuid primary key default gen_random_uuid(), event_id uuid not null,
 order_id uuid not null, checked_in_at timestamptz,
 foreign key(event_id,order_id) references public.ticket_orders(event_id,id) on delete cascade
);
create index event_tickets_order_idx on public.event_tickets(order_id);
alter table public.ticket_storefronts enable row level security;
alter table public.ticket_types enable row level security;
alter table public.ticket_orders enable row level security;
alter table public.event_tickets enable row level security;
revoke all on public.ticket_storefronts,public.ticket_types,public.ticket_orders,public.event_tickets from public,anon,authenticated;
grant all on public.ticket_storefronts,public.ticket_types,public.ticket_orders,public.event_tickets to service_role;

create function public.set_ticket_storefront(p_event uuid,p_owner uuid,p_hash text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 perform 1 from public.events where id=p_event and owner_id=p_owner and (p_hash is null or status='published') for update;
 if not found then return false;end if;
 if p_hash is null then delete from public.ticket_storefronts where event_id=p_event;
 elsif p_hash~'^[a-f0-9]{64}$' then insert into public.ticket_storefronts values(p_event,p_hash) on conflict(event_id) do update set token_hash=excluded.token_hash;
 else return false;end if;
 return true;
end;
$$;
create function public.invalidate_ticket_storefront() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if new.status<>'published' then delete from public.ticket_storefronts where event_id=new.id;end if;
 return new;
end;
$$;
create trigger invalidate_ticket_storefront after update of status on public.events for each row execute function public.invalidate_ticket_storefront();

create function public.create_ticket_type(p_event uuid,p_owner uuid,p_name text,p_price integer,p_capacity integer)
returns uuid language plpgsql security invoker set search_path='' as $$
declare created uuid;
begin
 perform 1 from public.events where id=p_event and owner_id=p_owner and status in ('draft','published') for update;
 if not found or p_name is null or length(btrim(p_name)) not between 1 and 80 or p_price is null or p_price not between 0 and 1000000 or p_capacity is null or p_capacity not between 1 and 10000 then return null;end if;
 if (select count(*) from public.ticket_types where event_id=p_event)>=20 then return null;end if;
 insert into public.ticket_types(event_id,name,price_cents,capacity) values(p_event,btrim(p_name),p_price,p_capacity)
 on conflict(event_id,name) do nothing returning id into created;
 return created;
end;
$$;
create function public.close_ticket_type(p_event uuid,p_owner uuid,p_type uuid)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 perform 1 from public.events where id=p_event and owner_id=p_owner for update;
 if not found then return false;end if;
 update public.ticket_types set active=false where event_id=p_event and id=p_type;
 return found;
end;
$$;
create function public.ticket_catalog(p_hash text)
returns jsonb language sql security invoker set search_path='' as $$
 select jsonb_build_object('title',e.title,'starts_at',e.starts_at,'timezone',e.timezone,'venue',e.venue,
 'mode','mock','types',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'price_cents',t.price_cents,
 'remaining',greatest(0,t.capacity-coalesce((select sum(o.quantity) from public.ticket_orders o where o.type_id=t.id),0)))) from public.ticket_types t where t.event_id=e.id and t.active),'[]'::jsonb))
 from public.ticket_storefronts s join public.events e on e.id=s.event_id where s.token_hash=p_hash and e.status='published' and e.starts_at>now()
$$;
create function public.ticket_receipt(p_hash text)
returns jsonb language sql security invoker set search_path='' as $$
 select jsonb_build_object('order_id',o.id,'title',e.title,'event_status',e.status,'starts_at',e.starts_at,'timezone',e.timezone,'type_name',t.name,
 'quantity',o.quantity,'total_cents',o.total_cents,'state',o.state,'mode','mock','tickets',
 coalesce((select jsonb_agg(jsonb_build_object('code',k.id,'checked_in',k.checked_in_at is not null) order by k.id) from public.event_tickets k where k.order_id=o.id),'[]'::jsonb))
 from public.ticket_orders o join public.events e on e.id=o.event_id join public.ticket_types t on t.id=o.type_id where o.token_hash=p_hash
$$;
-- One event lock serializes writes with storefront rotation, cancellation, category closure and competing reservations.
create function public.create_ticket_order(p_store_hash text,p_order_hash text,p_type uuid,p_quantity integer,p_expected_price integer)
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
 select coalesce(sum(quantity),0) into sold from public.ticket_orders where type_id=t.id;
 if sold+p_quantity>t.capacity then return null;end if;
 insert into public.ticket_orders(event_id,type_id,token_hash,quantity,unit_cents,state)
 values(ev.id,t.id,p_order_hash,p_quantity,t.price_cents,case when t.price_cents=0 then 'free_test' else 'simulated_paid' end)
 on conflict(token_hash) do nothing returning id into issued_id;
 if issued_id is null then return null;end if;
 insert into public.event_tickets(event_id,order_id) select ev.id,issued_id from generate_series(1,p_quantity);
 return public.ticket_receipt(p_order_hash);
end;
$$;
create function public.ticket_check_in(p_event uuid,p_owner uuid,p_code uuid)
returns text language plpgsql security invoker set search_path='' as $$
declare checked timestamptz;
begin
 perform 1 from public.events where id=p_event and owner_id=p_owner and status='published' for update;
 if not found then return 'unavailable';end if;
 select checked_in_at into checked from public.event_tickets where id=p_code and event_id=p_event for update;
 if not found then return 'unavailable';end if;
 if checked is not null then return 'already_checked_in';end if;
 update public.event_tickets set checked_in_at=now() where id=p_code and event_id=p_event;
 return 'checked_in';
end;
$$;
create function public.ticket_summary(p_event uuid,p_owner uuid)
returns jsonb language sql security invoker set search_path='' as $$
 select jsonb_build_object('title',e.title,'status',e.status,'mode','mock',
 'storefront_active',exists(select 1 from public.ticket_storefronts s where s.event_id=e.id),
 'types',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'price_cents',t.price_cents,'capacity',t.capacity,'active',t.active,
 'sold',coalesce((select sum(o.quantity) from public.ticket_orders o where o.type_id=t.id),0))) from public.ticket_types t where t.event_id=e.id),'[]'::jsonb),
 'orders',(select count(*) from public.ticket_orders o where o.event_id=e.id),
 'test_gross_cents',coalesce((select sum(o.total_cents) from public.ticket_orders o where o.event_id=e.id),0),
 'checked_in',(select count(*) from public.event_tickets k where k.event_id=e.id and k.checked_in_at is not null))
 from public.events e where e.id=p_event and e.owner_id=p_owner
$$;
revoke all on function public.set_ticket_storefront(uuid,uuid,text),public.invalidate_ticket_storefront(),public.create_ticket_type(uuid,uuid,text,integer,integer),public.close_ticket_type(uuid,uuid,uuid),public.ticket_catalog(text),public.ticket_receipt(text),public.create_ticket_order(text,text,uuid,integer,integer),public.ticket_check_in(uuid,uuid,uuid),public.ticket_summary(uuid,uuid) from public,anon,authenticated;
grant execute on function public.set_ticket_storefront(uuid,uuid,text),public.create_ticket_type(uuid,uuid,text,integer,integer),public.close_ticket_type(uuid,uuid,uuid),public.ticket_catalog(text),public.ticket_receipt(text),public.create_ticket_order(text,text,uuid,integer,integer),public.ticket_check_in(uuid,uuid,uuid),public.ticket_summary(uuid,uuid) to service_role;
