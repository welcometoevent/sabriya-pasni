-- Fresh isolated staging database only. Existing platform tables must be reviewed
-- before migration; intentional CREATE TABLE (not IF NOT EXISTS) fails on collision.
-- The legacy public.rsvps table and historical policies are not touched.
create table public.events (
 id uuid primary key default gen_random_uuid(),
 owner_id uuid not null default auth.uid() references auth.users(id),
 slug text not null unique check (slug ~ '^[a-z0-9-]{3,80}$'),
 title text not null check (length(btrim(title)) between 1 and 120),
 description text not null default '' check (length(description)<=2000),
 venue text not null default '' check (length(venue)<=240),
 starts_at timestamptz not null,
 timezone text not null default 'UTC' check (length(timezone) between 1 and 100),
 access_mode text not null default 'invite_only' check (access_mode='invite_only'),
 status text not null default 'draft' check (status in ('draft','published','archived')),
 created_at timestamptz not null default now()
);
create index events_owner_idx on public.events(owner_id);
create table public.invitations (
 id uuid primary key default gen_random_uuid(),
 event_id uuid not null references public.events(id) on delete cascade,
 household_name text not null check(length(btrim(household_name)) between 1 and 120),
 email text check(length(email)<=254),
 phone text check(length(phone)<=32),
 token_hash text not null unique check(token_hash ~ '^[a-f0-9]{64}$'),
 max_guests integer not null check(max_guests between 1 and 30),
 expires_at timestamptz not null,
 revoked_at timestamptz,
 sent_at timestamptz,
 created_at timestamptz not null default now(),
 unique(event_id,id)
);
create index invitations_event_idx on public.invitations(event_id);
create table public.event_rsvps (
 id uuid primary key default gen_random_uuid(),
 event_id uuid not null,
 invitation_id uuid not null unique,
 guest_name text not null check(length(btrim(guest_name)) between 1 and 120),
 attending boolean not null,
 guest_count integer not null check(guest_count between 0 and 30),
 created_at timestamptz not null default now(),
 updated_at timestamptz not null default now(),
 foreign key(event_id,invitation_id) references public.invitations(event_id,id) on delete cascade,
 check ((attending and guest_count >= 1) or (not attending and guest_count = 0))
);
create index event_rsvps_event_idx on public.event_rsvps(event_id);
create table public.invitation_deliveries (
 id uuid primary key default gen_random_uuid(),
 invitation_id uuid not null references public.invitations(id) on delete cascade,
 channel text not null check(channel in ('email','sms')),
 status text not null default 'queued' check(status in ('queued','sent','delivered','failed')),
 provider_message_id text,
 created_at timestamptz not null default now()
);
alter table public.events enable row level security;
alter table public.invitations enable row level security;
alter table public.event_rsvps enable row level security;
alter table public.invitation_deliveries enable row level security;
revoke all on public.events, public.invitations, public.event_rsvps, public.invitation_deliveries from public, anon, authenticated;
grant select,insert on public.events to authenticated;
grant update(title,slug,description,venue,starts_at,timezone,status) on public.events to authenticated;
create policy owner_select on public.events for select to authenticated using (owner_id=(select auth.uid()));
create policy owner_insert on public.events for insert to authenticated with check (owner_id=(select auth.uid()) and status='draft');
create policy owner_update on public.events for update to authenticated using (owner_id=(select auth.uid())) with check (owner_id=(select auth.uid()));
grant all on public.events,public.invitations,public.event_rsvps,public.invitation_deliveries to service_role;
