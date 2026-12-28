-- Explicitly isolated, allowlisted provider rehearsal. Default: no sends.
create table public.notice_staging_policy(
 provider text primary key references public.notice_provider_limits(provider),
 enabled boolean not null default false,
 daily_units integer not null check(daily_units between 1 and 3000),
 unit_cost_micros integer not null check(unit_cost_micros between 1 and 1000000),
 daily_cost_micros bigint not null check(daily_cost_micros between 1 and 100000000)
);
create table public.notice_staging_recipients(
 provider text not null references public.notice_staging_policy(provider),
 destination_hash text not null check(destination_hash~'^[a-f0-9]{64}$'),
 primary key(provider,destination_hash)
);
create table public.notice_staging_dispatches(
 id uuid primary key default gen_random_uuid(),
 provider text not null references public.notice_staging_policy(provider),
 invitation_id uuid not null references public.invitations(id) on delete restrict,
 revision integer not null,
 purpose text not null check(purpose in ('verify','notice')),
 job_id uuid unique references public.notification_jobs(id) on delete restrict,
 destination_hash text not null check(destination_hash~'^[a-f0-9]{64}$'),
 units integer not null check(units between 1 and 3),
 cost_micros bigint not null,
 reserved_day date not null,
 state text not null default 'reserved' check(state in ('reserved','accepted','delivered','failed','suppressed','review')),
 provider_message_id text,
 created_at timestamptz not null default now(),
 unique(provider,provider_message_id),
 check((purpose='verify')=(job_id is null))
);
create unique index staging_verify_once on public.notice_staging_dispatches(invitation_id,provider,revision) where purpose='verify';
create index staging_dispatch_day on public.notice_staging_dispatches(provider,reserved_day);
alter table public.notice_staging_policy enable row level security;
alter table public.notice_staging_recipients enable row level security;
alter table public.notice_staging_dispatches enable row level security;
revoke all on public.notice_staging_policy,public.notice_staging_recipients,public.notice_staging_dispatches from public,anon,authenticated;
grant all on public.notice_staging_policy,public.notice_staging_recipients,public.notice_staging_dispatches to service_role;

alter table public.notification_jobs drop constraint notification_jobs_status_check,
 add constraint notification_jobs_status_check check(status in ('queued','processing','simulated','suppressed','failed','cancelled','provider_reserved'));
-- Separate modes: legacy mock worker must not consume rehearsal jobs.
alter function public.claim_mock_notices() rename to claim_mock_notices_unchecked;
revoke all on function public.claim_mock_notices_unchecked() from public,anon,authenticated,service_role;
create function public.claim_mock_notices() returns table(job_id uuid,lease uuid,channel text,kind text,event_title text,starts_at timestamptz,timezone text)
language plpgsql security definer set search_path='' as $$
begin
 lock table public.notice_staging_policy in share mode;
 if exists(select 1 from public.notice_staging_policy where enabled) then return;end if;
 return query select * from public.claim_mock_notices_unchecked();
end;$$;
revoke all on function public.claim_mock_notices() from public,anon,authenticated;
grant execute on function public.claim_mock_notices() to service_role;

