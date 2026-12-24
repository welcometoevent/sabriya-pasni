-- Separate platform subscription sandbox ledger. No live provider, public
-- checkout route, entitlement grant, provider secret, or seeded price/account.
create table public.platform_billing_test_offers (
 offer_id text not null default 'organizer' check(offer_id='organizer'),
 offer_version integer not null check(offer_version>0),
 price_id text not null unique check(price_id~'^price_[A-Za-z0-9_]{1,150}$'),
 price_cents integer not null check(price_cents between 50 and 1000000),
 currency text not null default 'usd' check(currency='usd'),
 "interval" text not null default 'month' check("interval"='month'),
 enabled boolean not null default false,
 primary key(offer_id,offer_version)
);
-- At most one approved version is available to new checkout attempts.
create unique index platform_billing_test_one_offer on public.platform_billing_test_offers(offer_id) where enabled;
create table public.platform_billing_test_customers (
 owner_id uuid primary key references auth.users(id),
 customer_id text not null unique check(customer_id~'^cus_[A-Za-z0-9_]{1,150}$'),
 enabled boolean not null default false,
 unique(owner_id,customer_id)
);
create table public.platform_billing_test_attempts (
 request_id uuid primary key,
 owner_id uuid not null,
 customer_id text not null,
 offer_id text not null,
 offer_version integer not null,
 state text not null default 'reserved' check(state in ('reserved','creating','open','review')),
 session_id text unique check(session_id~'^cs_test_[A-Za-z0-9_]{1,150}$'),
 subscription_id text unique check(subscription_id~'^sub_[A-Za-z0-9_]{1,150}$'),
 created_at timestamptz not null default now(),
 creation_started_at timestamptz,
 foreign key(owner_id,customer_id) references public.platform_billing_test_customers(owner_id,customer_id),
 foreign key(offer_id,offer_version) references public.platform_billing_test_offers(offer_id,offer_version),
 check((state='reserved')=(creation_started_at is null)),
 check(state<>'open' or session_id is not null),
 check(session_id is null or creation_started_at is not null),
 check(subscription_id is null or session_id is not null)
);
-- Initial conservative sandbox: one attempt per organizer, including uncertain
-- attempts. No release/reset until authoritative expiry/cancellation is implemented.
create unique index platform_billing_test_one_attempt on public.platform_billing_test_attempts(owner_id);
create table public.platform_billing_test_events (
 event_id text primary key check(event_id~'^evt_[A-Za-z0-9_]{1,150}$'),
 subscription_id text not null check(subscription_id~'^sub_[A-Za-z0-9_]{1,150}$'),
 received_at timestamptz not null default now()
);
create index platform_billing_test_events_subscription on public.platform_billing_test_events(subscription_id);
alter table public.platform_billing_test_offers enable row level security;
alter table public.platform_billing_test_customers enable row level security;
alter table public.platform_billing_test_attempts enable row level security;
alter table public.platform_billing_test_events enable row level security;
revoke all on public.platform_billing_test_offers,public.platform_billing_test_customers,public.platform_billing_test_attempts,public.platform_billing_test_events from public,anon,authenticated,service_role;
-- Preserve immutable quote and owner mappings; only enable/disable switches may be updated.
grant select,insert on public.platform_billing_test_offers,public.platform_billing_test_customers,public.platform_billing_test_attempts,public.platform_billing_test_events to service_role;
grant update(enabled) on public.platform_billing_test_offers,public.platform_billing_test_customers to service_role;
grant update(state,session_id,subscription_id,creation_started_at) on public.platform_billing_test_attempts to service_role;

-- Request ID and quoted offer version are validated; price and customer are
-- always resolved from server-owned records. Same owner/request is idempotent.
create function public.platform_billing_test_reserve(p_owner uuid,p_request uuid,p_version integer)
returns uuid language plpgsql security invoker set search_path='' as $$
declare c public.platform_billing_test_customers%rowtype; a public.platform_billing_test_attempts%rowtype;
begin
 if p_owner is null or p_request is null or p_version is null then return null;end if;
 select * into c from public.platform_billing_test_customers where owner_id=p_owner and enabled for update;
 if not found then return null;end if;
 select * into a from public.platform_billing_test_attempts where owner_id=p_owner;
 if found then
  if a.request_id=p_request and a.offer_version=p_version then return a.request_id;end if;
  return null;
 end if;
 if not exists(select 1 from public.platform_billing_test_offers where offer_id='organizer' and offer_version=p_version and enabled) then return null;end if;
 insert into public.platform_billing_test_attempts(request_id,owner_id,customer_id,offer_id,offer_version)
 values(p_request,p_owner,c.customer_id,'organizer',p_version)
 on conflict do nothing returning * into a;
 return a.request_id;
