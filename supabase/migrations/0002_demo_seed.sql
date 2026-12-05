-- Three demo projects only (full migration comes later)
insert into public.clients (name) values ('Demo Port Works'),('Demo Energy'),('Demo Build Co');

insert into public.sites (client_id, name, town, region, lat, lng)
select c.id, s.name, s.town, s.region, s.lat, s.lng from (values
  ('Demo Port Works','Berth 2','Port Hedland','Regional',-20.31,118.58),
  ('Demo Energy','Tank 3','Kwinana','Metro',-32.24,115.77),
  ('Demo Build Co','North tower','Perth','Metro',-31.95,115.86)) s(client,name,town,region,lat,lng)
join public.clients c on c.name = s.client;

insert into public.projects (job_no, name, client_id, site_id, status, contract_value, approved_variations, built_pct, handover_due)
select p.job_no, p.name, c.id, s.id, 'active', p.cv, p.av, p.built, current_date + p.due
from (values
  ('106','Demo Port berth 2 maintenance','Demo Port Works','Berth 2',412000,38600,72,12),
  ('104','Demo Tank 3 refurbishment','Demo Energy','Tank 3',586000,25400,85,30),
  ('109','Demo Tower facade','Demo Build Co','North tower',182000,0,35,60)) p(job_no,name,client,site,cv,av,built,due)
join public.clients c on c.name = p.client
join public.sites s on s.name = p.site and s.client_id = c.id;

insert into public.project_contacts (project_id, name, role, phone)
select pr.id, x.name, x.role, x.phone from (values
  ('106','Ira Demo','Site representative','(08) 5550 0126'),
  ('106','Pat Engel','Certificate contact','(08) 5550 0107'),
  ('104','Lee Demo','Site representative','(08) 5550 0188'),
  ('109','Sam Demo','Project manager','(08) 5550 0154')) x(job,name,role,phone)
join public.projects pr on pr.job_no = x.job;

insert into public.project_gates (project_id, stage, label, done)
select pr.id, g.stage, g.label, g.done from public.projects pr
cross join (values
  ('before_tags','Ready for tags',true),
  ('before_handover','Record quote acceptance',false),
  ('before_handover','Record client acceptance',false),
  ('before_handover','Add the design file location',false)) g(stage,label,done);

-- Tags: 106 has 14, 104 has 22, 109 has 4
insert into public.scaffold_tags (tag_no, project_id, location, scaffold_type, duty, area_m2, status, erected_on, next_inspection_due)
select 'ETA-' || pr.job_no || '-' || lpad(n::text,3,'0'), pr.id,
       case pr.job_no when '106' then 'Berth 2, bay B' || lpad(n::text,2,'0') when '104' then 'Tank 3, bay B' || lpad(n::text,2,'0') else 'North face L' || n end,
       case when n % 5 = 0 then 'Stair tower' when n % 3 = 0 then 'Birdcage' else 'Facade' end,
       'Medium', 20 + (n * 7) % 30, 'in_service', current_date - (40 - n), current_date + (n % 7)
from public.projects pr
cross join lateral generate_series(1, case pr.job_no when '106' then 14 when '104' then 22 else 4 end) n;

update public.scaffold_tags set status = 'hold', status_note = 'Missing toe board, bay B22', next_inspection_due = current_date
 where tag_no = 'ETA-104-022';
update public.scaffold_tags set next_inspection_due = current_date where tag_no in ('ETA-106-012','ETA-106-013','ETA-109-003');

insert into public.inspections (tag_id, inspection_type, result, notes, inspector_name, inspected_at)
select t.id, 'Routine', 'pass', null, 'K. Demo', now() - interval '7 days' from public.scaffold_tags t;
insert into public.inspections (tag_id, inspection_type, result, notes, inspector_name, inspected_at)
select id, 'Routine', 'pass', 'Safe to use', 'K. Demo', now() - interval '20 minutes' from public.scaffold_tags where tag_no = 'ETA-106-014';
insert into public.inspections (tag_id, inspection_type, result, notes, inspector_name, inspected_at)
select id, 'Routine', 'fail', 'Toe board missing at bay B22', 'R. Demo', now() - interval '30 minutes' from public.scaffold_tags where tag_no = 'ETA-104-022';

insert into public.crew (name, classification, phone) values
  ('J. Demo','Supervisor','0400 000 101'),('K. Demo','Advanced Scaffolder','0400 000 102'),('L. Mason','Scaffolder','0400 000 103'),
  ('P. Owens','Scaffolder','0400 000 104'),('S. Reid','Labourer','0400 000 105'),('T. Demo','Advanced Scaffolder','0400 000 106'),
  ('R. Demo','Leading Hand','0400 000 107'),('S. Demo','Supervisor','0400 000 108');

insert into public.planner_assignments (crew_id, project_id, day)
select c.id, pr.id, current_date + d
from public.crew c
join public.projects pr on pr.job_no = case when c.name in ('J. Demo','K. Demo','L. Mason','P. Owens') then '106' when c.name in ('S. Reid','T. Demo','R. Demo') then '104' else '109' end
cross join generate_series(0,4) d;

