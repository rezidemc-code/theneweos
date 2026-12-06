// Pricing for the quote builder. Every rate comes from the rates card; a missing rate counts as 0 and is reported.
export const JOB_TYPES = ['Independent/Facade', 'Handrail 1m - bolted', 'Handrail 2m - bolted', 'Parapet Handrail', 'Handrails (other)', 'Stretcher Stair Access', 'Narrow Stair Access', 'Gantry', 'Loading Bay']
export const CREW_ROLES = ['Advanced scaffolder', 'Basic scaffolder', 'Intermediate scaffolder', 'Scaffolder leading hand', 'Scaffold supervisor']
export const CONTAINMENT = ['None', 'LytaMesh 2m', 'LytaMesh 1m', 'Shadecloth']
export const SUNDRY_TYPES = ['Permits', 'Cleaning', 'Standby', 'EWP', 'Inspections', 'Other']

export interface Money { key: string; label: string; amount: number | null }
export interface Item {
  key: string; qty: number; job_type: string; description: string; shift: 'Day' | 'Night'; hire_wks: number | null
  // fixed price (quick quote)
  install: number | null; total_hire: number | null; dismantle: number | null; design: number | null; eng_cert: number | null
  transport: number | null; sundries: number | null; ply: number | null; other: Money[]; weekly_after: number | null
  // measured (estimate)
  length: number | null; height: number | null; width: number | null; hire_by: 'Area' | 'Tonnage'; tonnes: number | null; tonne_rate: number | null
  containment: string; cont_m2: number | null; ply_sheets: number | null; trucks_3t: number | null; trucks_10t: number | null; design_eng: boolean
  erect_mh: number | null; dismantle_mh: number | null; mh_rate: number | null; mh_mode: 'Greater of' | 'Add to m²' | 'Replace m²'
  adj_labour_m2: number | null; adj_3t: number | null; adj_10t: number | null; adj_ply: number | null; erect_share: number
}
export interface ListLine { key: string; text: string; on: boolean }
export interface Doc {
  supervisor: string; contact_name: string; contact_phone: string; contact_email: string; site: string; access_notes: string; show_notes: boolean
  crew: Record<string, number>; items: Item[]; sundries: Money[]
  // Estimates price from cost (AV, 6 Dec 2026): labour cost from the agreement's rates, a fixed 7% overhead, then the profit slider on cost.
  agreement?: string; profit?: number
  lists: { inclusions: ListLine[]; exclusions: ListLine[]; clarifications: ListLine[] }
}

export const key = () => Math.random().toString(36).slice(2, 10)
export const blankItem = (): Item => ({
  key: key(), qty: 1, job_type: '', description: '', shift: 'Day', hire_wks: null,
  install: null, total_hire: null, dismantle: null, design: null, eng_cert: null, transport: null, sundries: null, ply: null, other: [], weekly_after: null,
  length: null, height: null, width: null, hire_by: 'Area', tonnes: null, tonne_rate: null, containment: 'None', cont_m2: null,
  ply_sheets: null, trucks_3t: null, trucks_10t: null, design_eng: false, erect_mh: null, dismantle_mh: null, mh_rate: null, mh_mode: 'Greater of',
  adj_labour_m2: null, adj_3t: null, adj_10t: null, adj_ply: null, erect_share: 50,
})
export const blankDoc = (): Doc => ({
  supervisor: '', contact_name: '', contact_phone: '', contact_email: '', site: '', access_notes: '', show_notes: false,
  crew: Object.fromEntries(CREW_ROLES.map(r => [r, 0])), items: [blankItem()], sundries: [],
  lists: { inclusions: [], exclusions: [], clarifications: [] },
})

export type Rates = Record<string, { rate: number | null; cost: number | null }>
export interface LabourCost { agreement: string; agreement_name: string; classification: string; cost_hr: number; casual_cost_hr: number | null; period: string | null; flag: string | null }
export const DEFAULT_AGREEMENT = 'EA'
export const OVERHEAD_PCT = 7 // mandatory (AV, 6 Dec 2026)
export const DEFAULT_PROFIT = 18 // with the 7% overhead gives cost x 1.25, the approved EBA charge-out rule in rates.json
// Crew roles in the quote to the classifications in the rates workbook
export const ROLE_CLASS: Record<string, string> = {
  'Advanced scaffolder': 'Advanced Scaffolder', 'Basic scaffolder': 'Basic Scaffolder', 'Intermediate scaffolder': 'Intermediate Scaffolder',
  'Scaffolder leading hand': 'Leading Hand', 'Scaffold supervisor': 'Supervisor',
}
/** Sell from cost, as the rates workbook does: cost + 7% overhead on cost + profit % on cost. */
export const sellFrom = (cost: number, profitPct: number) => cost * (1 + OVERHEAD_PCT / 100 + Math.max(profitPct, 0) / 100)
/** Margin on sell that a profit % gives, after overhead counted as cost. */
export const marginOnSell = (profitPct: number) => 1 - 1 / sellFrom(1, profitPct)
const n = (v: number | null | undefined) => (v == null || isNaN(v) ? 0 : v)

export function labourGroup(jobType: string) {
  if (/handrail/i.test(jobType)) return 'Handrail'
  if (/stair/i.test(jobType)) return 'Stair Access'
  if (jobType === 'Gantry' || jobType === 'Loading Bay') return jobType
  return 'Independent/Facade'
}

export interface Priced {
  area: number; labour: number; install: number; dismantle: number; hire: number; design: number; transport: number; sundries: number
  ply: number; containment: number; other: number; total: number; weekly: number; mh: number; missing: string[]; cost: number
}

