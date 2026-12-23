-- Request intake only. No exports, deletion, notification, or automated fulfillment.
create table public.account_privacy_requests (
 owner_id uuid not null references auth.users(id),
 kind text not null check(kind in ('export','deletion')),
 id uuid not null default gen_random_uuid() unique,
 state text not null default 'requested' check(state in ('requested','cancelled')),
 requested_at timestamptz not null default now(),
 cancelled_at timestamptz,
 primary key(owner_id,kind),
 check((state='cancelled')=(cancelled_at is not null))
);
alter table public.account_privacy_requests enable row level security;
revoke all on public.account_privacy_requests from public,anon,authenticated;
grant select,insert,update on public.account_privacy_requests to service_role;

create function public.account_privacy_list(p_owner uuid)
returns jsonb language sql stable security invoker set search_path='' as $$
 select coalesce(jsonb_agg(jsonb_build_object('id',r.id,'kind',r.kind,'state',r.state,
  'requested_at',r.requested_at,'cancelled_at',r.cancelled_at) order by r.kind),'[]'::jsonb)
 from public.account_privacy_requests r where r.owner_id=p_owner
$$;

create function public.account_privacy_submit(p_owner uuid,p_kind text,p_expected uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.account_privacy_requests%rowtype;
begin
 if p_owner is null or p_kind is null or p_kind not in ('export','deletion') then return null;end if;
 if p_expected is null then
  insert into public.account_privacy_requests(owner_id,kind) values(p_owner,p_kind)
  on conflict(owner_id,kind) do nothing returning * into r;
 else
  update public.account_privacy_requests set id=gen_random_uuid(),state='requested',requested_at=now(),cancelled_at=null
  where owner_id=p_owner and kind=p_kind and state='cancelled' and id=p_expected returning * into r;
 end if;
 if not found then select * into r from public.account_privacy_requests where owner_id=p_owner and kind=p_kind;end if;
 if not found then return null;end if;
 return jsonb_build_object('id',r.id,'kind',r.kind,'state',r.state,'requested_at',r.requested_at,'cancelled_at',r.cancelled_at);
end;
$$;

create function public.account_privacy_cancel(p_owner uuid,p_id uuid)
returns jsonb language plpgsql security invoker set search_path='' as $$
declare r public.account_privacy_requests%rowtype;
begin
 update public.account_privacy_requests set state='cancelled',cancelled_at=now()
 where owner_id=p_owner and id=p_id and state='requested' returning * into r;
 if not found then select * into r from public.account_privacy_requests where owner_id=p_owner and id=p_id;end if;
 if not found then return null;end if;
 return jsonb_build_object('id',r.id,'kind',r.kind,'state',r.state,'requested_at',r.requested_at,'cancelled_at',r.cancelled_at);
end;
$$;
revoke all on function public.account_privacy_list(uuid),public.account_privacy_submit(uuid,text,uuid),public.account_privacy_cancel(uuid,uuid) from public,anon,authenticated;
grant execute on function public.account_privacy_list(uuid),public.account_privacy_submit(uuid,text,uuid),public.account_privacy_cancel(uuid,uuid) to service_role;
