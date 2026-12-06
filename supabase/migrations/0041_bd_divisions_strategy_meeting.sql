-- BD: Metro, Ropes and Regional registers, Business strategy as its own subsection, and meeting mode.
-- Matches the current BD register (thebigd): division tabs, Strategy (each division plus Corporate), Run meeting.
-- AV, 6 Dec 2026. Demo data only. Nothing is imported from thebigd.netlify.app.
-- Same lock as 0040: only the named BD team (bd_can()) can see or change any of it.

-- 1. Division on every BD job (the three registers)
alter table public.bd_jobs add column if not exists division text not null default 'Metro';
alter table public.bd_jobs drop constraint if exists bd_jobs_division_check;
alter table public.bd_jobs add constraint bd_jobs_division_check check (division in ('Metro','Ropes','Regional'));
create index if not exists bd_jobs_division_idx on public.bd_jobs (division);

-- Spread the 0040 demo jobs across the three registers so each tab has something to show
update public.bd_jobs set division = 'Regional'
where project_name in ('Demo tank 4 shutdown','Demo boiler house','Demo tank 3 refurbishment','Demo pipe rack access') and division = 'Metro';
update public.bd_jobs set division = 'Ropes'
where project_name in ('Demo tank 2 inspection access','Demo wharf edge protection','Demo conveyor gantry','Demo shiploader repairs') and division = 'Metro';

-- 2. Business strategy: one page per division plus Corporate
create table if not exists public.bd_strategy (
  scope text primary key check (scope in ('Metro','Ropes','Regional','Corporate')),
  responsible_id uuid references public.profiles(id) on delete set null,
  approach text not null default '',
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) default auth.uid()
);
insert into public.bd_strategy (scope) values ('Metro'),('Ropes'),('Regional'),('Corporate') on conflict (scope) do nothing;

-- Goals, target clients, timeline and contacts: one row each, the fields for each kind sit in data
--   goal:      goal, measure, due, owner_id, status (Not started, On track, At risk, Done)
--   target:    client_id, how, priority, owner_id, next_step
--   milestone: on_date, milestone, owner_id, done
--   contact:   name, role, company, phone, email, owner_id
create table if not exists public.bd_strategy_items (
  id uuid primary key default gen_random_uuid(),
  scope text not null references public.bd_strategy(scope) on delete cascade,
  kind text not null check (kind in ('goal','target','milestone','contact')),
  data jsonb not null default '{}'::jsonb,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) default auth.uid()
);
create index if not exists bd_strategy_items_scope_idx on public.bd_strategy_items (scope, kind, created_at);

-- 3. Meeting mode: one row per meeting, with what changed, for the minutes
create table if not exists public.bd_meetings (
  id uuid primary key default gen_random_uuid(),
  division text not null check (division in ('Metro','Ropes','Regional','All')),
  started_at timestamptz not null default now(),
  ended_at timestamptz,
  job_count int not null default 0,
  changes jsonb not null default '[]'::jsonb,
  by_id uuid references public.profiles(id) default auth.uid(),
  by_name text
);
create index if not exists bd_meetings_started_idx on public.bd_meetings (started_at desc);

alter table public.bd_strategy enable row level security;
alter table public.bd_strategy_items enable row level security;
alter table public.bd_meetings enable row level security;
drop policy if exists bd_strategy_read on public.bd_strategy;
create policy bd_strategy_read on public.bd_strategy for select to authenticated using (public.bd_can());
drop policy if exists bd_strategy_write on public.bd_strategy;
create policy bd_strategy_write on public.bd_strategy for update to authenticated using (public.bd_can()) with check (public.bd_can());
drop policy if exists bd_strategy_items_all on public.bd_strategy_items;
create policy bd_strategy_items_all on public.bd_strategy_items for all to authenticated using (public.bd_can()) with check (public.bd_can());
drop policy if exists bd_meetings_read on public.bd_meetings;
create policy bd_meetings_read on public.bd_meetings for select to authenticated using (public.bd_can());
drop policy if exists bd_meetings_insert on public.bd_meetings;
create policy bd_meetings_insert on public.bd_meetings for insert to authenticated with check (public.bd_can() and by_id = auth.uid());
drop policy if exists bd_meetings_update on public.bd_meetings;
create policy bd_meetings_update on public.bd_meetings for update to authenticated using (public.bd_can() and by_id = auth.uid()) with check (public.bd_can() and by_id = auth.uid());
grant select, update on public.bd_strategy to authenticated;
grant select, insert, update, delete on public.bd_strategy_items to authenticated;
grant select, insert, update on public.bd_meetings to authenticated;

create or replace function public.bd_strategy_touch() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  return new;
end $$;
drop trigger if exists bd_strategy_touch on public.bd_strategy;
create trigger bd_strategy_touch before update on public.bd_strategy for each row execute function public.bd_strategy_touch();
drop trigger if exists bd_strategy_items_touch on public.bd_strategy_items;
create trigger bd_strategy_items_touch before insert or update on public.bd_strategy_items for each row execute function public.bd_strategy_touch();