-- Read-only candidate. Reservation rechecks all values; never accepts client-supplied recipient.
create function public.staging_notice_candidate(p_provider text) returns jsonb
language sql security invoker set search_path='' as $$
 select jsonb_build_object('invitation_id',c.invitation_id,'revision',c.revision,'destination',c.destination,'job_id',c.job_id,'kind',c.kind,'event_title',c.event_title)
 from (
 select p.invitation_id,p.revision,p.destination,null::uuid job_id,'verify'::text kind,''::text event_title,p.consent_at due,0 priority
 from public.notification_preferences p join public.invitations i on i.id=p.invitation_id join public.events e on e.id=i.event_id
 where p.channel=case p_provider when 'resend' then 'email' when 'twilio' then 'sms' end
 and p.enabled and p.verified_at is null and p.consent_at>now()-interval '1 day' and i.revoked_at is null and i.expires_at>now()
 and e.status='published' and not exists(select 1 from public.notice_staging_dispatches d where d.invitation_id=i.id and d.provider=p_provider and d.revision=p.revision and d.purpose='verify')
 union all
 select p.invitation_id,p.revision,p.destination,j.id,s.kind,e.title,j.due_at,1
 from public.notification_jobs j join public.notification_schedules s on s.id=j.schedule_id join public.events e on e.id=s.event_id
 join public.notification_preferences p on p.invitation_id=j.invitation_id and p.channel=s.channel
 where s.channel=case p_provider when 'resend' then 'email' when 'twilio' then 'sms' end
 and j.status='queued' and j.due_at<=now() and j.due_at>now()-interval '1 day' and public.notice_job_verified_eligible(j.id)
 and not exists(select 1 from public.notice_provider_attempts a where a.job_id=j.id)
 ) c
 where exists(select 1 from public.notice_staging_policy x join public.notice_provider_limits l using(provider) where x.provider=p_provider and x.enabled and l.enabled)
 and exists(select 1 from public.notice_staging_recipients a where a.provider=p_provider and a.destination_hash=encode(sha256(convert_to(c.destination,'UTF8')),'hex'))
 and not exists(select 1 from public.notification_suppressions s where s.channel=case p_provider when 'resend' then 'email' else 'sms' end and s.destination=c.destination)
 and (select count(*) from public.notice_staging_dispatches d where d.provider=p_provider and d.destination_hash=encode(sha256(convert_to(c.destination,'UTF8')),'hex') and d.reserved_day=(now() at time zone 'UTC')::date and d.purpose=case when c.job_id is null then 'verify' else 'notice' end)<case when c.job_id is null then 1 else 5 end
 order by c.priority,c.due,c.invitation_id limit 1
$$;

create function public.reserve_staging_notice(p_provider text,p_invitation uuid,p_revision integer,p_job uuid,p_destination text,p_hash text) returns uuid
language plpgsql security invoker set search_path='' as $$
declare pol public.notice_staging_policy%rowtype; lim public.notice_provider_limits%rowtype; pref public.notification_preferences%rowtype; inv public.invitations%rowtype; j public.notification_jobs%rowtype; cap public.notice_contact_capabilities%rowtype;
 ch text; purpose_name text; dh text; day_utc date:=(now() at time zone 'UTC')::date; n integer; charge bigint; id_out uuid; lease uuid;
