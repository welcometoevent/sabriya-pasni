-- Run via psql against a DISPOSABLE local Supabase DB after migrations.
-- All synthetic data is rolled back. Raises an exception on any failure.
begin;
insert into auth.users(id,email) values
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','sprint1-owner-a@example.invalid'),
 ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','sprint1-owner-b@example.invalid');
insert into public.events(id,owner_id,slug,title,starts_at) values
 ('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','synthetic-test-event','Synthetic event',now()+interval '1 day');
set local role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',true);
do $$ begin
 if (select count(*) from public.events where id='eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee')<>1 then raise exception 'Owner cannot read event'; end if;
 begin
  update public.events set owner_id='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb' where id='eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
  raise exception 'Owner could transfer ownership directly';
 exception when insufficient_privilege then null; end;
 begin perform * from public.invitations; raise exception 'Organizer can directly read invitations';
 exception when insufficient_privilege then null; end;
 begin perform public.submit_platform_rsvp(repeat('a',64),'Test',true,1); raise exception 'Organizer can directly invoke guest RPC';
 exception when insufficient_privilege then null; end;
end $$;
update public.events set status='published' where id='eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
select set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',true);
do $$ declare touched integer; begin
 if exists(select 1 from public.events where id='eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee') then raise exception 'Cross-owner select'; end if;
 update public.events set title='Unauthorized' where id='eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
 get diagnostics touched=row_count; if touched<>0 then raise exception 'Cross-owner update'; end if;
 begin
  insert into public.events(owner_id,slug,title,starts_at) values('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','invalid-owner','Invalid',now());
  raise exception 'Cross-owner insert';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role anon;
do $$ begin
 begin perform * from public.events; raise exception 'Anonymous event select';
 exception when insufficient_privilege then null; end;
 begin perform public.submit_platform_rsvp(repeat('a',64),'Test',true,1); raise exception 'Anonymous RPC execution';
 exception when insufficient_privilege then null; end;
end $$;
reset role;
set local role service_role;
insert into public.invitations(id,event_id,household_name,token_hash,max_guests,expires_at) values
 ('11111111-1111-1111-1111-111111111111','eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee','Synthetic family',repeat('a',64),2,now()+interval '1 day');
do $$ begin
 if public.submit_platform_rsvp(repeat('a',64),'Test',true,3) then raise exception 'Maximum guest bypass'; end if;
 if not public.submit_platform_rsvp(repeat('a',64),'Test',true,2) then raise exception 'Valid RSVP failed'; end if;
 if not public.submit_platform_rsvp(repeat('a',64),'Test',false,0) then raise exception 'RSVP update failed'; end if;
 if (select count(*) from public.event_rsvps where invitation_id='11111111-1111-1111-1111-111111111111')<>1 then raise exception 'Duplicate RSVP'; end if;
 update public.events set status='draft' where id='eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
 if public.submit_platform_rsvp(repeat('a',64),'Test',true,1) then raise exception 'Draft event RSVP'; end if;
 update public.events set status='published' where id='eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
 update public.invitations set expires_at=now()-interval '1 minute' where id='11111111-1111-1111-1111-111111111111';
 if public.submit_platform_rsvp(repeat('a',64),'Test',true,1) then raise exception 'Expired token RSVP'; end if;
 update public.invitations set expires_at=now()+interval '1 day',revoked_at=now() where id='11111111-1111-1111-1111-111111111111';
 if public.submit_platform_rsvp(repeat('a',64),'Test',true,1) then raise exception 'Revoked token RSVP'; end if;
 if not public.platform_admit('guest:'||repeat('b',64),1) then raise exception 'First request denied'; end if;
 if public.platform_admit('guest:'||repeat('b',64),1) then raise exception 'Rate limit not enforced'; end if;
end $$;
reset role;
rollback;
