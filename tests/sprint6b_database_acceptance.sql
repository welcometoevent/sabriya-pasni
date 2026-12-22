begin;
insert into auth.users(id,email) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','s6b@example.invalid');
insert into public.events(id,owner_id,slug,title,starts_at,status) values('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','s6b-test','Contact test',now()+interval '1 day','published');
insert into public.invitations(id,event_id,household_name,token_hash,max_guests,expires_at) values
 ('11111111-1111-1111-1111-111111111111','eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee','Test',repeat('a',64),2,now()+interval '2 days');
set local role authenticated;
do $$begin
 begin perform public.issue_notice_contact_capability(gen_random_uuid(),'email','verify',repeat('b',64));raise exception 'Browser can issue proof';exception when insufficient_privilege then null;end;
 begin perform 1 from public.notice_consent_audit;raise exception 'Browser read audit';exception when insufficient_privilege then null;end;
 begin perform public.consume_notice_contact_capability(repeat('b',64),'verify');raise exception 'Browser direct consumes proof';exception when insufficient_privilege then null;end;
end$$;
reset role;
set local role service_role;
do $$
declare e uuid:='eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee'; a uuid:='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'; i uuid:='11111111-1111-1111-1111-111111111111'; s uuid; j uuid;
begin
 if not public.set_notice_preference(repeat('a',64),'email','old@example.invalid',true) then raise exception 'Consent failed';end if;
 s:=public.create_notice_schedule(e,a,gen_random_uuid(),'event_reminder','email','all',null,null);
 perform public.materialize_notices();select id into j from public.notification_jobs where schedule_id=s;
 if j is null or public.notice_job_verified_eligible(j) then raise exception 'Unverified delivery eligible';end if;
 if not public.issue_notice_contact_capability(i,'email','verify',repeat('b',64)) then raise exception 'Issue failed';end if;
 if public.issue_notice_contact_capability(i,'email','verify',repeat('c',64)) then raise exception 'Active challenge replaced';end if;
 if public.consume_notice_contact_capability(repeat('b',64),'unsubscribe') then raise exception 'Wrong purpose accepted';end if;
 perform public.set_notice_preference(repeat('a',64),'email','new@example.invalid',true);
 if public.consume_notice_contact_capability(repeat('b',64),'verify') then raise exception 'Stale contact verified';end if;
 if not public.issue_notice_contact_capability(i,'email','verify',repeat('c',64)) then raise exception 'New challenge denied';end if;
 update public.notice_contact_capabilities set expires_at=now()-interval '1 second' where token_hash=repeat('c',64);
 if public.consume_notice_contact_capability(repeat('c',64),'verify') then raise exception 'Expired challenge accepted';end if;
 if not public.issue_notice_contact_capability(i,'email','verify',repeat('d',64)) then raise exception 'Replacement denied';end if;
 if not public.consume_notice_contact_capability(repeat('d',64),'verify') then raise exception 'Verification failed';end if;
 if public.consume_notice_contact_capability(repeat('d',64),'verify') then raise exception 'Verification replay accepted';end if;
 if public.notice_job_verified_eligible(j) then raise exception 'Stale revision eligible';end if;
 s:=public.create_notice_schedule(e,a,gen_random_uuid(),'event_reminder','email','all',null,null);
 perform public.materialize_notices();select id into j from public.notification_jobs where schedule_id=s;
 if not public.notice_job_verified_eligible(j) then raise exception 'Verified current contact denied';end if;
 if not public.issue_notice_contact_capability(i,'email','unsubscribe',repeat('e',64)) then raise exception 'Unsubscribe issuance denied';end if;
 update public.invitations set expires_at=now()-interval '1 second' where id=i;
 if not public.consume_notice_contact_capability(repeat('e',64),'unsubscribe') or not public.consume_notice_contact_capability(repeat('e',64),'unsubscribe') then raise exception 'Expired invitation unsubscribe or retry failed';end if;
 if public.notice_job_verified_eligible(j) or exists(select 1 from public.notification_preferences where invitation_id=i and enabled) then raise exception 'Unsubscribe failed';end if;
 if not exists(select 1 from public.notice_consent_audit where invitation_id=i and action='verified') or not exists(select 1 from public.notice_consent_audit where invitation_id=i and action='revoked') then raise exception 'Audit missing';end if;
 update public.invitations set expires_at=now()+interval '2 days' where id=i;
 perform public.set_notice_preference(repeat('a',64),'sms','+12025550123',true);
 perform public.issue_notice_contact_capability(i,'sms','verify',repeat('f',64));
 perform public.suppress_notice_destination('sms','+12025550123');
 if public.consume_notice_contact_capability(repeat('f',64),'verify') or public.set_notice_preference(repeat('a',64),'sms','+12025550123',true) then raise exception 'Suppressed contact verified or reenabled';end if;
end$$;
reset role;
rollback;
