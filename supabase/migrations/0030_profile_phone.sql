-- Estimator phone for client documents (AV, 6 Dec 2026). People set their own phone only.
alter table public.profiles add column if not exists phone text;
create or replace function public.set_my_phone(p_phone text) returns void
language sql security definer set search_path = public as $$ update public.profiles set phone = nullif(trim(p_phone), '') where id = auth.uid() $$;
revoke all on function public.set_my_phone(text) from public, anon;
grant execute on function public.set_my_phone(text) to authenticated;
