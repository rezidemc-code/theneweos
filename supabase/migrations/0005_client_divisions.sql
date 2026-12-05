-- Client divisions: each client splits into divisions (Regional, Metro, Corporate, Offshore or a custom name).
-- Projects sit under a client division.
create table public.client_divisions (
  id uuid primary key default gen_random_uuid(),
  client_id uuid not null references public.clients(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 60),
  created_at timestamptz not null default now(),
  unique (client_id, name)
);
alter table public.client_divisions enable row level security;
create policy client_divisions_read on public.client_divisions for select to authenticated using (public.is_staff());
create policy client_divisions_write on public.client_divisions for all to authenticated
  using (public.has_role('{management,contract_admin}')) with check (public.has_role('{management,contract_admin}'));
grant select, insert, update, delete on public.client_divisions to authenticated;

alter table public.projects add column client_division_id uuid references public.client_divisions(id) on delete set null;

-- Demo data: one division per demo client, taken from the site region
insert into public.client_divisions (client_id, name)
select distinct s.client_id, s.region from public.sites s;

update public.projects p set client_division_id = d.id
from public.sites s join public.client_divisions d on d.client_id = s.client_id and d.name = s.region
where p.site_id = s.id;
