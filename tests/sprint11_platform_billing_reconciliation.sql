-- Disposable local fixture; rollback only; no external provider activity.
begin;
insert into auth.users(id,email) values('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','reconcile-a@example.invalid'),('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','reconcile-b@example.invalid');
do $$begin
 if has_function_privilege('anon','public.platform_billing_test_reconcile_claim(uuid,uuid,text)','execute') or has_function_privilege('authenticated','public.platform_billing_test_reconcile_finish(uuid,uuid,text,uuid,text,text,text,text,bigint,bigint)','execute') then raise exception 'Browser reconciliation exposed';end if;
end$$;
set local role service_role;
do $$
declare a uuid:='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'; b uuid:='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'; r uuid:='cccccccc-cccc-cccc-cccc-cccccccccccc'; l uuid; replacement uuid;
 s bigint:=extract(epoch from clock_timestamp())::bigint-10; e bigint:=s+2592000;
begin
 insert into public.platform_billing_test_offers(offer_version,price_id,price_cents,enabled) values(1,'price_Fake',1234,true);
 insert into public.platform_billing_test_customers(owner_id,customer_id,enabled) values(a,'cus_A',true);
 perform public.platform_billing_test_reserve(a,r,1);
 perform public.platform_billing_test_claim(a,r);
 perform public.platform_billing_test_bind_session(a,r,'cs_test_Fake');
 perform public.platform_billing_test_bind_subscription(a,r,'cs_test_Fake','cus_A','sub_Fake');
 perform public.platform_billing_test_record_event('evt_First','sub_Fake');
 if public.platform_billing_test_reconcile_claim(b,r,'sub_Fake') is not null or public.platform_billing_test_reconcile_claim(a,r,'sub_Wrong') is not null then raise exception 'Foreign claim';end if;
 l:=public.platform_billing_test_reconcile_claim(a,r,'sub_Fake');
 if l is null or public.platform_billing_test_reconcile_claim(a,r,'sub_Fake') is not null then raise exception 'Concurrent claim';end if;
 perform public.platform_billing_test_record_event('evt_Late','sub_Fake');
 if public.platform_billing_test_reconcile_finish(a,r,'sub_Fake',gen_random_uuid(),'review',null,null,null,null,null) then raise exception 'Unfenced finish';end if;
 if public.platform_billing_test_reconcile_finish(a,r,'sub_Fake',l,'settled_candidate','in_Fake','pi_Fake','ch_Fake',s,e+9999999) then raise exception 'Invalid evidence period';end if;
 if not public.platform_billing_test_reconcile_finish(a,r,'sub_Fake',l,'settled_candidate','in_Fake','pi_Fake','ch_Fake',s,e) then raise exception 'Candidate persistence failed';end if;
 if (select reconcile_state from public.platform_billing_test_attempts where request_id=r)<>'settled_candidate' or (select charge_id from public.platform_billing_test_attempts where request_id=r)<>'ch_Fake' then raise exception 'Evidence missing';end if;
 if (select processed_at from public.platform_billing_test_events where event_id='evt_First') is null or (select processed_at from public.platform_billing_test_events where event_id='evt_Late') is not null then raise exception 'Late event was consumed';end if;
 if public.platform_billing_test_reconcile_finish(a,r,'sub_Fake',l,'not_current',null,null,null,null,null) then raise exception 'Replayed lease finish';end if;
 l:=public.platform_billing_test_reconcile_claim(a,r,'sub_Fake');
 if l is null or (select invoice_id from public.platform_billing_test_attempts where request_id=r) is not null then raise exception 'Old positive evidence retained during check';end if;
 -- Simulate a worker death using service-only column update.
 update public.platform_billing_test_attempts set reconcile_until=clock_timestamp()-interval '1 second' where request_id=r;
 replacement:=public.platform_billing_test_reconcile_claim(a,r,'sub_Fake');
 if replacement is null or replacement=l then raise exception 'Expired lease not replaced';end if;
 if public.platform_billing_test_reconcile_finish(a,r,'sub_Fake',l,'not_current',null,null,null,null,null) then raise exception 'Old worker accepted';end if;
 if not public.platform_billing_test_reconcile_finish(a,r,'sub_Fake',replacement,'review',null,null,null,null,null) then raise exception 'Review not persisted';end if;
 if (select processed_at from public.platform_billing_test_events where event_id='evt_Late') is not null then raise exception 'Review swallowed event';end if;
 l:=public.platform_billing_test_reconcile_claim(a,r,'sub_Fake');
 if not public.platform_billing_test_reconcile_finish(a,r,'sub_Fake',l,'not_current',null,null,null,null,null) then raise exception 'Negative result failed';end if;
 if (select evidence_state from public.platform_billing_test_events where event_id='evt_Late') is distinct from 'not_current' then raise exception 'Pending event not reconciled';end if;
end$$;
reset role;
rollback;
