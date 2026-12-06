-- Charge-out rates are set from cost: cost x (1 + 7% overhead + card profit %) (AV, 6 Dec 2026).
alter table public.rate_cards add column if not exists profit_pct numeric not null default 18;
