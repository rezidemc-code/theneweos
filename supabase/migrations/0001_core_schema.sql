-- EOS rebuild: core schema, roles and row-level security
create extension if not exists pgcrypto;

create type public.app_role as enum ('admin','management','contract_admin','supervisor','yard');
create type public.project_status as enum ('lead','quoted','awarded','mobilising','active','on_hold','demobilising','complete','lost');
create type public.tag_status as enum ('planned','design_required','erecting','awaiting_handover','in_service','modified','hold','reinspection_required','dismantling','dismantled');
create type public.safety_kind as enum ('prestart','take5','hazard','incident');
create type public.safety_status as enum ('new','triaged','action','investigation','monitor','closed');
create type public.quote_status as enum ('quoting','submitted','won','lost','on_hold');
create type public.request_status as enum ('requested','approved','picking','picked','en_route','delivered','cancelled');

-- People ---------------------------------------------------------------
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  email text not null,
  full_name text,
  role public.app_role,            -- null until an admin approves the account
  created_at timestamptz not null default now()
);

create table public.crew (
  id uuid primary key default gen_random_uuid(),
  profile_id uuid references public.profiles(id) on delete set null,
  name text not null,
  classification text not null,
  phone text,
  active boolean not null default true
);

-- Clients, sites, projects ---------------------------------------------
create table public.clients (
  id uuid primary key default gen_random_uuid(),
  name text not null unique,
  created_at timestamptz not null default now()
);

create table public.sites (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  name text not null,
  town text not null,
  region text not null check (region in ('Metro','Regional')),
  lat numeric, lng numeric
);

create table public.projects (
  id uuid primary key default gen_random_uuid(),
  job_no text not null unique,
  name text not null,
  client_id uuid not null references public.clients(id),
  site_id uuid references public.sites(id),
  division text not null default 'Scaffold',
  scaffold_system text default 'Ringlock',
  status public.project_status not null default 'active',
  contract_value numeric(12,2) default 0,
  approved_variations numeric(12,2) default 0,
  built_pct int default 0 check (built_pct between 0 and 100),
  handover_due date,
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);

create table public.project_contacts (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  name text not null,
  role text not null,
  phone text
);

create table public.project_gates (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  stage text not null check (stage in ('before_tags','before_handover')),
  label text not null,
  done boolean not null default false,
  done_at timestamptz,
  done_by uuid references public.profiles(id)
);

-- Tags and inspections -------------------------------------------------
create table public.scaffold_tags (
  id uuid primary key default gen_random_uuid(),
  tag_no text not null unique,
  project_id uuid not null references public.projects(id) on delete cascade,
  location text not null,
  scaffold_type text not null,
  duty text not null default 'Medium',
  area_m2 numeric,
  status public.tag_status not null default 'planned',
  status_note text,
  erected_on date,
  next_inspection_due date,
  updated_at timestamptz not null default now()
);

create table public.inspections (
  id uuid primary key default gen_random_uuid(),
  tag_id uuid not null references public.scaffold_tags(id) on delete cascade,
  inspection_type text not null default 'Routine',
  result text not null check (result in ('pass','fail')),
  notes text,
  inspector_id uuid references public.profiles(id),
  inspector_name text,
  inspected_at timestamptz not null default now()
);

-- Safety ---------------------------------------------------------------
create table public.safety_items (
  id uuid primary key default gen_random_uuid(),
  ref text unique,
  kind public.safety_kind not null,
  project_id uuid references public.projects(id) on delete set null,
  title text not null,
  detail text,
  risk text check (risk in ('Low','Medium','High','Critical')),
  category text,
  severity text,
  status public.safety_status not null default 'new',
  triage_note text,
  raised_by uuid references public.profiles(id),
  raised_by_name text,
  raised_at timestamptz not null default now()
);

create table public.corrective_actions (
  id uuid primary key default gen_random_uuid(),
  safety_item_id uuid references public.safety_items(id) on delete cascade,
  action text not null,
  control_type text,
  owner_name text,
  due_on date,
  status text not null default 'open' check (status in ('open','done','effective','not_effective'))
);

-- Commercial -----------------------------------------------------------
create table public.quotes (
  id uuid primary key default gen_random_uuid(),
  quote_no text not null unique,
  client_id uuid not null references public.clients(id),
  project_id uuid references public.projects(id) on delete set null,
  title text not null,
  status public.quote_status not null default 'quoting',
  total numeric(12,2) default 0,
  sent_on date,
  created_at timestamptz not null default now()
);