-- Demo strategy rows, marked Demo, so the page has shape. No real goals, figures or people.
do $$
begin
  if exists (select 1 from public.bd_strategy_items) then return; end if;
  insert into public.bd_strategy_items (scope, kind, data, updated_by) values
    ('Metro','goal','{"goal":"Demo: grow repeat work with builders","measure":"Demo measure","due":null,"status":"On track"}', null),
    ('Metro','goal','{"goal":"Demo: log a contact on every open job each fortnight","measure":"Demo measure","due":null,"status":"At risk"}', null),
    ('Metro','milestone','{"milestone":"Demo: strategy review","on_date":null,"done":false}', null),
    ('Ropes','goal','{"goal":"Demo: rope access work for port clients","measure":"Demo measure","due":null,"status":"Not started"}', null),
    ('Regional','goal','{"goal":"Demo: shutdown work in the regions","measure":"Demo measure","due":null,"status":"On track"}', null),
    ('Corporate','goal','{"goal":"Demo: one BD meeting a week across all divisions","measure":"Demo measure","due":null,"status":"On track"}', null);
  insert into public.bd_strategy_items (scope, kind, data, updated_by)
  select x.scope, 'target', jsonb_build_object('client_id', c.id, 'how', x.how, 'priority', x.pri, 'next_step', x.step), null
  from (values ('Metro','Demo Build Co','Demo: early involvement on design','1','Demo: meet the PM'),
               ('Regional','Demo Energy','Demo: shutdown planning support','2','Demo: confirm shutdown dates'),
               ('Ropes','Demo Port Works','Demo: rope access where scaffold is slow','2','Demo: site walk')) x(scope,client,how,pri,step)
  join public.clients c on c.name = x.client;
end $$;

-- 4. Daily totals now also kept per register, so each tab's trend lines show its own numbers
create or replace function public.bd_snapshot() returns void language plpgsql security definer set search_path = public as $$
declare t jsonb; bd jsonb; d date := (now() at time zone 'Australia/Perth')::date;
begin
  if not public.bd_can() then return; end if;
  select coalesce(jsonb_object_agg(x.division, x.tot), '{}'::jsonb) into bd from (
    select division, jsonb_build_object(
      'pipeline_jobs', count(*) filter (where stage in ('Blue Sky','Tendered')),
      'pipeline_value', coalesce(sum(value) filter (where stage in ('Blue Sky','Tendered')),0),
      'weighted', coalesce(sum(value * likely / 100.0) filter (where stage in ('Blue Sky','Tendered') and likely is not null),0),
      'active_value', coalesce(sum(value) filter (where stage = 'Active'),0),
      'overdue', count(*) filter (where stage in ('Blue Sky','Tendered') and follow_up < d)) tot
    from public.bd_jobs group by division) x;
  select jsonb_build_object(
    'pipeline_jobs', count(*) filter (where stage in ('Blue Sky','Tendered')),
    'pipeline_value', coalesce(sum(value) filter (where stage in ('Blue Sky','Tendered')),0),
    'weighted', coalesce(sum(value * likely / 100.0) filter (where stage in ('Blue Sky','Tendered') and likely is not null),0),
    'active_value', coalesce(sum(value) filter (where stage = 'Active'),0),
    'overdue', count(*) filter (where stage in ('Blue Sky','Tendered') and follow_up < d),
    'won', count(*) filter (where stage in ('Active','Completed')), 'lost', count(*) filter (where stage = 'Lost'),
    'by_division', bd)
  into t from public.bd_jobs;
  insert into public.bd_snapshots (on_date, totals) values (d, t) on conflict (on_date) do update set totals = excluded.totals;
end $$;
revoke all on function public.bd_snapshot() from public;
grant execute on function public.bd_snapshot() to authenticated;

-- Demo history: split the twelve demo weeks across the registers (50 / 25 / 25) so the per-tab trend lines have shape
update public.bd_snapshots s set totals = s.totals || jsonb_build_object('by_division', jsonb_build_object(
  'Metro', jsonb_build_object('pipeline_jobs', round((s.totals->>'pipeline_jobs')::numeric * 0.5), 'pipeline_value', round((s.totals->>'pipeline_value')::numeric * 0.5), 'weighted', round((s.totals->>'weighted')::numeric * 0.5), 'active_value', round((s.totals->>'active_value')::numeric * 0.5), 'overdue', round((s.totals->>'overdue')::numeric * 0.5)),
  'Regional', jsonb_build_object('pipeline_jobs', round((s.totals->>'pipeline_jobs')::numeric * 0.25), 'pipeline_value', round((s.totals->>'pipeline_value')::numeric * 0.25), 'weighted', round((s.totals->>'weighted')::numeric * 0.25), 'active_value', round((s.totals->>'active_value')::numeric * 0.25), 'overdue', round((s.totals->>'overdue')::numeric * 0.25)),
  'Ropes', jsonb_build_object('pipeline_jobs', round((s.totals->>'pipeline_jobs')::numeric * 0.25), 'pipeline_value', round((s.totals->>'pipeline_value')::numeric * 0.25), 'weighted', round((s.totals->>'weighted')::numeric * 0.25), 'active_value', round((s.totals->>'active_value')::numeric * 0.25), 'overdue', round((s.totals->>'overdue')::numeric * 0.25))))
where s.totals->>'demo' = 'true' and not (s.totals ? 'by_division');
