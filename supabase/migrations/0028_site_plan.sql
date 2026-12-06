-- S16 Site plan with live tag pins. One plan image per project; each tag has a pin as fractions of
-- the plan's width and height (0 to 1), so pins stay put at any zoom or screen size.
alter table public.projects add column if not exists site_plan_path text;
alter table public.scaffold_tags add column if not exists pin_x numeric check (pin_x between 0 and 1);
alter table public.scaffold_tags add column if not exists pin_y numeric check (pin_y between 0 and 1);
