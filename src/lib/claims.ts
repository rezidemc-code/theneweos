// Hire claims and invoices (AV, 6 Dec 2026). Pure maths, so it can be unit tested.
// A claim covers a period and holds lines: main works progress, approved variations, hire per tag, other.
// Hire is charged per tag from handover to the cleared dismantle, after the hire weeks already in the contract.
// Not yet recorded by ETA: whether hire is charged per day or per commenced week. EOS charges per day (days / 7)
// until that is confirmed, and every line can be edited before the claim is sent.

export type ClaimStatus = 'draft' | 'sent' | 'approved' | 'invoiced' | 'paid' | 'void'
export type LineKind = 'main' | 'variation' | 'hire' | 'other'
export interface ClaimLine {
  key: string; kind: LineKind; description: string
  qty: number | null; unit: string | null; rate: number | null; amount: number
  tag_id?: string | null; tag_no?: string | null; quote_id?: string | null
  from?: string | null; to?: string | null; note?: string | null
}
export interface Claim {
  id: string; claim_no: string; project_id: string; client_id: string | null
  period_from: string; period_to: string; status: ClaimStatus; lines: ClaimLine[]; amount: number
  approved_amount: number | null; client_ref: string | null; sent_on: string | null
  invoice_no: string | null; invoice_date: string | null; due_date: string | null
  paid_on: string | null; paid_amount: number | null; notes: string | null; void_reason: string | null
  created_at: string; created_by_name: string | null; updated_at?: string | null; deleted_at?: string | null
}
export interface HireTag {
  id: string; tag_no: string; location: string; status: string
  handed_over_on: string | null; erected_on: string | null; dismantled_on: string | null; hire_rate_wk: number | null
}

export const GST_PCT = 10
export const STATUS_LABEL: Record<ClaimStatus, [string, string, string]> = {
  draft: ['Draft', 't-info', '✎'], sent: ['Sent to client', 't-info', '➜'], approved: ['Approved', 't-ok', '✓'],
  invoiced: ['Invoiced', 't-warn', '$'], paid: ['Paid', 't-ok', '✓'], void: ['Void', 't-bad', '✕'],
}

const DAY = 864e5
const r2 = (v: number) => Math.round(v * 100) / 100
const d0 = (s: string) => Date.UTC(+s.slice(0, 4), +s.slice(5, 7) - 1, +s.slice(8, 10))
export const iso = (t: number) => new Date(t).toISOString().slice(0, 10)
export const addDays = (s: string, n: number) => iso(d0(s) + n * DAY)
/** Whole days from a to b, both counted. 0 if b is before a. */
export const daysIncl = (a: string, b: string) => Math.max(0, Math.round((d0(b) - d0(a)) / DAY) + 1)
let k = 0
const key = () => `l${Date.now().toString(36)}${(k++).toString(36)}`

export const hireStart = (t: Pick<HireTag, 'handed_over_on' | 'erected_on'>) => t.handed_over_on ?? t.erected_on ?? null

/**
 * Days of chargeable hire for one tag inside the claim period.
 * Hire runs from handover to the dismantle date (both counted). The first includedWeeks weeks are in the contract price.
 */
export function hireDays(t: HireTag, from: string, to: string, includedWeeks: number) {
  const start = hireStart(t)
  if (!start) return { onHire: 0, chargeable: 0, chargeFrom: null as string | null, chargeTo: null as string | null }
  const end = t.dismantled_on ?? to
  const a = start > from ? start : from, b = end < to ? end : to
  const onHire = daysIncl(a, b)
  const paidFrom = addDays(start, Math.max(0, Math.round(includedWeeks * 7)))
  const ca = paidFrom > a ? paidFrom : a
  const chargeable = onHire ? daysIncl(ca, b) : 0
  return { onHire, chargeable, chargeFrom: chargeable ? ca : null, chargeTo: chargeable ? b : null }
}

/** Weekly hire for a tag: the tag's own rate if set, else tonnes on its material list x hire per tonne week. */
export function weeklyHire(t: HireTag, tonnes: number, perTonneWk: number | null): number | null {
  if (t.hire_rate_wk != null) return Number(t.hire_rate_wk)
  if (!tonnes || perTonneWk == null) return null
  return r2(tonnes * perTonneWk)
}

export interface BuildInput {
  from: string; to: string
  main: { id: string; quote_no: string; total: number } | null
  builtPct: number
  variations: { id: string; quote_no: string; title: string; total: number }[]   // won variation quotes
  tags: HireTag[]
  tonnes: Map<string, number>          // tag id -> tonnes on its material list
  perTonneWk: number | null            // hire sell per tonne per week (rates card hire_tonnewk)
  includedWeeks: number                // hire weeks priced in the main works quote
  previous: Claim[]                    // earlier claims on this project (void ones are ignored)
}

/** What earlier claims (not void) already charged, per line kind and per quote. */
export function claimedBefore(previous: Claim[]) {
  let main = 0
  const byQuote = new Map<string, number>()
  for (const c of previous) {
    if (c.status === 'void' || c.deleted_at) continue
    for (const l of c.lines ?? []) {
      if (l.kind === 'main') main += Number(l.amount) || 0
      if (l.kind === 'variation' && l.quote_id) byQuote.set(l.quote_id, (byQuote.get(l.quote_id) ?? 0) + (Number(l.amount) || 0))
    }
  }
  return { main: r2(main), byQuote }
}

