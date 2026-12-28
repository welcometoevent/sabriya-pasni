-- Sprint 3: disposable staging only. No scheduler or live provider is enabled.
alter table public.events drop constraint events_status_check,
 add constraint events_status_check check(status in ('draft','published','archived','cancelled')),
 add column notification_version integer not null default 1;
create table public.notification_preferences (
 invitation_id uuid not null references public.invitations(id) on delete cascade,
 channel text not null check(channel in ('email','sms')),
 destination text not null check(length(destination) between 1 and 254),
 enabled boolean not null default false,
 consent_at timestamptz,
 revoked_at timestamptz,
 verified_at timestamptz, -- No guest-facing code is allowed to set this.
 revision integer not null default 1,
 primary key(invitation_id,channel)
);
create table public.notification_suppressions (
 channel text not null check(channel in ('email','sms')),
 destination text not null,
 created_at timestamptz not null default now(),
 primary key(channel,destination)
);
create table public.notification_schedules (
 id uuid primary key default gen_random_uuid(),
 event_id uuid not null references public.events(id) on delete cascade,
 target_invitation uuid,
 request_key text not null check(length(request_key)<=200),
 kind text not null check(kind in ('invitation','rsvp_confirmation','rsvp_reminder','event_reminder','event_update','event_cancellation')),
 channel text not null check(channel in ('email','sms')),
 audience text not null check(audience in ('all','pending','confirmed')),
 lead_minutes integer check(lead_minutes in (120,1440,4320,10080)),
 due_at timestamptz not null,
 event_version integer not null,
 status text not null default 'scheduled' check(status in ('scheduled','materialized','cancelled')),
 created_at timestamptz not null default now(),
 unique(event_id,request_key),
 foreign key(event_id,target_invitation) references public.invitations(event_id,id) on delete cascade
);
create index notification_schedules_due on public.notification_schedules(due_at) where status='scheduled';
create table public.notification_jobs (
 id uuid primary key default gen_random_uuid(),
 schedule_id uuid not null references public.notification_schedules(id) on delete cascade,
 invitation_id uuid not null references public.invitations(id) on delete cascade,
 preference_revision integer not null,
 status text not null default 'queued' check(status in ('queued','processing','simulated','suppressed','failed','cancelled')),
 attempts integer not null default 0,
 due_at timestamptz not null,
 lease_token uuid,
 lease_until timestamptz,
 finished_at timestamptz,
 result_code text check(result_code in ('mock_ok','not_eligible','mock_error','attempt_limit','cancelled')),
 created_at timestamptz not null default now(),
 unique(schedule_id,invitation_id)
);
create index notification_jobs_due on public.notification_jobs(due_at) where status in ('queued','processing');
alter table public.notification_preferences enable row level security;
alter table public.notification_suppressions enable row level security;
alter table public.notification_schedules enable row level security;
alter table public.notification_jobs enable row level security;
revoke all on public.notification_preferences,public.notification_suppressions,public.notification_schedules,public.notification_jobs from public,anon,authenticated;
grant all on public.notification_preferences,public.notification_suppressions,public.notification_schedules,public.notification_jobs to service_role;

-- Guest token authorizes only preference status, not disclosure of contacts.
-- Opt-out remains available even after expiry, event cancellation or revocation.
create function public.notice_preferences(p_hash text) returns jsonb
 language sql security invoker set search_path='' as $$
 select case when not exists(select 1 from public.invitations where token_hash=p_hash) then null
 else coalesce((select jsonb_agg(jsonb_build_object('channel',p.channel,'enabled',p.enabled,'verified',p.verified_at is not null))
 from public.notification_preferences p join public.invitations i on i.id=p.invitation_id where i.token_hash=p_hash),'[]'::jsonb) end
$$;
create function public.set_notice_preference(p_hash text,p_channel text,p_destination text,p_enabled boolean)
 returns boolean language plpgsql security invoker set search_path='' as $$
