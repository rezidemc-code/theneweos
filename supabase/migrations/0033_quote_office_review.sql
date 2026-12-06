-- AV, 6 Dec 2026: supervisors send quick quotes to the office, not the client. The office approves and sends, or edits. Supervisors cannot change rates.
alter type public.quote_status add value if not exists 'office_review' after 'quoting';
