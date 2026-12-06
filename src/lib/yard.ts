const zipLib = async () => (await import('jszip')).default
import { supabase } from './supabase'
import type { MassMove } from './claims'

// Yard logic. Stock codes, unit kg, ticket cells and truck load sizes come from the ETA estimating plugin
// (eta-ringlock-stock.json, EIRE-Picking-Slip-template.xlsm, rates.json transport_calculator).

export interface Stock {
  code: string; description: string; unit_mass_kg: number | null; category: string | null; size: string | null; rack_qty: number | null
  ticket_cell: string | null; ticket_col: number | null; sort: number | null; active: boolean; counted: boolean; counted_at: string | null; yard_qty: number
}
export interface Line { id?: string; request_id?: string; item_code: string; qty_requested: number; qty_picked: number | null; qty_returned: number | null; note: string | null }
export type Kind = 'order' | 'return' | 'transfer'
export type Status = 'requested' | 'approved' | 'picking' | 'picked' | 'en_route' | 'delivered' | 'cancelled'
export interface Request {
  id: string; ref: string; kind: Kind; project_id: string; to_project_id: string | null; client_id: string | null; status: Status; stage: number
  needed_on: string | null; site: string | null; notes: string | null; quote_no: string | null; truck: string | null
  raised_by_name: string | null; approved_by_name: string | null; picked_by_name: string | null
  created_at: string; picked_at: string | null; dispatched_at: string | null; delivered_at: string | null
  material_request_lines?: Line[]
}
export interface Load {
  id?: string; request_id: string; load_no: number; truck: string; mass_kg: number; lines: LoadLine[]
  driver_name: string | null; yard_signed_by: string | null; site_signed_by: string | null; dispatched_at: string | null; delivered_at: string | null
  deliver_on?: string | null; deliver_time?: string | null
}
export interface LoadLine { code: string; description: string; group: string; qty: number; unit_kg: number | null; kg: number | null }

// Truck load sizes, rates.json business_rules.transport_calculator.trucks.<name>.load_size_t
export const TRUCKS: Record<string, { label: string; t: number }> = {
  hiab_10t: { label: '10 t hiab', t: 8 },
  truck_3t: { label: '3 t truck', t: 2.5 },
}

// Erection order, eta-logistics loading rules: base kit, lift steel, decks and handrails, access, ties, other
export const GROUPS = ['Base kit', 'Lift steel', 'Decks and handrails', 'Access', 'Ties', 'Other']
const BASE = ['soleboard', 'sole board', 'base plate', 'base jack', 'screwjack', 'base collar', 'starter', 'packing']
const ACCESS = ['ladder', 'stair', 'gate', 'stringer', 'landing']
const TIES = ['tie', 'coupler', 'tube', 'clamp', 'anchor']
const DECK = ['plank', 'deck', 'lapper', 'toeboard', 'toe board', 'guardrail', 'handrail', 'infill', 'kickboard', 'mesh', 'filler']
const LIFT = ['standard', 'ledger', 'transom', 'brace', 'bracket', 'hop-up', 'truss', 'girder', 'spigot']
export function erectionGroup(s: Pick<Stock, 'description' | 'category'> | undefined): number {
  const t = (s?.description ?? '').toLowerCase()
  for (const [g, words] of [[1, BASE], [4, ACCESS], [5, TIES], [3, DECK], [2, LIFT]] as const) if (words.some(w => t.includes(w))) return g
  const c = (s?.category ?? '').toLowerCase()
  if (c.includes('base equipment')) return 1
  if (c.includes('ringlock steel')) return 2
  if (c.includes('plank') || c.includes('toeboard')) return 3
  return 6
}

export const qtyOut = (l: Line) => l.qty_picked ?? l.qty_requested
export const qtyBack = (l: Line) => l.qty_returned ?? l.qty_picked ?? l.qty_requested

