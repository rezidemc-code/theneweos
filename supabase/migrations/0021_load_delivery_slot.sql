-- Delivery date and time per truck load, set when planning the delivery after picking (AV, 6 Dec 2026).
alter table public.dispatch_loads add column if not exists deliver_on date;
alter table public.dispatch_loads add column if not exists deliver_time time;
