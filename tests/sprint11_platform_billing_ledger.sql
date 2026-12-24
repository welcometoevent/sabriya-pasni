-- Disposable local-only fixture. No provider calls, all records rolled back.
begin;
insert into auth.users(id,email) values
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','s11-a@example.invalid'),
 ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','s11-b@example.invalid');
do $$
declare t text;
begin
 foreach t in array array['platform_billing_test_offers','platform_billing_test_customers','platform_billing_test_attempts','platform_billing_test_events'] loop
  if has_table_privilege('anon','public.'||t,'select') or has_table_privilege('authenticated','public.'||t,'select') or has_table_privilege('authenticated','public.'||t,'insert') or has_table_privilege('authenticated','public.'||t,'update') then raise exception 'Browser ledger access: %',t;end if;
 end loop;
 if has_function_privilege('anon','public.platform_billing_test_record_event(text,text)','execute') or has_function_privilege('authenticated','public.platform_billing_test_reserve(uuid,uuid,integer)','execute') or has_function_privilege('authenticated','public.platform_billing_test_claim(uuid,uuid)','execute') or has_function_privilege('authenticated','public.platform_billing_test_bind_session(uuid,uuid,text)','execute') or has_function_privilege('authenticated','public.platform_billing_test_bind_subscription(uuid,uuid,text,text,text)','execute') then raise exception 'Browser RPC exposed';end if;
end$$;
set local role service_role;
do $$
declare a uuid:='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'; b uuid:='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb';
 r uuid:='cccccccc-cccc-cccc-cccc-cccccccccccc'; s uuid:='dddddddd-dddd-dddd-dddd-dddddddddddd'; j jsonb;
begin
 if public.platform_billing_test_reserve(a,r,1) is not null then raise exception 'Unconfigured checkout';end if;
 insert into public.platform_billing_test_offers(offer_version,price_id,price_cents) values(1,'price_Fake',1234);
 insert into public.platform_billing_test_customers(owner_id,customer_id) values(a,'cus_A'),(b,'cus_B');
 if public.platform_billing_test_reserve(a,r,1) is not null then raise exception 'Disabled mapping';end if;
 update public.platform_billing_test_offers set enabled=true where offer_version=1;
 if public.platform_billing_test_reserve(a,r,1) is not null then raise exception 'Disabled customer';end if;
 update public.platform_billing_test_customers set enabled=true;
 if public.platform_billing_test_reserve(a,r,2) is not null then raise exception 'Unknown price version';end if;
 if public.platform_billing_test_reserve(a,r,1) is distinct from r then raise exception 'Reservation failed';end if;
 if public.platform_billing_test_reserve(a,r,1) is distinct from r then raise exception 'Idempotent reservation failed';end if;
 if public.platform_billing_test_reserve(a,s,1) is not null or public.platform_billing_test_reserve(b,r,1) is not null then raise exception 'Duplicate or cross-owner request';end if;
 if public.platform_billing_test_claim(b,r) is not null then raise exception 'Foreign claim';end if;
 update public.platform_billing_test_offers set enabled=false;
 if public.platform_billing_test_claim(a,r) is not null then raise exception 'Disabled offer claimed';end if;
 update public.platform_billing_test_offers set enabled=true;
 j:=public.platform_billing_test_claim(a,r);
 if j is null or j->>'customer_id'<>'cus_A' or (j->>'price_cents')::int<>1234 or j->>'price_id'<>'price_Fake' then raise exception 'Frozen quote incorrect';end if;
 if public.platform_billing_test_claim(a,r) is not null then raise exception 'Uncertain create was retried';end if;
 if public.platform_billing_test_bind_session(b,r,'cs_test_Fake') or public.platform_billing_test_bind_session(a,r,'cs_live_Fake') then raise exception 'Unauthorized or live session';end if;
 if not public.platform_billing_test_bind_session(a,r,'cs_test_Fake') then raise exception 'Session binding failed';end if;
 if not public.platform_billing_test_bind_session(a,r,'cs_test_Fake') or public.platform_billing_test_bind_session(a,r,'cs_test_Other') then raise exception 'Session replay incorrect';end if;
 if not public.platform_billing_test_record_event('evt_Early','sub_Fake') then raise exception 'Early event intake failed';end if;
 if not public.platform_billing_test_record_event('evt_Early','sub_Fake') or public.platform_billing_test_record_event('evt_Early','sub_Wrong') then raise exception 'Webhook replay binding failed';end if;
 if public.platform_billing_test_bind_subscription(a,r,'cs_test_Fake','cus_B','sub_Fake') or public.platform_billing_test_bind_subscription(b,r,'cs_test_Fake','cus_A','sub_Fake') then raise exception 'Wrong customer/owner';end if;
 if not public.platform_billing_test_bind_subscription(a,r,'cs_test_Fake','cus_A','sub_Fake') then raise exception 'Subscription binding failed';end if;
 if not public.platform_billing_test_bind_subscription(a,r,'cs_test_Fake','cus_A','sub_Fake') or public.platform_billing_test_bind_subscription(a,r,'cs_test_Fake','cus_A','sub_Other') then raise exception 'Subscription replay invalid';end if;
 if public.platform_billing_test_reserve(b,s,1) is distinct from s then raise exception 'Second owner reserve failed';end if;
 perform public.platform_billing_test_claim(b,s);
 if public.platform_billing_test_bind_session(b,s,'cs_test_Fake') then raise exception 'Duplicate session accepted';end if;
 if not public.platform_billing_test_bind_session(b,s,'cs_test_Second') then raise exception 'Second owner session failed';end if;
 if public.platform_billing_test_bind_subscription(b,s,'cs_test_Second','cus_B','sub_Fake') then raise exception 'Duplicate subscription accepted';end if;
 begin update public.platform_billing_test_offers set price_cents=1;raise exception 'Price overwrite permitted';exception when insufficient_privilege then null;end;
 begin update public.platform_billing_test_customers set customer_id='cus_Changed' where owner_id=a;raise exception 'Customer overwrite permitted';exception when insufficient_privilege then null;end;
 if (select count(*) from public.platform_billing_test_events)<>1 then raise exception 'Replay duplicated event';end if;
end$$;
reset role;
rollback;
