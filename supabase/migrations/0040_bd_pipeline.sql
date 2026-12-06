-- Business development (BD) pipeline inside EOS, from the BD Register 20-upgrade review (AV, 6 Dec 2026).
-- Demo data only for now (AV: "Hold off on the clients etc. just demo for now"). Nothing is imported from thebigd.netlify.app.
-- Only the seven named BD people can see or change BD records (bd_members).

create table if not exists public.bd_jobs (
  id uuid primary key default gen_random_uuid(),
  ref int generated always as identity unique,
  client_id uuid not null references public.clients(id) on delete cascade,
  client_division_id uuid references public.client_divisions(id) on delete set null,
  project_name text not null check (length(trim(project_name)) between 1 and 160),
  stage text not null default 'Blue Sky' check (stage in ('Blue Sky','Tendered','Active','Completed','Lost')),
  value numeric(14,2) not null default 0,
  likely int check (likely between 0 and 100),      -- null: not set; the screen shows an estimate from the client's history
  owner_id uuid references public.profiles(id) on delete set null,
  priority int check (priority between 1 and 5),
  start_on date, finish_on date,
  next_step text,
  follow_up date,
  last_contact date,
  quote_id uuid references public.quotes(id) on delete set null,
  project_id uuid references public.projects(id) on delete set null,
  lost_reason text, lost_to text,
  stage_changed_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  updated_by uuid references public.profiles(id) default auth.uid()
);
create index if not exists bd_jobs_client_idx on public.bd_jobs (client_id);
create index if not exists bd_jobs_quote_idx on public.bd_jobs (quote_id);

-- Every contact, note and change, stamped with the signed-in person (S10: no shared password)
create table if not exists public.bd_log (
  id uuid primary key default gen_random_uuid(),
  job_id uuid not null references public.bd_jobs(id) on delete cascade,
  on_date date not null default (now() at time zone 'Australia/Perth')::date,
  kind text not null default 'note' check (kind in ('note','contact','change','system')),
  contact_name text,
  note text not null,
  by_id uuid references public.profiles(id) default auth.uid(),
  by_name text,
  created_at timestamptz not null default now()
);
create index if not exists bd_log_job_idx on public.bd_log (job_id, created_at desc);

-- Team settings, e.g. going cold limits per stage (S03)
create table if not exists public.bd_settings (key text primary key, value jsonb not null, updated_at timestamptz not null default now());
insert into public.bd_settings (key, value) values ('rot_days', '{"Blue Sky":45,"Tendered":14,"Active":30}') on conflict (key) do nothing;

-- One row of pipeline totals per day, for the trend lines on the tiles (S12)
create table if not exists public.bd_snapshots (on_date date primary key, totals jsonb not null, created_at timestamptz not null default now());

-- Access is locked to named people (AV, 6 Dec 2026), not to a role. Each name links to a signed-up EOS account.
-- A name with no linked account gives no access. Only an admin links or unlinks accounts.
create table if not exists public.bd_members (
  name text primary key,
  profile_id uuid unique references public.profiles(id) on delete set null,
  linked_at timestamptz
);
insert into public.bd_members (name) values
  ('Joel Luxford'),('Callum Scott'),('David Anderson'),('Joseph Brennan'),('Rachel McMurray'),('Alex Vaughan'),('Umar Farooz')
on conflict (name) do nothing;
-- Link names to existing staff accounts with exactly one matching full name. Check the result before relying on it.
update public.bd_members m set profile_id = p.id, linked_at = now()
from public.profiles p
where m.profile_id is null and p.role is not null and p.role <> 'client'
  and lower(trim(p.full_name)) = lower(m.name)
  and (select count(*) from public.profiles p2 where lower(trim(p2.full_name)) = lower(m.name)) = 1;

create or replace function public.bd_can() returns boolean language sql stable security definer set search_path = public as $$
  select public.is_staff() and exists (select 1 from public.bd_members where profile_id = auth.uid())
$$;
revoke all on function public.bd_can() from public;
grant execute on function public.bd_can() to authenticated;

alter table public.bd_members enable row level security;
drop policy if exists bd_members_read on public.bd_members;
create policy bd_members_read on public.bd_members for select to authenticated using (public.bd_can() or public.has_role('{admin}'));
drop policy if exists bd_members_admin on public.bd_members;
create policy bd_members_admin on public.bd_members for update to authenticated using (public.has_role('{admin}')) with check (public.has_role('{admin}'));
grant select, update on public.bd_members to authenticated;