declare inv public.invitations%rowtype; normalized text; active boolean;
begin
 if p_channel not in ('email','sms') or p_channel is null or p_enabled is null then return false; end if;
 select * into inv from public.invitations where token_hash=p_hash for update;
 if not found then return false; end if;
 if not p_enabled then
  update public.notification_preferences set enabled=false,revoked_at=now(),revision=revision+1
   where invitation_id=inv.id and channel=p_channel and enabled;
  return true;
 end if;
 select status='published' into active from public.events where id=inv.event_id;
 if active is distinct from true or inv.revoked_at is not null or inv.expires_at<=now() then return false; end if;
 normalized:=case when p_channel='email' then lower(btrim(p_destination)) else btrim(p_destination) end;
 if normalized is null or length(normalized)>254 or
 (p_channel='email' and normalized !~ '^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') or
 (p_channel='sms' and normalized !~ '^\+[1-9][0-9]{7,14}$') then return false; end if;
 if exists(select 1 from public.notification_suppressions where channel=p_channel and destination=normalized) then return false; end if;
 insert into public.notification_preferences(invitation_id,channel,destination,enabled,consent_at)
 values(inv.id,p_channel,normalized,true,now())
 on conflict(invitation_id,channel) do update set destination=excluded.destination,enabled=true,
  consent_at=now(),revoked_at=null,verified_at=null,revision=public.notification_preferences.revision+1
 where public.notification_preferences.destination<>excluded.destination or not public.notification_preferences.enabled;
 return true;
end;
$$;

-- Provider STOP/bounce handling will invoke this only after verified webhooks.
-- There is intentionally no client-accessible arbitrary contact suppression endpoint.
create function public.suppress_notice_destination(p_channel text,p_destination text)
 returns void language plpgsql security invoker set search_path='' as $$
declare normalized text;
begin
 if p_channel not in ('email','sms') or p_channel is null or p_destination is null then raise exception 'Invalid channel';end if;
 normalized:=case when p_channel='email' then lower(btrim(p_destination)) else btrim(p_destination) end;
 insert into public.notification_suppressions(channel,destination) values(p_channel,normalized) on conflict do nothing;
 update public.notification_preferences set enabled=false,revoked_at=now(),revision=revision+1
 where channel=p_channel and destination=normalized and enabled;
end;
$$;

create function public.create_notice_schedule(p_event uuid,p_owner uuid,p_request uuid,p_kind text,p_channel text,p_audience text,p_lead integer,p_due timestamptz)
 returns uuid language plpgsql security invoker set search_path='' as $$
declare ev public.events%rowtype; existing uuid; due timestamptz; created uuid;
begin
 select * into ev from public.events where id=p_event and owner_id=p_owner for update;
 if not found or p_request is null then return null;end if;
 select id into existing from public.notification_schedules where event_id=p_event and request_key=p_request::text;
 if existing is not null then return existing;end if;
 if ev.status<>'published' or p_kind not in ('invitation','rsvp_reminder','event_reminder','event_update') or p_kind is null
 or p_channel not in ('email','sms') or p_channel is null or p_audience not in ('all','pending','confirmed') or p_audience is null then return null;end if;
 if p_lead is not null and (p_lead not in (120,1440,4320,10080) or p_kind not in ('rsvp_reminder','event_reminder')) then return null;end if;
 due:=case when p_lead is not null then ev.starts_at-make_interval(mins=>p_lead) else coalesce(p_due,now()) end;
 if ev.starts_at<=now() or due>ev.starts_at or (p_due is not null and due<now()-interval '2 minutes') then return null;end if;
 -- Limit manually scheduled requests per event/day; no real message credits consumed.
 if (select count(*) from public.notification_schedules where event_id=p_event and created_at>now()-interval '1 day' and request_key not like 'auto:%')>=20 then return null;end if;
 insert into public.notification_schedules(event_id,request_key,kind,channel,audience,lead_minutes,due_at,event_version)
 values(p_event,p_request::text,p_kind,p_channel,p_audience,p_lead,greatest(due,now()),ev.notification_version)
 returning id into created;
 return created;
