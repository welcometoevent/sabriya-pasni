-- Service-only sandbox state machine; no network or real accounts.
begin;
insert into auth.users(id,email) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','s5c-a@example.invalid'),('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','s5c-b@example.invalid');
insert into public.events(id,owner_id,slug,title,starts_at,status) values('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','s5c-test','Sandbox test',now()+interval '1 day','published');
set local role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',true);
do $$begin
 begin perform public.stripe_test_reserve(repeat('a',64),repeat('b',64),gen_random_uuid(),1,2500);raise exception 'Browser can reserve directly';exception when insufficient_privilege then null;end;
 begin perform 1 from public.stripe_test_reservations;raise exception 'Browser can read ledger';exception when insufficient_privilege then null;end;
end$$;
reset role;
set local role service_role;
do $$
declare e uuid:='eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee'; a uuid:='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'; t uuid; r uuid; r2 uuid; r3 uuid; q jsonb; o uuid; code uuid;
begin
 perform public.set_ticket_storefront(e,a,repeat('a',64));
 t:=public.create_ticket_type(e,a,'Sandbox',2500,2);
 if public.stripe_test_reserve(repeat('a',64),repeat('b',64),t,2,2500) is not null then raise exception 'Unconfigured organizer admitted';end if;
 insert into public.stripe_test_accounts values(a,'acct_Fake',true);
 r:=public.stripe_test_reserve(repeat('a',64),repeat('b',64),t,2,2500);
 if r is null or public.stripe_test_reserve(repeat('a',64),repeat('b',64),t,2,2500) is distinct from r then raise exception 'Reservation retry failed';end if;
 if public.stripe_test_reserve(repeat('a',64),repeat('b',64),t,1,2500) is not null then raise exception 'Conflicting request reused';end if;
 if public.create_ticket_order(repeat('a',64),repeat('c',64),t,1,2500) is not null then raise exception 'Mock oversold';end if;
 if (public.ticket_catalog(repeat('a',64))->'types'->0->>'remaining')::int<>0 then raise exception 'Catalog ignored hold';end if;
 -- Expire a never-attempted hold; safe to reuse capacity.
 update public.stripe_test_reservations set held_until=now()-interval '1 second' where id=r;
 if public.stripe_test_claim(r,repeat('b',64)) is not null then raise exception 'Expired hold claimed';end if;
 r2:=public.stripe_test_reserve(repeat('a',64),repeat('c',64),t,2,2500);
 if r2 is null then raise exception 'Expired hold not released';end if;
 q:=public.stripe_test_claim(r2,repeat('c',64));
 if q is null or q->>'account_id'<>'acct_Fake' or (q->>'unit_cents')::int<>2500 or (q->>'fee_cents')::int<>0 then raise exception 'Untrusted quote';end if;
 update public.stripe_test_reservations set held_until=now()-interval '1 second' where id=r2;
 if public.stripe_test_held_quantity(t)<>2 then raise exception 'Ambiguous create released';end if;
 if not public.stripe_test_bind(r2,'cs_test_Fake') or not public.stripe_test_bind(r2,'cs_test_Fake') or public.stripe_test_bind(r2,'cs_test_Other') then raise exception 'Session bind failed';end if;
 if public.stripe_test_reconcile(r2,'evt_Wrong','acct_Other','cs_test_Fake',5000,'pi_Fake','paid')<>'rejected' then raise exception 'Wrong account accepted';end if;
 if public.stripe_test_reconcile(r2,'evt_Wrong','acct_Fake','cs_test_Fake',2500,'pi_Fake','paid')<>'rejected' then raise exception 'Wrong amount accepted';end if;
 if public.stripe_test_reconcile(r2,'evt_Expired','acct_Fake','cs_test_Fake',5000,null,'expired')<>'expired' then raise exception 'Expiry failed';end if;
 if public.stripe_test_held_quantity(t)<>0 then raise exception 'Confirmed expiry not released';end if;
 if public.stripe_test_reconcile(r2,'evt_Late','acct_Fake','cs_test_Fake',5000,'pi_Late','paid')<>'review_late_payment' then raise exception 'Late payment not flagged';end if;
 r3:=public.stripe_test_reserve(repeat('a',64),repeat('d',64),t,2,2500);
 if r3 is null then raise exception 'Confirmed expiry not reusable';end if;
 perform public.stripe_test_claim(r3,repeat('d',64));
 if not public.stripe_test_bind(r3,'cs_test_Paid') then raise exception 'Paid session bind';end if;
 if public.stripe_test_reconcile(r3,'evt_Paid','acct_Fake','cs_test_Paid',5000,'pi_Paid','paid')<>'paid' then raise exception 'Fulfillment failed';end if;
 if public.stripe_test_reconcile(r3,'evt_Paid','acct_Fake','cs_test_Paid',5000,'pi_Paid','paid')<>'paid' or public.stripe_test_reconcile(r3,'evt_Repeat','acct_Fake','cs_test_Paid',5000,'pi_Paid','paid')<>'paid' then raise exception 'Duplicate settlement failed';end if;
 select order_id into o from public.stripe_test_reservations where id=r3;
 if (select count(*) from public.event_tickets where order_id=o)<>2 then raise exception 'Duplicate or missing tickets';end if;
 if public.ticket_void_order(e,a,o)<>'unavailable' then raise exception 'Mock void released sandbox payment';end if;
 if public.ticket_receipt(repeat('d',64)) is not null then raise exception 'Sandbox receipt exposed via mock route';end if;
 if (public.ticket_summary(e,a)->>'test_gross_cents')::int<>0 or (public.ticket_summary(e,a)->>'stripe_test_paid_cents')::int<>5000 then raise exception 'Mixed accounting';end if;
 if public.create_ticket_order(repeat('a',64),repeat('e',64),t,1,2500) is not null then raise exception 'Paid inventory resold';end if;
 select id into code from public.event_tickets where order_id=o limit 1;
 if public.ticket_check_in(e,a,code)<>'checked_in' then raise exception 'Existing check-in failed';end if;
end$$;
reset role;
rollback;
