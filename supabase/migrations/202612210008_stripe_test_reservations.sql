-- Service-only Stripe sandbox reservation ledger. No provider credentials or public route.
-- Existing mock orders are preserved; sandbox fulfillment reuses event_tickets.
alter table public.ticket_orders add column payment_source text not null default 'mock'
 check(payment_source in ('mock','stripe_test'));
create table public.stripe_test_accounts (
 owner_id uuid primary key references auth.users(id),
 account_id text not null unique check(account_id~'^acct_[A-Za-z0-9]+$'),
 enabled boolean not null default false
);
create table public.stripe_test_reservations (
 id uuid primary key default gen_random_uuid(),
 event_id uuid not null references public.events(id),
 type_id uuid not null,
 token_hash text not null unique check(token_hash~'^[a-f0-9]{64}$'),
 account_id text not null references public.stripe_test_accounts(account_id),
 name text not null check(length(name) between 1 and 80),
 quantity integer not null check(quantity between 1 and 10),
 unit_cents integer not null check(unit_cents between 1 and 1000000),
 total_cents integer generated always as (quantity*unit_cents) stored,
 fee_cents integer not null default 0 check(fee_cents>=0 and fee_cents<=quantity*unit_cents),
 state text not null default 'held' check(state in ('held','creating','open','paid','expired','review')),
 held_until timestamptz not null default now()+interval '5 minutes',
 checkout_expires_at timestamptz not null default date_trunc('second',now()+interval '1 hour'),
 session_id text unique check(session_id~'^cs_test_[A-Za-z0-9_]+$'),
 payment_intent text unique check(payment_intent~'^pi_[A-Za-z0-9_]+$'),
 order_id uuid unique references public.ticket_orders(id),
 created_at timestamptz not null default now(),
 foreign key(event_id,type_id) references public.ticket_types(event_id,id),
 check(state not in ('open','paid') or session_id is not null),
 check((state='paid')=(order_id is not null and payment_intent is not null))
);
create index stripe_test_reservations_type_idx on public.stripe_test_reservations(type_id,state);
create table public.stripe_test_events (
 event_id text primary key check(event_id~'^evt_[A-Za-z0-9_]+$'),
 reservation_id uuid not null references public.stripe_test_reservations(id),
 result text not null,
 seen_at timestamptz not null default now()
);
alter table public.stripe_test_accounts enable row level security;
alter table public.stripe_test_reservations enable row level security;
alter table public.stripe_test_events enable row level security;
revoke all on public.stripe_test_accounts,public.stripe_test_reservations,public.stripe_test_events from public,anon,authenticated;
grant all on public.stripe_test_accounts,public.stripe_test_reservations,public.stripe_test_events to service_role;

-- An attempted external checkout must NEVER release capacity on a local timer.
-- Ambiguous creates and late or contradictory events retain inventory until reconciled.
create function public.stripe_test_held_quantity(p_type uuid) returns bigint
language sql stable security invoker set search_path='' as $$
 select coalesce(sum(r.quantity),0) from public.stripe_test_reservations r
 where r.type_id=p_type and (r.state in ('creating','open','review') or (r.state='held' and r.held_until>now()))