end;
$$;

create function public.cancel_notice_schedule(p_event uuid,p_owner uuid,p_schedule uuid)
 returns boolean language plpgsql security invoker set search_path='' as $$
begin
 if not exists(select 1 from public.events where id=p_event and owner_id=p_owner) then return false; end if;
 update public.notification_schedules set status='cancelled' where id=p_schedule and event_id=p_event and status<>'cancelled';
 if not found then return false;end if;
 update public.notification_jobs set status='cancelled',result_code='cancelled',finished_at=now(),lease_token=null,lease_until=null
 where schedule_id=p_schedule and status in ('queued','processing');
 return true;
end;
$$;

-- Event edits invalidate stale jobs and adjust only future relative reminders.
create function public.notice_event_version() returns trigger language plpgsql security definer set search_path='' as $$
begin
 if old.status in ('archived','cancelled') and new.status<>old.status then raise exception 'Terminal event status';end if;
 if (new.title,new.venue,new.starts_at,new.timezone,new.status,new.description) is distinct from (old.title,old.venue,old.starts_at,old.timezone,old.status,old.description)
 then new.notification_version:=old.notification_version+1;end if;
 return new;
end;
$$;
create trigger notice_event_version before update on public.events for each row execute function public.notice_event_version();
create function public.notice_event_changed() returns trigger language plpgsql security definer set search_path='' as $$
declare k text; c text;
begin
 if new.notification_version=old.notification_version then return new;end if;
 -- Invalidate materialized schedules, and cancel absolute schedules after an edit.
 update public.notification_schedules set status='cancelled'
 where event_id=new.id and status<>'cancelled'
 and (status='materialized' or lead_minutes is null or new.status<>'published' or new.starts_at<=now() or exists(select 1 from public.notification_jobs j where j.schedule_id=notification_schedules.id));
 update public.notification_schedules set due_at=greatest(now(),new.starts_at-make_interval(mins=>lead_minutes)),event_version=new.notification_version
 where event_id=new.id and status='scheduled' and lead_minutes is not null and new.status='published';
 if old.status='published' and new.status in ('published','cancelled') then
  k:=case when new.status='cancelled' then 'event_cancellation' else 'event_update' end;
  foreach c in array array['email','sms'] loop
   insert into public.notification_schedules(event_id,request_key,kind,channel,audience,due_at,event_version)
   values(new.id,'auto:event:'||new.notification_version||':'||c,k,c,'all',now(),new.notification_version)
   on conflict(event_id,request_key) do nothing;
  end loop;
 end if;
 return new;
end;
$$;
create trigger notice_event_changed after update on public.events for each row execute function public.notice_event_changed();

create function public.notice_rsvp_changed() returns trigger language plpgsql security definer set search_path='' as $$
declare c text; version integer;
begin
 if tg_op='UPDATE' then
  if (new.guest_name,new.attending,new.guest_count) is not distinct from (old.guest_name,old.attending,old.guest_count) then return new;end if;
 end if;
 select notification_version into version from public.events where id=new.event_id and status='published';
 if version is null then return new;end if;
 foreach c in array array['email','sms'] loop
  if exists(select 1 from public.notification_preferences where invitation_id=new.invitation_id and channel=c and enabled) then
   insert into public.notification_schedules(event_id,target_invitation,request_key,kind,channel,audience,due_at,event_version)
   values(new.event_id,new.invitation_id,'auto:rsvp:'||new.id::text||':'||gen_random_uuid()::text||':'||c,'rsvp_confirmation',c,'all',now(),version);
  end if;
 end loop;
 return new;
end;
$$;
create trigger notice_rsvp_changed after insert or update on public.event_rsvps for each row execute function public.notice_rsvp_changed();

