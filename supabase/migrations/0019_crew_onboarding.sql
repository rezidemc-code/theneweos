-- Crew can be imported from the ETA Onboarding app (AV, 6 Dec 2026). onboarding_id stops the same person being imported twice.
alter table public.crew add column if not exists email text;
alter table public.crew add column if not exists onboarding_id text unique;
alter table public.crew add column if not exists imported_at timestamptz;
