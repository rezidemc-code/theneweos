-- S10 Scan to report a concern. Anyone who scans a tag can send a photo and a sentence, no login.
-- It lands as a hazard on the project and a notice to supervisors. The tag shows "Concern reported"
-- until a supervisor checks it. The tag's status never changes from a public report.
-- No captcha provider is set up yet: a hidden field traps bots and reports are rate limited.

alter table public.scaffold_tags add column if not exists concern_at timestamptz;
alter table public.scaffold_tags add column if not exists concern_note text;

create or replace function public.report_concern(p_tag_no text, p_text text, p_name text, p_phone text, p_photo text, p_trap text)
returns text language plpgsql security definer set search_path = public as $$
declare t record; ref text;
begin
  if coalesce(p_trap, '') <> '' then return 'ok'; end if;
  if length(trim(coalesce(p_text, ''))) < 5 then raise exception 'Say what the problem is'; end if;
  select id, tag_no, project_id, location into t from public.scaffold_tags where tag_no = p_tag_no;
  if t.id is null then raise exception 'Tag not found'; end if;
  if (select count(*) from public.safety_items where data->>'source' = 'public' and data->>'tag_no' = t.tag_no and raised_at > now() - interval '10 minutes') >= 3
     or (select count(*) from public.safety_items where data->>'source' = 'public' and raised_at > now() - interval '1 hour') >= 30 then
    raise exception 'A lot of reports have come in just now. If someone is in danger, stop work and call the site emergency number.';
  end if;
  insert into public.safety_items (kind, project_id, title, detail, status, raised_by_name, site, occurred_at, data)
  values ('hazard', t.project_id, 'Public concern: scaffold ' || t.tag_no, left(trim(p_text), 1000), 'new',
          coalesce(nullif(left(trim(coalesce(p_name, '')), 120), ''), 'Someone on site (scanned the tag)'), t.location, now(),
          jsonb_build_object('source', 'public', 'tag_no', t.tag_no, 'phone', left(trim(coalesce(p_phone, '')), 40),
            'photos', case when coalesce(p_photo, '') like 'public-reports/%' then jsonb_build_array(p_photo) else '[]'::jsonb end))
  returning safety_items.ref into ref;
  update public.scaffold_tags set concern_at = now(), concern_note = left(trim(p_text), 300) where id = t.id;
  perform eos_private.notify_staff('public_concern', 'warn', 'Concern reported on tag ' || t.tag_no,
    left(trim(p_text), 200), 'tag/' || t.tag_no, t.project_id, t.id);
  insert into public.events (project_id, kind, tone, title, detail) values (t.project_id, 'safety', 'warn', 'Concern reported on tag ' || t.tag_no, left(trim(p_text), 120));
  return coalesce(ref, 'ok');
end $$;
grant execute on function public.report_concern(text, text, text, text, text, text) to anon, authenticated;

-- Public status now also says when a concern is waiting
create or replace function public.public_tag_view(p_tag_no text)
returns table(tag_no text, location text, duty text, status tag_status, status_note text, last_inspected timestamptz, next_inspection_due date, concern_at timestamptz)
language sql stable security definer set search_path = public as $$
  select t.tag_no, t.location, t.duty, t.status, t.status_note,
         (select max(i.inspected_at) from public.inspections i where i.tag_id = t.id), t.next_inspection_due, t.concern_at
  from public.scaffold_tags t where t.tag_no = p_tag_no
$$;
grant execute on function public.public_tag_view(text) to anon, authenticated;

-- Photos from the public page go to a quarantined folder, images only
create policy project_files_public_reports on storage.objects for insert to anon, authenticated
  with check (bucket_id = 'project-files' and (storage.foldername(name))[1] = 'public-reports'
              and lower(storage.extension(name)) in ('jpg', 'jpeg', 'png', 'webp'));
