-- Current sell rates from the ETA estimating plugin rates.json (ea_2026_11 and eba_2026_11, effective 21 Nov 2026) (AV, 6 Dec 2026: use the plugin for current sell rates).
-- The standard card is Metro EA. A second card with agreement EBA (no client, no project) layers over it on EBA quotes.
-- Lines with a cost price from cost + 7% + profit; lines without a cost use this sell rate as is.
alter table public.rate_cards add column if not exists agreement text;
update public.rate_cards set agreement = 'EA', name = 'Standard rates, Metro EA' where is_standard and agreement is null;
insert into public.rate_cards (name, is_standard, agreement, notes)
select 'Standard rates, Metro EBA', false, 'EBA', 'Used for EBA quotes. Sell rates from the ETA estimating plugin, Nov 2026.'
where not exists (select 1 from public.rate_cards where agreement = 'EBA' and client_id is null and project_id is null);

-- EBA card starts as a copy of the EA card
insert into public.rate_card_items (card_id, category, code, description, unit, rate, cost, sort)
select (select id from public.rate_cards where agreement='EBA' and client_id is null and project_id is null), category, code, description, unit, rate, cost, sort
from public.rate_card_items
where card_id = (select id from public.rate_cards where is_standard and agreement='EA')
and not exists (select 1 from public.rate_card_items i join public.rate_cards c on c.id=i.card_id where c.agreement='EBA' and c.client_id is null and c.project_id is null);

create temp table _plugin_rates (agr text, code text, descr text, unit text, rate numeric, cost numeric, sort int, add_new boolean) on commit drop;
insert into _plugin_rates values
-- per job type, EA
('EA','labour:Independent/Facade','Labour, Independent/Facade','m2',38,null,100,true),
('EA','hire:Independent/Facade','Hire per week, Independent/Facade','m2 per week',1.8,null,101,true),
('EA','labour:Handrail 1m - bolted','Labour, Handrail 1m - bolted','lin m',40,null,102,true),
('EA','hire:Handrail 1m - bolted','Hire per week, Handrail 1m - bolted','lin m per week',1.55,null,103,true),
('EA','labour:Handrail 2m - bolted','Labour, Handrail 2m - bolted','lin m',42,null,104,true),
('EA','hire:Handrail 2m - bolted','Hire per week, Handrail 2m - bolted','lin m per week',2.1,null,105,true),
('EA','labour:Parapet Handrail','Labour, Parapet Handrail','lin m',36,null,106,true),
('EA','hire:Parapet Handrail','Hire per week, Parapet Handrail','lin m per week',3.5,null,107,true),
('EA','labour:Handrails (other)','Labour, Handrails (other)','lin m',34,null,108,true),
('EA','hire:Handrails (other)','Hire per week, Handrails (other)','lin m per week',1.55,null,109,true),
('EA','labour:Stretcher Stair Access','Labour, Stretcher Stair Access','m height',550,null,110,true),
('EA','hire:Stretcher Stair Access','Hire per week, Stretcher Stair Access','m height per week',55,null,111,true),
('EA','labour:Narrow Stair Access','Labour, Narrow Stair Access','m height',330,null,112,true),
('EA','hire:Narrow Stair Access','Hire per week, Narrow Stair Access','m height per week',33,null,113,true),
('EA','labour:Gantry','Labour, Gantry','lin m',212,null,114,true),
('EA','hire:Gantry','Hire per week, Gantry','lin m per week',12,null,115,true),
('EA','labour:Loading Bay','Labour, Loading Bay','lin m per level',40,null,116,true),
('EA','hire:Loading Bay','Hire per week, Loading Bay','lin m per level per week',2,null,117,true),
-- per job type, EBA
('EBA','labour:Independent/Facade','Labour, Independent/Facade','m2',44.63,null,100,true),
('EBA','hire:Independent/Facade','Hire per week, Independent/Facade','m2 per week',1.8,null,101,true),
('EBA','labour:Handrail 1m - bolted','Labour, Handrail 1m - bolted','lin m',48,null,102,true),
('EBA','hire:Handrail 1m - bolted','Hire per week, Handrail 1m - bolted','lin m per week',1.55,null,103,true),
('EBA','labour:Handrail 2m - bolted','Labour, Handrail 2m - bolted','lin m',49.33,null,104,true),
('EBA','hire:Handrail 2m - bolted','Hire per week, Handrail 2m - bolted','lin m per week',2.1,null,105,true),
('EBA','labour:Parapet Handrail','Labour, Parapet Handrail','lin m',42.28,null,106,true),
('EBA','hire:Parapet Handrail','Hire per week, Parapet Handrail','lin m per week',3.5,null,107,true),
('EBA','labour:Handrails (other)','Labour, Handrails (other)','lin m',39.94,null,108,true),
('EBA','hire:Handrails (other)','Hire per week, Handrails (other)','lin m per week',1.55,null,109,true),
('EBA','labour:Stretcher Stair Access','Labour, Stretcher Stair Access','m height',646.01,null,110,true),
('EBA','hire:Stretcher Stair Access','Hire per week, Stretcher Stair Access','m height per week',55,null,111,true),
('EBA','labour:Narrow Stair Access','Labour, Narrow Stair Access','m height',387.61,null,112,true),
('EBA','hire:Narrow Stair Access','Hire per week, Narrow Stair Access','m height per week',33,null,113,true),
('EBA','labour:Gantry','Labour, Gantry','lin m',249.01,null,114,true),
('EBA','hire:Gantry','Hire per week, Gantry','lin m per week',12,null,115,true),
('EBA','labour:Loading Bay','Labour, Loading Bay','lin m per level',46.98,null,116,true),
('EBA','hire:Loading Bay','Hire per week, Loading Bay','lin m per level per week',2,null,117,true),
-- existing lines, EA
('EA','crew:Advanced scaffolder',null,null,92.29,null,null,false),
('EA','crew:Basic scaffolder',null,null,80.21,null,null,false),
('EA','crew:Intermediate scaffolder',null,null,89.37,null,null,false),
('EA','crew:Scaffolder leading hand',null,null,102.32,null,null,false),
('EA','crew:Scaffold supervisor',null,null,125.78,null,null,false),
('EA','labour_hr',null,null,95.63,null,null,false),
('EA','hire_tonnewk',null,null,32,18,null,false),
('EA','hire_m2wk',null,null,1.8,null,null,false),
('EA','labour_m2:Independent/Facade',null,null,38,null,null,false),
('EA','labour_m2:Handrail',null,'lin m',40,null,null,false),
('EA','labour_m2:Stair Access',null,'m height',550,null,null,false),
('EA','labour_m2:Gantry',null,'lin m',212,null,null,false),
('EA','labour_m2:Loading Bay',null,'lin m per level',40,null,null,false),
('EA','truck_3t',null,'each way',400,null,null,false),
('EA','truck_10t',null,'each way',560,null,null,false),
('EA','ply_sheet',null,null,120,null,null,false),
('EA','cont:LytaMesh 2m',null,null,21.33,null,null,false),
('EA','cont:LytaMesh 1m',null,null,14,null,null,false),
('EA','cont:Shadecloth',null,null,2.2,null,null,false),
('EA','eng_cert',null,null,2000,null,null,false),
-- existing lines, EBA
('EBA','crew:Advanced scaffolder',null,null,128.94,null,null,false),
('EBA','crew:Basic scaffolder',null,null,124.59,null,null,false),
('EBA','crew:Intermediate scaffolder',null,null,126.76,null,null,false),
('EBA','crew:Scaffolder leading hand',null,null,133.15,null,null,false),
('EBA','crew:Scaffold supervisor',null,null,149.78,null,null,false),
('EBA','labour_hr',null,null,130.34,null,null,false),
('EBA','hire_tonnewk',null,null,32,18,null,false),
('EBA','hire_m2wk',null,null,1.8,null,null,false),
('EBA','labour_m2:Independent/Facade',null,null,44.63,null,null,false),
('EBA','labour_m2:Handrail',null,'lin m',48,null,null,false),
('EBA','labour_m2:Stair Access',null,'m height',646.01,null,null,false),
('EBA','labour_m2:Gantry',null,'lin m',249.01,null,null,false),
('EBA','labour_m2:Loading Bay',null,'lin m per level',46.98,null,null,false),
('EBA','truck_3t',null,'each way',400,null,null,false),
('EBA','truck_10t',null,'each way',560,null,null,false),
('EBA','ply_sheet',null,null,120,null,null,false),
('EBA','cont:LytaMesh 2m',null,null,21.33,null,null,false),
('EBA','cont:LytaMesh 1m',null,null,14,null,null,false),
('EBA','cont:Shadecloth',null,null,2.2,null,null,false),
('EBA','eng_cert',null,null,2000,null,null,false);

