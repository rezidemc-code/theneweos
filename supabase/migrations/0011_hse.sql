-- HSE forms: full form kept as JSON on safety_items, investigations, refs, photos.
alter type public.safety_kind add value if not exists 'investigation';
alter table public.safety_items
  add column if not exists data jsonb not null default '{}'::jsonb,
  add column if not exists parent_id uuid references public.safety_items(id) on delete set null,
  add column if not exists site text,
  add column if not exists occurred_at timestamptz,
  add column if not exists closed_at timestamptz,
  add column if not exists closed_by_name text;
alter table public.safety_items alter column raised_by set default auth.uid();
alter table public.safety_items drop constraint if exists safety_items_risk_check;
alter table public.safety_items add constraint safety_items_risk_check check (risk in ('Low','Medium','High','Extreme','Critical'));
create sequence if not exists public.safety_ref_seq start 1001;
grant usage on sequence public.safety_ref_seq to authenticated;
create or replace function public.safety_ref() returns trigger language plpgsql set search_path = public as $f$
begin
  if new.ref is null then
    new.ref := (case new.kind::text when 'prestart' then 'PS-' when 'take5' then 'T5-' when 'hazard' then 'HZ-' when 'incident' then 'IR-' else 'II-' end)
      || nextval('public.safety_ref_seq');
  end if;
  return new;
end $f$;
drop trigger if exists safety_items_ref on public.safety_items;
create trigger safety_items_ref before insert on public.safety_items for each row execute function public.safety_ref();
alter table public.corrective_actions
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists done_on date,
  add column if not exists notes text;
drop policy if exists actions_insert_staff on public.corrective_actions;
create policy actions_insert_staff on public.corrective_actions for insert to authenticated with check (public.is_staff());
drop policy if exists safety_update on public.safety_items;
create policy safety_update on public.safety_items for update to authenticated
  using (public.has_role('{management,contract_admin,supervisor,yard}')) with check (public.has_role('{management,contract_admin,supervisor,yard}'));
drop policy if exists project_files_insert_hse on storage.objects;
create policy project_files_insert_hse on storage.objects for insert to authenticated
  with check (bucket_id = 'project-files' and public.is_staff() and (storage.foldername(name))[1] = 'hse');
