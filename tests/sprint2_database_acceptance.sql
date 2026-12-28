-- Disposable local/staging Supabase only. Apply migrations 001–003 first.
begin;
insert into auth.users(id,email) values
 ('aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','sprint2-a@example.invalid'),
 ('bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb','sprint2-b@example.invalid');
insert into public.events(id,owner_id,slug,title,starts_at) values('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa','synthetic-s2','Synthetic event',now()+interval '1 day');
set local role authenticated;
select set_config('request.jwt.claim.sub','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',true);
update public.events set template_id='summit',accent_color='#123456',font_key='sans',access_mode='shared_link',shared_max_guests=3,status='published',
 cover_path='eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee/11111111-1111-1111-1111-111111111111.png'
 where id='eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
do $$begin
 begin
  update public.events set cover_path='bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb/11111111-1111-1111-1111-111111111111.png' where id='eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
  raise exception 'Foreign media path accepted';
 exception when check_violation then null;end;
 begin
  perform public.rotate_event_share('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',repeat('a',64));
  raise exception 'Browser could invoke server-only rotate function';
 exception when insufficient_privilege then null;end;
end$$;
-- Metadata-level RLS test; object bytes are not uploaded by this SQL fixture.
insert into storage.objects(bucket_id,name) values('event-covers','eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee/11111111-1111-1111-1111-111111111111.png');
select set_config('request.jwt.claim.sub','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',true);
do $$begin
 if exists(select 1 from storage.objects where bucket_id='event-covers' and name like 'eeeeeeee-%') then raise exception 'Foreign cover metadata read';end if;
 begin insert into storage.objects(bucket_id,name) values('event-covers','eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee/22222222-2222-2222-2222-222222222222.png');raise exception 'Foreign cover insert';
 exception when insufficient_privilege then null;end;
end$$;
reset role;
set local role service_role;
do $$begin
 if public.rotate_event_share('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee','bbbbbbbb-bbbb-bbbb-bbbb-bbbbbbbbbbbb',repeat('a',64)) is not null then raise exception 'Cross-owner shared link';end if;
 if public.rotate_event_share('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',repeat('a',64)) is null then raise exception 'Owner could not rotate';end if;
 if public.submit_shared_rsvp(repeat('a',64),repeat('b',64),'Guest',true,4) then raise exception 'Shared guest limit bypass';end if;
 if not public.submit_shared_rsvp(repeat('a',64),repeat('b',64),'Guest',true,2) then raise exception 'Shared RSVP failed';end if;
 if not public.submit_shared_rsvp(repeat('a',64),repeat('b',64),'Guest',false,0) then raise exception 'Idempotent submission failed';end if;
 if (select count(*) from public.invitations where token_hash=repeat('b',64))<>1 then raise exception 'Duplicate invitation';end if;
 if (select count(*) from public.event_rsvps where event_id='eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee')<>1 then raise exception 'Duplicate RSVP';end if;
 if not public.submit_platform_rsvp(repeat('b',64),'Guest',true,3) then raise exception 'Private response link failed';end if;
 if public.rotate_event_share('eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee','aaaaaaaa-aaaa-aaaa-aaaa-aaaaaaaaaaaa',repeat('c',64)) is null then raise exception 'Rotation failed';end if;
 if public.submit_shared_rsvp(repeat('a',64),repeat('d',64),'Guest 2',true,1) then raise exception 'Former shared link still valid';end if;
 update public.events set status='draft' where id='eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
 update public.events set status='published' where id='eeeeeeee-eeee-eeee-eeee-eeeeeeeeeeee';
 if public.submit_shared_rsvp(repeat('c',64),repeat('d',64),'Guest 2',true,1) then raise exception 'Unpublished shared link reactivated';end if;
end$$;
reset role;
rollback;