$$;
create function public.stripe_test_reserve(p_store_hash text,p_token_hash text,p_type uuid,p_quantity integer,p_expected_price integer)
returns uuid language plpgsql security invoker set search_path='' as $$
declare e public.events%rowtype; t public.ticket_types%rowtype; a text; r public.stripe_test_reservations%rowtype; used bigint;
begin
 if p_token_hash is null or p_token_hash!~'^[a-f0-9]{64}$' or p_quantity is null or p_quantity not between 1 and 10 or p_expected_price is null then return null;end if;
 select ev.* into e from public.events ev where ev.id=(select event_id from public.ticket_storefronts where token_hash=p_store_hash)
 and ev.status='published' and ev.starts_at>now()+interval '1 hour' for update;
 if not found or not exists(select 1 from public.ticket_storefronts where event_id=e.id and token_hash=p_store_hash) then return null;end if;
 select * into r from public.stripe_test_reservations where token_hash=p_token_hash;
 if found then
  if r.event_id=e.id and r.type_id=p_type and r.quantity=p_quantity and r.unit_cents=p_expected_price then return r.id;end if;
  return null;
 end if;
 select account_id into a from public.stripe_test_accounts where owner_id=e.owner_id and enabled;
 if not found then return null;end if;
 select * into t from public.ticket_types where id=p_type and event_id=e.id and active and price_cents>0;
 if not found or t.price_cents<>p_expected_price then return null;end if;
 if exists(select 1 from public.ticket_orders where token_hash=p_token_hash) then return null;end if;
 select coalesce(sum(quantity),0) into used from public.ticket_orders where type_id=t.id and voided_at is null;
 if used+public.stripe_test_held_quantity(t.id)+p_quantity>t.capacity then return null;end if;
 insert into public.stripe_test_reservations(event_id,type_id,token_hash,account_id,name,quantity,unit_cents)
 values(e.id,t.id,p_token_hash,a,t.name,p_quantity,t.price_cents) on conflict(token_hash) do nothing returning * into r;
 return r.id;
end;$$;

-- Claim before network I/O. A retry uses the same frozen quote/idempotency key.
create function public.stripe_test_claim(p_id uuid,p_hash text) returns jsonb
language plpgsql security invoker set search_path='' as $$
declare r public.stripe_test_reservations%rowtype;
begin
 perform 1 from public.events where id=(select event_id from public.stripe_test_reservations where id=p_id and token_hash=p_hash) for update;
 if not found then return null;end if;
 select * into r from public.stripe_test_reservations where id=p_id and token_hash=p_hash for update;
 if not found or r.state not in ('held','creating') or r.held_until<=now() then return null;end if;
 if not exists(select 1 from public.events e join public.stripe_test_accounts a on a.owner_id=e.owner_id where e.id=r.event_id and e.status='published' and e.starts_at>r.checkout_expires_at and a.enabled and a.account_id=r.account_id) then return null;end if;
 update public.stripe_test_reservations set state='creating' where id=r.id;
 return jsonb_build_object('reservation_id',r.id,'account_id',r.account_id,'name',r.name,'unit_cents',r.unit_cents,'quantity',r.quantity,'fee_cents',r.fee_cents,'expires_at',extract(epoch from r.checkout_expires_at)::bigint);
end;$$;
create function public.stripe_test_bind(p_id uuid,p_session text) returns boolean
language plpgsql security invoker set search_path='' as $$
declare r public.stripe_test_reservations%rowtype;
begin
 if p_session is null or p_session!~'^cs_test_[A-Za-z0-9_]+$' then return false;end if;
 perform 1 from public.events where id=(select event_id from public.stripe_test_reservations where id=p_id) for update;
 select * into r from public.stripe_test_reservations where id=p_id for update;
 if not found then return false;end if;
 if r.session_id=p_session then return true;end if;
 if r.state<>'creating' or r.session_id is not null then return false;end if;
 update public.stripe_test_reservations set session_id=p_session,state='open' where id=r.id;
 return true;
end;$$;