// Pack lines onto trucks in erection order, whole pieces, up to the load size. Base kit goes on load 1.
export function planLoads(lines: Line[], stock: Map<string, Stock>, truck: string, requestId: string): { loads: Load[]; unweighed: string[]; note: string | null } {
  const cap = (TRUCKS[truck]?.t ?? 8) * 1000
  const rows = lines.filter(l => qtyOut(l) > 0).map(l => {
    const s = stock.get(l.item_code)
    return { l, s, g: erectionGroup(s), kg: s?.unit_mass_kg ?? null }
  }).sort((a, b) => a.g - b.g || (a.s?.sort ?? 999) - (b.s?.sort ?? 999) || a.l.item_code.localeCompare(b.l.item_code))
  const loads: Load[] = []
  let cur: Load | null = null
  const fresh = () => { const x: Load = { request_id: requestId, load_no: loads.length + 1, truck, mass_kg: 0, lines: [], driver_name: null, yard_signed_by: null, site_signed_by: null, dispatched_at: null, delivered_at: null }; loads.push(x); return x }
  const put = (ld: Load, r: typeof rows[number], n: number) => {
    const kg = r.kg == null ? null : Math.round(r.kg * n * 100) / 100
    ld.lines.push({ code: r.l.item_code, description: r.s?.description ?? r.l.item_code, group: GROUPS[r.g - 1], qty: n, unit_kg: r.kg, kg })
    ld.mass_kg = Math.round((ld.mass_kg + (kg ?? 0)) * 100) / 100
  }
  const unweighed: string[] = []
  for (const r of rows) {
    let q = qtyOut(r.l)
    if (r.kg == null || r.kg <= 0) { unweighed.push(r.l.item_code); cur = cur ?? fresh(); put(cur, r, q); continue }
    if (r.kg > cap) throw new Error(`One ${r.l.item_code} weighs ${r.kg} kg, more than the ${TRUCKS[truck].label} load size.`)
    while (q > 0) {
      cur = cur ?? fresh()
      const fit = Math.floor((cap - cur.mass_kg + 1e-6) / r.kg)
      if (fit >= q) { put(cur, r, q); q = 0 }
      else if (fit > 0) { put(cur, r, fit); q -= fit; cur = null }
      else cur = null
    }
  }
  const total = loads.reduce((a, l) => a + l.mass_kg, 0)
  const expected = total > 0 ? Math.max(1, Math.ceil(total / cap - 1e-9)) : loads.length
  const note = loads.length !== expected ? `${loads.length} loads against ${expected} by mass alone: the yard loads whole pieces in erection order, so space is left where the next piece did not fit.` : null
  return { loads, unweighed, note }
}

// Material on site: delivered orders and transfers in, received returns and transfers out. Split by client.
export type OnSite = Map<string, Map<string, number>> // client id -> code -> qty
export function onSite(projectId: string, reqs: Request[], projectClient: string): OnSite {
  const out: OnSite = new Map()
  const add = (client: string, code: string, n: number) => {
    const m = out.get(client) ?? new Map<string, number>(); m.set(code, (m.get(code) ?? 0) + n); out.set(client, m)
  }
  for (const r of reqs) {
    if (r.status !== 'delivered') continue
    const client = r.client_id ?? projectClient
    for (const l of r.material_request_lines ?? []) {
      if (r.kind === 'order' && r.project_id === projectId) add(client, l.item_code, qtyOut(l))
      if (r.kind === 'return' && r.project_id === projectId) add(client, l.item_code, -qtyBack(l))
      if (r.kind === 'transfer' && r.project_id === projectId) add(client, l.item_code, -qtyOut(l))
      if (r.kind === 'transfer' && r.to_project_id === projectId) add(client, l.item_code, qtyOut(l))
    }
  }
  for (const [c, m] of out) { for (const [k, v] of m) if (v === 0) m.delete(k); if (!m.size) out.delete(c) }
  return out
}

const perthDay = (s: string) => new Date(s).toLocaleDateString('en-CA', { timeZone: 'Australia/Perth' })

