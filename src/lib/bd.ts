// BD pipeline helpers: estimates, going cold and totals. Pure functions, no network.
export const STAGES = ['Blue Sky', 'Tendered', 'Active', 'Completed', 'Lost'] as const
export type Stage = typeof STAGES[number]
export const OPEN: Stage[] = ['Blue Sky', 'Tendered']
// The three BD registers, as in the current BD register (AV, 6 Dec 2026)
export const DIVISIONS = ['Metro', 'Ropes', 'Regional'] as const
export type Division = typeof DIVISIONS[number]
export const SCOPES = [...DIVISIONS, 'Corporate'] as const
export type Scope = typeof SCOPES[number]
// Likely % ladder used in meetings, from the current BD register
export const LIKELY_STEPS: [number, string][] = [[10, 'project announced'], [20, 'tender invitation'], [30, 'tender clarifications'], [40, 'tender presentation'], [60, 'contract discussion'], [80, 'contract conforming'], [100, 'contract award']]
export const PRIORITIES: [number, string][] = [[1, 'Critical'], [2, 'High'], [3, 'Medium'], [4, 'Low'], [5, 'Watch']]
export const LOST_REASONS = ['Price', 'Went to incumbent', 'Went to another contractor', 'Client did not win', 'Project cancelled or on hold', 'No reply', 'Other']

export interface BdJob {
  id: string; ref: number; division: Division; client_id: string; client_division_id: string | null; project_name: string; stage: Stage
  value: number; likely: number | null; owner_id: string | null; priority: number | null
  start_on: string | null; finish_on: string | null; next_step: string | null; follow_up: string | null; last_contact: string | null
  quote_id: string | null; project_id: string | null; lost_reason: string | null; lost_to: string | null
  stage_changed_at: string; updated_at: string
  clients?: { name: string } | null
  quotes?: { quote_no: string; status: string; total: number | null; sent_on: string | null; title: string } | null
  projects?: { job_no: string; name: string } | null
}
export interface BdLog { id: string; job_id: string; on_date: string; kind: string; contact_name: string | null; note: string; by_name: string | null; created_at: string }
export type RotDays = Partial<Record<Stage, number>>
export const DEFAULT_ROT: RotDays = { 'Blue Sky': 45, Tendered: 14, Active: 30 }

// Perth date as YYYY-MM-DD, so "today" never slips a day on a UTC clock
export const today = () => new Date().toLocaleDateString('en-CA', { timeZone: 'Australia/Perth' })
export const addDays = (iso: string, n: number) => { const d = new Date(iso + 'T00:00:00'); d.setDate(d.getDate() + n); return d.toLocaleDateString('en-CA') }
export const daysSince = (iso: string | null) => iso ? Math.floor((Date.parse(today()) - Date.parse(iso)) / 86400000) : null

const won = (j: BdJob) => j.stage === 'Active' || j.stage === 'Completed'

// S01: each client's win rate on decided jobs. Fewer than 3 decided jobs falls back to the whole register.
export function historyRates(jobs: BdJob[]) {
  const dec = jobs.filter(j => won(j) || j.stage === 'Lost')
  const all = dec.length ? dec.filter(won).length / dec.length : null
  const by = new Map<string, { w: number; n: number }>()
  for (const j of dec) { const e = by.get(j.client_id) ?? { w: 0, n: 0 }; e.n++; if (won(j)) e.w++; by.set(j.client_id, e) }
  return (clientId: string): { pct: number; basis: string } | null => {
    const e = by.get(clientId)
    if (e && e.n >= 3) return { pct: Math.round((e.w / e.n) * 100), basis: `${e.w} of ${e.n} decided jobs with this client` }
    if (all == null) return null
    return { pct: Math.round(all * 100), basis: `whole register: ${dec.filter(won).length} of ${dec.length} decided jobs` }
  }
}

// Likely % used for sums: the owner's figure, or the history estimate marked est
export function likelyOf(j: BdJob, hist: ReturnType<typeof historyRates>) {
  if (j.stage === 'Active' || j.stage === 'Completed') return { pct: 100, est: false, basis: '' }
  if (j.stage === 'Lost') return { pct: 0, est: false, basis: '' }
  if (j.likely != null) return { pct: j.likely, est: false, basis: '' }
  const h = hist(j.client_id)
  return h ? { pct: h.pct, est: true, basis: h.basis } : null
}

// S03: going cold per job by its own stage limit. Amber past the limit, red past twice the limit.
export function coldness(j: BdJob, rot: RotDays) {
  const lim = rot[j.stage]
  if (!lim) return null
  const d = daysSince(j.last_contact ?? j.stage_changed_at.slice(0, 10)) ?? 0
  if (d <= lim) return null
  return { days: d, limit: lim, tone: d > lim * 2 ? 'bad' as const : 'warn' as const, never: !j.last_contact }
}

export function totals(jobs: BdJob[], hist: ReturnType<typeof historyRates>) {
  const open = jobs.filter(j => OPEN.includes(j.stage))
  let weighted = 0, estPart = 0
  for (const j of open) { const l = likelyOf(j, hist); if (!l) continue; const v = j.value * l.pct / 100; weighted += v; if (l.est) estPart += v }
  const t = today()
  return {
    pipeline_jobs: open.length,
    pipeline_value: open.reduce((a, j) => a + j.value, 0),
    weighted, estPart, estCount: open.filter(j => j.likely == null).length,
    active_value: jobs.filter(j => j.stage === 'Active').reduce((a, j) => a + j.value, 0),
    active_jobs: jobs.filter(j => j.stage === 'Active').length,
    overdue: open.filter(j => j.follow_up && j.follow_up < t).length,
  }
}

export const short = (n: number) => n >= 1e6 ? `$${(n / 1e6).toFixed(1)}M` : n >= 1e3 ? `$${Math.round(n / 1e3)}k` : `$${Math.round(n)}`

// CSV with estimates marked, so an export never passes off a guess as the owner's call
export function toCsv(jobs: BdJob[], hist: ReturnType<typeof historyRates>, owner: (id: string | null) => string) {
  const q = (v: unknown) => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }
  const head = ['Ref', 'Division', 'Stage', 'Client', 'Project', 'Value', 'Likely %', 'Likely is', 'Weighted', 'Owner', 'Last contact', 'Next step', 'Follow-up', 'Quote', 'Lost reason', 'Lost to']
  const rows = jobs.map(j => { const l = likelyOf(j, hist); return [j.ref, j.division, j.stage, j.clients?.name, j.project_name, j.value, l?.pct ?? '', l ? (l.est ? 'Estimate from history' : 'Set by owner') : 'Not set', l ? Math.round(j.value * l.pct / 100) : '', owner(j.owner_id), j.last_contact, j.next_step, j.follow_up, j.quotes?.quote_no, j.lost_reason, j.lost_to] })
  return [head, ...rows].map(r => r.map(q).join(',')).join('\n')
}
