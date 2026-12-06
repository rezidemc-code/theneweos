-- Online quote acceptance (AV, 6 Dec 2026). The client opens a private link, reads the quote as sent, and accepts, declines or asks for changes.
-- The link holds a snapshot of the client document as sent, so later edits never change what the client saw or accepted.
create table if not exists public.quote_links (
  id uuid primary key default gen_random_uuid(),
  quote_id uuid not null references public.quotes(id) on delete cascade,
  token text not null unique default encode(extensions.gen_random_bytes(18), 'hex'),
  revision text not null, total numeric(12,2) not null, quote_no text not null, title text not null, client_name text not null,
  snapshot_html text not null, valid_until date not null, sent_to text, sent_by_name text, created_at timestamptz not null default now(),
  status text not null default 'sent' check (status in ('sent','accepted','declined','changes','superseded','withdrawn')),
  first_viewed_at timestamptz, last_viewed_at timestamptz, view_count int not null default 0,
  responded_at timestamptz, resp_name text, resp_position text, resp_email text, resp_po text, resp_note text, resp_reason text, resp_agent text
);
create index if not exists quote_links_quote on public.quote_links(quote_id);
alter table public.quote_links enable row level security;
create policy quote_links_staff_read on public.quote_links for select to authenticated using (public.is_staff());
create policy quote_links_write on public.quote_links for all to authenticated
  using (public.has_role('{management,contract_admin,supervisor}')) with check (public.has_role('{management,contract_admin,supervisor}'));
grant select, insert, update on public.quote_links to authenticated;

-- Main works quote per project, the baseline for commercial control
alter table public.projects add column if not exists main_quote_id uuid references public.quotes(id) on delete set null;
alter table public.quotes add column if not exists is_variation boolean not null default false;

-- Public read: only the snapshot and status, never cost. Counts the view.
create or replace function public.quote_link_open(p_token text) returns jsonb
language plpgsql security definer set search_path = public as $$
declare l public.quote_links;
begin
  select * into l from public.quote_links where token = p_token;
  if not found then return null; end if;
  update public.quote_links set view_count = view_count + 1, last_viewed_at = now(), first_viewed_at = coalesce(first_viewed_at, now()) where id = l.id;
  if l.status = 'sent' and l.view_count = 0 then
    insert into public.events (project_id, kind, tone, title, detail)
      select q.project_id, 'quote', 'info', 'Quote opened by client', l.quote_no || ' Rev ' || l.revision from public.quotes q where q.id = l.quote_id;
  end if;
  return jsonb_build_object('quote_no', l.quote_no, 'revision', l.revision, 'title', l.title, 'client_name', l.client_name, 'total', l.total,
    'valid_until', l.valid_until, 'status', case when l.status = 'sent' and l.valid_until < (now() at time zone 'Australia/Perth')::date then 'expired' else l.status end,
    'html', l.snapshot_html, 'responded_at', l.responded_at, 'resp_name', l.resp_name);
end $$;

-- Public response. The client signs for themselves: their typed name, position and authority tick. ETA never signs for the client.
create or replace function public.quote_link_respond(p_token text, p_action text, p_name text, p_position text, p_email text, p_po text, p_note text, p_reason text, p_agent text) returns text
language plpgsql security definer set search_path = public as $$
declare l public.quote_links; q public.quotes;
begin
  select * into l from public.quote_links where token = p_token for update;
  if not found then return 'not_found'; end if;
  if l.status <> 'sent' then return l.status; end if;
  if l.valid_until < (now() at time zone 'Australia/Perth')::date then return 'expired'; end if;
  if p_action not in ('accepted','declined','changes') then return 'bad_action'; end if;
  if coalesce(trim(p_name),'') = '' then return 'name_required'; end if;
  if p_action = 'accepted' and coalesce(trim(p_position),'') = '' then return 'position_required'; end if;
  update public.quote_links set status = p_action, responded_at = now(), resp_name = left(trim(p_name),120), resp_position = left(trim(p_position),120),
    resp_email = left(trim(p_email),160), resp_po = left(trim(p_po),60), resp_note = left(p_note,2000), resp_reason = left(p_reason,60), resp_agent = left(p_agent,300) where id = l.id;
  select * into q from public.quotes where id = l.quote_id;
  if p_action = 'accepted' then
    update public.quotes set status = 'won' where id = q.id;
    update public.projects set status = case when status in ('lead','quoted') then 'awarded'::project_status else status end,
      main_quote_id = case when main_quote_id is null and not q.is_variation then q.id else main_quote_id end where id = q.project_id;
  elsif p_action = 'declined' then
    update public.quotes set status = 'lost' where id = q.id;
  end if;
  insert into public.events (project_id, kind, tone, title, detail) values (q.project_id, 'quote',
    case p_action when 'accepted' then 'ok' when 'declined' then 'bad' else 'warn' end,
    case p_action when 'accepted' then 'Quote accepted online' when 'declined' then 'Quote declined online' else 'Client asked for changes' end,
    l.quote_no || ' Rev ' || l.revision || ' by ' || trim(p_name) || coalesce(', PO ' || nullif(trim(p_po),''), ''));
  return p_action;
end $$;
revoke all on function public.quote_link_open(text) from public;
revoke all on function public.quote_link_respond(text,text,text,text,text,text,text,text,text) from public;
grant execute on function public.quote_link_open(text) to anon, authenticated;
grant execute on function public.quote_link_respond(text,text,text,text,text,text,text,text,text) to anon, authenticated;
