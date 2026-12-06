-- HSE documents on each project (AV, 6 Dec 2026): SWMS, permits, risk assessments and other HSE files.
-- Stored as project documents of kind 'other' with an HSE category, under <project>/hse-docs/ in the private bucket.
alter table public.project_documents add column if not exists category text;
create index if not exists project_documents_category on public.project_documents (project_id, category);
