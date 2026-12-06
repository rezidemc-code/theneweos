-- AV, 6 Dec 2026: remove users. Removing blocks sign-in and clears the role; the person's name stays on records they signed.
alter table public.profiles add column if not exists removed_at timestamptz;
grant select (removed_at), update (removed_at) on public.profiles to authenticated;
grant select, update on public.profiles to service_role;
