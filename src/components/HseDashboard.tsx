// HSE dashboard (AV, 6 Dec 2026: "heaps of graphs, TRIFR for different periods").
// TRIFR = recordable injuries x 1,000,000 / hours worked. LTIFR the same with lost time injuries.
// Recordable here means an incident whose treatment was Medical treatment, Lost time or Hospital (the incident
// form has no restricted work or fatality option yet). Hours worked come from management, month by month:
// EOS has no timesheets, so it never guesses them. A period missing any month's hours shows no rate.
import { useMemo, useState } from 'react'
import { supabase, type Role } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'
import { Bars, HBars, Kpi, Line } from './BizCharts'

interface S { id: string; ref: string; kind: string; category: string | null; severity: string | null; risk: string | null; status: string; occurred_at: string | null; raised_at: string; project_id: string | null; projects?: { job_no: string; name: string } | null }
interface A { id: string; status: string; due_on: string | null; control_type?: string | null }
interface H { month: string; hours: number; source: string | null; entered_by_name: string | null }

const RECORDABLE = new Set(['Medical treatment', 'Lost time', 'Hospital'])
const LOST = new Set(['Lost time'])
const ym = (d: Date) => `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}`
const when = (i: S) => new Date(i.occurred_at ?? i.raised_at)
const monthStart = (d: Date) => new Date(d.getFullYear(), d.getMonth(), 1)
const addMonths = (d: Date, n: number) => new Date(d.getFullYear(), d.getMonth() + n, 1)
const label = (d: Date) => d.toLocaleDateString('en-AU', { month: 'short' })
const rate = (n: number, h: number | null) => (h && h > 0 ? (n * 1e6) / h : null)

