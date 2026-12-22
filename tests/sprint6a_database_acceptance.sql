begin;
set local role authenticated;
do $$begin
 begin perform public.platform_ops_snapshot();raise exception 'Browser can access global status';exception when insufficient_privilege then null;end;
 begin perform public.platform_admit('stripe-test:global',1);raise exception 'Browser can consume fixed budget';exception when insufficient_privilege then null;end;
end$$;
reset role;
set local role service_role;
do $$
declare j jsonb; key text;
begin
 -- Exact production checkout key; previous migration denied it before provider invocation.
 if not public.platform_admit('stripe-test:global',2) then raise exception 'Sandbox checkout lane denied';end if;
 if not public.platform_admit('stripe-test:global',2) then raise exception 'Second sandbox checkout denied';end if;
 if public.platform_admit('stripe-test:global',2) or public.platform_admit('stripe-test:global',120) then raise exception 'Sandbox quota not bounded';end if;
 foreach key in array array['auth:invitations','auth:notifications','auth:ticketing'] loop
  if not public.platform_admit(key,1) then raise exception 'Auth lane unavailable';end if;
  if public.platform_admit(key,1) then raise exception 'Auth lane exceeded';end if;
 end loop;
 if public.platform_admit('global',120) or public.platform_admit('auth:unknown',1) or public.platform_admit('owner:'||repeat('a',64),1) or public.platform_admit('guest:'||repeat('-',64),1) then raise exception 'Unexpected admission key supported';end if;
 if not public.platform_admit('guest:'||repeat('b',64),1) then raise exception 'Guest admission regression';end if;
 if public.platform_admit('guest:'||repeat('b',64),1) then raise exception 'Guest limit regression';end if;
 j:=public.platform_ops_snapshot();
 if j->'notifications'->>'mode'<>'mock' or (j->'admission'->>'sandbox_requests')::int<>2 or (j->'admission'->>'guest_owner_requests')::int<>2 then raise exception 'Operational counters incorrect';end if;
 if j?'token_hash' or j?'account_id' then raise exception 'Private information exposed';end if;
end$$;
reset role;
rollback;
