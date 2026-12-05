-- Contacts for each client division (one nominated as current) and relationship feedback with a 1 to 10 rating.
create table public.division_contacts (
  id uuid primary key default gen_random_uuid(),
  division_id uuid not null references public.client_divisions(id) on delete cascade,
  name text not null check (length(trim(name)) between 1 and 80),
  title text,
  phone text,
  email text,
  is_current boolean not null default false,
  created_at timestamptz not null default now()
);
create unique index division_contacts_one_current on public.division_contacts (division_id) where is_current;

create table public.division_feedback (
  id uuid primary key default gen_random_uuid(),
  division_id uuid not null references public.client_divisions(id) on delete cascade,
  rating int not null check (rating between 1 and 10),
  note text,
  author_id uuid references public.profiles(id) default auth.uid(),
  author_name text,
  created_at timestamptz not null default now()
);

alter table public.division_contacts enable row level security;
alter table public.division_feedback enable row level security;
create policy division_contacts_read on public.division_contacts for select to authenticated using (public.is_staff());
create policy division_contacts_write on public.division_contacts for all to authenticated
  using (public.has_role('{management,contract_admin}')) with check (public.has_role('{management,contract_admin}'));
create policy division_feedback_read on public.division_feedback for select to authenticated using (public.is_staff());
create policy division_feedback_insert on public.division_feedback for insert to authenticated
  with check (public.has_role('{management,contract_admin,supervisor}') and author_id = auth.uid());
create policy division_feedback_delete on public.division_feedback for delete to authenticated
  using (author_id = auth.uid() or public.has_role('{admin}'));
grant select, insert, update, delete on public.division_contacts, public.division_feedback to authenticated;
