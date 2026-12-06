-- S14 Client portal. Free view-only logins for client contacts.
-- A client login reads nothing directly: is_staff() now excludes the client role, so every staff
-- policy shuts it out. The portal reads through two functions that return only client-safe fields:
-- projects, the live tag register, inspections, handover certificates, quotes to accept (sell price
-- as sent), and material on site. Never cost, margin, rates or labour.

alter type public.app_role add value if not exists 'client';
alter table public.profiles add column if not exists client_id uuid references public.clients(id) on delete set null;

create or replace function public.is_staff() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.profiles where id = auth.uid() and role is not null and role::text <> 'client')
$$;

create or replace function public.my_client() returns uuid
language sql stable security definer set search_path = public as $$
  select client_id from public.profiles where id = auth.uid() and role::text = 'client'
$$;

create or replace function public.client_portal() returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c uuid := public.my_client(); out jsonb;
begin
  if c is null then raise exception 'Not a client login'; end if;
  select jsonb_build_object(
    'client', (select jsonb_build_object('id', id, 'name', name) from public.clients where id = c),
    'projects', coalesce((select jsonb_agg(jsonb_build_object('id', p.id, 'job_no', p.job_no, 'name', p.name, 'status', p.status, 'site', s.name, 'town', s.town, 'built_pct', p.built_pct, 'handover_due', p.handover_due) order by p.job_no)
                 from public.projects p left join public.sites s on s.id = p.site_id where p.client_id = c), '[]'),
    'tags', coalesce((select jsonb_agg(jsonb_build_object('tag_no', t.tag_no, 'project_id', t.project_id, 'location', t.location, 'scaffold_type', t.scaffold_type, 'duty', t.duty,
                   'status', t.status, 'status_note', t.status_note, 'erected_on', t.erected_on, 'next_inspection_due', t.next_inspection_due, 'handed_over_on', t.handed_over_on,
                   'last_inspected', (select max(i.inspected_at) from public.inspections i where i.tag_id = t.id),
                   'inspections', coalesce((select jsonb_agg(jsonb_build_object('at', i.inspected_at, 'type', i.inspection_type, 'result', i.result, 'by', i.inspector_name) order by i.inspected_at desc)
                                   from public.inspections i where i.tag_id = t.id), '[]')) order by t.tag_no)
             from public.scaffold_tags t join public.projects p on p.id = t.project_id where p.client_id = c), '[]'),
    'quotes', coalesce((select jsonb_agg(jsonb_build_object('quote_no', l.quote_no, 'title', l.title, 'total', l.total, 'status', l.status, 'valid_until', l.valid_until, 'token', l.token, 'sent_at', l.created_at) order by l.created_at desc)
               from public.quote_links l join public.quotes q on q.id = l.quote_id where q.client_id = c and l.status <> 'superseded'), '[]'),
    'material', coalesce((select jsonb_agg(m) from (
        select x.project_id, x.item_code as code, si.description, sum(x.n) as qty, round(sum(x.n) * coalesce(si.unit_mass_kg, 0)) as kg
        from (
          select r.project_id, l.item_code, case r.kind when 'order' then coalesce(l.qty_picked, l.qty_requested) when 'return' then -coalesce(l.qty_returned, l.qty_picked, l.qty_requested) else -coalesce(l.qty_picked, l.qty_requested) end n, coalesce(r.client_id, p.client_id) cl
            from public.material_requests r join public.material_request_lines l on l.request_id = r.id join public.projects p on p.id = r.project_id where r.status = 'delivered'
          union all
          select r.to_project_id, l.item_code, coalesce(l.qty_picked, l.qty_requested), coalesce(r.client_id, p.client_id)
            from public.material_requests r join public.material_request_lines l on l.request_id = r.id join public.projects p on p.id = r.to_project_id where r.status = 'delivered' and r.kind = 'transfer'
        ) x left join public.stock_items si on si.code = x.item_code
        join public.projects pp on pp.id = x.project_id and pp.client_id = c
        where x.cl = c group by x.project_id, x.item_code, si.description, si.unit_mass_kg having sum(x.n) <> 0 order by x.item_code) m), '[]')
  ) into out;
  return out;
end $$;
grant execute on function public.client_portal() to authenticated;

-- One handover certificate, shaped like the staff certificate, for the client's own tags only
create or replace function public.client_certificate(p_tag_no text) returns jsonb
language plpgsql stable security definer set search_path = public as $$
declare c uuid := public.my_client(); t record; out jsonb;
begin
  if c is null then raise exception 'Not a client login'; end if;
  select st.* into t from public.scaffold_tags st join public.projects p on p.id = st.project_id where st.tag_no = p_tag_no and p.client_id = c;
  if t.id is null then raise exception 'Tag not found'; end if;
  select jsonb_build_object(
    'pr', (select jsonb_build_object('id', p.id, 'client_id', p.client_id, 'job_no', p.job_no, 'name', p.name, 'handover_due', p.handover_due, 'clients', jsonb_build_object('name', cl.name), 'sites', case when s.id is null then null else jsonb_build_object('name', s.name, 'town', s.town) end)
           from public.projects p left join public.clients cl on cl.id = p.client_id left join public.sites s on s.id = p.site_id where p.id = t.project_id),
    't', to_jsonb(t) - 'concern_note' - 'concern_at' - 'pin_x' - 'pin_y',
    'insps', coalesce((select jsonb_agg(jsonb_build_object('id', i.id, 'tag_id', i.tag_id, 'inspection_type', i.inspection_type, 'result', i.result, 'notes', i.notes, 'inspector_name', i.inspector_name, 'inspected_at', i.inspected_at,
                 'answers', jsonb_build_object('zones', i.answers->'zones', 'placeholder_checklist', i.answers->'placeholder_checklist')))
              from public.inspections i where i.tag_id = t.id), '[]')
  ) into out;
  return out;
end $$;
grant execute on function public.client_certificate(text) to authenticated;