export function priceItem(it: Item, kind: 'quick' | 'estimate', rates: Rates, est: { profit: number; crewCostHr: number | null } = { profit: DEFAULT_PROFIT, crewCostHr: null }): Priced {
  const missing: string[] = []
  // Estimates read the COST column of the rates card; the margin is applied once at the end.
  const r = (code: string, label: string) => { const v = rates[code]?.cost; if (v == null) missing.push(`${label} (cost)`); return n(v) }
  const other = it.other.reduce((a, o) => a + n(o.amount), 0)
  if (kind === 'quick') {
    const total = n(it.install) + n(it.total_hire) + n(it.dismantle) + n(it.design) + n(it.eng_cert) + n(it.transport) + n(it.sundries) + n(it.ply) + other
    const weekly = it.weekly_after ?? (it.hire_wks ? n(it.total_hire) / it.hire_wks : 0)
    return { area: 0, labour: n(it.install) + n(it.dismantle), install: n(it.install), dismantle: n(it.dismantle), hire: n(it.total_hire),
      design: n(it.design) + n(it.eng_cert), transport: n(it.transport), sundries: n(it.sundries), ply: n(it.ply), containment: 0, other, total, weekly, mh: 0, missing, cost: 0 }
  }
  const qty = it.qty || 1
  const area = qty * n(it.length) * (it.height ? it.height : 1)
  const group = labourGroup(it.job_type || 'Independent/Facade')
  const m2Rate = it.adj_labour_m2 ?? (area ? r(`labour_m2:${group}`, `Labour rate, ${group}`) : 0)
  const m2Labour = area * m2Rate
  const mh = n(it.erect_mh) + n(it.dismantle_mh)
  const mhRate = it.mh_rate ?? est.crewCostHr
  if (mh && mhRate == null) missing.push('Crew cost per hour (set the crew and agreement)')
  const mhLabour = mh ? mh * n(mhRate) : 0
  const labour = !mh ? m2Labour : it.mh_mode === 'Replace m²' ? mhLabour : it.mh_mode === 'Add to m²' ? m2Labour + mhLabour : Math.max(m2Labour, mhLabour)
  const erectShare = mh ? n(it.erect_mh) / mh : n(it.erect_share) / 100
  const wks = n(it.hire_wks)
  const hire = !wks ? 0 : it.hire_by === 'Tonnage'
    ? n(it.tonnes) * (it.tonne_rate ?? r('hire_tonnewk', 'Hire by tonnage')) * wks
    : area * r('hire_m2wk', 'Hire by area') * wks
  const containment = it.containment !== 'None' && it.cont_m2 ? it.cont_m2 * r(`cont:${it.containment}`, `Containment, ${it.containment}`) : 0
  const ply = it.ply_sheets ? it.ply_sheets * (it.adj_ply ?? r('ply_sheet', 'Ply')) : 0
  const transport = (it.trucks_3t ? it.trucks_3t * (it.adj_3t ?? r('truck_3t', '3t truck')) : 0) + (it.trucks_10t ? it.trucks_10t * (it.adj_10t ?? r('truck_10t', '10t truck')) : 0)
  const design = it.design_eng ? (it.design ?? r('design', 'Design')) + (it.eng_cert ?? r('eng_cert', 'Engineering certificate')) : 0
  const cost = labour + hire + containment + ply + transport + design + other
  const f = sellFrom(1, est.profit)
  const L = labour * f, H = hire * f
  return { area, labour: L, install: L * erectShare, dismantle: L * (1 - erectShare), hire: H, design: design * f, transport: transport * f, sundries: (containment + ply) * f,
    ply: ply * f, containment: containment * f, other: other * f, total: cost * f, weekly: wks ? H / wks : 0, mh, missing: [...new Set(missing)], cost }
}

export function crewCalc(crew: Record<string, number>, costs: LabourCost[], agreement: string, profitPct: number) {
  const rows = CREW_ROLES.map(role => {
    const x = costs.find(c => c.agreement === agreement && c.classification === ROLE_CLASS[role])
    const cost = x ? Number(x.cost_hr) : null, sell = cost == null ? null : sellFrom(cost, profitPct)
    return { role, n: crew[role] ?? 0, sell, cost, margin: sell && cost != null ? (sell - cost) / sell : null }
  })
  const people = rows.reduce((a, r) => a + r.n, 0)
  const sell = people ? rows.reduce((a, r) => a + r.n * n(r.sell), 0) / people : null
  const cost = people ? rows.reduce((a, r) => a + r.n * n(r.cost), 0) / people : null
  const unset = rows.some(r => r.n > 0 && (r.sell == null || r.cost == null))
  return { rows, people, sell, cost, margin: sell && cost != null ? (sell - cost) / sell : null, markup: sell && cost ? sell / cost : null, unset }
}

// Rates for a quote, layered (AV, 6 Dec 2026): standard card, then client card, then project card. A blank on a closer card falls back.
export function layeredRates(cards: { id: string; client_id: string | null; project_id: string | null; is_standard: boolean }[], items: { card_id: string; code: string | null; rate: number | null; cost: number | null }[], clientId: string | null, projectId: string | null): Rates {
  const layers = [cards.find(c => c.is_standard), cards.find(c => !c.project_id && c.client_id && c.client_id === clientId), projectId ? cards.find(c => c.project_id === projectId) : undefined]
  const out: Rates = {}
  for (const c of layers) if (c) for (const i of items) if (i.card_id === c.id && i.code) {
    const prev = out[i.code] ?? { rate: null, cost: null }
    out[i.code] = { rate: i.rate == null ? prev.rate : Number(i.rate), cost: i.cost == null ? prev.cost : Number(i.cost) }
  }
  return out
}