alter table public.bd_jobs enable row level security;
alter table public.bd_log enable row level security;
alter table public.bd_settings enable row level security;
alter table public.bd_snapshots enable row level security;
drop policy if exists bd_jobs_all on public.bd_jobs;
create policy bd_jobs_all on public.bd_jobs for all to authenticated using (public.bd_can()) with check (public.bd_can());
drop policy if exists bd_log_read on public.bd_log;
create policy bd_log_read on public.bd_log for select to authenticated using (public.bd_can());
drop policy if exists bd_log_insert on public.bd_log;
create policy bd_log_insert on public.bd_log for insert to authenticated with check (public.bd_can() and by_id = auth.uid());
drop policy if exists bd_settings_read on public.bd_settings;
create policy bd_settings_read on public.bd_settings for select to authenticated using (public.bd_can());
drop policy if exists bd_settings_write on public.bd_settings;
create policy bd_settings_write on public.bd_settings for update to authenticated using (public.bd_can()) with check (public.bd_can());
drop policy if exists bd_snapshots_read on public.bd_snapshots;
create policy bd_snapshots_read on public.bd_snapshots for select to authenticated using (public.bd_can());
grant select, insert, update, delete on public.bd_jobs to authenticated;
grant select, insert on public.bd_log to authenticated;
grant select, update on public.bd_settings to authenticated;
grant select on public.bd_snapshots to authenticated;

-- Stamp who changed a job and when its stage last moved
create or replace function public.bd_jobs_touch() returns trigger language plpgsql as $$
begin
  new.updated_at := now();
  new.updated_by := coalesce(auth.uid(), new.updated_by);
  if tg_op = 'UPDATE' and new.stage is distinct from old.stage then new.stage_changed_at := now(); end if;
  return new;
end $$;
drop trigger if exists bd_jobs_touch on public.bd_jobs;
create trigger bd_jobs_touch before insert or update on public.bd_jobs for each row execute function public.bd_jobs_touch();

-- Today's totals, written once a day when someone opens BD. Server side, so every viewer sees the same history.
create or replace function public.bd_snapshot() returns void language plpgsql security definer set search_path = public as $$
declare t jsonb; d date := (now() at time zone 'Australia/Perth')::date;
begin
  if not public.bd_can() then return; end if;
  select jsonb_build_object(
    'pipeline_jobs', count(*) filter (where stage in ('Blue Sky','Tendered')),
    'pipeline_value', coalesce(sum(value) filter (where stage in ('Blue Sky','Tendered')),0),
    'weighted', coalesce(sum(value * likely / 100.0) filter (where stage in ('Blue Sky','Tendered') and likely is not null),0),
    'active_value', coalesce(sum(value) filter (where stage = 'Active'),0),
    'overdue', count(*) filter (where stage in ('Blue Sky','Tendered') and follow_up < d),
    'won', count(*) filter (where stage in ('Active','Completed')), 'lost', count(*) filter (where stage = 'Lost'))
  into t from public.bd_jobs;
  insert into public.bd_snapshots (on_date, totals) values (d, t) on conflict (on_date) do update set totals = excluded.totals;
end $$;
revoke all on function public.bd_snapshot() from public;
grant execute on function public.bd_snapshot() to authenticated;

-- S11: a quote accepted online (quotes.status becomes won) moves its linked BD job to Active and logs it
create or replace function public.bd_on_quote_won() returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.status = 'won' and old.status is distinct from 'won' then
    insert into public.bd_log (job_id, kind, note, by_id, by_name)
    select j.id, 'system', 'Quote ' || new.quote_no || ' won in EOS. Moved to Active.', null, 'EOS'
    from public.bd_jobs j where j.quote_id = new.id and j.stage in ('Blue Sky','Tendered');
    update public.bd_jobs set stage = 'Active', likely = 100 where quote_id = new.id and stage in ('Blue Sky','Tendered');
  end if;
  return new;
end $$;
drop trigger if exists bd_on_quote_won on public.quotes;
create trigger bd_on_quote_won after update of status on public.quotes for each row execute function public.bd_on_quote_won();

