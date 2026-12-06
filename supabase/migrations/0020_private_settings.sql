-- Server-only settings for edge functions (service role only).
create schema if not exists eos_private;
revoke all on schema eos_private from public, anon, authenticated;
grant usage on schema eos_private to service_role;
create table if not exists eos_private.settings (key text primary key, value text not null, updated_at timestamptz not null default now());
grant select on eos_private.settings to service_role;
create or replace function public.private_setting(p_key text) returns text
language sql stable security definer set search_path = eos_private as $$ select value from eos_private.settings where key = p_key $$;
revoke all on function public.private_setting(text) from public, anon, authenticated;
grant execute on function public.private_setting(text) to service_role;
