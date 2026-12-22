begin;
insert into auth.users(id,email) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','s6c@example.invalid');
insert into public.events(id,owner_id,slug,title,starts_at,status) values('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','s6c-test','Delivery test',now()+interval '1 day','published');
insert into public.invitations(id,event_id,household_name,token_hash,max_guests,expires_at) values
 ('11111111-1111-1111-1111-111111111111','eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee','Test',repeat('a',64),2,now()+interval '2 days');
set local role authenticated;
do $$begin
 begin perform public.apply_notice_provider_event('twilio','x','stop',null,'+12025550123');raise exception 'Browser callback allowed';exception when insufficient_privilege then null;end;
 begin perform 1 from public.notice_provider_attempts;raise exception 'Browser saw provider ledger';exception when insufficient_privilege then null;end;
end$$;
reset role;
set local role service_role;
do $$
declare e uuid:='eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee'; a uuid:='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'; i uuid:='11111111-1111-1111-1111-111111111111'; s uuid; j record; k record;
begin
 perform public.set_notice_preference(repeat('a',64),'email','guest@example.invalid',true);
 perform public.issue_notice_contact_capability(i,'email','verify',repeat('b',64));
 perform public.consume_notice_contact_capability(repeat('b',64),'verify');
 s:=public.create_notice_schedule(e,a,gen_random_uuid(),'event_reminder','email','all',null,null);
 perform public.materialize_notices();select * into j from public.claim_mock_notices();
 if j.job_id is null or public.reserve_notice_provider_attempt(j.job_id,j.lease,'resend') then raise exception 'Unconfigured provider allowed';end if;
 insert into public.notice_provider_limits values('resend',true,1),('twilio',true,1);
 if public.reserve_notice_provider_attempt(j.job_id,gen_random_uuid(),'resend') or public.reserve_notice_provider_attempt(j.job_id,j.lease,'twilio') then raise exception 'Invalid lease or channel allowed';end if;
 if not public.reserve_notice_provider_attempt(j.job_id,j.lease,'resend') then raise exception 'Verified attempt not reserved';end if;
 if public.reserve_notice_provider_attempt(j.job_id,j.lease,'resend') then raise exception 'Duplicate attempt allowed';end if;
 s:=public.create_notice_schedule(e,a,gen_random_uuid(),'event_reminder','email','all',null,null);
 perform public.materialize_notices();select * into k from public.claim_mock_notices();
 if k.job_id is null or public.reserve_notice_provider_attempt(k.job_id,k.lease,'resend') then raise exception 'Daily budget exceeded';end if;
 if public.apply_notice_provider_event('resend','evt_A','delivered','email_Test','guest@example.invalid')<>'unbound' then raise exception 'Unbound event consumed';end if;
 if not public.bind_notice_provider_attempt(j.job_id,'resend','email_Test') then raise exception 'Correlation failed';end if;
 if public.apply_notice_provider_event('resend','evt_A','delivered','email_Test','wrong@example.invalid')<>'rejected' then raise exception 'Wrong recipient accepted';end if;
 if public.apply_notice_provider_event('resend','evt_A','delivered','email_Test','guest@example.invalid')<>'delivered' then raise exception 'Delivery not reconciled';end if;
 if public.apply_notice_provider_event('resend','evt_A','delivered','email_Test','guest@example.invalid')<>'delivered' then raise exception 'Replay not idempotent';end if;
 if public.apply_notice_provider_event('resend','evt_B','suppress','email_Test','guest@example.invalid')<>'suppressed' then raise exception 'Bounce not suppressed';end if;
 if public.set_notice_preference(repeat('a',64),'email','guest@example.invalid',true) then raise exception 'Suppressed email reenabled';end if;
 if public.apply_notice_provider_event('resend','evt_C','accepted','email_Test','guest@example.invalid')<>'suppressed' then raise exception 'Out of order status reversed suppression';end if;
 perform public.set_notice_preference(repeat('a',64),'sms','+12025550123',true);
 if public.apply_notice_provider_event('twilio','SM_test:stop','stop',null,'+12025550123')<>'suppressed' then raise exception 'STOP failed';end if;
 if public.set_notice_preference(repeat('a',64),'sms','+12025550123',true) then raise exception 'STOP suppressed contact reenabled';end if;
end$$;
reset role;
rollback;
