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
  levels?: number | null
  // quick quote, built up (AV, 6 Dec 2026): crew hours on site for build and dismantle; hire = tonnes x weeks x tonne rate
  build_hrs?: number | null; dismantle_hrs?: number | null
  // overtime (AV, 6 Dec 2026): toggle, OT build and OT dismantle hours at 1.5x or 2.0x the ordinary crew rate (plugin client documents: time and a half, double time)
  ot?: boolean; ot_build_hrs?: number | null; ot_dismantle_hrs?: number | null; ot_mult?: number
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
/** Lines whose sell is set on its own, not cost + 7% + profit (AV, 6 Dec 2026: material cost $18, sell $30 per tonne). */
export const FIXED_SELL = new Set(['hire_tonnewk'])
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
  /** Sell priced straight from a rates card sell with no cost behind it (not in cost, overhead or profit). */
  uncosted: number; units: number; unit: string
}

/** How each job type is measured, from the plugin catalogue (rates.json ea_2026_11). */
export function jobBasis(jobType: string): 'm2' | 'lin m' | 'm height' | 'lin m per level' {
  if (/stair/i.test(jobType)) return 'm height'
  if (jobType === 'Loading Bay') return 'lin m per level'
  if (/handrail/i.test(jobType) || jobType === 'Gantry') return 'lin m'
  return 'm2'
}
/** Units for the labour and hire lines: m2 = qty x length x height, lin m = qty x length, m height = qty x height, loading bay = qty x length x levels. */
export function jobUnits(it: Pick<Item, 'qty' | 'length' | 'height' | 'job_type'> & { levels?: number | null }) {
  const qty = it.qty || 1, b = jobBasis(it.job_type || 'Independent/Facade')
  if (b === 'm2') return qty * n(it.length) * (it.height ? it.height : 1)
  if (b === 'm height') return qty * n(it.height)
  if (b === 'lin m per level') return qty * n(it.length) * Math.max(1, n(it.levels) || 1)
  return qty * n(it.length)
}
// Loading bay hire: each commenced 4 m band above the first 4 m adds $2 per lin m per week (rates.json loading_bay height_step_rule).
const LB_STEP_M = 4, LB_STEP_RATE = 2

