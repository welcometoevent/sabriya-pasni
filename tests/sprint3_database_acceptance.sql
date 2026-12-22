-- Disposable staging only; requires all four migrations. Synthetic data, rollback.
begin;
insert into auth.users(id,email) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','s3-a@example.invalid'),('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','s3-b@example.invalid');
insert into public.events(id,owner_id,slug,title,starts_at) values('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','s3-synthetic','Test event',now()+interval '1 day');
set local role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',true);
update public.events set status='published' where id='eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
do $$begin
 begin perform public.materialize_notices();raise exception 'Browser invoked worker';exception when insufficient_privilege then null;end;
 begin perform 1 from public.notification_preferences;raise exception 'Browser read preferences';exception when insufficient_privilege then null;end;
end$$;
reset role;
set local role service_role;
insert into public.invitations(event_id,household_name,token_hash,max_guests,expires_at) values
 ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee','Opted in',repeat('a',64),2,now()+interval '2 days'),
 ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee','Not opted in',repeat('b',64),2,now()+interval '2 days');
do $$
declare ev uuid:='eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee'; a uuid:='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'; b uuid:='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb'; req uuid:=gen_random_uuid(); s uuid; j record;
begin
 if not public.set_notice_preference(repeat('a',64),'email','s3-guest@example.invalid',true) then raise exception 'Consent failed';end if;
 if public.create_notice_schedule(ev,b,req,'rsvp_reminder','email','pending',null,null) is not null then raise exception 'Cross-owner schedule';end if;
 s:=public.create_notice_schedule(ev,a,req,'rsvp_reminder','email','pending',null,null);
 if s is null or public.create_notice_schedule(ev,a,req,'rsvp_reminder','email','pending',null,null) is distinct from s then raise exception 'Idempotency failed';end if;
 if public.materialize_notices()<>1 or public.materialize_notices()<>0 then raise exception 'Unexpected recipient count or duplicate';end if;
 select * into j from public.claim_mock_notices();
 if not found then raise exception 'No job claimed';end if;
 if public.finish_mock_notice(j.job_id,gen_random_uuid(),true) then raise exception 'Bad lease accepted';end if;
 if not public.finish_mock_notice(j.job_id,j.lease,true) then raise exception 'Completion failed';end if;
 if not exists(select 1 from public.notice_history(ev,a) where id=s and simulated=1) then raise exception 'Simulated history missing';end if;
 if exists(select 1 from public.notice_history(ev,b)) then raise exception 'Foreign history disclosed';end if;
 s:=public.create_notice_schedule(ev,a,gen_random_uuid(),'event_reminder','email','all',null,null);
 perform public.materialize_notices();
 if not public.set_notice_preference(repeat('a',64),'email',null,false) then raise exception 'Opt-out failed';end if;
 if exists(select 1 from public.claim_mock_notices()) then raise exception 'Opt-out job claimed';end if;
 if not exists(select 1 from public.notice_history(ev,a) where id=s and suppressed=1) then raise exception 'Suppression missing';end if;
 perform public.set_notice_preference(repeat('a',64),'sms','+14105550123',true);
 s:=public.create_notice_schedule(ev,a,gen_random_uuid(),'event_reminder','sms','all',120,null);
 update public.events set starts_at=starts_at+interval '1 day' where id=ev;
 if not exists(select 1 from public.notification_schedules where id=s and status='scheduled' and due_at=(select starts_at-interval '2 hours' from public.events where id=ev)) then raise exception 'Relative schedule not updated';end if;
 update public.events set status='cancelled' where id=ev;
 if not exists(select 1 from public.notification_schedules where id=s and status='cancelled') then raise exception 'Stale reminder';end if;
 perform public.materialize_notices();
 select * into j from public.claim_mock_notices();
 if not found or j.kind<>'event_cancellation' or j.channel<>'sms' then raise exception 'Cancellation notice missing';end if;
 if not public.finish_mock_notice(j.job_id,j.lease,true) then raise exception 'Cancellation completion failed';end if;
 if not public.set_notice_preference(repeat('a',64),'sms',null,false) then raise exception 'Cancelled event opt-out failed';end if;
end$$;
reset role;
rollback;
