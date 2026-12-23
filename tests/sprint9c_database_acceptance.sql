-- Synthetic request intake verification only; all data rolled back.
begin;
insert into auth.users(id,email) values
 ('a9999999-9999-4999-8999-999999999991','privacy-a@example.invalid'),
 ('a9999999-9999-4999-8999-999999999992','privacy-b@example.invalid');
insert into public.events(id,owner_id,slug,title,starts_at) values
 ('a9999999-9999-4999-8999-999999999993','a9999999-9999-4999-8999-999999999991','privacy-test','Synthetic privacy event',now()+interval '1 day');
set local role authenticated;
do $$ begin
 begin perform 1 from public.account_privacy_requests;raise exception 'Client table access';exception when insufficient_privilege then null;end;
 begin perform public.account_privacy_submit(gen_random_uuid(),'deletion',null);raise exception 'Client RPC access';exception when insufficient_privilege then null;end;
end $$;
reset role;
set local role service_role;
do $$
declare a uuid:='a9999999-9999-4999-8999-999999999991';b uuid:='a9999999-9999-4999-8999-999999999992';first_id uuid;second_id uuid;row_data jsonb;
begin
 if public.account_privacy_list(a)<>'[]'::jsonb then raise exception 'Unexpected privacy rows';end if;
 if public.account_privacy_submit(a,'invalid',null) is not null then raise exception 'Invalid kind accepted';end if;
 row_data:=public.account_privacy_submit(a,'deletion',null);first_id:=(row_data->>'id')::uuid;
 if first_id is null or row_data->>'state' is distinct from 'requested' or row_data?'owner_id' then raise exception 'Request intake shape';end if;
 if (public.account_privacy_submit(a,'deletion',null)->>'id')::uuid<>first_id then raise exception 'Duplicate request';end if;
 if public.account_privacy_list(b)<>'[]'::jsonb or public.account_privacy_cancel(b,first_id) is not null then raise exception 'Foreign access';end if;
 if public.account_privacy_cancel(a,first_id)->>'state' is distinct from 'cancelled' then raise exception 'Cancel failed';end if;
 if public.account_privacy_cancel(a,first_id)->>'state' is distinct from 'cancelled' then raise exception 'Cancel retry failed';end if;
 if public.account_privacy_submit(a,'deletion',null)->>'state' is distinct from 'cancelled' then raise exception 'Stale submit reopened cancelled request';end if;
 row_data:=public.account_privacy_submit(a,'deletion',first_id);second_id:=(row_data->>'id')::uuid;
 if second_id is null or first_id=second_id or row_data->>'state' is distinct from 'requested' then raise exception 'Explicit re-request failed';end if;
 if public.account_privacy_cancel(a,first_id) is not null then raise exception 'Stale cancel changed reopened request';end if;
 if (public.account_privacy_submit(a,'deletion',first_id)->>'id')::uuid<>second_id then raise exception 'Reopen retry changed request ID';end if;
 if public.account_privacy_submit(a,'export',null)->>'state' is distinct from 'requested' then raise exception 'Export request failed';end if;
 if jsonb_array_length(public.account_privacy_list(a))<>2 then raise exception 'Request bound failed';end if;
 if not exists(select 1 from public.events where owner_id=a) then raise exception 'Request removed event';end if;
end $$;
reset role;
do $$begin
 if not exists(select 1 from auth.users where id='a9999999-9999-4999-8999-999999999991') then raise exception 'Request removed account';end if;
end $$;
rollback;