-- Eligibility is checked at materialization and again at claim/completion.
-- Mock mode does not require verified_at because it never contacts recipients.
create function public.notice_job_eligible(p_job uuid) returns boolean language sql security invoker set search_path='' as $$
 select exists(
 select 1 from public.notification_jobs j
 join public.notification_schedules s on s.id=j.schedule_id
 join public.events e on e.id=s.event_id
 join public.invitations i on i.id=j.invitation_id and i.event_id=e.id
 join public.notification_preferences p on p.invitation_id=i.id and p.channel=s.channel
 left join public.event_rsvps r on r.invitation_id=i.id
 where j.id=p_job and s.status<>'cancelled' and s.event_version=e.notification_version
 and i.revoked_at is null and i.expires_at>now() and p.enabled and p.revision=j.preference_revision
 and not exists(select 1 from public.notification_suppressions x where x.channel=p.channel and x.destination=p.destination)
 and ((s.kind='event_cancellation' and e.status='cancelled') or (s.kind<>'event_cancellation' and e.status='published'))
 and (s.kind not in ('rsvp_reminder','event_reminder','invitation') or e.starts_at>now())
 and (s.audience='all' or (s.audience='pending' and r.id is null) or (s.audience='confirmed' and r.attending=true)))
$$;

create function public.materialize_notices() returns integer language plpgsql security invoker set search_path='' as $$
declare s public.notification_schedules%rowtype; n integer; total integer:=0;
begin
 for s in select * from public.notification_schedules where status='scheduled' and due_at<=now() order by due_at,id limit 20 for update skip locked loop
  insert into public.notification_jobs(schedule_id,invitation_id,preference_revision,due_at)
  select s.id,i.id,p.revision,now() from public.invitations i
  join public.notification_preferences p on p.invitation_id=i.id and p.channel=s.channel
  join public.events e on e.id=i.event_id
  left join public.event_rsvps r on r.invitation_id=i.id
  where i.event_id=s.event_id and (s.target_invitation is null or i.id=s.target_invitation)
  and i.revoked_at is null and i.expires_at>now() and p.enabled and e.notification_version=s.event_version
  and ((s.kind='event_cancellation' and e.status='cancelled') or (s.kind<>'event_cancellation' and e.status='published'))
  and (s.kind not in ('rsvp_reminder','event_reminder','invitation') or e.starts_at>now())
  and (s.audience='all' or (s.audience='pending' and r.id is null) or (s.audience='confirmed' and r.attending=true))
  and not exists(select 1 from public.notification_suppressions x where x.channel=p.channel and x.destination=p.destination)
  and not exists(select 1 from public.notification_jobs j where j.schedule_id=s.id and j.invitation_id=i.id)
  order by i.id limit 200 on conflict(schedule_id,invitation_id) do nothing;
  get diagnostics n=row_count;total:=total+n;
  if n<200 then update public.notification_schedules set status='materialized' where id=s.id;end if;
 end loop;
 return total;
end;
$$;

create function public.claim_mock_notices() returns table(job_id uuid,lease uuid,channel text,kind text,event_title text,starts_at timestamptz,timezone text)
 language plpgsql security invoker set search_path='' as $$
begin
 update public.notification_jobs j set status='suppressed',result_code='not_eligible',finished_at=now(),lease_token=null,lease_until=null
 where (j.status='queued' or (j.status='processing' and j.lease_until<=now())) and not public.notice_job_eligible(j.id);
 update public.notification_jobs j set status='failed',result_code='attempt_limit',finished_at=now(),lease_token=null,lease_until=null
 where (j.status='queued' or (j.status='processing' and j.lease_until<=now())) and j.attempts>=3;
 return query with picked as (
  select j.id from public.notification_jobs j
  where (j.status='queued' or (j.status='processing' and j.lease_until<=now())) and j.due_at<=now()
  and j.attempts<3 and public.notice_job_eligible(j.id) order by j.due_at,j.id limit 25 for update skip locked
 ), claimed as (
  update public.notification_jobs j set status='processing',lease_token=gen_random_uuid(),lease_until=now()+interval '2 minutes',attempts=j.attempts+1
  from picked where j.id=picked.id returning j.id,j.lease_token,j.schedule_id
 )
 select c.id,c.lease_token,s.channel,s.kind,e.title,e.starts_at,e.timezone
 from claimed c join public.notification_schedules s on s.id=c.schedule_id join public.events e on e.id=s.event_id;
