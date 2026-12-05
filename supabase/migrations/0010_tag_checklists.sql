-- Tag actions: re-inspection checklist answers, dismantle and out of service checklists.
alter table public.inspections add column answers jsonb;
alter table public.inspections alter column inspector_id set default auth.uid();

create table public.tag_checklists (
  id uuid primary key default gen_random_uuid(),
  tag_id uuid not null references public.scaffold_tags(id) on delete cascade,
  kind text not null check (kind in ('dismantle','out_of_service')),
  answers jsonb not null,
  outcome text,
  by_id uuid references public.profiles(id) default auth.uid(),
  by_name text,
  created_at timestamptz not null default now()
);
create index tag_checklists_tag on public.tag_checklists (tag_id);
alter table public.tag_checklists enable row level security;
create policy tag_checklists_read on public.tag_checklists for select to authenticated using (public.is_staff());
create policy tag_checklists_insert on public.tag_checklists for insert to authenticated with check (public.has_role('{management,supervisor,yard}'));
grant select, insert on public.tag_checklists to authenticated;

-- Photos on all three tag checklists. Yard staff can upload tag photos too.
create policy project_files_insert_yard on storage.objects for insert to authenticated
  with check (bucket_id = 'project-files' and public.has_role('{yard}') and (storage.foldername(name))[2] = 'tags');