end;$$;

-- Claim BEFORE external I/O. Only one claimant can create checkout; uncertain
-- calls remain blocked for explicit reconciliation, rather than retrying blindly.
create function public.platform_billing_test_claim(p_owner uuid,p_request uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare c public.platform_billing_test_customers%rowtype; a public.platform_billing_test_attempts%rowtype; o public.platform_billing_test_offers%rowtype;
begin
 select * into c from public.platform_billing_test_customers where owner_id=p_owner and enabled for update;
 if not found then return null;end if;
 select * into a from public.platform_billing_test_attempts where owner_id=p_owner and request_id=p_request for update;
 if not found or a.state<>'reserved' then return null;end if;
 select * into o from public.platform_billing_test_offers where offer_id=a.offer_id and offer_version=a.offer_version and enabled for share;
 if not found then return null;end if;
 update public.platform_billing_test_attempts set state='creating',creation_started_at=clock_timestamp() where request_id=a.request_id;
 return jsonb_build_object('request_id',a.request_id,'owner_id',a.owner_id,'customer_id',a.customer_id,'offer_id',o.offer_id,
 'offer_version',o.offer_version,'price_id',o.price_id,'price_cents',o.price_cents,'currency',o.currency,'interval',o."interval");
end;$$;

-- Only trusted adapter submits validated provider responses. Never a browser
-- return. Bind unique session, then subscription only after independent retrieval.
create function public.platform_billing_test_bind_session(p_owner uuid,p_request uuid,p_session text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare a public.platform_billing_test_attempts%rowtype;
begin
 if p_session is null or p_session!~'^cs_test_[A-Za-z0-9_]{1,150}$' then return false;end if;
 select * into a from public.platform_billing_test_attempts where owner_id=p_owner and request_id=p_request for update;
 if not found then return false;end if;
 if a.session_id=p_session then return true;end if;
 if a.state not in ('creating','review') or a.session_id is not null then return false;end if;
 begin
  update public.platform_billing_test_attempts set session_id=p_session,state='open' where request_id=a.request_id;
 exception when unique_violation then return false;
 end;
 return true;
end;$$;

create function public.platform_billing_test_bind_subscription(p_owner uuid,p_request uuid,p_session text,p_customer text,p_subscription text)
returns boolean language plpgsql security invoker set search_path='' as $$
declare a public.platform_billing_test_attempts%rowtype;
begin
 if p_subscription is null or p_subscription!~'^sub_[A-Za-z0-9_]{1,150}$' or p_session is null or p_customer is null then return false;end if;
 select * into a from public.platform_billing_test_attempts where owner_id=p_owner and request_id=p_request for update;
 if not found or a.session_id is distinct from p_session or a.customer_id is distinct from p_customer or a.state not in ('open','review') then return false;end if;
 if a.subscription_id=p_subscription then return true;end if;
 if a.subscription_id is not null then return false;end if;
 begin
  update public.platform_billing_test_attempts set subscription_id=p_subscription where request_id=a.request_id;
 exception when unique_violation then return false;
 end;
 return true;
end;$$;

-- Record a provider-signed event as a reconciliation trigger, even if it
-- arrives before checkout binding. Replay is idempotent; mismatched IDs denied.
-- No event payload, customer contact, payment method, paid access, or fulfillment.
create function public.platform_billing_test_record_event(p_event text,p_subscription text)
returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if p_event is null or p_event!~'^evt_[A-Za-z0-9_]{1,150}$' or p_subscription is null or p_subscription!~'^sub_[A-Za-z0-9_]{1,150}$' then return false;end if;
 insert into public.platform_billing_test_events(event_id,subscription_id) values(p_event,p_subscription) on conflict(event_id) do nothing;
 return exists(select 1 from public.platform_billing_test_events where event_id=p_event and subscription_id=p_subscription);
end;$$;

revoke all on function public.platform_billing_test_reserve(uuid,uuid,integer),public.platform_billing_test_claim(uuid,uuid),public.platform_billing_test_bind_session(uuid,uuid,text),public.platform_billing_test_bind_subscription(uuid,uuid,text,text,text),public.platform_billing_test_record_event(text,text) from public,anon,authenticated;
grant execute on function public.platform_billing_test_reserve(uuid,uuid,integer),public.platform_billing_test_claim(uuid,uuid),public.platform_billing_test_bind_session(uuid,uuid,text),public.platform_billing_test_bind_subscription(uuid,uuid,text,text,text),public.platform_billing_test_record_event(text,text) to service_role;
