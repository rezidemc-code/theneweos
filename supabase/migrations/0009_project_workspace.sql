-- Project workspace: design uploads, scope of works, project rates card, work record refs.

-- Private bucket for project files (designs, drawings). 50 MB per file.
insert into storage.buckets (id, name, public, file_size_limit)
values ('project-files', 'project-files', false, 52428800)
on conflict (id) do nothing;

create policy project_files_read on storage.objects for select to authenticated
  using (bucket_id = 'project-files' and public.is_staff());
create policy project_files_insert on storage.objects for insert to authenticated
  with check (bucket_id = 'project-files' and public.has_role('{management,contract_admin,supervisor}'));
create policy project_files_delete on storage.objects for delete to authenticated
  using (bucket_id = 'project-files' and public.has_role('{management,contract_admin,supervisor}'));

create table public.project_documents (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id) on delete cascade,
  kind text not null default 'design' check (kind in ('design','drawing','other')),
  name text not null,
  path text not null unique,
  size bigint,
  uploaded_by uuid references public.profiles(id) default auth.uid(),
  uploaded_by_name text,
  created_at timestamptz not null default now()
);
create index project_documents_project on public.project_documents (project_id);
alter table public.project_documents enable row level security;
create policy project_documents_read on public.project_documents for select to authenticated using (public.is_staff());
create policy project_documents_write on public.project_documents for all to authenticated
  using (public.has_role('{management,contract_admin,supervisor}')) with check (public.has_role('{management,contract_admin,supervisor}'));
grant select, insert, update, delete on public.project_documents to authenticated;

-- Scope of works, written once per project
alter table public.projects
  add column scope_of_works text,
  add column scope_updated_at timestamptz,
  add column scope_updated_by_name text;

-- A project can have its own rates card. Quotes on the project use it first.
alter table public.rate_cards add column project_id uuid unique references public.projects(id) on delete cascade;

-- Work record refs and author
create sequence if not exists public.work_record_seq start 1001;
grant usage on sequence public.work_record_seq to authenticated;
alter table public.work_records
  alter column ref set default 'WR-' || nextval('public.work_record_seq'),
  alter column created_by set default auth.uid(),
  add column created_by_name text,
  add column created_at timestamptz not null default now();
