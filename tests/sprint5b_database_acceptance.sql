-- Local disposable transaction only: simulated refund lifecycle and access.
begin;
insert into auth.users(id,email) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','s5b-a@example.invalid'),('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','s5b-b@example.invalid');
insert into public.events(id,owner_id,slug,title,starts_at,status) values('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','s5b-test','Refund test',now()+interval '1 day','published');
set local role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',true);
do $$begin
 begin perform public.ticket_void_order('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',auth.uid(),gen_random_uuid());raise exception 'Browser can void directly';exception when insufficient_privilege then null;end;
end$$;
reset role;
set local role service_role;
do $$
declare e uuid:='eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee'; a uuid:='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'; b uuid:='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'; t uuid; r jsonb; o uuid; code uuid; again jsonb;
begin
 perform public.set_ticket_storefront(e,a,repeat('a',64));
 t:=public.create_ticket_type(e,a,'Test',2500,2);
 r:=public.create_ticket_order(repeat('a',64),repeat('b',64),t,2,2500);
 if r is null then raise exception 'Order unavailable';end if;
 o:=(r->>'order_id')::uuid;code:=(r->'tickets'->0->>'code')::uuid;
 if public.ticket_void_order(e,b,o)<>'unavailable' then raise exception 'Cross-owner void';end if;
 if public.ticket_void_order(e,a,o)<>'voided' or public.ticket_void_order(e,a,o)<>'already_voided' then raise exception 'Void failed / duplicate';end if;
 if public.ticket_check_in(e,a,code)<>'unavailable' then raise exception 'Voided ticket admitted';end if;
 if not (public.ticket_receipt(repeat('b',64))->>'voided')::boolean then raise exception 'Receipt not marked void';end if;
 again:=public.create_ticket_order(repeat('a',64),repeat('b',64),t,2,2500);
 if again is null or not (again->>'voided')::boolean or (again->>'order_id')::uuid<>o then raise exception 'Retry reopened voided order';end if;
 if (public.ticket_catalog(repeat('a',64))->'types'->0->>'remaining')::int<>2 then raise exception 'Inventory not restored';end if;
 r:=public.create_ticket_order(repeat('a',64),repeat('c',64),t,2,2500);
 if r is null then raise exception 'Released inventory not reusable';end if;
 code:=(r->'tickets'->0->>'code')::uuid;
 if public.ticket_check_in(e,a,code)<>'checked_in' then raise exception 'Valid check-in failed';end if;
 if public.ticket_void_order(e,a,(r->>'order_id')::uuid)<>'checked_in' then raise exception 'Admitted order voided';end if;
 if (public.ticket_summary(e,a)->>'test_gross_cents')::int<>10000 or (public.ticket_summary(e,a)->>'test_refunded_cents')::int<>5000 then raise exception 'Refund totals wrong';end if;
end$$;
reset role;
rollback;
