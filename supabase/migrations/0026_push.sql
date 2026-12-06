-- S13 Push notifications. Each person opts in per device. Staff notices fire a push through the
-- push-send edge function (Web Push, VAPID). Quiet hours hold pushes back (the notice still shows
-- in the app); digest people get one morning summary instead of single pushes, except red tags.
-- The VAPID private key and the hook secret live in eos_private.settings, never in this repo.

create extension if not exists pg_net with schema extensions;
create extension if not exists pg_cron;

create table if not exists public.push_subscriptions (
  id uuid primary key default gen_random_uuid(),
  user_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  endpoint text not null unique,
  p256dh text not null,
  auth text not null,
  device text,
  quiet_from int check (quiet_from between 0 and 23),
  quiet_to int check (quiet_to between 0 and 23),
  digest boolean not null default false,
  created_at timestamptz not null default now()
);
alter table public.push_subscriptions enable row level security;
create policy push_own on public.push_subscriptions for all to authenticated using (user_id = auth.uid()) with check (user_id = auth.uid());
grant select, insert, update, delete on public.push_subscriptions to authenticated;

insert into eos_private.settings (key, value) values
  ('push_hook_secret', encode(gen_random_bytes(24), 'hex')),
  ('push_fn_url', 'https://yegyodadhqkxvzfpxggb.supabase.co/functions/v1/push-send')
on conflict (key) do nothing;

create or replace function eos_private.call_push(p_body jsonb) returns void
language plpgsql security definer set search_path = public, extensions as $$
begin
  perform net.http_post(
    url := (select value from eos_private.settings where key = 'push_fn_url'),
    body := p_body,
    headers := jsonb_build_object('content-type', 'application/json', 'x-eos-hook', (select value from eos_private.settings where key = 'push_hook_secret')));
exception when others then null; -- a push must never block the save
end $$;

create or replace function public.notification_push() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.audience = 'staff' and new.recipient_user is not null
     and exists (select 1 from public.push_subscriptions s where s.user_id = new.recipient_user) then
    perform eos_private.call_push(jsonb_build_object('id', new.id));
  end if;
  return new;
end $$;
create or replace trigger notification_push after insert on public.notifications for each row execute function public.notification_push();

-- Quote accepted online: tell management and contract admin
create or replace function public.quote_link_notice() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'accepted' and old.status is distinct from 'accepted' then
    perform eos_private.notify_staff('quote_accepted', 'ok', 'Quote ' || coalesce(new.quote_no, '') || ' accepted',
      concat_ws(' · ', new.client_name, new.title, new.resp_name), 'quotes', null, null, '{management,contract_admin,admin}');
  end if;
  return new;
end $$;
create or replace trigger quote_link_notice after update of status on public.quote_links for each row execute function public.quote_link_notice();

-- Truck leaving the yard: tell supervisors and management
create or replace function public.load_notice() returns trigger
language plpgsql security definer set search_path = public as $$
declare r record;
begin
  if new.dispatched_at is not null and old.dispatched_at is null then
    select ref, project_id, site into r from public.material_requests where id = new.request_id;
    perform eos_private.notify_staff('load_dispatched', 'info', 'Load ' || new.load_no || ' of ' || coalesce(r.ref, '') || ' has left the yard',
      concat_ws(' · ', r.site, new.truck, new.driver_name), 'yard/req/' || r.ref, r.project_id, null);
  end if;
  return new;
end $$;
create or replace trigger load_notice after update of dispatched_at on public.dispatch_loads for each row execute function public.load_notice();

-- Every morning at 6 am Perth: overdue inspections become notices, then the digest goes out
create or replace function eos_private.daily_checks() returns void
language plpgsql security definer set search_path = public as $$
declare t record;
begin
  for t in select st.id, st.tag_no, st.location, st.project_id, st.next_inspection_due, p.job_no
             from public.scaffold_tags st join public.projects p on p.id = st.project_id
            where st.status = 'in_service' and st.next_inspection_due < (now() at time zone 'Australia/Perth')::date
              and not exists (select 1 from public.notifications n where n.tag_id = st.id and n.kind = 'inspection_overdue' and n.created_at > now() - interval '20 hours')
  loop
    perform eos_private.notify_staff('inspection_overdue', 'warn', 'Inspection overdue on ' || t.tag_no,
      concat_ws(' · ', t.location, 'Job ' || t.job_no, 'due ' || to_char(t.next_inspection_due, 'DD Mon')), 'tag/' || t.tag_no || '/reinspect', t.project_id, t.id, '{supervisor,admin}');
  end loop;
  perform eos_private.call_push(jsonb_build_object('mode', 'digest'));
end $$;
select cron.schedule('eos-daily-checks', '0 22 * * *', 'select eos_private.daily_checks()');
