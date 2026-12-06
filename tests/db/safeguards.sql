-- EOS record safeguards: end to end check in the real database. Changes nothing.
-- Run in the Supabase SQL editor (project yegyodadhqkxvzfpxggb) after 0042. Everything happens inside one
-- transaction that is rolled back at the end, so the test rows, their history and any notices vanish.
-- Read the Messages / Notices panel: every line should start PASS and the last line is ALL PASSED.
-- If a check fails the script stops with FAIL and the reason.

begin;

-- Act as a signed-in office user (admin or management), the same way the app does
select set_config('request.jwt.claims', json_build_object('sub', (select id from public.profiles where role in ('management', 'admin') and removed_at is null order by role desc limit 1), 'role', 'authenticated')::text, true);
set local role authenticated;

do $$
declare
  me uuid := auth.uid(); pid uuid; wid uuid; n int; ok boolean; mg uuid; fid uuid;
begin
  if me is null then raise exception 'FAIL: no admin or management profile to test with'; end if;
  select id into pid from public.projects order by created_at limit 1;
  if pid is null then raise exception 'FAIL: no project to test with'; end if;

  -- 1. Add a record
  insert into public.work_records (project_id, kind, description, hours) values (pid, 'unsure', 'SAFEGUARD TEST, rolled back', 1) returning id into wid;
  raise notice 'PASS add a work record';

  -- 2. A signed-in user cannot delete it
  ok := false;
  begin
    delete from public.work_records where id = wid;
  exception when others then ok := sqlerrm like '%not deleted in EOS%';
  end;
  if not ok then raise exception 'FAIL: the app was able to delete a record'; end if;
  raise notice 'PASS delete is blocked for app users';

  -- 3. Remove marks it, and it drops out of the live list
  update public.work_records set deleted_at = now(), deleted_by = me, deleted_by_name = 'Safeguard test' where id = wid;
  get diagnostics n = row_count;
  if n <> 1 then raise exception 'FAIL: Remove changed % rows', n; end if;
  if exists (select 1 from public.work_records where id = wid and deleted_at is null) then raise exception 'FAIL: removed record still live'; end if;
  if not exists (select 1 from public.work_records where id = wid and deleted_at is not null) then raise exception 'FAIL: removed record not in the Removed list'; end if;
  raise notice 'PASS Remove';

  -- 4. Restore brings it back
  update public.work_records set deleted_at = null, deleted_by = null, deleted_by_name = null where id = wid;
  get diagnostics n = row_count;
  if n <> 1 or not exists (select 1 from public.work_records where id = wid and deleted_at is null) then raise exception 'FAIL: Restore'; end if;
  raise notice 'PASS Restore';

  -- 5. Who changed it last is stamped by the database
  if not exists (select 1 from public.work_records where id = wid and updated_by = me) then raise exception 'FAIL: updated_by not stamped'; end if;
  raise notice 'PASS last changed by is stamped';

  -- 6. History has the add, the remove and the restore, with the person
  select count(*) into n from public.audit_log where table_name = 'work_records' and row_id = wid::text and actor = me;
  if n < 3 then raise exception 'FAIL: history has % rows for the test record, expected 3', n; end if;
  if not exists (select 1 from public.audit_log where table_name = 'work_records' and row_id = wid::text and 'deleted_at' = any(changed)) then raise exception 'FAIL: the Remove is not in the history'; end if;
  raise notice 'PASS history records add, remove and restore';

  -- 7. Nobody can edit or wipe history
  ok := false;
  begin update public.audit_log set actor_name = 'x' where table_name = 'work_records' and row_id = wid::text; exception when others then ok := true; end;
  if not ok then
    select count(*) into n from public.audit_log where actor_name = 'x' and row_id = wid::text;
    if n > 0 then raise exception 'FAIL: history was edited'; end if;
  end if;
  ok := false;
  begin delete from public.audit_log where table_name = 'work_records' and row_id = wid::text; exception when others then ok := true; end;
  if not ok and not exists (select 1 from public.audit_log where row_id = wid::text) then raise exception 'FAIL: history was wiped'; end if;
  raise notice 'PASS history cannot be edited or wiped';

  -- 8. The new money tables are protected the same way
  insert into public.project_costs (project_id, category, description, amount) values (pid, 'other', 'SAFEGUARD TEST', 1) returning id into wid;
  ok := false;
  begin delete from public.project_costs where id = wid; exception when others then ok := sqlerrm like '%not deleted in EOS%'; end;
  if not ok then raise exception 'FAIL: a project cost could be deleted'; end if;
  insert into public.claims (claim_no, project_id, period_from, period_to) values ('SAFEGUARD-TEST', pid, current_date, current_date) returning id into wid;
  ok := false;
  begin delete from public.claims where id = wid; exception when others then ok := sqlerrm like '%not deleted in EOS%'; end;
  if not ok then raise exception 'FAIL: a claim could be deleted'; end if;
  raise notice 'PASS claims and project costs cannot be deleted';

  raise notice 'ALL PASSED';
end $$;

-- 9. Management (not admin) can restore someone else's division feedback (fixed in 0042)
reset role;
do $$
declare mg uuid; fid uuid; n int;
begin
  select id into mg from public.profiles where role = 'management' and removed_at is null limit 1;
  select id into fid from public.division_feedback where author_id is distinct from mg limit 1;
  if mg is null or fid is null then raise notice 'SKIP feedback restore: needs a management user and feedback by someone else'; return; end if;
  update public.division_feedback set deleted_at = now() where id = fid; -- as the database owner
  perform set_config('request.jwt.claims', json_build_object('sub', mg, 'role', 'authenticated')::text, true);
  set local role authenticated;
  update public.division_feedback set deleted_at = null, deleted_by = null, deleted_by_name = null where id = fid;
  get diagnostics n = row_count;
  reset role;
  if n <> 1 then raise exception 'FAIL: management could not restore division feedback'; end if;
  raise notice 'PASS management can restore division feedback';
end $$;

rollback;
