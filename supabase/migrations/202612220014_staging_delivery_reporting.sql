-- Owner-scoped aggregates only. No provider IDs, recipient addresses, or tokens.
create function public.notice_delivery_history(p_event uuid,p_owner uuid)
returns jsonb language sql security invoker set search_path='' as $$
 select coalesce(jsonb_agg(to_jsonb(h)||jsonb_build_object(
 'provider_accepted',coalesce(p.accepted,0),'provider_delivered',coalesce(p.delivered,0),
 'provider_failed',coalesce(p.failed,0),'provider_suppressed',coalesce(p.suppressed,0),
 'provider_review',coalesce(p.review,0),'provider_reserved',coalesce(p.reserved,0))
 order by h.created_at desc,h.id desc),'[]'::jsonb)
 from public.notice_history(p_event,p_owner) h
 left join lateral (
 select count(*) filter(where d.state='accepted') accepted,count(*) filter(where d.state='delivered') delivered,
 count(*) filter(where d.state='failed') failed,count(*) filter(where d.state='suppressed') suppressed,
 count(*) filter(where d.state='review' or (d.state='reserved' and d.created_at<=now()-interval '30 seconds')) review,
 count(*) filter(where d.state='reserved' and d.created_at>now()-interval '30 seconds') reserved
 from public.notification_jobs j join public.notice_staging_dispatches d on d.job_id=j.id
 where j.schedule_id=h.id
 ) p on true
$$;
create function public.notice_delivery_mode() returns text language sql security invoker set search_path='' as $$
 select case when exists(select 1 from public.notice_staging_policy where enabled) then 'allowlisted-staging' else 'mock' end
$$;
revoke all on function public.notice_delivery_history(uuid,uuid),public.notice_delivery_mode() from public,anon,authenticated;
grant execute on function public.notice_delivery_history(uuid,uuid),public.notice_delivery_mode() to service_role;
