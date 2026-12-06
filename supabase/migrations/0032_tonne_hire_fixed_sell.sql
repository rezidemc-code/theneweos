-- AV, 6 Dec 2026: material on EA and EBA jobs, cost $18 per tonne, sell $30 per tonne (per week). The sell is fixed, not cost + 7% + profit.
update public.rate_card_items i set rate = 30, cost = 18, unit = 'tonne per week'
from public.rate_cards c where c.id = i.card_id and c.client_id is null and c.project_id is null and c.agreement in ('EA','EBA') and i.code = 'hire_tonnewk';
