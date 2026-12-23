-- Run only against the disposable local database. All synthetic counters rolled back.
begin;
-- Fresh CI database; prior fixtures are rolled back. Fail rather than reset existing counters.
do $$begin
 if exists(select 1 from public.platform_rate_buckets where window_start=date_trunc('minute',now())) then
  raise exception 'Expected empty current admission window';
 end if;
end$$;
set local role service_role;
do $$
declare i integer; a text:='owner:aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
 b text:='owner:bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';
 guest text; j jsonb;
begin
 if public.platform_admit(a,61) or public.platform_admit('guest:'||repeat('a',64),21) then raise exception 'Per-caller maximum not enforced';end if;
 -- Vary fictional hashes so each caller remains below its individual cap.
 for i in 1..480 loop
  guest:='guest:'||repeat(md5('synthetic-'||i::text),2);
  if not public.platform_admit(guest,20) then raise exception 'Guest budget unavailable at %',i;end if;
 end loop;
 if public.platform_admit('guest:'||repeat('f',64),20) then raise exception 'Guest exceeded reserved threshold';end if;
 for i in 1..60 loop
  if not public.platform_admit(a,60) then raise exception 'First organizer reserve unavailable';end if;
 end loop;
 for i in 1..60 loop
  if not public.platform_admit(b,60) then raise exception 'Second organizer reserve unavailable';end if;
 end loop;
 if public.platform_admit('owner:cccccccc-cccc-4ccc-8ccc-cccccccccccc',60) then raise exception 'Global budget exceeded';end if;
 j:=public.platform_ops_snapshot();
 if (j->'admission'->>'guest_owner_requests')::int<>600 then raise exception 'Global counter mismatch';end if;
 -- Fixed auth and sandbox lanes are unchanged.
 if not public.platform_admit('auth:invitations',120) or not public.platform_admit('stripe-test:global',60) then raise exception 'Independent lane unavailable';end if;
end$$;
reset role;
rollback;
