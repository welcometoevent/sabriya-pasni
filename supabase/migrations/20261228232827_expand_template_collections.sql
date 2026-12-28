-- Add supported stationery variants without changing existing events or privileges.
-- The existing five values remain valid and preserve the current artwork.
set local lock_timeout = '5s';
alter table public.events
  drop constraint events_template_id_check,
  add constraint events_template_id_check check (template_id in (
    'classic','classic-minimal','summit','summit-minimal','garden','garden-minimal',
    'celebration','celebration-minimal','midnight','midnight-minimal','heritage','heritage-minimal'
  ));
