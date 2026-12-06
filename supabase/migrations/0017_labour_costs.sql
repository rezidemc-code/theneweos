-- Labour cost per hour by agreement and classification (AV, 6 Dec 2026), from Scaffolder_Rates_Sheet_All_Sites.xlsx.
-- cost_hr is the workbook's permanent roster-blended cost per hour (Total cost / hr on Snowy, Perdaman and Alkimos).
create table if not exists public.labour_costs (
  id uuid primary key default gen_random_uuid(),
  agreement text not null, agreement_name text not null, classification text not null,
  cost_hr numeric(10,2) not null, cost_ordinary numeric(10,2), casual_cost_hr numeric(10,2),
  period text, flag text, source_sheet text, source_file text default 'Scaffolder_Rates_Sheet_All_Sites.xlsx',
  imported_at timestamptz not null default now(), unique (agreement, classification)
);
alter table public.labour_costs enable row level security;
create policy labour_costs_read on public.labour_costs for select to authenticated using (public.has_role('{management,contract_admin}'));
grant select on public.labour_costs to authenticated;
insert into public.labour_costs (agreement, agreement_name, classification, cost_hr, cost_ordinary, casual_cost_hr, period, flag, source_sheet) values
('EA','Metro EA 2026','Basic Scaffolder',58.3,54.79,62.94,'Rates from 1 Jan 2026 (single schedule, cl 9.2.1)',null,'EA - Cost & Chargeout'),
('EA','Metro EA 2026','Intermediate Scaffolder',65.01,60.9,70.22,'Rates from 1 Jan 2026 (single schedule, cl 9.2.1)',null,'EA - Cost & Chargeout'),
('EA','Metro EA 2026','Advanced Scaffolder',71.73,67.01,77.51,'Rates from 1 Jan 2026 (single schedule, cl 9.2.1)',null,'EA - Cost & Chargeout'),
('EA','Metro EA 2026','Leading Hand',82.8,78.54,88.59,'Rates from 1 Jan 2026 (single schedule, cl 9.2.1)',null,'EA - Cost & Chargeout'),
('EA','Metro EA 2026','Supervisor',110.61,104.41,118.4,'Rates from 1 Jan 2026 (single schedule, cl 9.2.1)',null,'EA - Cost & Chargeout'),
('EBA','Commercial EBA 2024-2027','Basic Scaffolder',97.77,87.37,99.12,'From 31 Dec 2026','Saved period is not the one in force on 6 Dec 2026 (31 Dec 2025 - 30 Dec 2026). Re-save the workbook on the period in force before quoting.','Cost & Chargeout'),
('EBA','Commercial EBA 2024-2027','Intermediate Scaffolder',99.47,88.93,100.88,'From 31 Dec 2026','Saved period is not the one in force on 6 Dec 2026 (31 Dec 2025 - 30 Dec 2026). Re-save the workbook on the period in force before quoting.','Cost & Chargeout'),
('EBA','Commercial EBA 2024-2027','Advanced Scaffolder',101.17,90.5,102.63,'From 31 Dec 2026','Saved period is not the one in force on 6 Dec 2026 (31 Dec 2025 - 30 Dec 2026). Re-save the workbook on the period in force before quoting.','Cost & Chargeout'),
('EBA','Commercial EBA 2024-2027','Leading Hand',104.46,93.54,106.04,'From 31 Dec 2026','Saved period is not the one in force on 6 Dec 2026 (31 Dec 2025 - 30 Dec 2026). Re-save the workbook on the period in force before quoting.','Cost & Chargeout'),
('EBA','Commercial EBA 2024-2027','Supervisor',117.62,106.95,119.99,'From 31 Dec 2026','Saved period is not the one in force on 6 Dec 2026 (31 Dec 2025 - 30 Dec 2026). Re-save the workbook on the period in force before quoting.','Cost & Chargeout'),
('Civmec','Civmec BHP Port Program 2025','Basic Scaffolder',115.18,88.07,124.99,'1 Jul 2026 - 30 Jun 2027',null,'Civmec - Cost & Chargeout'),
('Civmec','Civmec BHP Port Program 2025','Intermediate Scaffolder',118.73,90.69,128.87,'1 Jul 2026 - 30 Jun 2027',null,'Civmec - Cost & Chargeout'),
('Civmec','Civmec BHP Port Program 2025','Advanced Scaffolder',124.41,94.9,135.09,'1 Jul 2026 - 30 Jun 2027',null,'Civmec - Cost & Chargeout'),
('Civmec','Civmec BHP Port Program 2025','Leading Hand',127.56,97.22,138.54,'1 Jul 2026 - 30 Jun 2027',null,'Civmec - Cost & Chargeout'),
('MOAG','MOAG Enterprise Agreement 2022','Basic Scaffolder',63.34,63.34,63.94,'From 1 Jul 2025',null,'MOAG - Cost & Chargeout'),
('MOAG','MOAG Enterprise Agreement 2022','Intermediate Scaffolder',66.14,66.14,66.89,'From 1 Jul 2025',null,'MOAG - Cost & Chargeout'),
('MOAG','MOAG Enterprise Agreement 2022','Advanced Scaffolder',69.57,69.57,70.5,'From 1 Jul 2025',null,'MOAG - Cost & Chargeout'),
('MOAG','MOAG Enterprise Agreement 2022','Leading Hand',72.77,72.77,73.19,'From 1 Jul 2025',null,'MOAG - Cost & Chargeout'),
('Snowy','Snowy 2.0 Underground Works Project Agreement 2026-2029','Basic Scaffolder',107.99,null,null,'Operates 8 Oct 2026, nominal expiry 1 May 2029. Selected: 1 Jul 2026 - 31 Dec 2026',null,'Snowy - Cost & Chargeout'),
('Snowy','Snowy 2.0 Underground Works Project Agreement 2026-2029','Intermediate Scaffolder',112.96,null,null,'Operates 8 Oct 2026, nominal expiry 1 May 2029. Selected: 1 Jul 2026 - 31 Dec 2026',null,'Snowy - Cost & Chargeout'),
('Snowy','Snowy 2.0 Underground Works Project Agreement 2026-2029','Advanced Scaffolder',120.27,null,null,'Operates 8 Oct 2026, nominal expiry 1 May 2029. Selected: 1 Jul 2026 - 31 Dec 2026',null,'Snowy - Cost & Chargeout'),
('Snowy','Snowy 2.0 Underground Works Project Agreement 2026-2029','Leading Hand',121.71,null,null,'Operates 8 Oct 2026, nominal expiry 1 May 2029. Selected: 1 Jul 2026 - 31 Dec 2026',null,'Snowy - Cost & Chargeout'),
('Perdaman','Perdaman Ceres Project Greenfields Agreement 2024','Basic Scaffolder',99.49,null,null,'Operates 6 Feb 2025, nominal expiry 9 May 2028. Selected: From 1 Dec 2026',null,'Perdaman - Cost & Chargeout'),
('Perdaman','Perdaman Ceres Project Greenfields Agreement 2024','Intermediate Scaffolder',99.49,null,null,'Operates 6 Feb 2025, nominal expiry 9 May 2028. Selected: From 1 Dec 2026',null,'Perdaman - Cost & Chargeout'),
('Perdaman','Perdaman Ceres Project Greenfields Agreement 2024','Advanced Scaffolder',104.79,null,null,'Operates 6 Feb 2025, nominal expiry 9 May 2028. Selected: From 1 Dec 2026',null,'Perdaman - Cost & Chargeout'),
('Perdaman','Perdaman Ceres Project Greenfields Agreement 2024','Leading Hand',106.68,null,null,'Operates 6 Feb 2025, nominal expiry 9 May 2028. Selected: From 1 Dec 2026',null,'Perdaman - Cost & Chargeout'),
('Alkimos','Alkimos Sea-Water Alliance Onshore Union Greenfields Agreement 2025','Basic Scaffolder',85.03,null,null,'Wages are PLACEHOLDERS (Commercial EBA). Selected: To 30 Dec 2026','Wages are placeholders (Commercial EBA) until the full agreement arrives.','Alkimos - Cost & Chargeout'),
('Alkimos','Alkimos Sea-Water Alliance Onshore Union Greenfields Agreement 2025','Intermediate Scaffolder',86.64,null,null,'Wages are PLACEHOLDERS (Commercial EBA). Selected: To 30 Dec 2026','Wages are placeholders (Commercial EBA) until the full agreement arrives.','Alkimos - Cost & Chargeout'),
('Alkimos','Alkimos Sea-Water Alliance Onshore Union Greenfields Agreement 2025','Advanced Scaffolder',88.26,null,null,'Wages are PLACEHOLDERS (Commercial EBA). Selected: To 30 Dec 2026','Wages are placeholders (Commercial EBA) until the full agreement arrives.','Alkimos - Cost & Chargeout'),
('Alkimos','Alkimos Sea-Water Alliance Onshore Union Greenfields Agreement 2025','Leading Hand',91.48,null,null,'Wages are PLACEHOLDERS (Commercial EBA). Selected: To 30 Dec 2026','Wages are placeholders (Commercial EBA) until the full agreement arrives.','Alkimos - Cost & Chargeout')
on conflict (agreement, classification) do nothing;
