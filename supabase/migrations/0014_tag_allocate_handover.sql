-- Allocate tags from the project page, and record handover to the client (AV, 6 Dec 2026).
alter table public.scaffold_tags
  add column if not exists created_at timestamptz not null default now(),
  add column if not exists allocated_by_name text,
  add column if not exists engineered boolean not null default false,
  add column if not exists handed_over_on date,
  add column if not exists handed_over_by_name text,
  add column if not exists handed_over_to text;
