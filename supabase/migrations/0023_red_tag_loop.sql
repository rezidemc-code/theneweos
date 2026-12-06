-- S08 Close the loop on a red tag.
-- When a tag goes on hold EOS itself notifies supervisors and management (in the app, push later),
-- opens a rectification task for the crew, and drafts the client notice for a person to send.
-- When the tag is back in service the task closes and a back-in-service client notice is drafted.
-- Every notice is logged with who, when and to whom. The system never signs or sends to the client
-- on its own: a named person presses Send (client wording to be approved by Alex).

create table if not exists public.notifications (
  id uuid primary key default gen_random_uuid(),
  created_at timestamptz not null default now(),
  kind text not null,                         -- tag_hold, tag_back_in_service, inspection_overdue, quote_accepted, load_dispatched, public_concern, crew_import
  tone text not null default 'info',          -- info, ok, warn, bad
  title text not null,
  body text,
  href text,                                  -- app route to open, e.g. tag/ETA-104-003
  project_id uuid references public.projects(id) on delete cascade,
  tag_id uuid references public.scaffold_tags(id) on delete cascade,
  audience text not null default 'staff',     -- staff (one user) or client (a notice a person sends to the client)
  recipient_user uuid references public.profiles(id) on delete cascade,
  recipient_name text,
  recipient_email text,
  status text not null default 'new',         -- staff: new, read. client: draft, sent, skipped
  read_at timestamptz,
  sent_at timestamptz,
  sent_by_name text,
  pushed_at timestamptz
);
create index if not exists notifications_user_idx on public.notifications (recipient_user, created_at desc);
create index if not exists notifications_tag_idx on public.notifications (tag_id);
alter table public.notifications enable row level security;
create policy notifications_read on public.notifications for select to authenticated
  using (recipient_user = auth.uid() or (audience = 'client' and is_staff()));
create policy notifications_update on public.notifications for update to authenticated
  using (recipient_user = auth.uid() or (audience = 'client' and has_role('{management,contract_admin,supervisor}')))
  with check (recipient_user = auth.uid() or (audience = 'client' and has_role('{management,contract_admin,supervisor}')));
create policy notifications_insert_self on public.notifications for insert to authenticated with check (recipient_user = auth.uid());

create table if not exists public.tag_tasks (
  id uuid primary key default gen_random_uuid(),
  tag_id uuid not null references public.scaffold_tags(id) on delete cascade,
  project_id uuid references public.projects(id) on delete cascade,
  kind text not null default 'rectify',
  status text not null default 'open',        -- open, done
  reason text,
  created_at timestamptz not null default now(),
  done_note text,
  done_photos jsonb not null default '[]',
  done_by_name text,
  done_at timestamptz
);
create index if not exists tag_tasks_tag_idx on public.tag_tasks (tag_id, status);
alter table public.tag_tasks enable row level security;
create policy tag_tasks_read on public.tag_tasks for select to authenticated using (is_staff());
create policy tag_tasks_write on public.tag_tasks for update to authenticated
  using (has_role('{management,supervisor,yard}')) with check (has_role('{management,supervisor,yard}'));
grant select, insert, update, delete on public.notifications, public.tag_tasks to authenticated;

-- Helpers live in eos_private, which signed-in users cannot call directly.
-- Who hears about a red tag: supervisors and management (and admin). Refine to the job's own
-- supervisors once crews are assigned to projects in the planner.
create or replace function eos_private.notify_staff(p_kind text, p_tone text, p_title text, p_body text, p_href text, p_project uuid, p_tag uuid, p_roles public.app_role[] default '{supervisor,management,admin}')
returns void language sql security definer set search_path = public as $$
  insert into public.notifications (kind, tone, title, body, href, project_id, tag_id, audience, recipient_user, recipient_name, recipient_email)
  select p_kind, p_tone, p_title, p_body, p_href, p_project, p_tag, 'staff', p.id, coalesce(p.full_name, p.email), p.email
  from public.profiles p where p.role = any(p_roles)
$$;

-- The client contact for a project: the project contact first, then the division's current contact
create or replace function eos_private.client_contact(p_project uuid)
returns table(name text, email text) language sql stable security definer set search_path = public as $$
  select dc.name, dc.email from public.projects pr
    join public.division_contacts dc on dc.division_id = pr.client_division_id and dc.is_current
   where pr.id = p_project
  union all
  select pc.name, null from public.project_contacts pc where pc.project_id = p_project
  limit 1
$$;

create or replace function public.tag_status_loop() returns trigger
language plpgsql security definer set search_path = public as $$
declare
  c record; pr record;
begin
  if new.status is not distinct from old.status then return new; end if;
  select job_no, name into pr from public.projects where id = new.project_id;
  select * into c from eos_private.client_contact(new.project_id);

  if new.status = 'hold' then
    if not exists (select 1 from public.tag_tasks where tag_id = new.id and kind = 'rectify' and status = 'open') then
      insert into public.tag_tasks (tag_id, project_id, reason) values (new.id, new.project_id, new.status_note);
    end if;
    perform eos_private.notify_staff('tag_hold', 'bad', 'Tag ' || new.tag_no || ' is on hold, do not use',
      concat_ws(' · ', new.location, 'Job ' || pr.job_no, new.status_note), 'tag/' || new.tag_no, new.project_id, new.id);
    insert into public.notifications (kind, tone, title, body, href, project_id, tag_id, audience, recipient_name, recipient_email, status)
    values ('tag_hold', 'bad', 'Tell the client: scaffold ' || new.tag_no || ' is out of service',
      'Scaffold ' || new.tag_no || ' (' || coalesce(new.location, '') || ', job ' || coalesce(pr.job_no, '') || ') is out of service and must not be used until it is repaired and re-inspected. Reason: ' || coalesce(new.status_note, 'see tag') || '.',
      'tag/' || new.tag_no, new.project_id, new.id, 'client', c.name, c.email, 'draft');
  elsif old.status = 'hold' and new.status = 'in_service' then
    update public.tag_tasks set status = 'done', done_at = coalesce(done_at, now()), done_by_name = coalesce(done_by_name, 'Closed by passed re-inspection')
     where tag_id = new.id and kind = 'rectify' and status = 'open';
    perform eos_private.notify_staff('tag_back_in_service', 'ok', 'Tag ' || new.tag_no || ' is back in service',
      concat_ws(' · ', new.location, 'Job ' || pr.job_no), 'tag/' || new.tag_no, new.project_id, new.id);
    insert into public.notifications (kind, tone, title, body, href, project_id, tag_id, audience, recipient_name, recipient_email, status)
    values ('tag_back_in_service', 'ok', 'Tell the client: scaffold ' || new.tag_no || ' is back in service',
      'Scaffold ' || new.tag_no || ' (' || coalesce(new.location, '') || ', job ' || coalesce(pr.job_no, '') || ') has been repaired, re-inspected and is back in service. Next inspection due ' || coalesce(to_char(new.next_inspection_due, 'DD Mon YYYY'), 'per the tag') || '.',
      'tag/' || new.tag_no, new.project_id, new.id, 'client', c.name, c.email, 'draft');
    -- Any unsent hold notice is now out of date
    update public.notifications set status = 'skipped' where tag_id = new.id and audience = 'client' and kind = 'tag_hold' and status = 'draft';
  end if;
  return new;
end $$;
create or replace trigger tag_status_loop after update of status on public.scaffold_tags for each row execute function public.tag_status_loop();

alter publication supabase_realtime add table public.notifications;