create table public.quote_items (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references public.quotes(id) on delete cascade,
  line_no int not null,
  description text not null,
  qty numeric, unit text, rate numeric(12,2), amount numeric(12,2),
  erect_pct int default 0, dismantle_pct int default 0
);

create table public.work_records (
  id uuid primary key default gen_random_uuid(),
  ref text unique,
  project_id uuid not null references public.projects(id) on delete cascade,
  quote_item_id uuid references public.quote_items(id) on delete set null,
  kind text not null check (kind in ('contract','variation','unsure')),
  description text not null,
  hours numeric, value numeric(12,2),
  priced boolean not null default false,
  worked_on date not null default current_date,
  created_by uuid references public.profiles(id)
);

-- Yard and material ----------------------------------------------------
create table public.stock_items (
  code text primary key,
  description text not null,
  unit_mass_kg numeric,
  owned_qty int not null default 0,
  yard_qty int not null default 0
);

create table public.material_requests (
  id uuid primary key default gen_random_uuid(),
  ref text not null unique,
  project_id uuid not null references public.projects(id) on delete cascade,
  needed_on date,
  status public.request_status not null default 'requested',
  raised_by uuid references public.profiles(id),
  raised_by_name text,
  created_at timestamptz not null default now()
);

create table public.material_request_lines (
  id uuid primary key default gen_random_uuid(),
  request_id uuid not null references public.material_requests(id) on delete cascade,
  item_code text not null references public.stock_items(code),
  qty_requested int not null,
  qty_picked int
);

create table public.planner_assignments (
  id uuid primary key default gen_random_uuid(),
  crew_id uuid not null references public.crew(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  day date not null,
  note text,
  unique (crew_id, day)
);

-- Live events feed (the ticker) ----------------------------------------
create table public.events (
  id bigint generated always as identity primary key,
  project_id uuid references public.projects(id) on delete cascade,
  kind text not null,
  tone text not null default 'info' check (tone in ('info','ok','warn','bad')),
  title text not null,
  detail text,
  at timestamptz not null default now()
);
create index events_at_idx on public.events (at desc);
create index tags_project_idx on public.scaffold_tags (project_id);
create index safety_project_idx on public.safety_items (project_id, raised_at desc);

-- Role helpers ---------------------------------------------------------
create or replace function public.my_role() returns public.app_role
language sql stable security definer set search_path = public as $$
  select role from public.profiles where id = auth.uid()
$$;

create or replace function public.has_role(roles public.app_role[]) returns boolean
language sql stable security definer set search_path = public as $$
  select coalesce((select role = any(roles) or role = 'admin' from public.profiles where id = auth.uid()), false)
$$;

create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role is not null)
$$;

-- New sign-ups get a profile with no role (waits for an admin)
create or replace function public.handle_new_user() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, email, full_name)
  values (new.id, new.email, coalesce(new.raw_user_meta_data->>'full_name', split_part(new.email,'@',1)))
  on conflict (id) do nothing;
  return new;
end $$;
create trigger on_auth_user_created after insert on auth.users
  for each row execute function public.handle_new_user();

-- Public QR page: anyone with a tag number sees only its safety status
create or replace function public.public_tag_status(p_tag_no text)
returns table (tag_no text, location text, duty text, status public.tag_status, status_note text, last_inspected timestamptz, next_inspection_due date)
language sql stable security definer set search_path = public as $$
  select t.tag_no, t.location, t.duty, t.status, t.status_note,
         (select max(i.inspected_at) from public.inspections i where i.tag_id = t.id),
         t.next_inspection_due
  from public.scaffold_tags t where t.tag_no = p_tag_no
$$;
revoke all on function public.public_tag_status(text) from public;
grant execute on function public.public_tag_status(text) to anon, authenticated;

-- Row-level security ---------------------------------------------------
do $$
declare t text;
begin
  foreach t in array array['profiles','crew','clients','sites','projects','project_contacts','project_gates','scaffold_tags','inspections','safety_items','corrective_actions','quotes','quote_items','work_records','stock_items','material_requests','material_request_lines','planner_assignments','events']
  loop
    execute format('alter table public.%I enable row level security', t);
  end loop;
