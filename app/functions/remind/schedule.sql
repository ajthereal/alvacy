-- Setup for the `remind` function and the coach "Notifications off" label. Already applied to the project.
create extension if not exists pg_cron;
create extension if not exists pg_net;

-- random secret that only the server knows; never write its value anywhere else
insert into public.app_secrets (name, value)
values ('CRON_SECRET', encode(extensions.gen_random_bytes(32), 'hex'))
on conflict (name) do nothing;

-- ids only, only for clients the caller coaches; no endpoints or keys leave the database
create or replace function public.clients_without_push()
returns setof uuid language sql stable security definer set search_path to 'public' as $$
  select c.id from clients c
  where can_coach_client(c.id)
    and not exists (select 1 from push_subscriptions p where p.user_id = c.user_id)
$$;
revoke all on function public.clients_without_push() from public, anon;
grant execute on function public.clients_without_push() to authenticated;

-- 07:00, 12:00 and 17:00 Asia/Jakarta (UTC+7)
select cron.schedule(j.name, j.at, format($job$
  select net.http_post(
    url := 'https://hcxebnkhpzhlaizfoske.supabase.co/functions/v1/remind',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select value from public.app_secrets where name = 'CRON_SECRET')),
    body := '{"slot":"%s"}'::jsonb,
    timeout_milliseconds := 30000)
$job$, j.slot))
from (values ('remind-breakfast', '0 0 * * *', 'breakfast'), ('remind-lunch', '0 5 * * *', 'lunch'), ('remind-shake', '0 10 * * *', 'shake')) as j(name, at, slot);

-- 08:00 Asia/Jakarta: reviews due and missed days (slot "daily"). Not applied with the block above; run this separately.
select cron.schedule('remind-daily', '0 1 * * *', $job$
  select net.http_post(
    url := 'https://hcxebnkhpzhlaizfoske.supabase.co/functions/v1/remind',
    headers := jsonb_build_object('Content-Type', 'application/json', 'x-cron-secret', (select value from public.app_secrets where name = 'CRON_SECRET')),
    body := '{"slot":"daily"}'::jsonb,
    timeout_milliseconds := 30000)
$job$);