export function priceItem(it: Item, kind: 'quick' | 'estimate', rates: Rates, est: { profit: number; crewCostHr: number | null; crewSellHr?: number | null } = { profit: DEFAULT_PROFIT, crewCostHr: null }): Priced {
  const missing: string[] = []
  const f = sellFrom(1, est.profit)
  // A line with a cost sells at cost + 7% + profit. A line with only a sell rate (plugin sells, 6 Dec 2026) sells at that rate.
  const look = (codes: string[], label: string) => {
    for (const c of codes) {
      const x = rates[c]
      if (FIXED_SELL.has(c) && x?.rate != null) return { cost: null, sell: Number(x.rate), fixedCost: x.cost }
      if (x && (x.cost != null || x.rate != null)) return x.cost != null ? { cost: Number(x.cost), sell: null } : { cost: null, sell: Number(x.rate) }
    }
    missing.push(label); return { cost: 0, sell: null } as { cost: number | null; sell: number | null; fixedCost?: number | null }
  }
  let costSum = 0, uncosted = 0
  // qty x unit price; an estimator's override is a cost
  const part = (q: number, override: number | null | undefined, codes: string[], label: string) => {
    if (!q) return 0
    if (override != null) { costSum += q * override; return q * override * f }
    const v = look(codes, label)
    if (v.sell != null) { uncosted += q * v.sell; return q * v.sell }
    costSum += q * n(v.cost); return q * n(v.cost) * f
  }
  const other = it.other.reduce((a, o) => a + n(o.amount), 0)
  if (kind === 'quick') {
    // Quick quotes price at the rates card sells. A built-up field wins over a typed dollar amount from an older quote.
    const sell = (code: string, label: string) => { const v = rates[code]?.rate; if (v == null) missing.push(label); return n(v) }
    const crewHr = est.crewSellHr ?? null
    const otB = it.ot ? n(it.ot_build_hrs) : 0, otD = it.ot ? n(it.ot_dismantle_hrs) : 0, otRate = n(crewHr) * (it.ot_mult ?? 1.5)
    const hrs = n(it.build_hrs) + n(it.dismantle_hrs) + otB + otD
    if (hrs && !crewHr) missing.push('Crew make-up (set the crew on site)')
    const install = it.build_hrs || otB ? n(it.build_hrs) * n(crewHr) + otB * otRate : n(it.install)
    const dismantle = it.dismantle_hrs || otD ? n(it.dismantle_hrs) * n(crewHr) + otD * otRate : n(it.dismantle)
    const wks = n(it.hire_wks)
    const tonneRate = it.tonnes ? (it.tonne_rate ?? sell('hire_tonnewk', 'Hire per tonne per week')) : 0
    const hire = it.tonnes ? it.tonnes * wks * tonneRate : n(it.total_hire)
    const transport = (it.trucks_3t || it.trucks_10t)
      ? n(it.trucks_3t) * (it.adj_3t ?? sell('truck_3t', '3t truck')) + n(it.trucks_10t) * (it.adj_10t ?? sell('truck_10t', '10t truck')) : n(it.transport)
    const ply = it.ply_sheets ? it.ply_sheets * (it.adj_ply ?? sell('ply_sheet', 'Ply')) : n(it.ply)
    const contCode = it.containment && it.containment !== 'None' ? it.containment : 'LytaMesh 2m'
    const containment = it.cont_m2 ? it.cont_m2 * sell(`cont:${contCode}`, `Containment, ${contCode}`) : 0
    const design = n(it.design) + n(it.eng_cert)
    const sundries = n(it.sundries) + containment
    const total = install + hire + dismantle + design + transport + sundries + ply + other
    const weekly = it.weekly_after ?? (it.tonnes ? it.tonnes * tonneRate : wks ? hire / wks : 0)
    return { area: 0, labour: install + dismantle, install, dismantle, hire, design, transport, sundries, ply, containment, other, total, weekly, mh: hrs, missing: [...new Set(missing)], cost: 0, uncosted: 0, units: 0, unit: '' }
  }
  const jt = it.job_type || 'Independent/Facade'
  const unit = jobBasis(jt)
  const units = jobUnits(it)
  const area = unit === 'm2' ? units : (it.qty || 1) * n(it.length) * (it.height ? it.height : 1)
  const group = labourGroup(jt)
  const before = { c: costSum, u: uncosted }
  const unitLabour = part(units, it.adj_labour_m2, [`labour:${jt}`, `labour_m2:${group}`], `Labour rate, ${jt}`)
  const unitLabourCost = costSum - before.c, unitLabourUnc = uncosted - before.u
  costSum = before.c; uncosted = before.u
  const mh = n(it.erect_mh) + n(it.dismantle_mh)
  const mhRate = it.mh_rate ?? est.crewCostHr
  if (mh && mhRate == null) missing.push('Crew cost per hour (set the crew and agreement)')
  const mhCost = mh ? mh * n(mhRate) : 0, mhSell = mhCost * f
  const useMh = !mh ? 'unit' : it.mh_mode === 'Replace m²' ? 'mh' : it.mh_mode === 'Add to m²' ? 'both' : (mhSell > unitLabour ? 'mh' : 'unit')
  const labour = useMh === 'mh' ? mhSell : useMh === 'both' ? unitLabour + mhSell : unitLabour
  if (useMh !== 'mh') { costSum += unitLabourCost; uncosted += unitLabourUnc }
  if (useMh !== 'unit') costSum += mhCost
  const erectShare = mh ? n(it.erect_mh) / mh : n(it.erect_share) / 100
  const wks = n(it.hire_wks)
  let hire = 0
  if (wks) {
    if (it.hire_by === 'Tonnage') hire = part(n(it.tonnes) * wks, it.tonne_rate, ['hire_tonnewk'], 'Hire by tonnage')
    else {
      hire = unit === 'm2' && !rates[`hire:${jt}`] ? part(units * wks, null, ['hire_m2wk'], 'Hire by area') : part(units * wks, null, [`hire:${jt}`], `Hire rate, ${jt}`)
      if (jt === 'Loading Bay' && n(it.height) > LB_STEP_M) { const extra = units * wks * (Math.ceil(n(it.height) / LB_STEP_M) - 1) * LB_STEP_RATE; uncosted += extra; hire += extra }
    }
  }
  const containment = it.containment !== 'None' && it.cont_m2 ? part(it.cont_m2, null, [`cont:${it.containment}`], `Containment, ${it.containment}`) : 0
  const ply = part(n(it.ply_sheets), it.adj_ply, ['ply_sheet'], 'Ply')
  const transport = part(n(it.trucks_3t), it.adj_3t, ['truck_3t'], '3t truck') + part(n(it.trucks_10t), it.adj_10t, ['truck_10t'], '10t truck')
  const design = it.design_eng ? part(1, it.design, ['design'], 'Design') + part(1, it.eng_cert, ['eng_cert'], 'Engineering certificate') : 0
  costSum += other
  const total = labour + hire + containment + ply + transport + design + other * f
  return { area, labour, install: labour * erectShare, dismantle: labour * (1 - erectShare), hire, design, transport, sundries: containment + ply,
    ply, containment, other: other * f, total, weekly: wks ? hire / wks : 0, mh, missing: [...new Set(missing)], cost: costSum, uncosted, units, unit }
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

// Rates for a quote, layered (AV, 6 Dec 2026): standard card (Metro EA), then the agreement card (e.g. Metro EBA), then client card, then project card.
// A blank on a closer card falls back.
type CardRow = { id: string; client_id: string | null; project_id: string | null; is_standard: boolean; agreement?: string | null }
export function layeredRates(cards: CardRow[], items: { card_id: string; code: string | null; rate: number | null; cost: number | null }[], clientId: string | null, projectId: string | null, agreement?: string | null): Rates {
  const std = cards.find(c => c.is_standard)
  const agr = agreement && std?.agreement !== agreement ? cards.find(c => !c.is_standard && !c.client_id && !c.project_id && c.agreement === agreement) : undefined
  const layers = [std, agr, cards.find(c => !c.project_id && c.client_id && c.client_id === clientId), projectId ? cards.find(c => c.project_id === projectId) : undefined]
  const out: Rates = {}
  for (const c of layers) if (c) for (const i of items) if (i.card_id === c.id && i.code) {
    const prev = out[i.code] ?? { rate: null, cost: null }
    // A closer card with only a sell replaces the cost too, so its sell is used as is
    out[i.code] = i.cost == null && i.rate != null ? { rate: Number(i.rate), cost: null } : { rate: i.rate == null ? prev.rate : Number(i.rate), cost: i.cost == null ? prev.cost : Number(i.cost) }
  }
  return out
}
