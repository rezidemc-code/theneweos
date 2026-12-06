-- Safeguards against lost or overwritten records (AV, 6 Dec 2026, "All five").
-- 1. Audit trail: every insert, update and delete on EOS tables is logged by the database, append only.
-- 2. No permanent deletes from the app: Remove sets deleted_at and can be restored by a manager.
-- 3. updated_at / updated_by on shared records so the app can warn before overwriting a newer change.
-- The Metro BD Register tables (bd_*) belong to another app and are left alone.

create table if not exists public.audit_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  table_name text not null,
  row_id text,
  action text not null check (action in ('insert', 'update', 'delete')),
  actor uuid,
  actor_name text,
  db_role text not null default current_user,
  changed text[],
  old jsonb,
  new jsonb
);
create index if not exists audit_log_row_idx on public.audit_log (table_name, row_id, at desc);
create index if not exists audit_log_at_idx on public.audit_log (at desc);
alter table public.audit_log enable row level security;
revoke all on public.audit_log from anon, authenticated;
grant select on public.audit_log to authenticated;
do $$ begin if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'audit_log' and policyname = 'audit_log_read') then
  create policy audit_log_read on public.audit_log for select using (has_role('{management}'::app_role[])); end if; end $$;

-- Append only: nobody edits or removes history, the app included
create or replace function public.audit_log_append_only() returns trigger language plpgsql as $$
begin raise exception 'The change history cannot be edited or deleted.'; end $$;
create or replace trigger audit_log_append_only before update or delete on public.audit_log
  for each row execute function public.audit_log_append_only();

create or replace function public.audit_row() returns trigger
language plpgsql security definer set search_path = public as $$
declare o jsonb; n jsonb; ch text[]; who uuid := auth.uid(); nm text;
begin
  if tg_op <> 'INSERT' then o := to_jsonb(old); end if;
  if tg_op <> 'DELETE' then n := to_jsonb(new); end if;
  if tg_op = 'UPDATE' then
    select array_agg(k) into ch from jsonb_object_keys(n) k where n -> k is distinct from o -> k and k not in ('updated_at', 'updated_by', 'updated_by_name');
    if ch is null then return new; end if; -- nothing real changed
  end if;
  if who is not null then select full_name into nm from profiles where id = who; end if;
  insert into audit_log (table_name, row_id, action, actor, actor_name, db_role, changed, old, new)
  values (tg_table_name, coalesce(n ->> 'id', o ->> 'id', n ->> 'code', o ->> 'code'), lower(tg_op), who, nm, coalesce(nullif(current_setting('role', true), 'none'), session_user), ch, o, n);
  return coalesce(new, old);
end $$;
revoke execute on function public.audit_row() from public, anon, authenticated;

-- Deletes only by the database owner (dashboard) or the service role, never by a signed-in app user
create or replace function public.block_app_delete() returns trigger language plpgsql as $$
begin
  if current_user in ('authenticated', 'anon') then
    raise exception 'Records are not deleted in EOS. Use Remove instead, which a manager can restore.';
  end if;
  return old;
end $$;

create or replace function public.touch_row() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  new.updated_at := now();
  new.updated_by := auth.uid();
  if auth.uid() is not null then select full_name into new.updated_by_name from profiles where id = auth.uid(); end if;
  return new;
end $$;
revoke execute on function public.touch_row() from public, anon, authenticated;

do $$
declare t text;
begin
  foreach t in array array['profiles','crew','clients','client_divisions','division_contacts','division_feedback','sites','projects','project_contacts','project_gates','project_documents',
    'scaffold_tags','tag_checklists','tag_tasks','tag_material_lines','inspections','safety_items','corrective_actions','quotes','quote_items','quote_links','rate_cards','rate_card_items',
    'labour_costs','work_records','stock_items','material_requests','material_request_lines','dispatch_loads','planner_assignments']
  loop
    if to_regclass('public.' || t) is null then continue; end if;
    execute format('create or replace trigger zz_audit after insert or update or delete on public.%I for each row execute function public.audit_row()', t);
    execute format('create or replace trigger block_app_delete before delete on public.%I for each row execute function public.block_app_delete()', t);
  end loop;

  -- Remove and restore, on the tables the app used to delete from
  foreach t in array array['work_records','project_documents','planner_assignments','rate_card_items','division_contacts','client_divisions','division_feedback']
  loop
    execute format('alter table public.%I add column if not exists deleted_at timestamptz, add column if not exists deleted_by uuid, add column if not exists deleted_by_name text', t);
    execute format('create index if not exists %I on public.%I (deleted_at) where deleted_at is not null', t || '_deleted_idx', t);
  end loop;

  -- Who changed it last, for the edit clash warning
  foreach t in array array['quotes','projects','crew','clients','rate_card_items','work_records','planner_assignments','material_requests','project_documents']
  loop
    execute format('alter table public.%I add column if not exists updated_at timestamptz not null default now(), add column if not exists updated_by uuid, add column if not exists updated_by_name text', t);
    execute format('create or replace trigger touch_row before update on public.%I for each row execute function public.touch_row()', t);
  end loop;
end $$;

-- Feedback had delete but no update; the author or an admin may now remove (and restore) their own
do $$ begin if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'division_feedback' and policyname = 'division_feedback_remove') then
  create policy division_feedback_remove on public.division_feedback for update
    using (author_id = auth.uid() or has_role('{admin}'::app_role[]))
    with check (author_id = auth.uid() or has_role('{admin}'::app_role[]));
end if; end $$;
grant update (deleted_at, deleted_by, deleted_by_name) on public.division_feedback to authenticated;
