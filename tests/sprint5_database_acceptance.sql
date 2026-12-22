-- Disposable local only. Synthetic data and rollback.
begin;
insert into auth.users(id,email) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','s5-a@example.invalid'),('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','s5-b@example.invalid');
insert into public.events(id,owner_id,slug,title,starts_at,status) values('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','s5-test','Ticket test',now()+interval '1 day','published');
set local role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',true);
do $$begin
 begin perform 1 from public.ticket_orders;raise exception 'Browser can read orders';exception when insufficient_privilege then null;end;
 begin perform public.ticket_summary('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee',auth.uid());raise exception 'Browser can invoke ticket RPC';exception when insufficient_privilege then null;end;
end$$;
reset role;
set local role service_role;
do $$
declare e uuid:='eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee'; a uuid:='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'; b uuid:='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'; t uuid; f uuid; r jsonb; retry jsonb; code uuid;
begin
 if public.set_ticket_storefront(e,b,repeat('a',64)) then raise exception 'Foreign storefront';end if;
 if not public.set_ticket_storefront(e,a,repeat('a',64)) then raise exception 'Storefront failed';end if;
 if public.create_ticket_type(e,b,'VIP',2500,2) is not null then raise exception 'Foreign category';end if;
 t:=public.create_ticket_type(e,a,'VIP',2500,2);
 f:=public.create_ticket_type(e,a,'Free',0,2);
 if t is null or f is null then raise exception 'Category creation failed';end if;
 if public.ticket_catalog(repeat('a',64)) is null then raise exception 'Catalog missing';end if;
 if public.create_ticket_order(repeat('a',64),repeat('b',64),t,2,1) is not null then raise exception 'Forged price accepted';end if;
 r:=public.create_ticket_order(repeat('a',64),repeat('b',64),t,2,2500);
 if r is null or r->>'state'<>'simulated_paid' or (r->>'total_cents')::int<>5000 or jsonb_array_length(r->'tickets')<>2 then raise exception 'Paid mock order wrong';end if;
 retry:=public.create_ticket_order(repeat('a',64),repeat('b',64),t,2,2500);
 if retry is distinct from r then raise exception 'Retry changed receipt';end if;
 if public.create_ticket_order(repeat('a',64),repeat('c',64),t,1,2500) is not null then raise exception 'Oversold';end if;
 if public.ticket_receipt(repeat('a',64)) is not null then raise exception 'Storefront grants receipt';end if;
 code:=(r->'tickets'->0->>'code')::uuid;
 if public.ticket_check_in(e,b,code)<>'unavailable' then raise exception 'Foreign check-in';end if;
 if public.ticket_check_in(e,a,code)<>'checked_in' or public.ticket_check_in(e,a,code)<>'already_checked_in' then raise exception 'Check-in not idempotent';end if;
 r:=public.create_ticket_order(repeat('a',64),repeat('d',64),f,1,0);
 if r is null or r->>'state'<>'free_test' then raise exception 'Free test order failed';end if;
 if not public.close_ticket_type(e,a,f) then raise exception 'Close failed';end if;
 if public.create_ticket_order(repeat('a',64),repeat('e',64),f,1,0) is not null then raise exception 'Closed category accepted';end if;
 if (public.ticket_summary(e,a)->>'test_gross_cents')::int<>5000 or public.ticket_summary(e,b) is not null then raise exception 'Summary incorrect';end if;
 update public.events set status='cancelled' where id=e;
 if public.ticket_catalog(repeat('a',64)) is not null or public.ticket_check_in(e,a,code)<>'unavailable' then raise exception 'Cancelled event accepted';end if;
 if public.ticket_receipt(repeat('b',64))->>'event_status'<>'cancelled' then raise exception 'Receipt status missing';end if;
end$$;
reset role;
rollback;
