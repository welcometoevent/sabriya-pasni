-- Test-only durable evidence, not a paid entitlement. No provider calls or grants.
alter table public.platform_billing_test_attempts
 add column reconcile_lease uuid,
 add column reconcile_until timestamptz,
 add column reconcile_event_ids text[] not null default '{}',
 add column reconcile_state text not null default 'unverified' check(reconcile_state in ('unverified','checking','settled_candidate','not_current','review')),
 add column reconciled_at timestamptz,
 add column invoice_id text check(invoice_id~'^in_[A-Za-z0-9_]{1,150}$'),
 add column payment_intent_id text check(payment_intent_id~'^pi_[A-Za-z0-9_]{1,150}$'),
 add column charge_id text check(charge_id~'^ch_[A-Za-z0-9_]{1,150}$'),
 add column period_start bigint,
 add column period_end bigint,
 add constraint billing_test_lease_pair check((reconcile_lease is null)=(reconcile_until is null) and (reconcile_state='checking')=(reconcile_lease is not null)),
 add constraint billing_test_event_bound check(cardinality(reconcile_event_ids)<=100),
 add constraint billing_test_candidate_evidence check(
  case when reconcile_state='settled_candidate' then invoice_id is not null and payment_intent_id is not null and charge_id is not null and period_start is not null and period_end is not null and period_start>0 and period_end>period_start and period_end-period_start<=2764800 and reconciled_at is not null
  else invoice_id is null and payment_intent_id is null and charge_id is null and period_start is null and period_end is null end);
alter table public.platform_billing_test_events
 add column processed_at timestamptz,
 add column evidence_state text check(evidence_state in ('settled_candidate','not_current')),
 add constraint billing_test_event_processing_pair check((processed_at is null)=(evidence_state is null));
grant update(reconcile_lease,reconcile_until,reconcile_event_ids,reconcile_state,reconciled_at,invoice_id,payment_intent_id,charge_id,period_start,period_end) on public.platform_billing_test_attempts to service_role;
grant update(processed_at,evidence_state) on public.platform_billing_test_events to service_role;

-- Claim serializes provider reads per bound subscription. A timed-out read-only
-- claim can be replaced; fencing prevents an old worker from writing afterwards.
-- Capture exact pending event IDs, not a timestamp cutoff (late arrivals remain pending).
create function public.platform_billing_test_reconcile_claim(p_owner uuid,p_request uuid,p_subscription text)
returns uuid language plpgsql security invoker set search_path='' as $$
declare a public.platform_billing_test_attempts%rowtype; l uuid:=gen_random_uuid(); ids text[];
begin
 if p_owner is null or p_request is null or p_subscription is null then return null;end if;
 select * into a from public.platform_billing_test_attempts where owner_id=p_owner and request_id=p_request and subscription_id=p_subscription and state in ('open','review') for update;
 if not found or (a.reconcile_until is not null and a.reconcile_until>clock_timestamp()) then return null;end if;
 if not exists(select 1 from public.platform_billing_test_customers where owner_id=p_owner and customer_id=a.customer_id and enabled) then return null;end if;
 select coalesce(array_agg(event_id order by received_at,event_id),'{}'::text[]) into ids from
 (select event_id,received_at from public.platform_billing_test_events where subscription_id=p_subscription and processed_at is null order by received_at,event_id limit 100) e;
 update public.platform_billing_test_attempts set reconcile_lease=l,reconcile_until=clock_timestamp()+interval '90 seconds',reconcile_event_ids=ids,reconcile_state='checking',
 reconciled_at=null,invoice_id=null,payment_intent_id=null,charge_id=null,period_start=null,period_end=null where request_id=p_request;
 return l;
end;$$;

-- Service adapter must independently retrieve all provider evidence. This only
-- stores observations. A sandbox candidate neither grants access nor implies payout.
create function public.platform_billing_test_reconcile_finish(p_owner uuid,p_request uuid,p_subscription text,p_lease uuid,p_state text,p_invoice text,p_intent text,p_charge text,p_start bigint,p_end bigint)
returns boolean language plpgsql security invoker set search_path='' as $$
declare a public.platform_billing_test_attempts%rowtype; t timestamptz:=clock_timestamp();
begin
 if p_lease is null or p_state is null or p_state not in ('settled_candidate','not_current','review') then return false;end if;
 select * into a from public.platform_billing_test_attempts where owner_id=p_owner and request_id=p_request and subscription_id=p_subscription for update;
 if not found or a.reconcile_lease is distinct from p_lease or a.reconcile_state<>'checking' or a.reconcile_until<=clock_timestamp() then return false;end if;
 if not exists(select 1 from public.platform_billing_test_customers where owner_id=p_owner and customer_id=a.customer_id and enabled) then return false;end if;
 if p_state='settled_candidate' then
  if p_invoice is null or p_invoice!~'^in_[A-Za-z0-9_]{1,150}$' or p_intent is null or p_intent!~'^pi_[A-Za-z0-9_]{1,150}$' or p_charge is null or p_charge!~'^ch_[A-Za-z0-9_]{1,150}$' or p_start is null or p_end is null or p_start<=0 or p_end<=p_start or p_end-p_start>2764800 or p_start>extract(epoch from t) or p_end<=extract(epoch from t) then return false;end if;
 elsif p_invoice is not null or p_intent is not null or p_charge is not null or p_start is not null or p_end is not null then return false;
 end if;
 update public.platform_billing_test_attempts set reconcile_lease=null,reconcile_until=null,reconcile_event_ids='{}',reconcile_state=p_state,reconciled_at=t,
 invoice_id=p_invoice,payment_intent_id=p_intent,charge_id=p_charge,period_start=p_start,period_end=p_end where request_id=p_request;
 -- Review keeps event receipts pending; only the captured set is marked observed.
 if p_state<>'review' then update public.platform_billing_test_events set processed_at=t,evidence_state=p_state where subscription_id=p_subscription and event_id=any(a.reconcile_event_ids) and processed_at is null;end if;
 return true;
end;$$;
revoke all on function public.platform_billing_test_reconcile_claim(uuid,uuid,text),public.platform_billing_test_reconcile_finish(uuid,uuid,text,uuid,text,text,text,text,bigint,bigint) from public,anon,authenticated;
grant execute on function public.platform_billing_test_reconcile_claim(uuid,uuid,text),public.platform_billing_test_reconcile_finish(uuid,uuid,text,uuid,text,text,text,text,bigint,bigint) to service_role;