begin
 ch:=case p_provider when 'resend' then 'email' when 'twilio' then 'sms' else null end;
 if ch is null or p_hash is null or p_hash!~'^[a-f0-9]{64}$' or p_destination is null then return null;end if;
 if ch='sms' and p_destination!~'^\+1[2-9][0-9]{9}$' then return null;end if;
 select * into pol from public.notice_staging_policy where provider=p_provider and enabled for update;
 if not found then return null;end if;
 select * into lim from public.notice_provider_limits where provider=p_provider and enabled for update;
 if not found then return null;end if;
 dh:=encode(sha256(convert_to(p_destination,'UTF8')),'hex');
 if not exists(select 1 from public.notice_staging_recipients where provider=p_provider and destination_hash=dh) then return null;end if;
 n:=case ch when 'sms' then 3 else 1 end;charge:=n::bigint*pol.unit_cost_micros;
 if (select count(*) from public.notice_staging_dispatches where provider=p_provider and reserved_day=day_utc)>=lim.daily_attempt_limit
 or (select coalesce(sum(units),0) from public.notice_staging_dispatches where provider=p_provider and reserved_day=day_utc)+n>pol.daily_units
 or (select coalesce(sum(cost_micros),0) from public.notice_staging_dispatches where provider=p_provider and reserved_day=day_utc)+charge>pol.daily_cost_micros then return null;end if;
 select * into inv from public.invitations where id=p_invitation for update;
 if not found or inv.revoked_at is not null or inv.expires_at<=now() then return null;end if;
 select * into pref from public.notification_preferences where invitation_id=p_invitation and channel=ch for update;
 if not found or not pref.enabled or pref.consent_at is null or pref.revision<>p_revision or pref.destination<>p_destination
 or exists(select 1 from public.notification_suppressions where channel=ch and destination=p_destination) then return null;end if;
 purpose_name:=case when p_job is null then 'verify' else 'notice' end;
 if (select count(*) from public.notice_staging_dispatches where provider=p_provider and destination_hash=dh and reserved_day=day_utc and purpose=purpose_name)>=(case when p_job is null then 1 else 5 end) then return null;end if;
 if p_job is null then
  if pref.verified_at is not null or pref.consent_at<=now()-interval '1 day' or exists(select 1 from public.notice_staging_dispatches where invitation_id=p_invitation and provider=p_provider and revision=p_revision and purpose='verify') then return null;end if;
  if not public.issue_notice_contact_capability(p_invitation,ch,'verify',p_hash) then return null;end if;
 else
  select * into j from public.notification_jobs where id=p_job and invitation_id=p_invitation and status='queued' and due_at<=now() and due_at>now()-interval '1 day' for update;
  if not found or j.preference_revision<>p_revision or not public.notice_job_verified_eligible(p_job) or not exists(select 1 from public.notification_schedules where id=j.schedule_id and channel=ch) or exists(select 1 from public.notice_provider_attempts where job_id=p_job) then return null;end if;
  select * into cap from public.notice_contact_capabilities where invitation_id=p_invitation and channel=ch and purpose='unsubscribe' for update;
  if not found or cap.preference_revision<>p_revision or cap.expires_at<=now() then
   if not public.issue_notice_contact_capability(p_invitation,ch,'unsubscribe',p_hash) then return null;end if;
  elsif cap.token_hash<>p_hash or cap.used_at is not null then return null;end if;
  lease:=gen_random_uuid();
  update public.notification_jobs set status='processing',lease_token=lease,lease_until=now()+interval '2 minutes',attempts=attempts+1 where id=p_job;
  if not public.reserve_notice_provider_attempt(p_job,lease,p_provider) then raise exception 'Reservation refused';end if;
  -- A reserved job is never claimable again, even after a crash. Separate dispatch ledger tracks outcome.
  update public.notification_jobs set status='provider_reserved',finished_at=now(),lease_token=null,lease_until=null,result_code=null where id=p_job;
 end if;
 insert into public.notice_staging_dispatches(provider,invitation_id,revision,purpose,job_id,destination_hash,units,cost_micros,reserved_day)
 values(p_provider,p_invitation,p_revision,purpose_name,p_job,dh,n,charge,day_utc) returning id into id_out;
 return id_out;
end;$$;

-- Final short-lived recheck before network call, including consent, destination and switches.
create function public.staging_notice_ready(p_id uuid) returns boolean
language sql security invoker set search_path='' as $$
 select exists(select 1 from public.notice_staging_dispatches d join public.notice_staging_policy x using(provider)
 join public.notice_provider_limits l using(provider) join public.notice_staging_recipients a on a.provider=d.provider and a.destination_hash=d.destination_hash
 join public.notification_preferences p on p.invitation_id=d.invitation_id and p.channel=case d.provider when 'resend' then 'email' else 'sms' end
 join public.invitations i on i.id=d.invitation_id join public.events e on e.id=i.event_id
 where d.id=p_id and d.state='reserved' and d.created_at>now()-interval '30 seconds' and x.enabled and l.enabled
 and p.enabled and p.revision=d.revision and d.destination_hash=encode(sha256(convert_to(p.destination,'UTF8')),'hex')
 and i.revoked_at is null and i.expires_at>now() and not exists(select 1 from public.notification_suppressions s where s.channel=p.channel and s.destination=p.destination)
 and ((d.purpose='verify' and p.verified_at is null and e.status='published') or (d.purpose='notice' and public.notice_job_verified_eligible(d.job_id))))
$$;

create function public.finish_staging_notice(p_id uuid,p_message text) returns boolean
language plpgsql security invoker set search_path='' as $$
declare d public.notice_staging_dispatches%rowtype;
begin
 select * into d from public.notice_staging_dispatches where id=p_id and state='reserved' for update;
 if not found then return false;end if;
 if p_message is null then
  update public.notice_staging_dispatches set state='review' where id=p_id;
  if d.job_id is not null then update public.notice_provider_attempts set state='review' where job_id=d.job_id;end if;
  return true;
 end if;
 if p_message!~'^[A-Za-z0-9_-]{1,128}$' then return false;end if;
 if d.job_id is not null and not public.bind_notice_provider_attempt(d.job_id,d.provider,p_message) then return false;end if;
 update public.notice_staging_dispatches set state='accepted',provider_message_id=p_message where id=p_id;
 return true;
