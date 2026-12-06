-- Hours worked per month for TRIFR and LTIFR (AV, 6 Dec 2026: "heaps of graphs, TRIFR for different periods").
-- EOS has no timesheets, so management enters each month's hours from payroll. Never estimated by the system.
create table if not exists public.hse_hours (
  month date primary key check (extract(day from month) = 1),
  hours numeric not null check (hours >= 0),
  source text,
  entered_by uuid default auth.uid(),
  entered_by_name text,
  updated_at timestamptz not null default now()
);
alter table public.hse_hours enable row level security;
grant select, insert, update on public.hse_hours to authenticated;
create policy hse_hours_read on public.hse_hours for select using (public.is_staff());
create policy hse_hours_write on public.hse_hours for insert with check (public.has_role('{management}'::app_role[]));
create policy hse_hours_update on public.hse_hours for update using (public.has_role('{management}'::app_role[])) with check (public.has_role('{management}'::app_role[]));
create or replace trigger zz_audit after insert or update or delete on public.hse_hours for each row execute function public.audit_row();
create or replace trigger block_app_delete before delete on public.hse_hours for each row execute function public.block_app_delete();
