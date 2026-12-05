-- Quotes area: Quick Quote (supervisors), Rates Card, Estimate.

-- Rates cards: one standard card plus optional client cards
create table public.rate_cards (
  id uuid primary key default gen_random_uuid(),
  name text not null,
  client_id uuid references public.clients(id) on delete cascade,
  is_standard boolean not null default false,
  notes text,
  updated_at timestamptz not null default now()
);
create unique index rate_cards_one_standard on public.rate_cards (is_standard) where is_standard;

create table public.rate_card_items (
  id uuid primary key default gen_random_uuid(),
  card_id uuid not null references public.rate_cards(id) on delete cascade,
  category text not null check (category in ('Scaffold','Labour','Hire','Transport','Other')),
  description text not null,
  unit text not null,
  rate numeric(12,2),          -- null means not set yet
  sort int not null default 0
);

-- Quotes: kind, division, author, scope, internal costs
create sequence public.quote_no_seq start 2623;
alter table public.quotes
  alter column quote_no set default ('Q-' || nextval('public.quote_no_seq')),
  add column kind text not null default 'estimate' check (kind in ('quick','estimate')),
  add column client_division_id uuid references public.client_divisions(id) on delete set null,
  add column rate_card_id uuid references public.rate_cards(id) on delete set null,
  add column scope text,
  add column created_by uuid references public.profiles(id) default auth.uid(),
  add column created_by_name text,
  add column updated_at timestamptz not null default now();
alter table public.quote_items
  add column category text,
  add column rate_card_item_id uuid references public.rate_card_items(id) on delete set null,
  add column unit_cost numeric(12,2);   -- internal only, never shown on client output

-- Access
alter table public.rate_cards enable row level security;
alter table public.rate_card_items enable row level security;
create policy rate_cards_read on public.rate_cards for select to authenticated using (public.has_role('{management,contract_admin,supervisor}'));
create policy rate_card_items_read on public.rate_card_items for select to authenticated using (public.has_role('{management,contract_admin,supervisor}'));
create policy rate_cards_write on public.rate_cards for all to authenticated using (public.has_role('{management,contract_admin}')) with check (public.has_role('{management,contract_admin}'));
create policy rate_card_items_write on public.rate_card_items for all to authenticated using (public.has_role('{management,contract_admin}')) with check (public.has_role('{management,contract_admin}'));
grant select, insert, update, delete on public.rate_cards, public.rate_card_items to authenticated;
grant usage, select on sequence public.quote_no_seq to authenticated;

-- Supervisors: create and edit their own quick quotes while draft or submitted
create policy quotes_quick_supervisor on public.quotes for all to authenticated
  using (public.has_role('{supervisor}') and kind = 'quick' and created_by = auth.uid() and status in ('quoting','submitted'))
  with check (public.has_role('{supervisor}') and kind = 'quick' and created_by = auth.uid() and status in ('quoting','submitted'));
create policy quote_items_quick_supervisor on public.quote_items for all to authenticated
  using (public.has_role('{supervisor}') and exists (select 1 from public.quotes q where q.id = quote_id and q.kind = 'quick' and q.created_by = auth.uid() and q.status in ('quoting','submitted')))
  with check (public.has_role('{supervisor}') and exists (select 1 from public.quotes q where q.id = quote_id and q.kind = 'quick' and q.created_by = auth.uid() and q.status in ('quoting','submitted')));

-- Demo standard rates card. Figures are the demo figures already used in the seeded quotes; the rest are left unset.
with card as (
  insert into public.rate_cards (name, is_standard, notes) values ('Standard rates', true, 'Demo figures only. Set real rates before use.') returning id
)
insert into public.rate_card_items (card_id, category, description, unit, rate, sort)
select card.id, i.cat, i.descr, i.unit, i.rate, i.sort from card, (values
  ('Scaffold','Facade scaffold','m2',98::numeric,1),
  ('Scaffold','Facade scaffold','bay',1400,2),
  ('Scaffold','Stair tower','each',12400,3),
  ('Scaffold','Loading bay','each',12400,4),
  ('Hire','Hire after initial period','week',1985,5),
  ('Labour','Scaffolder','hour',null,6),
  ('Labour','Leading hand','hour',null,7),
  ('Labour','Supervisor','hour',null,8),
  ('Transport','Truck and driver','load',null,9)) i(cat,descr,unit,rate,sort);
