-- Material on site by client (AV, 6 Dec 2026): a project can carry material for more than one client.
-- Each order, return or transfer records the client it is for. Empty means the project's own client.
alter table public.material_requests add column if not exists client_id uuid references public.clients(id);
create index if not exists material_requests_project_idx on public.material_requests (project_id);
