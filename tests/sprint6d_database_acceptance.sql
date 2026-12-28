begin;
insert into auth.users(id,email) values ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','s6d@example.invalid');
insert into public.events(id,owner_id,slug,title,starts_at,status) values('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','s6d-test','Delivery test',now()+interval '1 day','published');
insert into public.invitations(id,event_id,household_name,token_hash,max_guests,expires_at) values
 ('11111111-1111-1111-1111-111111111111','eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee','Test',repeat('a',64),2,now()+interval '2 days');
set local role authenticated;
do $$begin
 begin perform public.staging_notice_candidate('resend');raise exception 'Browser candidate allowed';exception when insufficient_privilege then null;end;
 begin perform public.notice_delivery_history(gen_random_uuid(),gen_random_uuid());raise exception 'Browser delivery history allowed';exception when insufficient_privilege then null;end;
 begin perform 1 from public.notice_staging_dispatches;raise exception 'Browser saw dispatches';exception when insufficient_privilege then null;end;
end$$;
reset role;
set local role service_role;
do $$
declare e uuid:='eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee'; a uuid:='aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa'; i uuid:='11111111-1111-1111-1111-111111111111'; d uuid; n uuid; job uuid; c jsonb; s uuid;
begin
 perform public.set_notice_preference(repeat('a',64),'email','guest@example.invalid',true);
 if public.staging_notice_candidate('resend') is not null then raise exception 'Default enabled';end if;
 insert into public.notice_provider_limits values('resend',true,2);
 insert into public.notice_staging_policy values('resend',true,2,1000,2000);
 if public.staging_notice_candidate('resend') is not null then raise exception 'Non-allowlisted recipient';end if;
 insert into public.notice_staging_recipients values('resend',encode(sha256(convert_to('guest@example.invalid','UTF8')),'hex'));
 c:=public.staging_notice_candidate('resend');
 if c->>'kind' is distinct from 'verify' then raise exception 'No proof candidate';end if;
 if public.reserve_staging_notice('resend',i,1,null,'wrong@example.invalid',repeat('b',64)) is not null then raise exception 'Destination mismatch';end if;
 d:=public.reserve_staging_notice('resend',i,1,null,'guest@example.invalid',repeat('b',64));
 if d is null or not public.staging_notice_ready(d) then raise exception 'Proof reservation failed';end if;
 if public.reserve_staging_notice('resend',i,1,null,'guest@example.invalid',repeat('b',64)) is not null then raise exception 'Duplicate proof';end if;
 if not public.finish_staging_notice(d,'verify_message') then raise exception 'Binding failed';end if;
 if public.apply_notice_provider_event('resend','evt_verify','delivered','verify_message','wrong@example.invalid')<>'rejected' then raise exception 'Wrong proof callback';end if;
 if public.apply_notice_provider_event('resend','evt_verify','delivered','verify_message','guest@example.invalid')<>'delivered' then raise exception 'Proof delivery not recorded';end if;
 if not public.consume_notice_contact_capability(repeat('b',64),'verify') then raise exception 'Proof link failed';end if;
 s:=public.create_notice_schedule(e,a,gen_random_uuid(),'event_reminder','email','all',null,null);
 perform public.materialize_notices();
 if exists(select 1 from public.claim_mock_notices()) then raise exception 'Mock stole rehearsal jobs';end if;
 c:=public.staging_notice_candidate('resend');job:=(c->>'job_id')::uuid;
 if job is null then raise exception 'No reminder candidate';end if;
 n:=public.reserve_staging_notice('resend',i,1,job,'guest@example.invalid',repeat('c',64));
 if n is null or not public.staging_notice_ready(n) then raise exception 'Reminder reservation failed';end if;
 if not public.finish_staging_notice(n,'notice_message') then raise exception 'Notice binding failed';end if;
 if public.apply_notice_provider_event('resend','evt_notice','delivered','notice_message','guest@example.invalid')<>'delivered' then raise exception 'Reminder delivery not recorded';end if;
 if (select state from public.notice_staging_dispatches where id=n)<>'delivered' then raise exception 'Reminder ledger not reconciled';end if;
 if public.notice_delivery_mode()<>'allowlisted-staging' then raise exception 'Staging mode not reflected';end if;
 if not exists(select 1 from jsonb_array_elements(public.notice_delivery_history(e,a)) x where x->>'id'=s::text and (x->>'provider_delivered')::integer=1) then raise exception 'Owner aggregate missing';end if;
 if public.notice_delivery_history(e,gen_random_uuid())<>'[]'::jsonb then raise exception 'Cross-owner aggregate exposed';end if;
 if public.notice_delivery_history(e,a)::text like '%notice_message%' or public.notice_delivery_history(e,a)::text like '%guest@example.invalid%' then raise exception 'Private delivery metadata exposed';end if;

 s:=public.create_notice_schedule(e,a,gen_random_uuid(),'event_reminder','email','all',null,null);perform public.materialize_notices();
 c:=public.staging_notice_candidate('resend');job:=(c->>'job_id')::uuid;
 if job is null or public.reserve_staging_notice('resend',i,1,job,'guest@example.invalid',repeat('c',64)) is not null then raise exception 'Budget not enforced';end if;
 if not public.consume_notice_contact_capability(repeat('c',64),'unsubscribe') then raise exception 'Unsubscribe failed';end if;
 if public.staging_notice_ready(n) or public.staging_notice_candidate('resend') is not null then raise exception 'Opted out candidate';end if;
end$$;
reset role;
rollback;