-- Demo data: a small pipeline on the three demo clients only. No new clients are created.
do $$
begin
  if exists (select 1 from public.bd_jobs) then return; end if;
  insert into public.bd_jobs (client_id, client_division_id, project_name, stage, value, likely, priority, start_on, finish_on, next_step, follow_up, last_contact, lost_reason, lost_to, updated_by)
  select c.id, (select d.id from public.client_divisions d where d.client_id = c.id order by d.name limit 1),
    x.name, x.stage, x.value, x.likely, x.pri, current_date + x.s, current_date + x.f, x.step,
    case when x.fu is null then null else current_date + x.fu end,
    case when x.lc is null then null else current_date + x.lc end, x.lr, x.lt, null
  from (values
    ('Demo Build Co','Demo south tower facade','Tendered',1250000,40,2,60,300,'Demo: revised price after scope review',-3,-18,null,null),
    ('Demo Build Co','Demo car park stage 2','Tendered',420000,null,3,90,210,'Demo: send hire options',4,-6,null,null),
    ('Demo Build Co','Demo apartment block C','Blue Sky',780000,null,4,200,520,'Demo: meet the PM on site',10,-50,null,null),
    ('Demo Build Co','Demo lobby refurbishment','Lost',95000,null,null,-60,-10,null,null,-70,'Price','Demo competitor'),
    ('Demo Build Co','Demo podium handrail','Completed',64000,100,null,-200,-40,null,null,-45,null,null),
    ('Demo Energy','Demo tank 4 shutdown','Tendered',640000,60,1,45,120,'Demo: confirm shutdown dates',-1,-9,null,null),
    ('Demo Energy','Demo pipe rack access','Tendered',215000,null,3,30,90,'Demo: clarify tie points',7,-25,null,null),
    ('Demo Energy','Demo boiler house','Blue Sky',150000,20,5,150,240,'Demo: ask for drawings',21,-30,null,null),
    ('Demo Energy','Demo tank 2 inspection access','Lost',180000,null,null,-90,-30,null,null,-95,'Went to incumbent','Demo incumbent'),
    ('Demo Energy','Demo tank 3 refurbishment','Active',586000,100,null,-30,60,'Demo: monthly client meeting',14,-4,null,null),
    ('Demo Port Works','Demo berth 3 maintenance','Tendered',890000,null,2,75,330,'Demo: tender clarification meeting',-8,-31,null,null),
    ('Demo Port Works','Demo conveyor gantry','Blue Sky',300000,null,4,180,300,'Demo: site walk with maintenance lead',30,null,null,null),
    ('Demo Port Works','Demo shiploader repairs','Completed',210000,100,null,-300,-120,null,null,-125,null,null),
    ('Demo Port Works','Demo wharf edge protection','Lost',120000,null,null,-120,-60,null,null,-130,'Project cancelled or on hold',null),
    ('Demo Port Works','Demo berth 2 maintenance','Active',412000,100,null,-60,12,'Demo: hire extension paperwork',5,-2,null,null)
  ) x(client,name,stage,value,likely,pri,s,f,step,fu,lc,lr,lt)
  join public.clients c on c.name = x.client;

  insert into public.bd_log (job_id, on_date, kind, contact_name, note, by_id, by_name)
  select j.id, coalesce(j.last_contact, current_date - 20), 'contact',
    case c.name when 'Demo Build Co' then 'Sam Demo' when 'Demo Energy' then 'Lee Demo' else 'Ira Demo' end,
    'Demo: ' || coalesce(j.next_step, 'spoke about the job'), null, 'Demo'
  from public.bd_jobs j join public.clients c on c.id = j.client_id where j.last_contact is not null;

  -- Link the two Active demo jobs to their demo projects
  update public.bd_jobs j set project_id = p.id from public.projects p
  where (j.project_name, p.job_no) in (('Demo tank 3 refurbishment','104'),('Demo berth 2 maintenance','106'));

  -- Twelve weeks of demo totals so the trend lines have shape
  insert into public.bd_snapshots (on_date, totals)
  select (now() at time zone 'Australia/Perth')::date - (w * 7), jsonb_build_object(
    'pipeline_jobs', 6 + (w % 3), 'pipeline_value', 4645000 - w * 85000 + (w % 4) * 40000,
    'weighted', 1210000 - w * 30000 + (w % 3) * 25000, 'active_value', 998000 - (w % 5) * 60000,
    'overdue', 2 + (w % 4), 'won', 4 - (w / 5), 'lost', 3 - (w / 6), 'demo', true)
  from generate_series(1, 12) w
  on conflict (on_date) do nothing;
end $$;