create temp table _cards on commit drop as
select 'EA'::text agr, (select id from public.rate_cards where is_standard and agreement='EA') id
union all select 'EBA', (select id from public.rate_cards where agreement='EBA' and client_id is null and project_id is null);

update public.rate_card_items i set rate = p.rate, unit = coalesce(p.unit, i.unit), cost = coalesce(p.cost, i.cost)
from _plugin_rates p join _cards c on c.agr = p.agr
where i.card_id = c.id and i.code = p.code;

insert into public.rate_card_items (card_id, category, code, description, unit, rate, cost, sort)
select c.id, 'Estimating', p.code, p.descr, p.unit, p.rate, null, p.sort
from _plugin_rates p join _cards c on c.agr = p.agr
where p.add_new and not exists (select 1 from public.rate_card_items i where i.card_id = c.id and i.code = p.code);

-- EBA crew costs from the agreement's labour costs
update public.rate_card_items i set cost = l.cost_hr from public.labour_costs l
where i.card_id = (select id from _cards where agr='EBA') and l.agreement='EBA'
and l.classification = case coalesce(i.code, i.description)
  when 'crew:Advanced scaffolder' then 'Advanced Scaffolder' when 'crew:Basic scaffolder' then 'Basic Scaffolder'
  when 'crew:Intermediate scaffolder' then 'Intermediate Scaffolder' when 'crew:Scaffolder leading hand' then 'Leading Hand'
  when 'crew:Scaffold supervisor' then 'Supervisor' when 'Leading hand' then 'Leading Hand' when 'Supervisor' then 'Supervisor' end;
