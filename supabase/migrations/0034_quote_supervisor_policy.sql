-- Supervisors edit their own quick quote while it is quoting, and can move it to office_review only (not submitted).
alter policy quotes_quick_supervisor on public.quotes
  using (has_role('{supervisor}'::app_role[]) and kind = 'quick' and created_by = auth.uid() and status = 'quoting'::quote_status)
  with check (has_role('{supervisor}'::app_role[]) and kind = 'quick' and created_by = auth.uid() and status in ('quoting'::quote_status, 'office_review'::quote_status));
