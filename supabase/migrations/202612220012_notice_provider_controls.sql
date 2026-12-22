-- Candidate outbound ledger; no live worker uses these RPCs. Explicit daily attempt cap.
create table public.notice_provider_limits(
 provider text primary key check(provider in ('resend','twilio')),
 enabled boolean not null default false,
 daily_attempt_limit integer not null check(daily_attempt_limit between 1 and 1000)
);
create table public.notice_provider_attempts(
 job_id uuid primary key references public.notification_jobs(id) on delete cascade,
 provider text not null references public.notice_provider_limits(provider),
 destination_hash text not null check(destination_hash~'^[a-f0-9]{64}$'),
 provider_message_id text,
 state text not null default 'reserved' check(state in ('reserved','accepted','delivered','failed','suppressed','review')),
 reserved_day date not null,
 created_at timestamptz not null default now(),
 unique(provider,provider_message_id)
);
create index notice_provider_daily on public.notice_provider_attempts(provider,reserved_day);
create table public.notice_provider_events(
 provider text not null check(provider in ('resend','twilio')),
 event_key text not null check(length(event_key) between 1 and 150),
 event_kind text not null,
 result text not null,
 received_at timestamptz not null default now(),
 primary key(provider,event_key)
);
alter table public.notice_provider_limits enable row level security;
alter table public.notice_provider_attempts enable row level security;
alter table public.notice_provider_events enable row level security;
revoke all on public.notice_provider_limits,public.notice_provider_attempts,public.notice_provider_events from public,anon,authenticated;
grant all on public.notice_provider_limits,public.notice_provider_attempts,public.notice_provider_events to service_role;

-- One reservation per job, serial budget lock, no automatic resend after uncertainty.
create function public.reserve_notice_provider_attempt(p_job uuid,p_lease uuid,p_provider text) returns boolean
language plpgsql security invoker set search_path='' as $$
declare l public.notice_provider_limits%rowtype; j public.notification_jobs%rowtype; destination text; channel_name text; day_utc date:=(now() at time zone 'UTC')::date;
begin
 select * into l from public.notice_provider_limits where provider=p_provider and enabled for update;
 if not found then return false;end if;
 select * into j from public.notification_jobs where id=p_job and lease_token=p_lease and status='processing' and lease_until>now() for update;
 if not found or not public.notice_job_verified_eligible(p_job) then return false;end if;
 select p.destination,p.channel into destination,channel_name from public.notification_preferences p join public.notification_schedules s on s.channel=p.channel
 where s.id=j.schedule_id and p.invitation_id=j.invitation_id;
 if channel_name is distinct from (case p_provider when 'resend' then 'email' when 'twilio' then 'sms' else null end) then return false;end if;
 if (select count(*) from public.notice_provider_attempts where provider=p_provider and reserved_day=day_utc)>=l.daily_attempt_limit then return false;end if;
 insert into public.notice_provider_attempts(job_id,provider,destination_hash,reserved_day)
 values(p_job,p_provider,encode(sha256(convert_to(destination,'UTF8')),'hex'),day_utc) on conflict(job_id) do nothing;
 return found;
end;$$;
create function public.bind_notice_provider_attempt(p_job uuid,p_provider text,p_message text) returns boolean
language plpgsql security invoker set search_path='' as $$
begin
 if p_message is null or p_message!~'^[A-Za-z0-9_-]{1,128}$' then return false;end if;
 update public.notice_provider_attempts set provider_message_id=p_message,state='accepted'
 where job_id=p_job and provider=p_provider and state='reserved' and provider_message_id is null;
 if found then return true;end if;
 return exists(select 1 from public.notice_provider_attempts where job_id=p_job and provider=p_provider and provider_message_id=p_message);
end;$$;
-- Called only by the authenticated provider callback boundary. Match outbound message + recipient.
-- STOP is a trusted inbound event on the configured SMS messaging service, independent of an outbound ID.
create function public.apply_notice_provider_event(p_provider text,p_key text,p_kind text,p_message text,p_destination text)
returns text language plpgsql security invoker set search_path='' as $$
declare a public.notice_provider_attempts%rowtype; normalized text; channel_name text; res text; prior text;
begin
 if p_provider is null or p_provider not in ('resend','twilio') or p_key is null or p_key!~'^[A-Za-z0-9_:\-]{1,150}$'
 or p_kind is null or p_kind not in ('accepted','delivered','failed','suppress','stop') or p_destination is null then return 'rejected';end if;
 channel_name:=case p_provider when 'resend' then 'email' else 'sms' end;
 normalized:=case channel_name when 'email' then lower(btrim(p_destination)) else btrim(p_destination) end;
 if length(normalized)>254 or (channel_name='email' and normalized!~'^[^[:space:]@]+@[^[:space:]@]+\.[^[:space:]@]+$') or (channel_name='sms' and normalized!~'^\+[1-9][0-9]{7,14}$') then return 'rejected';end if;
 if p_kind='stop' then
  if p_provider<>'twilio' then return 'rejected';end if;
 else
  select * into a from public.notice_provider_attempts where provider=p_provider and provider_message_id=p_message for update;
  if not found then return 'unbound';end if;
  if a.destination_hash<>encode(sha256(convert_to(normalized,'UTF8')),'hex') then return 'rejected';end if;
 end if;
 insert into public.notice_provider_events(provider,event_key,event_kind,result) values(p_provider,p_key,p_kind,'processing') on conflict do nothing;
 if not found then
  select result into prior from public.notice_provider_events where provider=p_provider and event_key=p_key;
  return prior;
 end if;
 if p_kind in ('stop','suppress') then
  perform public.suppress_notice_destination(channel_name,normalized);
  if p_kind='suppress' then update public.notice_provider_attempts set state='suppressed' where job_id=a.job_id;end if;
  res:='suppressed';
 elsif a.state='suppressed' then res:='suppressed';
 elsif a.state in ('delivered','failed','review') then
  if (a.state='delivered' and p_kind='failed') or (a.state='failed' and p_kind='delivered') then update public.notice_provider_attempts set state='review' where job_id=a.job_id;res:='review';
  else res:=a.state;end if;
 else
  update public.notice_provider_attempts set state=p_kind where job_id=a.job_id;res:=p_kind;
 end if;
 update public.notice_provider_events set result=res where provider=p_provider and event_key=p_key;
 return res;
end;$$;
revoke all on function public.reserve_notice_provider_attempt(uuid,uuid,text),public.bind_notice_provider_attempt(uuid,text,text),public.apply_notice_provider_event(text,text,text,text,text) from public,anon,authenticated;
grant execute on function public.reserve_notice_provider_attempt(uuid,uuid,text),public.bind_notice_provider_attempt(uuid,text,text),public.apply_notice_provider_event(text,text,text,text,text) to service_role;