export function HseDashboard({ role }: { role: Role | null }) {
  const [tick, setTick] = useState(0)
  const since = addMonths(monthStart(new Date()), -24)
  const items = useQuery<S[]>(() => supabase.from('safety_items').select('id,ref,kind,category,severity,risk,status,occurred_at,raised_at,project_id,projects(job_no,name)').gte('raised_at', since.toISOString()).order('raised_at', { ascending: false }).limit(5000), [tick])
  const acts = useQuery<A[]>(() => supabase.from('corrective_actions').select('id,status,due_on,control_type'), [tick])
  const hours = useQuery<H[]>(() => supabase.from('hse_hours').select('*').gte('month', since.toLocaleDateString('en-CA')).order('month'), [tick])
  const all = items.data ?? []

  const m = useMemo(() => {
    const now = new Date(), cur = monthStart(now)
    const hMap = new Map((hours.data ?? []).map(h => [h.month.slice(0, 7), Number(h.hours)]))
    const inc = all.filter(i => i.kind === 'incident')
    const rec = inc.filter(i => RECORDABLE.has(i.severity ?? ''))
    const lti = inc.filter(i => LOST.has(i.severity ?? ''))
    // a period is [from month, to month] inclusive; hours only count if every month has them
    const period = (from: Date, to: Date) => {
      const months: string[] = []; for (let d = from; d <= to; d = addMonths(d, 1)) months.push(ym(d))
      const missing = months.filter(k => !hMap.has(k))
      const h = missing.length ? null : months.reduce((a, k) => a + (hMap.get(k) ?? 0), 0)
      const inP = (i: S) => months.includes(ym(when(i)))
      const r = rec.filter(inP).length, l = lti.filter(inP).length
      return { r, l, h, missing, trifr: rate(r, h), ltifr: rate(l, h) }
    }
    const fyStart = new Date(now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1, 6, 1)
    const qStart = new Date(now.getFullYear(), Math.floor(now.getMonth() / 3) * 3, 1)
    const periods = [
      { key: 'This month', p: period(cur, cur) },
      { key: 'This quarter', p: period(qStart, cur) },
      { key: 'Financial year to date', p: period(fyStart, cur) },
      { key: 'Rolling 12 months', p: period(addMonths(cur, -11), cur) },
    ]
    const months12 = Array.from({ length: 12 }, (_, i) => addMonths(cur, i - 11))
    const trend = months12.map(d => ({ d, p: period(addMonths(d, -11), d) }))
    const count = (kind: string, d: Date) => all.filter(i => i.kind === kind && ym(when(i)) === ym(d)).length
    const lastRec = rec.map(when).sort((a, b) => b.getTime() - a.getTime())[0]
    const tally = (list: string[]) => { const t = new Map<string, number>(); for (const x of list) t.set(x, (t.get(x) ?? 0) + 1); return [...t].map(([label, v]) => ({ label, v })).sort((a, b) => b.v - a.v) }
    const yearAgo = addMonths(cur, -11)
    const recent = all.filter(i => when(i) >= yearAgo)
    const today = now.toLocaleDateString('en-CA')
    const A = acts.data ?? []
    const byProject = new Map<string, { name: string; pre: number; t5: number; hz: number; inc: number; rec: number }>()
    for (const i of recent) {
      if (!i.projects) continue
      const k = i.projects.job_no, x = byProject.get(k) ?? { name: i.projects.name, pre: 0, t5: 0, hz: 0, inc: 0, rec: 0 }
      if (i.kind === 'prestart') x.pre++; if (i.kind === 'take5') x.t5++; if (i.kind === 'hazard') x.hz++
      if (i.kind === 'incident') { x.inc++; if (RECORDABLE.has(i.severity ?? '')) x.rec++ }
      byProject.set(k, x)
    }
    return {
      periods, hMap, months12,
      trend: trend.map(({ d, p }) => ({ label: label(d), v: p.trifr == null ? 0 : Math.round(p.trifr * 10) / 10, known: p.trifr != null })),
      incByMonth: months12.map(d => ({ label: label(d), a: inc.filter(i => ym(when(i)) === ym(d) && RECORDABLE.has(i.severity ?? '')).length, b: inc.filter(i => ym(when(i)) === ym(d) && !RECORDABLE.has(i.severity ?? '')).length })),
      leading: months12.slice(-6).map(d => ({ label: label(d), pre: count('prestart', d), t5: count('take5', d), hz: count('hazard', d) })),
      daysSince: lastRec ? Math.max(0, Math.floor((now.getTime() - lastRec.getTime()) / 864e5)) : null,
      treatment: tally(recent.filter(i => i.kind === 'incident').map(i => i.severity ?? 'Not recorded')),
      incTypes: tally(recent.filter(i => i.kind === 'incident').flatMap(i => (i.category ?? 'Not recorded').split(', '))),
      hzCats: tally(recent.filter(i => i.kind === 'hazard').flatMap(i => (i.category ?? 'Not recorded').split(', '))).slice(0, 10),
      risk: ['Extreme', 'High', 'Medium', 'Low'].map(r => ({ label: r, v: recent.filter(i => i.kind === 'hazard' && i.risk === r).length })),
      controls: tally(A.map(a => a.control_type ?? 'Not recorded')),
      actOpen: A.filter(a => a.status === 'open').length,
      actOverdue: A.filter(a => a.status === 'open' && a.due_on && a.due_on < today).length,
      actClosed: A.filter(a => a.status !== 'open').length,
      projects: [...byProject].sort((a, b) => b[1].pre + b[1].t5 + b[1].hz - (a[1].pre + a[1].t5 + a[1].hz)).slice(0, 12),
      nearMiss: recent.filter(i => i.kind === 'incident' && (i.category ?? '').includes('Near miss')).length,
      recYear: recent.filter(i => i.kind === 'incident' && RECORDABLE.has(i.severity ?? '')).length,
      hzYear: recent.filter(i => i.kind === 'hazard').length,
    }
  }, [all, acts.data, hours.data])

  if (items.error || acts.error) return <div className="card t-bad">✕ Could not load: {items.error ?? acts.error}</div>
  if (!items.data) return <div className="card muted">Loading the numbers…</div>
  const fmt = (v: number | null) => (v == null ? '-' : v.toFixed(1))
  const missingTrend = m.trend.filter(t => !t.known).length
  return <>
    <h2 style={{ marginBottom: 8 }}>TRIFR</h2>
    <div className="grid g4" style={{ marginBottom: 12 }}>
      {m.periods.map(({ key, p }) => <div key={key} className="card">
        <div className={`kpi num ${p.trifr == null ? 'muted' : p.trifr === 0 ? 't-ok' : 't-warn'}`}>{p.trifr === 0 && <span aria-hidden="true">✓ </span>}{fmt(p.trifr)}</div>
        <p className="small"><b>{key}</b></p>
        <p className="muted small">{p.r} recordable · {p.h == null ? <span className="t-warn">! hours missing for {p.missing.length} month{p.missing.length === 1 ? '' : 's'}</span> : `${Math.round(p.h).toLocaleString('en-AU')} h`}</p>
        <p className="muted small">LTIFR {fmt(p.ltifr)} · {p.l} lost time</p>
      </div>)}
    </div>
    <div className="grid g4" style={{ marginBottom: 12 }}>
      <Kpi v={m.daysSince == null ? 'None recorded' : `${m.daysSince} days`} l="Since the last recordable injury" tone={m.daysSince == null || m.daysSince > 30 ? 't-ok' : 't-warn'} />
      <Kpi v={String(m.recYear)} l="Recordable injuries, last 12 months" tone={m.recYear ? 't-warn' : 't-ok'} icon={m.recYear ? '!' : '✓'} />
      <Kpi v={String(m.nearMiss)} l="Near misses reported, last 12 months" />
      <Kpi v={`${m.actOpen} · ${m.actOverdue}`} l="Corrective actions open · overdue" tone={m.actOverdue ? 't-bad' : ''} icon={m.actOverdue ? '!' : ''} />
    </div>
    <div className="mb-grid">
      <div className="card"><h2>TRIFR, rolling 12 months</h2>
        <p className="small muted">Each point is the 12 months to that month.{missingTrend ? ` ${missingTrend} of 12 point${missingTrend === 1 ? '' : 's'} left off: hours are missing for a month inside them.` : ''}</p>
        {m.trend.some(t => t.known) ? <Line data={m.trend.filter(t => t.known)} /> : <p className="small t-warn" style={{ marginTop: 12 }}>! Enter hours worked below to see the trend.</p>}</div>
      <div className="card"><h2>Incidents by month</h2><Bars data={m.incByMonth} fmt={n => String(n)} two={['Recordable', 'Not recordable (first aid, none, near miss)']} /></div>
      <div className="card"><h2>Leading indicators</h2><p className="small muted">Pre-starts, Take 5s and hazards reported, last 6 months.</p>
        <table className="small"><thead><tr><th>Month</th><th style={{ textAlign: 'right' }}>Pre-starts</th><th style={{ textAlign: 'right' }}>Take 5s</th><th style={{ textAlign: 'right' }}>Hazards</th></tr></thead>
          <tbody>{m.leading.map(r => <tr key={r.label}><td>{r.label}</td><td className="num" style={{ textAlign: 'right' }}>{r.pre}</td><td className="num" style={{ textAlign: 'right' }}>{r.t5}</td><td className="num" style={{ textAlign: 'right' }}>{r.hz}</td></tr>)}</tbody></table>
        <Bars data={m.leading.map(r => ({ label: r.label, a: r.pre + r.t5, b: r.hz }))} fmt={n => String(n)} two={['Pre-starts and Take 5s', 'Hazards reported']} height={120} /></div>
      <div className="card"><h2>Hazards by category</h2><p className="small muted">Last 12 months.</p><HBars data={m.hzCats} fmt={n => String(n)} /></div>
      <div className="card"><h2>Hazard risk</h2><p className="small muted">Last 12 months, by risk rating.</p><HBars data={m.risk} fmt={n => String(n)} /></div>
      <div className="card"><h2>Incident types</h2><p className="small muted">Last 12 months.</p><HBars data={m.incTypes} fmt={n => String(n)} /></div>
      <div className="card"><h2>Injury treatment</h2><p className="small muted">Last 12 months. Medical treatment, Lost time and Hospital count as recordable.</p><HBars data={m.treatment} fmt={n => String(n)} /></div>
      <div className="card"><h2>Corrective actions</h2>
        <HBars data={[{ label: '✓ Closed', v: m.actClosed }, { label: '● Open, on time', v: m.actOpen - m.actOverdue }, { label: '! Overdue', v: m.actOverdue }]} fmt={n => String(n)} />
        <p className="small muted" style={{ marginTop: 10 }}>By control type</p><HBars data={m.controls} fmt={n => String(n)} /></div>
      <div className="card"><h2>By project, last 12 months</h2>
        <table className="small"><thead><tr><th>Job</th><th style={{ textAlign: 'right' }}>Pre-starts</th><th style={{ textAlign: 'right' }}>Take 5s</th><th style={{ textAlign: 'right' }}>Hazards</th><th style={{ textAlign: 'right' }}>Incidents</th></tr></thead>
          <tbody>{m.projects.map(([k, x]) => <tr key={k}><td><a href={`#/project/${k}`}>{k}</a> <span className="muted">{x.name}</span></td><td className="num" style={{ textAlign: 'right' }}>{x.pre}</td><td className="num" style={{ textAlign: 'right' }}>{x.t5}</td><td className="num" style={{ textAlign: 'right' }}>{x.hz}</td><td className={`num ${x.rec ? 't-bad' : ''}`} style={{ textAlign: 'right' }}>{x.inc}{x.rec ? ` (${x.rec} rec.)` : ''}</td></tr>)}
            {m.projects.length === 0 && <tr><td colSpan={5} className="muted">No project records yet.</td></tr>}</tbody></table></div>
    </div>
    <HoursCard role={role} have={m.hMap} months={m.months12} onSaved={() => setTick(t => t + 1)} />
  </>
}

