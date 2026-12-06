-- The PIN edge functions use the service role, which had no read or write grant on these tables.
grant select, insert, update on public.profiles to service_role;
grant select, insert, update, delete on public.pin_attempts to service_role;
