-- S12 Search everything. One view over the things people look up by number or name.
-- security_invoker, so each person only finds what their role can already read.
create or replace view public.search_index with (security_invoker = on) as
  select 'Tag' as kind, t.tag_no as key, t.location as label, coalesce(p.job_no || ' ' || p.name, '') as sub, 'tag/' || t.tag_no as href
    from public.scaffold_tags t left join public.projects p on p.id = t.project_id
  union all
  select 'Project', p.job_no, p.name, coalesce(s.name || ', ' || s.town, ''), 'project/' || p.job_no
    from public.projects p left join public.sites s on s.id = p.site_id
  union all
  select 'Client', c.name, c.name, '', 'client/' || c.id from public.clients c
  union all
  select 'Quote', q.quote_no, coalesce(q.title, ''), coalesce(q.status::text, ''), 'quotes/' || q.kind || '/' || q.quote_no
    from public.quotes q
  union all
  select 'Material', r.ref, initcap(r.kind) || coalesce(' · ' || r.site, ''), r.status::text, 'yard/req/' || r.ref
    from public.material_requests r
  union all
  select 'Load', r.ref || ' load ' || l.load_no, coalesce(l.truck, ''), coalesce(l.driver_name, ''), 'yard/docket/' || r.ref
    from public.dispatch_loads l left join public.material_requests r on r.id = l.request_id
  union all
  select 'HSE', s.ref, s.title, s.kind::text, 'hse/item/' || s.ref from public.safety_items s;
grant select on public.search_index to authenticated;