/** Earlier claims whose period overlaps this one, so hire is not charged twice. */
export const overlaps = (previous: Claim[], from: string, to: string) =>
  previous.filter(c => c.status !== 'void' && !c.deleted_at && c.period_from <= to && c.period_to >= from)

/** The suggested lines for a new claim. The office checks and edits them before sending. */
export function buildClaimLines(x: BuildInput): ClaimLine[] {
  const out: ClaimLine[] = []
  const before = claimedBefore(x.previous)
  if (x.main) {
    const toDate = r2(Number(x.main.total) * (x.builtPct / 100))
    const amount = r2(toDate - before.main)
    if (amount !== 0) out.push({ key: key(), kind: 'main', description: `Main works (${x.main.quote_no}), ${x.builtPct}% complete, less ${fmt(before.main)} claimed before`, qty: null, unit: null, rate: null, amount, quote_id: x.main.id })
  }
  for (const v of x.variations) {
    const left = r2(Number(v.total) - (before.byQuote.get(v.id) ?? 0))
    if (left > 0) out.push({ key: key(), kind: 'variation', description: `Variation ${v.quote_no}: ${v.title}`, qty: null, unit: null, rate: null, amount: left, quote_id: v.id })
  }
  for (const t of x.tags) {
    const h = hireDays(t, x.from, x.to, x.includedWeeks)
    if (!h.chargeable) continue
    const wk = weeklyHire(t, x.tonnes.get(t.id) ?? 0, x.perTonneWk)
    const qty = r2(h.chargeable / 7)
    out.push({
      key: key(), kind: 'hire', description: `Hire, tag ${t.tag_no} ${t.location}, ${h.chargeFrom} to ${h.chargeTo} (${h.chargeable} days)`,
      qty, unit: 'wk', rate: wk, amount: wk == null ? 0 : r2(qty * wk), tag_id: t.id, tag_no: t.tag_no, from: h.chargeFrom, to: h.chargeTo,
      note: wk == null ? 'No weekly rate: the tag has no material list. Set the tag\'s weekly hire or type the rate.' : null,
    })
  }
  return out
}

export const blankLine = (): ClaimLine => ({ key: key(), kind: 'other', description: '', qty: 1, unit: 'item', rate: null, amount: 0 })

/** Amount of a line: qty x rate when both are set, else the typed amount. */
export const lineAmount = (l: ClaimLine) => (l.qty != null && l.rate != null ? r2(l.qty * l.rate) : r2(Number(l.amount) || 0))

export function totals(lines: ClaimLine[]) {
  const ex = r2(lines.reduce((a, l) => a + lineAmount(l), 0))
  const gst = r2(ex * GST_PCT / 100)
  return { ex, gst, inc: r2(ex + gst) }
}

/** Claim number: job number, then C and a two digit running number on the job. */
export function nextClaimNo(jobNo: string, existing: string[]) {
  const n = existing.map(s => s.match(/-C(\d+)$/)?.[1]).filter(Boolean).map(Number)
  const next = (n.length ? Math.max(...n) : 0) + 1
  return `${jobNo}-C${String(next).padStart(2, '0')}`
}

/** Default period: the day after the last claim to today. First claim starts at the earliest hire or the given start. */
export function defaultPeriod(previous: Claim[], firstStart: string, today: string) {
  const live = previous.filter(c => c.status !== 'void' && !c.deleted_at).map(c => c.period_to).sort()
  const from = live.length ? addDays(live[live.length - 1], 1) : firstStart
  return { from: from > today ? today : from, to: today }
}

/** Money position across claims: claimed, invoiced, paid, owed and overdue. */
export function ledger(claims: Claim[], today: string) {
  let claimed = 0, invoiced = 0, paid = 0, overdue = 0, overdueN = 0, drafts = 0
  for (const c of claims) {
    if (c.status === 'void' || c.deleted_at) continue
    const amt = Number(c.approved_amount ?? c.amount) || 0
    if (c.status === 'draft') { drafts += amt; continue }
    claimed += amt
    if (c.status === 'invoiced' || c.status === 'paid') invoiced += amt
    if (c.status === 'paid') paid += Number(c.paid_amount ?? amt) || 0
    if (c.status === 'invoiced' && c.due_date && c.due_date < today) { overdue += amt; overdueN++ }
  }
  return { claimed: r2(claimed), invoiced: r2(invoiced), paid: r2(paid), owed: r2(invoiced - paid), overdue: r2(overdue), overdueN, drafts: r2(drafts) }
}

function fmt(v: number) { return v.toLocaleString('en-AU', { style: 'currency', currency: 'AUD' }) }

// ---------------------------------------------------------------- actual hire cost
/** A change in tonnes on site on a date (+ delivered, - returned or moved away). */
export interface MassMove { on: string; kg: number }
/**
 * Tonne weeks of material on site from the moves up to a date, and the cost at a cost per tonne week.
 * Material counts from the day it lands to the day it leaves.
 */
export function tonneWeeks(moves: MassMove[], until: string) {
  const ms = [...moves].filter(m => m.on <= until).sort((a, b) => a.on.localeCompare(b.on))
  let kg = 0, tw = 0
  for (let i = 0; i < ms.length; i++) {
    kg += ms[i].kg
    const next = ms[i + 1]?.on ?? addDays(until, 1)
    const days = Math.max(0, Math.round((d0(next) - d0(ms[i].on)) / DAY))
    tw += Math.max(0, kg) / 1000 * days / 7
  }
  return r2(tw)
}