end $$;

-- Profiles: see yourself; staff see everyone; only admins change roles
create policy profiles_self on public.profiles for select to authenticated using (id = auth.uid() or public.is_staff());
create policy profiles_admin_update on public.profiles for update to authenticated using (public.has_role('{admin}')) with check (public.has_role('{admin}'));

-- Reads: every approved staff member can read operational data
do $$
declare t text;
begin
  foreach t in array array['crew','clients','sites','projects','project_contacts','project_gates','scaffold_tags','inspections','safety_items','corrective_actions','stock_items','material_requests','material_request_lines','planner_assignments','events']
  loop
    execute format('create policy %I on public.%I for select to authenticated using (public.is_staff())', t || '_read', t);
  end loop;
end $$;

-- Commercial reads are limited to the office roles
create policy quotes_read on public.quotes for select to authenticated using (public.has_role('{management,contract_admin,supervisor}'));
create policy quote_items_read on public.quote_items for select to authenticated using (public.has_role('{management,contract_admin,supervisor}'));
create policy work_records_read on public.work_records for select to authenticated using (public.has_role('{management,contract_admin,supervisor}'));

-- Writes by role
create policy clients_write on public.clients for all to authenticated using (public.has_role('{management,contract_admin}')) with check (public.has_role('{management,contract_admin}'));
create policy sites_write on public.sites for all to authenticated using (public.has_role('{management,contract_admin}')) with check (public.has_role('{management,contract_admin}'));
create policy projects_write on public.projects for all to authenticated using (public.has_role('{management,contract_admin}')) with check (public.has_role('{management,contract_admin}'));
create policy contacts_write on public.project_contacts for all to authenticated using (public.has_role('{management,contract_admin,supervisor}')) with check (public.has_role('{management,contract_admin,supervisor}'));
create policy gates_write on public.project_gates for all to authenticated using (public.has_role('{management,contract_admin,supervisor}')) with check (public.has_role('{management,contract_admin,supervisor}'));
create policy quotes_write on public.quotes for all to authenticated using (public.has_role('{management,contract_admin}')) with check (public.has_role('{management,contract_admin}'));
create policy quote_items_write on public.quote_items for all to authenticated using (public.has_role('{management,contract_admin}')) with check (public.has_role('{management,contract_admin}'));
create policy work_records_write on public.work_records for all to authenticated using (public.has_role('{management,contract_admin,supervisor}')) with check (public.has_role('{management,contract_admin,supervisor}'));
create policy tags_write on public.scaffold_tags for all to authenticated using (public.has_role('{management,supervisor,yard}')) with check (public.has_role('{management,supervisor,yard}'));
create policy inspections_insert on public.inspections for insert to authenticated with check (public.has_role('{management,supervisor,yard}'));
create policy safety_insert on public.safety_items for insert to authenticated with check (public.is_staff());
create policy safety_update on public.safety_items for update to authenticated using (public.has_role('{management,contract_admin,yard}')) with check (public.has_role('{management,contract_admin,yard}'));
create policy actions_write on public.corrective_actions for all to authenticated using (public.has_role('{management,contract_admin,yard}')) with check (public.has_role('{management,contract_admin,yard}'));
create policy crew_write on public.crew for all to authenticated using (public.has_role('{management,contract_admin}')) with check (public.has_role('{management,contract_admin}'));
create policy planner_write on public.planner_assignments for all to authenticated using (public.has_role('{management,contract_admin}')) with check (public.has_role('{management,contract_admin}'));
create policy stock_write on public.stock_items for all to authenticated using (public.has_role('{yard}')) with check (public.has_role('{yard}'));
create policy requests_insert on public.material_requests for insert to authenticated with check (public.has_role('{management,contract_admin,supervisor,yard}'));
create policy requests_update on public.material_requests for update to authenticated using (public.has_role('{management,contract_admin,yard}')) with check (public.has_role('{management,contract_admin,yard}'));
create policy request_lines_write on public.material_request_lines for all to authenticated using (public.has_role('{management,contract_admin,supervisor,yard}')) with check (public.has_role('{management,contract_admin,supervisor,yard}'));
create policy events_insert on public.events for insert to authenticated with check (public.is_staff());

-- Live feed over Realtime
alter publication supabase_realtime add table public.events;