-- Only trusted service code may submit a signed event AND independently retrieved session.
-- Validate persisted identifiers again here. Unique event, session, PI and order enforce idempotency.
create function public.stripe_test_reconcile(p_id uuid,p_event text,p_account text,p_session text,p_total integer,p_intent text,p_outcome text)
returns text language plpgsql security invoker set search_path='' as $$
declare r public.stripe_test_reservations%rowtype; e public.events%rowtype; prior text; issued uuid; outcome_result text;
begin
 if p_event is null or p_event!~'^evt_[A-Za-z0-9_]+$' or p_outcome is null or p_outcome not in ('paid','expired') then return 'rejected';end if;
 select * into e from public.events where id=(select event_id from public.stripe_test_reservations where id=p_id) for update;
 if not found then return 'rejected';end if;
 select * into r from public.stripe_test_reservations where id=p_id for update;
 if not found or r.account_id is distinct from p_account or r.session_id is null or r.session_id is distinct from p_session or r.total_cents is distinct from p_total then return 'rejected';end if;
 if p_outcome='paid' and (p_intent is null or p_intent!~'^pi_[A-Za-z0-9_]+$') then return 'rejected';end if;
 select x.result into prior from public.stripe_test_events x where x.event_id=p_event and x.reservation_id=r.id;
 if found then return prior;end if;
 -- Claim the event before issuing any tickets; conflict from a different reservation is rejected.
 insert into public.stripe_test_events(event_id,reservation_id,result) values(p_event,r.id,'processing') on conflict do nothing;
 if not found then return 'rejected';end if;
 if r.state='paid' then
  outcome_result:=case when p_outcome='paid' and r.payment_intent=p_intent then 'paid' else 'review_paid' end;
 elsif r.state='expired' then
  -- Contradictory late payment: preserve expired state (capacity may already be resold).
  outcome_result:=case when p_outcome='paid' then 'review_late_payment' else 'expired' end;
 elsif r.state not in ('open','review') then outcome_result:='rejected';
 elsif p_outcome='expired' then
  update public.stripe_test_reservations set state='expired' where id=r.id;outcome_result:='expired';
 elsif e.status<>'published' or e.starts_at<=now() or exists(select 1 from public.stripe_test_reservations where payment_intent=p_intent and id<>r.id)
 or exists(select 1 from public.ticket_orders where token_hash=r.token_hash) then
  update public.stripe_test_reservations set state='review' where id=r.id;outcome_result:='review_payment';
 else
  insert into public.ticket_orders(event_id,type_id,token_hash,quantity,unit_cents,state,payment_source)
  values(r.event_id,r.type_id,r.token_hash,r.quantity,r.unit_cents,'simulated_paid','stripe_test') returning id into issued;
  insert into public.event_tickets(event_id,order_id) select r.event_id,issued from generate_series(1,r.quantity);
  update public.stripe_test_reservations set state='paid',order_id=issued,payment_intent=p_intent where id=r.id;
  outcome_result:='paid';
 end if;
 update public.stripe_test_events set result=outcome_result where event_id=p_event;
 return outcome_result;
end;
$$;

create or replace function public.ticket_void_order(p_event uuid,p_owner uuid,p_order uuid)
returns text language plpgsql security invoker set search_path='' as $$
declare o public.ticket_orders%rowtype;
begin
 perform 1 from public.events where id=p_event and owner_id=p_owner for update;
 if not found then return 'unavailable';end if;
 select * into o from public.ticket_orders where id=p_order and event_id=p_event for update;
 if not found then return 'unavailable';end if;
 if o.payment_source<>'mock' then return 'unavailable';end if;
 if o.voided_at is not null then return 'already_voided';end if;
 if exists(select 1 from public.event_tickets where order_id=o.id and checked_in_at is not null) then return 'checked_in';end if;
 update public.ticket_orders set voided_at=now() where id=o.id;
 return 'voided';
end;
$$;
create or replace function public.ticket_catalog(p_hash text)
returns jsonb language sql security invoker set search_path='' as $$
 select jsonb_build_object('title',e.title,'starts_at',e.starts_at,'timezone',e.timezone,'venue',e.venue,
 'mode','mock','types',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'price_cents',t.price_cents,
 'remaining',greatest(0,t.capacity-coalesce((select sum(o.quantity) from public.ticket_orders o where o.type_id=t.id and o.voided_at is null),0)-public.stripe_test_held_quantity(t.id)))) from public.ticket_types t where t.event_id=e.id and t.active),'[]'::jsonb))
 from public.ticket_storefronts s join public.events e on e.id=s.event_id where s.token_hash=p_hash and e.status='published' and e.starts_at>now()
$$;