end;$$;

-- Route existing signed callbacks to verification and reminder dispatches without losing legacy correlation.
alter function public.apply_notice_provider_event(text,text,text,text,text) rename to apply_notice_provider_event_core;
create function public.apply_notice_provider_event(p_provider text,p_key text,p_kind text,p_message text,p_destination text) returns text
language plpgsql security invoker set search_path='' as $$
declare d public.notice_staging_dispatches%rowtype; res text; norm text;
begin
 if p_kind='stop' then return public.apply_notice_provider_event_core(p_provider,p_key,p_kind,p_message,p_destination);end if;
 select * into d from public.notice_staging_dispatches where provider=p_provider and provider_message_id=p_message for update;
 if not found then return public.apply_notice_provider_event_core(p_provider,p_key,p_kind,p_message,p_destination);end if;
 norm:=case p_provider when 'resend' then lower(btrim(p_destination)) else btrim(p_destination) end;
 if norm is null or d.destination_hash<>encode(sha256(convert_to(norm,'UTF8')),'hex') or p_kind not in ('accepted','delivered','failed','suppress') then return 'rejected';end if;
 if d.job_id is not null then
  res:=public.apply_notice_provider_event_core(p_provider,p_key,p_kind,p_message,p_destination);
  if res in ('accepted','delivered','failed','suppressed','review') then update public.notice_staging_dispatches set state=res where id=d.id;end if;
  return res;
 end if;
 if p_key is null or p_key!~'^[A-Za-z0-9_:\-]{1,150}$' then return 'rejected';end if;
 insert into public.notice_provider_events(provider,event_key,event_kind,result) values(p_provider,p_key,p_kind,'processing') on conflict do nothing;
 if not found then select result into res from public.notice_provider_events where provider=p_provider and event_key=p_key;return res;end if;
 if p_kind='suppress' then perform public.suppress_notice_destination(case p_provider when 'resend' then 'email' else 'sms' end,norm);res:='suppressed';
 elsif d.state='suppressed' then res:='suppressed';
 elsif d.state in ('delivered','failed','review') then
  res:=case when (d.state='delivered' and p_kind='failed') or (d.state='failed' and p_kind='delivered') then 'review' else d.state end;
 else res:=p_kind;end if;
 update public.notice_staging_dispatches set state=res where id=d.id;
 update public.notice_provider_events set result=res where provider=p_provider and event_key=p_key;
 return res;
end;$$;
revoke all on function public.staging_notice_candidate(text),public.reserve_staging_notice(text,uuid,integer,uuid,text,text),public.staging_notice_ready(uuid),public.finish_staging_notice(uuid,text),public.apply_notice_provider_event(text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.staging_notice_candidate(text),public.reserve_staging_notice(text,uuid,integer,uuid,text,text),public.staging_notice_ready(uuid),public.finish_staging_notice(uuid,text),public.apply_notice_provider_event(text,text,text,text,text) to service_role;

-- Existing operator endpoint can distinguish mock from rehearsal and see ambiguous work.
alter function public.platform_ops_snapshot() rename to platform_ops_snapshot_core;
create function public.platform_ops_snapshot() returns jsonb
language sql security invoker set search_path='' as $$
 select jsonb_set(public.platform_ops_snapshot_core(),'{notifications}',
 (public.platform_ops_snapshot_core()->'notifications') || jsonb_build_object(
 'mode',case when exists(select 1 from public.notice_staging_policy where enabled) then 'allowlisted-staging' else 'mock' end,
 'provider_accepted',(select count(*) from public.notice_staging_dispatches where state='accepted'),
 'provider_delivered',(select count(*) from public.notice_staging_dispatches where state='delivered'),
 'provider_review',(select count(*) from public.notice_staging_dispatches where state='review' or (state='reserved' and created_at<now()-interval '30 seconds')),
 'estimated_cost_micros_today',(select coalesce(sum(cost_micros),0) from public.notice_staging_dispatches where reserved_day=(now() at time zone 'UTC')::date)))
$$;
revoke all on function public.platform_ops_snapshot() from public,anon,authenticated;
grant execute on function public.platform_ops_snapshot() to service_role;
