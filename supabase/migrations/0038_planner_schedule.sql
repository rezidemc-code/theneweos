-- AV, 6 Dec 2026: planner to match HR-REG-0017 Scaffold Human Resources Schedule.
alter table public.planner_assignments add column if not exists hours numeric;
alter table public.planner_assignments add column if not exists kind text not null default 'job';
alter table public.planner_assignments add column if not exists leave_code text;
alter table public.planner_assignments add constraint planner_kind_check check (kind in ('job','yard','training','leave','mine'));
alter table public.planner_assignments add constraint planner_leave_code_check check (leave_code is null or leave_code in ('AL','S','NS','NW'));