insert into public.safety_items (ref, kind, project_id, title, detail, risk, category, severity, status, raised_by_name, raised_at)
select x.ref, x.kind::public.safety_kind, pr.id, x.title, x.detail, x.risk, x.cat, x.sev, x.status::public.safety_status, x.who, now() - x.ago::interval
from (values
  ('T5-0001','take5','106','Take 5, erect B11','All four checks ticked, safe to proceed','Low',null,null,'new','J. Demo','15 minutes'),
  ('T5-0002','take5','104','Take 5, dismantle east','Step 5 not answered Yes','Medium',null,null,'new','T. Demo','58 minutes'),
  ('HZ-0088','hazard','104','Loose ledger, Tank 3','Ledger clip loose at lift 4','Medium','Structural / scaffold',null,'new','R. Demo','35 minutes'),
  ('HZ-0087','hazard','106','Trip hazard, gangway','Hoses across the gangway','Low','Housekeeping',null,'closed','J. Demo','1 day'),
  ('IN-0014','incident','104','Hand caught between tubes','Pinch injury during dismantle','Medium','Manual handling','First aid','investigation','R. Demo','3 days'),
  ('PS-0412','prestart','106','Pre-start, berth 2','Erect B09 to B12, 6 signed','Low',null,null,'closed','J. Demo','2 hours')) x(ref,kind,job,title,detail,risk,cat,sev,status,who,ago)
join public.projects pr on pr.job_no = x.job;

insert into public.corrective_actions (safety_item_id, action, control_type, owner_name, due_on, status)
select s.id, 'Replace toe board, bay B22', 'Engineering', 'R. Demo', current_date, 'open' from public.safety_items s where s.ref = 'HZ-0088';
insert into public.corrective_actions (safety_item_id, action, control_type, owner_name, due_on, status)
select s.id, 'Toolbox talk on pinch points', 'Administrative', 'S. Demo', current_date + 4, 'open' from public.safety_items s where s.ref = 'IN-0014';

insert into public.quotes (quote_no, client_id, project_id, title, status, total, sent_on)
select q.no, c.id, pr.id, q.title, q.status::public.quote_status, q.total, current_date - q.ago
from (values
  ('Q-2611','Demo Port Works','106','Berth 2 maintenance scaffold','won',84200,3),
  ('Q-2598','Demo Energy','104','Tank 3 refurbishment access','won',586000,60),
  ('Q-2620','Demo Build Co','109','North tower facade','submitted',61500,1),
  ('Q-2622','Demo Energy',null,'Tank 5 shutdown','quoting',212000,0)) q(no,client,job,title,status,total,ago)
join public.clients c on c.name = q.client
left join public.projects pr on pr.job_no = q.job;

insert into public.quote_items (quote_id, line_no, description, qty, unit, rate, amount, erect_pct)
select q.id, i.line, i.descr, i.qty, i.unit, i.rate, i.amount, i.erect
from (values
  ('Q-2611',1,'Berth 2 facade, 38 bays',38,'bay',1400,53200,90),
  ('Q-2611',2,'Stair tower',1,'each',18600,18600,40),
  ('Q-2611',3,'Loading bay',1,'each',12400,12400,0),
  ('Q-2620',1,'Facade, north face',420,'m2',98,41160,0),
  ('Q-2620',2,'Stair tower',1,'each',12400,12400,0),
  ('Q-2620',3,'Hire after week 8',4,'week',1985,7940,0)) i(qno,line,descr,qty,unit,rate,amount,erect)
join public.quotes q on q.quote_no = i.qno;

insert into public.work_records (ref, project_id, kind, description, hours, value, priced, worked_on)
select w.ref, pr.id, w.kind, w.descr, w.hours, w.value, w.priced, current_date - w.ago
from (values
  ('WR-3381','106','contract','Erect bays B09 to B12',48,null,true,1),
  ('WR-3384','106','variation','Extra handrail, berth 2',14,3520,false,2),
  ('WR-3390','104','variation','Re-handle after client move',22,null,false,3)) w(ref,job,kind,descr,hours,value,priced,ago)
join public.projects pr on pr.job_no = w.job;

insert into public.stock_items (code, description, unit_mass_kg, owned_qty, yard_qty) values
  ('RL-S30','Ringlock standard 3.0 m',15.2,2400,1610),
  ('RL-L25','Ringlock ledger 2.5 m',9.6,3100,1980),
  ('BD-24','Steel board 2.4 m',17.5,1800,420),
  ('RL-BR25','Ringlock brace 2.5 m',10.1,1500,960),
  ('BP-600','Base jack 600 mm',4.8,900,610);

insert into public.material_requests (ref, project_id, needed_on, status, raised_by_name)
select r.ref, pr.id, current_date + r.d, r.status::public.request_status, r.who
from (values ('MR-0412','104',0,'delivered','R. Demo'),('MR-0413','106',3,'picking','J. Demo'),('MR-0414','109',5,'requested','S. Demo')) r(ref,job,d,status,who)
join public.projects pr on pr.job_no = r.job;

insert into public.material_request_lines (request_id, item_code, qty_requested, qty_picked)
select m.id, l.code, l.qty, l.picked
from (values ('MR-0412','RL-S30',80,80),('MR-0412','RL-L25',120,120),('MR-0413','RL-S30',120,120),('MR-0413','RL-L25',160,150),('MR-0413','BD-24',90,null),('MR-0414','RL-S30',40,null)) l(ref,code,qty,picked)
join public.material_requests m on m.ref = l.ref;

insert into public.events (project_id, kind, tone, title, detail, at)
select pr.id, e.kind, e.tone, e.title, e.detail, now() - e.ago::interval
from (values
  ('106','take5','info','Take 5 submitted','J. Demo, 106 Berth 2','15 minutes'),
  ('106','inspection','ok','Tag ETA-106-014 inspected','Safe to use','20 minutes'),
  ('104','tag','bad','Tag ETA-104-022 set to Do not use','Missing toe board, bay B22','30 minutes'),
  ('104','hazard','warn','Hazard raised','Loose ledger, Tank 3','35 minutes'),
  ('104','yard','ok','Yard pick MR-0412 loaded','2.4 t Ringlock to Kwinana','45 minutes'),
  ('109','quote','info','Quote Q-2620 sent','$61,500, Demo Build Co','1 day')) e(job,kind,tone,title,detail,ago)
join public.projects pr on pr.job_no = e.job;