// Management enters hours worked each month (from payroll or timesheets)
function HoursCard({ role, have, months, onSaved }: { role: Role | null; have: Map<string, number>; months: Date[]; onSaved: () => void }) {
  const can = role === 'admin' || role === 'management'
  const [edit, setEdit] = useState<Record<string, string>>({})
  const [source, setSource] = useState('Payroll')
  const [msg, setMsg] = useState<string | null>(null)
  const list = [...months].reverse()
  const save = async () => {
    const rows = Object.entries(edit).filter(([, v]) => v.trim() !== '').map(([k, v]) => ({ month: `${k}-01`, hours: Number(v), source: source.trim() || null }))
    if (rows.some(r => !(r.hours >= 0))) return setMsg('✕ Hours must be a number.')
    const r = await supabase.from('hse_hours').upsert(rows, { onConflict: 'month' })
    setMsg(r.error ? `✕ ${r.error.message}` : `✓ Saved ${rows.length} month${rows.length === 1 ? '' : 's'}.`)
    if (!r.error) { setEdit({}); onSaved() }
  }
  return <div className="card" style={{ marginTop: 12 }}>
    <h2>Hours worked</h2>
    <p className="small muted">TRIFR needs the hours worked by everyone each month, from payroll or timesheets. EOS does not have timesheets, so it does not guess. {can ? 'Enter or correct a month below.' : 'Management enters these.'}</p>
    <div style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fill,minmax(150px,1fr))', marginTop: 10 }}>
      {list.map(d => { const k = ym(d), h = have.get(k)
        return <label key={k} className="small">{d.toLocaleDateString('en-AU', { month: 'short', year: 'numeric' })}{h == null && <span className="t-warn"> · ! missing</span>}
          {can ? <input className="field num" type="number" min={0} step="any" placeholder={h == null ? 'Hours' : String(h)} value={edit[k] ?? ''} onChange={e => setEdit(x => ({ ...x, [k]: e.target.value }))} />
            : <div className="num">{h == null ? '-' : h.toLocaleString('en-AU')}</div>}</label> })}
    </div>
    {can && <div style={{ display: 'flex', gap: 8, alignItems: 'end', marginTop: 10, flexWrap: 'wrap' }}>
      <label className="small">Where the hours came from<input className="field" value={source} onChange={e => setSource(e.target.value)} /></label>
      <button className="btn primary" disabled={!Object.values(edit).some(v => v.trim())} onClick={save}>Save hours</button>
      {msg && <span className={`small ${msg.startsWith('✓') ? 't-ok' : 't-bad'}`} role="status">{msg}</span>}
    </div>}
  </div>
}
