-- Quote builder copied from the current EOS layout: the whole quote document is kept as JSON,
-- plus estimating rates (with internal cost) on the rates card.
alter table public.quotes
  add column doc jsonb not null default '{}'::jsonb,
  add column revision text not null default '0',
  add column discipline text not null default 'Scaffolding' check (discipline in ('Scaffolding','Ropes')),
  add column rate_profile text not null default 'Metro' check (rate_profile in ('Metro','Regional')),
  add column valid_days int not null default 30;

alter table public.rate_card_items
  add column code text,
  add column cost numeric(12,2);   -- internal cost, never on client output

alter table public.rate_card_items drop constraint rate_card_items_category_check;
alter table public.rate_card_items add constraint rate_card_items_category_check
  check (category in ('Scaffold','Labour','Hire','Transport','Other','Crew','Estimating'));

-- Estimating rates on the standard card. Rates left unset on purpose: management fills them in.
insert into public.rate_card_items (card_id, category, code, description, unit, rate, sort)
select c.id, i.cat, i.code, i.descr, i.unit, null, i.sort
from public.rate_cards c, (values
  ('Crew','crew:Advanced scaffolder','Advanced scaffolder','hour',20),
  ('Crew','crew:Basic scaffolder','Basic scaffolder','hour',21),
  ('Crew','crew:Intermediate scaffolder','Intermediate scaffolder','hour',22),
  ('Crew','crew:Scaffolder leading hand','Scaffolder leading hand','hour',23),
  ('Crew','crew:Scaffold supervisor','Scaffold supervisor','hour',24),
  ('Estimating','labour_hr','Labour, man-hour rate','hour',30),
  ('Estimating','labour_m2:Independent/Facade','Labour, Independent/Facade','m2',31),
  ('Estimating','labour_m2:Handrail','Labour, handrails','lin m',32),
  ('Estimating','labour_m2:Stair Access','Labour, stair access','m2',33),
  ('Estimating','labour_m2:Gantry','Labour, gantry','m2',34),
  ('Estimating','labour_m2:Loading Bay','Labour, loading bay','m2',35),
  ('Estimating','hire_m2wk','Hire by area','m2 per week',40),
  ('Estimating','hire_tonnewk','Hire by tonnage','tonne per week',41),
  ('Estimating','truck_3t','3t truck','trip',50),
  ('Estimating','truck_10t','10t truck','trip',51),
  ('Estimating','ply_sheet','Ply','sheet',52),
  ('Estimating','cont:LytaMesh 2m','Containment, LytaMesh 2m','m2',53),
  ('Estimating','cont:LytaMesh 1m','Containment, LytaMesh 1m','m2',54),
  ('Estimating','cont:Shadecloth','Containment, shadecloth','m2',55),
  ('Estimating','design','Scaffold design, default per item','each',56),
  ('Estimating','eng_cert','Engineering certificate, default per item','each',57)
) i(cat,code,descr,unit,sort)
where c.is_standard;

-- Team defaults for quote wording (inclusions, exclusions, clarifications per rate profile)
create table public.quote_defaults (
  key text primary key,
  value jsonb not null,
  updated_at timestamptz not null default now()
);
alter table public.quote_defaults enable row level security;
create policy quote_defaults_read on public.quote_defaults for select to authenticated using (public.has_role('{management,contract_admin,supervisor}'));
create policy quote_defaults_write on public.quote_defaults for all to authenticated using (public.has_role('{management,contract_admin}')) with check (public.has_role('{management,contract_admin}'));
grant select, insert, update, delete on public.quote_defaults to authenticated;

-- A quote needs a project. Supervisors may create a project as a lead when they start a quick quote.
create policy projects_supervisor_create_lead on public.projects for insert to authenticated
  with check (public.has_role('{supervisor}') and status = 'lead');
