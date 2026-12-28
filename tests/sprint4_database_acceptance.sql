-- Disposable local Supabase only; apply migrations 001–005. Rolls back.
begin;
insert into auth.users(id,email) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','s4-a@example.invalid'),('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','s4-b@example.invalid');
set local role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',true);
insert into public.events(slug,title,starts_at) values('s4-owner-create','Owner created event',now()+interval '1 day');
do $$begin
 if not exists(select 1 from public.events where slug='s4-owner-create' and owner_id=auth.uid() and status='draft' and notification_version=1) then raise exception 'Invalid event defaults';end if;
 begin insert into public.events(slug,title,starts_at,notification_version) values('s4-invalid','Invalid',now(),7);raise exception 'System field insert allowed';exception when insufficient_privilege then null;end;
 begin perform public.create_platform_invitation(gen_random_uuid(),auth.uid(),'Guest',null,null,1,repeat('a',64));raise exception 'Browser can issue capability';exception when insufficient_privilege then null;end;
end$$;
update public.events set status='published' where slug='s4-owner-create';
reset role;
set local role service_role;
do $$
declare ev uuid; a uuid:='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'; b uuid:='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'; issued record;
begin
 select id into ev from public.events where slug='s4-owner-create';
 if exists(select 1 from public.create_platform_invitation(ev,b,'Guest',null,null,1,repeat('a',64))) then raise exception 'Foreign issuance';end if;
 select * into issued from public.create_platform_invitation(ev,a,'Guest',null,null,2,repeat('a',64));
 if not found or issued.expires_at<=now() then raise exception 'Valid issuance failed';end if;
 if not public.submit_platform_rsvp(repeat('a',64),'Guest',true,2) then raise exception 'Issued link fails RSVP';end if;
 update public.events set status='draft' where id=ev;
 if exists(select 1 from public.create_platform_invitation(ev,a,'Guest',null,null,1,repeat('b',64))) then raise exception 'Draft issuance';end if;
 update public.events set status='published' where id=ev;
 update public.events set status='cancelled' where id=ev;
 if exists(select 1 from public.create_platform_invitation(ev,a,'Guest',null,null,1,repeat('c',64))) then raise exception 'Cancelled issuance';end if;
 begin update public.events set status='published' where id=ev;raise exception 'Cancelled event reopened';exception when raise_exception then if SQLERRM<>'Terminal event status' then raise;end if;end;
end$$;
reset role;
rollback;
