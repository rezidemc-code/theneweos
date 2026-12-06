-- Material list on each tag (AV, 6 Dec 2026). The list gives the tag its weight.
create table if not exists public.tag_material_lines (
  id uuid primary key default gen_random_uuid(),
  tag_id uuid not null references public.scaffold_tags(id),
  item_code text not null references public.stock_items(code),
  qty int not null check (qty >= 0),
  note text,
  updated_by_name text,
  updated_at timestamptz not null default now(),
  unique (tag_id, item_code)
);
alter table public.tag_material_lines enable row level security;
create policy tag_material_read on public.tag_material_lines for select to authenticated using (public.is_staff());
create policy tag_material_write on public.tag_material_lines for all to authenticated
  using (public.has_role('{management,contract_admin,supervisor,yard}')) with check (public.has_role('{management,contract_admin,supervisor,yard}'));
grant select, insert, update on public.tag_material_lines to authenticated;
-- An order can be raised from a tag's list
alter table public.material_requests add column if not exists tag_id uuid references public.scaffold_tags(id);
