-- AV, 6 Dec 2026: sign in with full name and PIN. The PIN is the account password (stored hashed by Supabase Auth).
-- Edge functions: pin-login (no JWT, does its own checks and lockout) and pin-admin (admin only).
alter table public.profiles add column if not exists pin_login boolean not null default false;
create unique index if not exists profiles_pin_name_unique on public.profiles (lower(btrim(full_name))) where pin_login;
create table if not exists public.pin_attempts (
  name_key text primary key,
  failures int not null default 0,
  locked_until timestamptz,
  last_at timestamptz not null default now()
);
alter table public.pin_attempts enable row level security;
revoke all on public.pin_attempts from anon, authenticated;