/** Tonnes on and off this project by date, from delivered orders, returns and transfers (same rules as material on site). */
export function massMoves(projectId: string, reqs: Request[], mass: Map<string, number>): MassMove[] {
  const out: MassMove[] = []
  for (const r of reqs) {
    if (r.status !== 'delivered' || !r.delivered_at) continue
    const on = perthDay(r.delivered_at)
    const kg = (f: (l: NonNullable<Request['material_request_lines']>[number]) => number) => (r.material_request_lines ?? []).reduce((a, l) => a + f(l) * (mass.get(l.item_code) ?? 0), 0)
    if (r.kind === 'order' && r.project_id === projectId) out.push({ on, kg: kg(qtyOut) })
    if (r.kind === 'return' && r.project_id === projectId) out.push({ on, kg: -kg(qtyBack) })
    if (r.kind === 'transfer' && r.project_id === projectId) out.push({ on, kg: -kg(qtyOut) })
    if (r.kind === 'transfer' && r.to_project_id === projectId) out.push({ on, kg: kg(qtyOut) })
  }
  return out
}

// Material out on hire across every project, by code
export function onHire(reqs: Request[]): Map<string, number> {
  const m = new Map<string, number>()
  for (const r of reqs) {
    if (r.status !== 'delivered' || r.kind === 'transfer') continue
    for (const l of r.material_request_lines ?? []) m.set(l.item_code, (m.get(l.item_code) ?? 0) + (r.kind === 'order' ? qtyOut(l) : -qtyBack(l)))
  }
  return m
}

// ---------------------------------------------------------------- ETA picking slip (.xlsm)
export const TEMPLATE_PATH = 'templates/EIRE-Picking-Slip-template.xlsm'
const HEADER = { quote: 'G1', job_no: 'G2', customer: 'L1', site: 'L2', date: 'L3' }
const esc = (s: string) => s.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;').replace(/"/g, '&quot;')
function setCell(xml: string, ref: string, value: string | number | null): string {
  const rx = new RegExp(`<c r="${ref}"([^>]*?)(?:/>|>([\\s\\S]*?)</c>)`)
  const m = rx.exec(xml)
  if (!m) throw new Error(`Cell ${ref} is not in the picking slip template. The template has changed.`)
  const attrs = m[1].replace(/\s+t="\w+"/, '')
  const next = value == null || value === '' ? `<c r="${ref}"${attrs}/>`
    : typeof value === 'number' ? `<c r="${ref}"${attrs}><v>${value}</v></c>`
      : `<c r="${ref}"${attrs} t="inlineStr"><is><t xml:space="preserve">${esc(value)}</t></is></c>`
  return xml.slice(0, m.index) + next + xml.slice(m.index + m[0].length)
}
const excelDate = (d: string) => Math.round((Date.parse(d + 'T00:00:00Z') - Date.UTC(1899, 11, 30)) / 86400000)

export async function pickingSlip(picks: { code: string; qty: number }[], stock: Map<string, Stock>, header: { quote?: string; job_no: string; customer: string; site: string; date: string }) {
  const dl = await supabase.storage.from('project-files').download(TEMPLATE_PATH)
  if (dl.error || !dl.data) throw new Error('The picking slip template is not uploaded yet. Upload it under Yard, Stock.')
  const zip = await (await zipLib()).loadAsync(await dl.data.arrayBuffer())
  const s1f = zip.file('xl/worksheets/sheet1.xml'), wbf = zip.file('xl/workbook.xml')
  if (!s1f || !wbf) throw new Error('The template does not look like the ETA picking slip.')
  let s1 = await s1f.async('string')
  let wb = await wbf.async('string')
  const notOnTicket: { code: string; qty: number }[] = []
  const totals = new Map<string, number>()
  for (const p of picks) totals.set(p.code, (totals.get(p.code) ?? 0) + p.qty)
  for (const [code, qty] of totals) {
    const cell = stock.get(code)?.ticket_cell
    if (!cell || qty <= 0) { if (qty > 0) notOnTicket.push({ code, qty }); continue }
    s1 = setCell(s1, cell, qty)
  }
  s1 = setCell(s1, HEADER.quote, header.quote ?? '')
  s1 = setCell(s1, HEADER.job_no, header.job_no)
  s1 = setCell(s1, HEADER.customer, header.customer)
  s1 = setCell(s1, HEADER.site, header.site)
  s1 = setCell(s1, HEADER.date, header.date ? excelDate(header.date) : null)
  // Excel recalculates every total and the Quantify Import sheet when the slip opens
  const calc = /<calcPr\b[^>]*\/>/.exec(wb)
  wb = calc ? wb.replace(calc[0], calc[0].replace(/\s+fullCalcOnLoad="\w+"/, '').replace(/\s*\/>$/, ' fullCalcOnLoad="1"/>')) : wb.replace('</workbook>', '<calcPr fullCalcOnLoad="1"/></workbook>')
  zip.file('xl/worksheets/sheet1.xml', s1)
  zip.file('xl/workbook.xml', wb)
  const blob = await zip.generateAsync({ type: 'blob', compression: 'DEFLATE', mimeType: 'application/vnd.ms-excel.sheet.macroEnabled.12' })
  return { blob, notOnTicket }
}