end;
$$;

create function public.finish_mock_notice(p_job uuid,p_lease uuid,p_ok boolean)
 returns boolean language plpgsql security invoker set search_path='' as $$
declare j public.notification_jobs%rowtype;
begin
 select * into j from public.notification_jobs where id=p_job and lease_token=p_lease and status='processing' and lease_until>now() for update;
 if not found or p_ok is null then return false;end if;
 if not public.notice_job_eligible(j.id) then
  update public.notification_jobs set status='suppressed',result_code='not_eligible',finished_at=now(),lease_token=null,lease_until=null where id=j.id;
 elsif p_ok then
  update public.notification_jobs set status='simulated',result_code='mock_ok',finished_at=now(),lease_token=null,lease_until=null where id=j.id;
 elsif j.attempts>=3 then
  update public.notification_jobs set status='failed',result_code='attempt_limit',finished_at=now(),lease_token=null,lease_until=null where id=j.id;
 else
  update public.notification_jobs set status='queued',result_code='mock_error',due_at=now()+make_interval(mins=>j.attempts*2),lease_token=null,lease_until=null where id=j.id;
 end if;
 return true;
end;
$$;

-- Every function is server-only, including security-definer trigger functions.
revoke all on function public.notice_preferences(text),public.set_notice_preference(text,text,text,boolean),
 public.suppress_notice_destination(text,text),public.create_notice_schedule(uuid,uuid,uuid,text,text,text,integer,timestamptz),
 public.cancel_notice_schedule(uuid,uuid,uuid),public.notice_event_version(),public.notice_event_changed(),public.notice_rsvp_changed(),
 public.notice_job_eligible(uuid),public.materialize_notices(),public.claim_mock_notices(),public.finish_mock_notice(uuid,uuid,boolean)
 from public,anon,authenticated;
grant execute on function public.notice_preferences(text),public.set_notice_preference(text,text,text,boolean),
 public.suppress_notice_destination(text,text),public.create_notice_schedule(uuid,uuid,uuid,text,text,text,integer,timestamptz),
 public.cancel_notice_schedule(uuid,uuid,uuid),public.notice_job_eligible(uuid),public.materialize_notices(),public.claim_mock_notices(),
 public.finish_mock_notice(uuid,uuid,boolean) to service_role;

-- Bounded organizer history; no recipient addresses or message bodies returned.
create function public.notice_history(p_event uuid,p_owner uuid)
 returns table(id uuid,kind text,channel text,audience text,due_at timestamptz,status text,created_at timestamptz,queued bigint,processing bigint,simulated bigint,suppressed bigint,failed bigint,cancelled bigint)
 language sql security invoker set search_path='' as $$
 select s.id,s.kind,s.channel,s.audience,s.due_at,s.status,s.created_at,
 count(j.id) filter(where j.status='queued'),count(j.id) filter(where j.status='processing'),
 count(j.id) filter(where j.status='simulated'),count(j.id) filter(where j.status='suppressed'),
 count(j.id) filter(where j.status='failed'),count(j.id) filter(where j.status='cancelled')
 from public.notification_schedules s join public.events e on e.id=s.event_id
 left join public.notification_jobs j on j.schedule_id=s.id
 where s.event_id=p_event and e.owner_id=p_owner
 group by s.id order by s.created_at desc,s.id desc limit 50
$$;
revoke all on function public.notice_history(uuid,uuid) from public,anon,authenticated;
grant execute on function public.notice_history(uuid,uuid) to service_role;
