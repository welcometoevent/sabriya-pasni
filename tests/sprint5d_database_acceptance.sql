begin;
insert into auth.users(id,email) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','s5d-a@example.invalid'),('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','s5d-b@example.invalid');
insert into public.events(id,owner_id,slug,title,starts_at,status) values('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','s5d-test','Checkout test',now()+interval '1 day','published');
set local role authenticated;
do $$begin
 begin perform public.stripe_test_receipt(repeat('a',64));raise exception 'Direct receipt exposed';exception when insufficient_privilege then null;end;
 begin perform public.stripe_test_dashboard(gen_random_uuid(),gen_random_uuid());raise exception 'Direct dashboard exposed';exception when insufficient_privilege then null;end;
end$$;
reset role;
set local role service_role;
do $$
declare e uuid:='eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee'; a uuid:='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'; b uuid:='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'; t uuid; r uuid; j jsonb;
begin
 perform public.set_ticket_storefront(e,a,repeat('a',64));t:=public.create_ticket_type(e,a,'Sandbox',2500,2);
 if public.stripe_test_available(repeat('a',64)) then raise exception 'Missing account enabled';end if;
 insert into public.stripe_test_accounts values(a,'acct_Synthetic',true);
 if not public.stripe_test_available(repeat('a',64)) then raise exception 'Account not available';end if;
 r:=public.stripe_test_reserve(repeat('a',64),repeat('b',64),t,2,2500);
 if public.stripe_test_receipt(repeat('a',64)) is not null then raise exception 'Sales token exposed receipt';end if;
 j:=public.stripe_test_receipt(repeat('b',64));
 if j is null or j->>'state'<>'held' or jsonb_array_length(j->'tickets')<>0 or j?'account_id' or j?'token_hash' then raise exception 'Unsafe pending receipt';end if;
 if public.stripe_test_dashboard(e,b) is not null then raise exception 'Foreign dashboard';end if;
 if (public.stripe_test_dashboard(e,a)->>'pending_orders')::int<>1 then raise exception 'Pending dashboard incorrect';end if;
 perform public.stripe_test_claim(r,repeat('b',64));perform public.stripe_test_bind(r,'cs_test_Synthetic');
 perform public.stripe_test_reconcile(r,'evt_Synthetic','acct_Synthetic','cs_test_Synthetic',5000,'pi_Synthetic','paid');
 j:=public.stripe_test_receipt(repeat('b',64));if j->>'state'<>'paid' or jsonb_array_length(j->'tickets')<>2 then raise exception 'Paid receipt incorrect';end if;
 j:=public.stripe_test_dashboard(e,a);if (j->>'paid_cents')::int<>5000 or (j->>'paid_orders')::int<>1 or (j->>'pending_orders')::int<>0 then raise exception 'Paid dashboard incorrect';end if;
 update public.events set status='cancelled' where id=e;
 if public.stripe_test_available(repeat('a',64)) or public.stripe_test_receipt(repeat('b',64)) is null then raise exception 'Cancelled event receipt or storefront incorrect';end if;
end$$;
reset role;
rollback;