// ---------------------------------------------------------------- plain Excel (.xlsx) and CSV
export async function xlsx(sheet: string, rows: (string | number | null)[][]) {
  const col = (i: number) => { let s = ''; i++; while (i) { const m = (i - 1) % 26; s = String.fromCharCode(65 + m) + s; i = Math.floor((i - 1) / 26) } return s }
  const body = rows.map((r, ri) => `<row r="${ri + 1}">${r.map((v, ci) => {
    const ref = `${col(ci)}${ri + 1}`
    if (v == null || v === '') return ''
    return typeof v === 'number' ? `<c r="${ref}"${ri === 0 ? ' s="1"' : ''}><v>${v}</v></c>` : `<c r="${ref}" t="inlineStr"${ri === 0 ? ' s="1"' : ''}><is><t xml:space="preserve">${esc(v)}</t></is></c>`
  }).join('')}</row>`).join('')
  const z = new (await zipLib())()
  z.file('[Content_Types].xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/></Types>')
  z.file('_rels/.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>')
  z.file('xl/workbook.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="${esc(sheet.slice(0, 31))}" sheetId="1" r:id="rId1"/></sheets></workbook>`)
  z.file('xl/_rels/workbook.xml.rels', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/></Relationships>')
  z.file('xl/styles.xml', '<?xml version="1.0" encoding="UTF-8" standalone="yes"?><styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><fonts count="2"><font><sz val="11"/><name val="Calibri"/></font><font><b/><sz val="11"/><name val="Calibri"/></font></fonts><fills count="2"><fill><patternFill patternType="none"/></fill><fill><patternFill patternType="gray125"/></fill></fills><borders count="1"><border/></borders><cellStyleXfs count="1"><xf/></cellStyleXfs><cellXfs count="2"><xf/><xf fontId="1" applyFont="1"/></cellXfs></styleSheet>')
  z.file('xl/worksheets/sheet1.xml', `<?xml version="1.0" encoding="UTF-8" standalone="yes"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetViews><sheetView workbookViewId="0"><pane ySplit="1" topLeftCell="A2" activePane="bottomLeft" state="frozen"/></sheetView></sheetViews><sheetData>${body}</sheetData></worksheet>`)
  return z.generateAsync({ type: 'blob', mimeType: 'application/vnd.openxmlformats-officedocument.spreadsheetml.sheet' })
}
export const csv = (rows: (string | number | null)[][]) =>
  new Blob(['﻿' + rows.map(r => r.map(v => { const s = v == null ? '' : String(v); return /[",\n]/.test(s) ? `"${s.replace(/"/g, '""')}"` : s }).join(',')).join('\r\n')], { type: 'text/csv' })
export function save(blob: Blob, name: string) {
  const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = name
  document.body.appendChild(a); a.click(); a.remove(); setTimeout(() => URL.revokeObjectURL(a.href), 5000)
}
export const kg = (n: number) => `${n.toLocaleString('en-AU', { maximumFractionDigits: 1 })} kg`
export const tonnes = (n: number) => `${(n / 1000).toLocaleString('en-AU', { minimumFractionDigits: 2, maximumFractionDigits: 2 })} t`
