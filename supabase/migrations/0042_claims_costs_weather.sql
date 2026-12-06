-- AV's picks, 6 Dec 2026: hire claims and invoices per tag, actual cost against the quote,
-- the weather feed swap, push keys served from the database, and a fix found while testing Remove and Restore.
-- Adds tables and columns only. The one data change is filling dismantled_on on tags already dismantled.

-- 1. Claims (progress claims, then the invoice raised from them) -------------------------------
-- Lines live in the claim as JSON, like a quote's doc, so a draft can be edited without deleting rows.
create table if not exists public.claims (
  id uuid primary key default gen_random_uuid(),
  claim_no text not null unique,
  project_id uuid not null references public.projects(id),
  client_id uuid references public.clients(id),
  period_from date not null,
  period_to date not null,
  status text not null default 'draft' check (status in ('draft', 'sent', 'approved', 'invoiced', 'paid', 'void')),
  lines jsonb not null default '[]'::jsonb,
  amount numeric(12,2) not null default 0,          -- ex GST, the sum of the lines
  approved_amount numeric(12,2),                    -- what the client approved, if different
  client_ref text,                                  -- client's PO or claim reference
  sent_on date,
  invoice_no text,                                  -- from the accounts system, typed in
  invoice_date date,
  due_date date,
  paid_on date,
  paid_amount numeric(12,2),
  notes text,
  void_reason text,
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  created_by_name text,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  updated_by_name text,
  deleted_at timestamptz,
  deleted_by uuid,
  deleted_by_name text,
  check (period_to >= period_from)
);
create index if not exists claims_project_idx on public.claims (project_id, period_to);
alter table public.claims enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'claims' and policyname = 'claims_office') then
    create policy claims_office on public.claims for all to authenticated
      using (public.has_role('{management,contract_admin}')) with check (public.has_role('{management,contract_admin}'));
  end if;
end $$;
grant select, insert, update on public.claims to authenticated;

-- 2. Project costs not tracked anywhere else (design, hire-in, subcontract, materials, other) ---
create table if not exists public.project_costs (
  id uuid primary key default gen_random_uuid(),
  project_id uuid not null references public.projects(id),
  spent_on date not null default current_date,
  category text not null check (category in ('design', 'hire_in', 'subcontract', 'materials', 'transport', 'labour', 'other')),
  supplier text,
  ref text,
  description text not null,
  amount numeric(12,2) not null check (amount >= 0),  -- ex GST
  created_at timestamptz not null default now(),
  created_by uuid default auth.uid(),
  created_by_name text,
  updated_at timestamptz not null default now(),
  updated_by uuid,
  updated_by_name text,
  deleted_at timestamptz,
  deleted_by uuid,
  deleted_by_name text
);
create index if not exists project_costs_project_idx on public.project_costs (project_id, spent_on);
alter table public.project_costs enable row level security;
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'project_costs' and policyname = 'project_costs_office') then
    create policy project_costs_office on public.project_costs for all to authenticated
      using (public.has_role('{management,contract_admin}')) with check (public.has_role('{management,contract_admin}'));
  end if;
end $$;
grant select, insert, update on public.project_costs to authenticated;

-- Same safeguards as every other EOS table: history, no app deletes, who changed it last
do $$
declare t text;
begin
  foreach t in array array['claims', 'project_costs'] loop
    execute format('create or replace trigger zz_audit after insert or update or delete on public.%I for each row execute function public.audit_row()', t);
    execute format('create or replace trigger block_app_delete before delete on public.%I for each row execute function public.block_app_delete()', t);
    execute format('create or replace trigger touch_row before update on public.%I for each row execute function public.touch_row()', t);
  end loop;
end $$;

-- 3. Hire dates on tags ---------------------------------------------------------------------
-- Hire runs from handover (or erected date) to the cleared dismantle. hire_rate_wk overrides the
-- weekly hire worked out from the tag's material list (tonnes x the rates card hire per tonne week).
alter table public.scaffold_tags
  add column if not exists dismantled_on date,
  add column if not exists hire_rate_wk numeric(12,2);

update public.scaffold_tags t
   set dismantled_on = (select (max(c.created_at) at time zone 'Australia/Perth')::date
                          from public.tag_checklists c
                         where c.tag_id = t.id and c.kind = 'dismantle' and c.outcome = 'cleared')
 where t.status = 'dismantled' and t.dismantled_on is null;

-- 4. Remove and Restore fix ----------------------------------------------------------------
-- Found while testing: management could open Removed, press Restore on division feedback,
-- and nothing changed (the update policy only let the author or an admin through).
do $$ begin
  if not exists (select 1 from pg_policies where schemaname = 'public' and tablename = 'division_feedback' and policyname = 'division_feedback_restore') then
    create policy division_feedback_restore on public.division_feedback for update to authenticated
      using (public.has_role('{management}')) with check (public.has_role('{management}'));
  end if;
end $$;

-- 5. Weather feed (Open-Meteo's free API is non-commercial only) ------------------------------
-- The key for a paid feed is kept server side. The weather edge function reads it.
-- Management or admin pastes it in from Settings. Nobody can read it back from the app.
create or replace function public.set_weather_key(p_key text) returns void
language plpgsql security definer set search_path = public, eos_private as $$
begin
  if not public.has_role('{management}') then raise exception 'Only management can set the weather key.'; end if;
  if coalesce(trim(p_key), '') = '' then
    delete from eos_private.settings where key = 'weather_api_key';
  else
    insert into eos_private.settings (key, value) values ('weather_api_key', trim(p_key))
    on conflict (key) do update set value = excluded.value, updated_at = now();
  end if;
end $$;
revoke all on function public.set_weather_key(text) from public, anon;
grant execute on function public.set_weather_key(text) to authenticated;

create or replace function public.weather_ready() returns boolean
language sql stable security definer set search_path = eos_private as $$
  select exists (select 1 from eos_private.settings where key = 'weather_api_key')
$$;
revoke all on function public.weather_ready() from public, anon;
grant execute on function public.weather_ready() to authenticated;

-- 6. Push: the app reads the public key from here, so new keys never need an app rebuild --------
create or replace function public.push_public_key() returns text
language sql stable security definer set search_path = eos_private as $$
  select value from eos_private.settings where key = 'vapid_public'
$$;
revoke all on function public.push_public_key() from public, anon;
grant execute on function public.push_public_key() to authenticated;

-- Keys are made once by the push-send function ({ mode: 'setup' }) and stored here. Never overwritten.
create or replace function public.init_push_keys(p_pub text, p_priv text) returns boolean
language plpgsql security definer set search_path = eos_private as $$
begin
  if exists (select 1 from eos_private.settings where key = 'vapid_private') then return false; end if;
  insert into eos_private.settings (key, value) values ('vapid_public', p_pub), ('vapid_private', p_priv)
  on conflict (key) do update set value = excluded.value, updated_at = now();
  return true;
end $$;
revoke all on function public.init_push_keys(text, text) from public, anon, authenticated;
grant execute on function public.init_push_keys(text, text) to service_role;