create or replace function public.ticket_receipt(p_hash text)
returns jsonb language sql security invoker set search_path='' as $$
 select jsonb_build_object('order_id',o.id,'title',e.title,'event_status',e.status,'starts_at',e.starts_at,'timezone',e.timezone,'type_name',t.name,
 'voided',o.voided_at is not null,'quantity',o.quantity,'total_cents',o.total_cents,'state',o.state,'mode',o.payment_source,'tickets',
 coalesce((select jsonb_agg(jsonb_build_object('code',k.id,'checked_in',k.checked_in_at is not null) order by k.id) from public.event_tickets k where k.order_id=o.id),'[]'::jsonb))
 from public.ticket_orders o join public.events e on e.id=o.event_id join public.ticket_types t on t.id=o.type_id where o.token_hash=p_hash and o.payment_source='mock'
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
 if exists(select 1 from public.stripe_test_reservations where token_hash=p_order_hash) then return null;end if;
 if sold+public.stripe_test_held_quantity(t.id)+p_quantity>t.capacity then return null;end if;
 insert into public.ticket_orders(event_id,type_id,token_hash,quantity,unit_cents,state)
 values(ev.id,t.id,p_order_hash,p_quantity,t.price_cents,case when t.price_cents=0 then 'free_test' else 'simulated_paid' end)
 on conflict(token_hash) do nothing returning id into issued_id;
 if issued_id is null then return null;end if;
 insert into public.event_tickets(event_id,order_id) select ev.id,issued_id from generate_series(1,p_quantity);
 return public.ticket_receipt(p_order_hash);
end;
$$;

create or replace function public.ticket_summary(p_event uuid,p_owner uuid)
returns jsonb language sql security invoker set search_path='' as $$
 select jsonb_build_object('title',e.title,'status',e.status,'mode','mock',
 'storefront_active',exists(select 1 from public.ticket_storefronts s where s.event_id=e.id),
 'types',coalesce((select jsonb_agg(jsonb_build_object('id',t.id,'name',t.name,'price_cents',t.price_cents,'capacity',t.capacity,'active',t.active,
 'sold',coalesce((select sum(o.quantity) from public.ticket_orders o where o.type_id=t.id and o.voided_at is null),0))) from public.ticket_types t where t.event_id=e.id),'[]'::jsonb),
 'orders',(select count(*) from public.ticket_orders o where o.event_id=e.id and o.payment_source='mock'),
 'test_gross_cents',coalesce((select sum(o.total_cents) from public.ticket_orders o where o.event_id=e.id and o.payment_source='mock'),0),
 'test_refunded_cents',coalesce((select sum(o.total_cents) from public.ticket_orders o where o.event_id=e.id and o.payment_source='mock' and o.voided_at is not null),0),
 'recent_orders',coalesce((select jsonb_agg(jsonb_build_object('id',x.id,'quantity',x.quantity,'total_cents',x.total_cents,'state',x.state,'voided',x.voided_at is not null,'created_at',x.created_at) order by x.created_at desc,x.id desc) from (select o.* from public.ticket_orders o where o.event_id=e.id and o.payment_source='mock' order by o.created_at desc,o.id desc limit 50) x),'[]'::jsonb),
 'stripe_test_paid_cents',coalesce((select sum(r.total_cents) from public.stripe_test_reservations r where r.event_id=e.id and r.state='paid'),0),
 'stripe_test_fee_cents',coalesce((select sum(r.fee_cents) from public.stripe_test_reservations r where r.event_id=e.id and r.state='paid'),0),
 'checked_in',(select count(*) from public.event_tickets k where k.event_id=e.id and k.checked_in_at is not null))
 from public.events e where e.id=p_event and e.owner_id=p_owner
$$;

revoke all on function public.stripe_test_held_quantity(uuid),public.stripe_test_reserve(text,text,uuid,integer,integer),public.stripe_test_claim(uuid,text),public.stripe_test_bind(uuid,text),public.stripe_test_reconcile(uuid,text,text,text,integer,text,text) from public,anon,authenticated;
grant execute on function public.stripe_test_held_quantity(uuid),public.stripe_test_reserve(text,text,uuid,integer,integer),public.stripe_test_claim(uuid,text),public.stripe_test_bind(uuid,text),public.stripe_test_reconcile(uuid,text,text,text,integer,text,text) to service_role;
