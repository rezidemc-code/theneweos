// Commercial section (AV, 6 Dec 2026): MoneyBags dashboard ("lots of graphs and tools") for management,
// and the Work Record Register with filters by site, date, person filling and client for the office.
import { useMemo, useState } from 'react'
import { supabase, type Role } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'
import { money } from '../lib/format'
import { csv, save, xlsx } from '../lib/yard'
import { marginOnSell, sellFrom, OVERHEAD_PCT } from '../lib/quoteCalc'

interface Q { id: string; quote_no: string; client_id: string | null; project_id: string | null; title: string; status: string; total: number | null; sent_on: string | null; created_at: string; kind: string; is_variation: boolean; created_by_name: string | null; clients?: { name: string } | null }
interface P { id: string; job_no: string; name: string; client_id: string; status: string; contract_value: number | null; approved_variations: number | null; built_pct: number | null; division: string | null; clients?: { name: string } | null; sites?: { id: string; name: string; town: string | null } | null }
interface W { id: string; ref: string | null; project_id: string; kind: string; description: string; hours: number | null; value: number | null; priced: boolean; worked_on: string; created_by_name: string | null; created_at: string }

const isMgmt = (r: Role | null) => r === 'admin' || r === 'management'
const isOffice = (r: Role | null) => isMgmt(r) || r === 'contract_admin'
const num = (v: unknown) => Number(v ?? 0) || 0
const k$ = (n: number) => (Math.abs(n) >= 1e6 ? `$${(n / 1e6).toFixed(2)}m` : Math.abs(n) >= 1e3 ? `$${Math.round(n / 1e3)}k` : `$${Math.round(n)}`)
const ym = (d: string) => d.slice(0, 7)
const LIVE = ['awarded', 'mobilising', 'active', 'on_hold', 'demobilising']

export function CommercialPage({ sub, role }: { sub?: string; role: Role | null }) {
  if (!isOffice(role)) return <main><div className="card">The commercial section is for the office.</div></main>
  const tab = sub === 'work-records' || !isMgmt(role) ? 'work' : 'money'
  return (
    <main>
      <div className="head"><div><h1>Commercial</h1><p className="muted small">Money in, money coming, and the work that makes it.</p></div></div>
      <div className="chips" role="tablist" style={{ marginBottom: 16 }}>
        {isMgmt(role) && <a role="tab" aria-selected={tab === 'money'} className={`chip ${tab === 'money' ? 'on' : ''}`} href="#/commercial" style={{ display: 'inline-flex', alignItems: 'center' }}>MoneyBags</a>}
        <a role="tab" aria-selected={tab === 'work'} className={`chip ${tab === 'work' ? 'on' : ''}`} href="#/commercial/work-records" style={{ display: 'inline-flex', alignItems: 'center' }}>Work Record Register</a>
      </div>
      {tab === 'money' ? <MoneyBags /> : <WorkRegister />}
    </main>
  )
}

// ---------------------------------------------------------------- charts (plain SVG, colour plus words)
function Bars({ data, height = 180, fmt = k$, two }: { data: { label: string; a: number; b?: number }[]; height?: number; fmt?: (n: number) => string; two?: [string, string] }) {
  const max = Math.max(1, ...data.map(d => Math.max(d.a, d.b ?? 0)))
  const w = 100 / Math.max(1, data.length)
  return (
    <div>
      <svg viewBox={`0 0 100 ${height / 3}`} preserveAspectRatio="none" style={{ width: '100%', height }} role="img" aria-label={data.map(d => `${d.label} ${fmt(d.a)}${d.b != null ? ` / ${fmt(d.b)}` : ''}`).join(', ')}>
        {data.map((d, i) => { const h = height / 3 - 2, ha = (d.a / max) * h, hb = ((d.b ?? 0) / max) * h, bw = two ? w * 0.36 : w * 0.7
          return <g key={i}>
            <rect className="mb-bar" x={i * w + w * 0.12} y={h - ha} width={bw} height={ha} rx={0.6} />
            {two && <rect className="mb-bar2" x={i * w + w * 0.12 + bw + w * 0.04} y={h - hb} width={bw} height={hb} rx={0.6} />}
          </g> })}
      </svg>
      <div className="mb-axis" style={{ gridTemplateColumns: `repeat(${data.length}, 1fr)` }}>{data.map((d, i) => <span key={i}>{d.label}</span>)}</div>
      {two && <p className="small muted" style={{ marginTop: 4 }}><span className="mb-key" /> {two[0]} · <span className="mb-key b" /> {two[1]}</p>}
    </div>
  )
}
function HBars({ data, fmt = money }: { data: { label: string; v: number; sub?: string; href?: string }[]; fmt?: (n: number) => string }) {
  const max = Math.max(1, ...data.map(d => d.v))
  return <div className="mb-hbars">{data.map((d, i) => (
    <div key={i} className="mb-hrow">
      <div className="small">{d.href ? <a href={d.href}>{d.label}</a> : d.label}{d.sub && <span className="muted"> · {d.sub}</span>}</div>
      <div className="mb-htrack"><div className="mb-hfill" style={{ width: `${(d.v / max) * 100}%` }} /></div>
      <b className="num small">{fmt(d.v)}</b>
    </div>))}
    {data.length === 0 && <p className="small muted">Nothing yet.</p>}</div>
}
function Line({ data, height = 140 }: { data: { label: string; v: number }[]; height?: number }) {
  const max = Math.max(1, ...data.map(d => d.v)), n = Math.max(2, data.length)
  const pts = data.map((d, i) => `${(i / (n - 1)) * 100},${40 - (d.v / max) * 36}`).join(' ')
  return <div>
    <svg viewBox="0 0 100 42" preserveAspectRatio="none" style={{ width: '100%', height }} role="img" aria-label={data.map(d => `${d.label} ${d.v}`).join(', ')}>
      <polyline className="mb-area" points={`0,40 ${pts} 100,40`} /><polyline className="mb-line eos-draw" points={pts} vectorEffect="non-scaling-stroke" />
    </svg>
    <div className="mb-axis" style={{ gridTemplateColumns: `repeat(${data.length}, 1fr)` }}>{data.map((d, i) => <span key={i}>{i % 2 === 0 ? d.label : ''}</span>)}</div>
  </div>
}
const Kpi = ({ v, l, tone, icon }: { v: string; l: string; tone?: string; icon?: string }) => <div className="card"><div className={`kpi num ${tone ?? ''}`}>{icon && <span aria-hidden="true">{icon} </span>}{v}</div><p className="muted small">{l}</p></div>

// ---------------------------------------------------------------- MoneyBags
function MoneyBags() {
  const quotes = useQuery<Q[]>(() => supabase.from('quotes').select('id,quote_no,client_id,project_id,title,status,total,sent_on,created_at,kind,is_variation,created_by_name,clients(name)').order('created_at'))
  const projects = useQuery<P[]>(() => supabase.from('projects').select('id,job_no,name,client_id,status,contract_value,approved_variations,built_pct,division,clients(name)').order('job_no'))
  const work = useQuery<W[]>(() => supabase.from('work_records').select('id,project_id,kind,hours,value,priced,worked_on').gte('worked_on', new Date(Date.now() - 120 * 864e5).toLocaleDateString('en-CA')))
  const [cost, setCost] = useState<number | null>(null)
  const [profit, setProfit] = useState(18)
  const [sell, setSell] = useState<number | null>(null)
  const qs = quotes.data ?? [], ps = projects.data ?? [], ws = work.data ?? []

  const m = useMemo(() => {
    const now = new Date(), fyStart = new Date(now.getMonth() >= 6 ? now.getFullYear() : now.getFullYear() - 1, 6, 1)
    const open = qs.filter(q => ['quoting', 'office_review', 'submitted'].includes(q.status))
    const won = qs.filter(q => q.status === 'won'), lost = qs.filter(q => q.status === 'lost')
    const wonFY = won.filter(q => new Date(q.sent_on ?? q.created_at) >= fyStart)
    const live = ps.filter(p => LIVE.includes(p.status))
    const contract = live.reduce((a, p) => a + num(p.contract_value) + num(p.approved_variations), 0)
    const inHand = live.reduce((a, p) => a + (num(p.contract_value) + num(p.approved_variations)) * (1 - num(p.built_pct) / 100), 0)
    const pendingVar = qs.filter(q => q.is_variation && ['quoting', 'office_review', 'submitted'].includes(q.status))
    const unpriced = ws.filter(w => w.kind !== 'contract' && !w.priced)
    const months = Array.from({ length: 12 }, (_, i) => { const d = new Date(now.getFullYear(), now.getMonth() - 11 + i, 1); return d.toLocaleDateString('en-CA').slice(0, 7) })
    const byMonth = months.map(mo => ({ label: new Date(mo + '-15').toLocaleDateString('en-AU', { month: 'short' }), a: won.filter(q => ym(q.sent_on ?? q.created_at) === mo).reduce((s, q) => s + num(q.total), 0), b: lost.filter(q => ym(q.sent_on ?? q.created_at) === mo).reduce((s, q) => s + num(q.total), 0) }))
    const weeks = Array.from({ length: 12 }, (_, i) => { const d = new Date(now); d.setDate(d.getDate() - ((d.getDay() + 6) % 7) - (11 - i) * 7); d.setHours(0, 0, 0, 0); return d })
    const hoursWk = weeks.map((d, i) => { const e = weeks[i + 1] ?? new Date(8.64e15); return { label: d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short' }), v: ws.filter(w => { const t = new Date(w.worked_on + 'T12:00'); return t >= d && t < e }).reduce((s, w) => s + num(w.hours), 0) } })
    const funnel = [['quoting', 'Draft'], ['office_review', 'With the office'], ['submitted', 'Submitted'], ['won', 'Won'], ['lost', 'Lost']].map(([s, l]) => ({ label: l, v: qs.filter(q => q.status === s).reduce((a, q) => a + num(q.total), 0), sub: `${qs.filter(q => q.status === s).length} quotes` }))
    const clientMap = new Map<string, number>()
    for (const p of live) clientMap.set(p.clients?.name ?? 'No client', (clientMap.get(p.clients?.name ?? 'No client') ?? 0) + (num(p.contract_value) + num(p.approved_variations)) * (1 - num(p.built_pct) / 100))
    const byClient = [...clientMap].map(([label, v]) => ({ label, v })).sort((a, b) => b.v - a.v).slice(0, 10)
    const winClient = new Map<string, { w: number; l: number; wv: number }>()
    for (const q of [...won, ...lost]) { const k = q.clients?.name ?? 'No client', x = winClient.get(k) ?? { w: 0, l: 0, wv: 0 }; if (q.status === 'won') { x.w++; x.wv += num(q.total) } else x.l++; winClient.set(k, x) }
    const aged = qs.filter(q => q.status === 'submitted' && q.sent_on && (Date.now() - new Date(q.sent_on + 'T12:00').getTime()) / 864e5 > 14).sort((a, b) => (a.sent_on ?? '').localeCompare(b.sent_on ?? ''))
    const progress = live.map(p => ({ p, value: num(p.contract_value) + num(p.approved_variations) })).sort((a, b) => b.value - a.value).slice(0, 10)
    return { open, won, lost, wonFY, contract, inHand, pendingVar, unpriced, byMonth, hoursWk, funnel, byClient, winClient, aged, progress,
      winRate: won.length + lost.length ? won.length / (won.length + lost.length) : null, hours30: ws.filter(w => Date.now() - new Date(w.worked_on + 'T12:00').getTime() < 30 * 864e5).reduce((a, w) => a + num(w.hours), 0) }
  }, [qs, ps, ws])

  if (quotes.error || projects.error) return <div className="card t-bad">✕ Could not load: {quotes.error ?? projects.error}</div>
  if (!quotes.data || !projects.data) return <div className="card muted">Loading the numbers…</div>
  const sellCalc = cost != null ? sellFrom(cost, profit) : null
  return <>
    <div className="grid g4" style={{ marginBottom: 12 }}>
      <Kpi v={k$(m.open.reduce((a, q) => a + num(q.total), 0))} l={`Open pipeline · ${m.open.length} quotes`} />
      <Kpi v={k$(m.wonFY.reduce((a, q) => a + num(q.total), 0))} l={`Won this financial year · ${m.wonFY.length}`} tone="t-ok" icon="✓" />
      <Kpi v={m.winRate == null ? '-' : `${Math.round(m.winRate * 100)}%`} l={`Win rate · ${m.won.length} won, ${m.lost.length} lost`} />
      <Kpi v={k$(m.inHand)} l={`Work in hand, not yet built · of ${k$(m.contract)} live`} />
      <Kpi v={k$(m.pendingVar.reduce((a, q) => a + num(q.total), 0))} l={`Variations waiting · ${m.pendingVar.length}`} tone={m.pendingVar.length ? 't-warn' : ''} icon={m.pendingVar.length ? '!' : ''} />
      <Kpi v={String(m.unpriced.length)} l="Work records to price (variation or unsure)" tone={m.unpriced.length ? 't-warn' : ''} icon={m.unpriced.length ? '!' : ''} />
      <Kpi v={`${Math.round(m.hours30).toLocaleString('en-AU')} h`} l="Hours on work records, last 30 days" />
      <Kpi v={String(m.aged.length)} l="Quotes over 14 days with no answer" tone={m.aged.length ? 't-warn' : ''} icon={m.aged.length ? '!' : ''} />
    </div>
    <div className="mb-grid">
      <div className="card"><h2>Won and lost by month</h2><Bars data={m.byMonth} two={['Won', 'Lost']} /></div>
      <div className="card"><h2>Pipeline by stage</h2><HBars data={m.funnel} /></div>
      <div className="card"><h2>Work in hand by client</h2><p className="small muted">Contract plus approved variations, less what is built.</p><HBars data={m.byClient} fmt={k$} /></div>
      <div className="card"><h2>Hours booked per week</h2><p className="small muted">From work records, last 12 weeks.</p><Line data={m.hoursWk} /></div>
      <div className="card"><h2>Live jobs: built against value</h2>
        <div className="mb-hbars">{m.progress.map(({ p, value }) => <div key={p.id} className="mb-hrow">
          <div className="small"><a href={`#/project/${p.job_no}`}>{p.name}</a><span className="muted"> · {p.job_no}</span></div>
          <div className="mb-htrack" role="img" aria-label={`${num(p.built_pct)}% built`}><div className="mb-hfill" style={{ width: `${num(p.built_pct)}%` }} /></div>
          <b className="num small">{num(p.built_pct)}% of {k$(value)}</b></div>)}
          {m.progress.length === 0 && <p className="small muted">No live jobs.</p>}</div></div>
      <div className="card"><h2>Win rate by client</h2>
        <table className="small"><thead><tr><th>Client</th><th>Won</th><th>Lost</th><th>Rate</th><th style={{ textAlign: 'right' }}>Won value</th></tr></thead>
          <tbody>{[...m.winClient].sort((a, b) => b[1].wv - a[1].wv).slice(0, 10).map(([c, x]) => <tr key={c}><td>{c}</td><td className="num">{x.w}</td><td className="num">{x.l}</td><td className="num">{Math.round((x.w / (x.w + x.l)) * 100)}%</td><td className="num" style={{ textAlign: 'right' }}>{money(x.wv)}</td></tr>)}
            {m.winClient.size === 0 && <tr><td colSpan={5} className="muted">No won or lost quotes yet.</td></tr>}</tbody></table></div>
      <div className="card"><h2>Chase these quotes</h2><p className="small muted">Submitted more than 14 days ago with no answer.</p>
        <div className="list small" style={{ marginTop: 8 }}>{m.aged.slice(0, 12).map(q => <div key={q.id}><span className="t-warn">!</span><a href={`#/quotes/${q.kind}/${q.quote_no}`}><b>{q.quote_no}</b> {q.title}</a><span className="muted">{q.clients?.name} · {money(num(q.total))} · sent {new Date(q.sent_on + 'T12:00').toLocaleDateString('en-AU')}</span></div>)}
          {m.aged.length === 0 && <div><span className="t-ok">✓</span>Nothing waiting over 14 days.</div>}</div></div>
      <div className="card"><h2>Margin calculator</h2>
        <p className="small muted">Cost + {OVERHEAD_PCT}% overhead + profit, the same rule as estimates.</p>
        <div className="qb-grid" style={{ marginTop: 8 }}>
          <label className="small">Cost $<input className="field num" type="number" min={0} step="any" value={cost ?? ''} onChange={e => setCost(e.target.value === '' ? null : Number(e.target.value))} /></label>
          <label className="small">Profit % on cost<input className="field num" type="number" min={0} step="1" value={profit} onChange={e => setProfit(Number(e.target.value) || 0)} /></label>
        </div>
        {sellCalc != null && <p style={{ marginTop: 8 }}>Sell <b className="num">{money(sellCalc)}</b> <span className="muted small">· margin on sell {(marginOnSell(profit) * 100).toFixed(1)}% · cost × {(1 + OVERHEAD_PCT / 100 + profit / 100).toFixed(2)}</span></p>}
        <label className="small" style={{ display: 'block', marginTop: 10 }}>Or a sell price $, to see the margin against that cost<input className="field num" type="number" min={0} step="any" value={sell ?? ''} onChange={e => setSell(e.target.value === '' ? null : Number(e.target.value))} /></label>
        {sell != null && cost != null && sell > 0 && <p style={{ marginTop: 6 }} className={sell < cost * (1 + OVERHEAD_PCT / 100) ? 't-bad' : 't-ok'}>{sell < cost * (1 + OVERHEAD_PCT / 100) ? '✕ Below cost plus overhead. ' : '✓ '}Margin on sell {(((sell - cost) / sell) * 100).toFixed(1)}%, profit after overhead {money(sell - cost * (1 + OVERHEAD_PCT / 100))}</p>}
      </div>
    </div>
    <p className="small muted" style={{ marginTop: 12 }}>Built from quotes, projects and work records in EOS. Invoicing and costs to date are not in EOS yet, so there is no cash or actual margin here.</p>
  </>
}

// ---------------------------------------------------------------- Work Record Register
function WorkRegister() {
  const projects = useQuery<P[]>(() => supabase.from('projects').select('id,job_no,name,client_id,status,contract_value,approved_variations,built_pct,division,clients(name),sites(id,name,town)').order('job_no'))
  const [from, setFrom] = useState(() => new Date(Date.now() - 30 * 864e5).toLocaleDateString('en-CA'))
  const [to, setTo] = useState(() => new Date().toLocaleDateString('en-CA'))
  const [site, setSite] = useState(''), [client, setClient] = useState(''), [person, setPerson] = useState(''), [kind, setKind] = useState(''), [q, setQ] = useState('')
  const rows = useQuery<W[]>(() => supabase.from('work_records').select('*').gte('worked_on', from).lte('worked_on', to).order('worked_on', { ascending: false }), [from, to])
  const ps = projects.data ?? []
  const pj = (id: string) => ps.find(p => p.id === id)
  const all = rows.data ?? []
  const sites = [...new Map(ps.filter(p => p.sites).map(p => [p.sites!.id, p.sites!])).values()].sort((a, b) => a.name.localeCompare(b.name))
  const clients = [...new Map(ps.filter(p => p.clients).map(p => [p.client_id, p.clients!.name])).entries()].sort((a, b) => a[1].localeCompare(b[1]))
  const people = [...new Set(all.map(r => r.created_by_name).filter(Boolean) as string[])].sort()
  const shown = all.filter(r => { const p = pj(r.project_id)
    return (!site || p?.sites?.id === site) && (!client || p?.client_id === client) && (!person || r.created_by_name === person) && (!kind || r.kind === kind)
      && (!q || `${r.ref ?? ''} ${r.description} ${p?.name ?? ''} ${p?.job_no ?? ''}`.toLowerCase().includes(q.toLowerCase())) })
  const hours = shown.reduce((a, r) => a + num(r.hours), 0), value = shown.reduce((a, r) => a + num(r.value), 0)
  const KIND: Record<string, [string, string, string]> = { contract: ['Contract', 't-ok', '✓'], variation: ['Variation', 't-warn', '±'], unsure: ['Unsure', 't-info', '?'] }
  const exportRows = () => [['Date', 'Ref', 'Job', 'Job no', 'Client', 'Site', 'Type', 'Description', 'Hours', 'Value', 'Priced', 'Filled in by'],
    ...shown.map(r => { const p = pj(r.project_id); return [r.worked_on, r.ref, p?.name ?? '', p?.job_no ?? '', p?.clients?.name ?? '', p?.sites ? `${p.sites.name}${p.sites.town ? `, ${p.sites.town}` : ''}` : '', KIND[r.kind]?.[0] ?? r.kind, r.description, r.hours == null ? null : Number(r.hours), r.value == null ? null : Number(r.value), r.priced ? 'Yes' : 'No', r.created_by_name ?? ''] })]
  const clear = () => { setSite(''); setClient(''); setPerson(''); setKind(''); setQ('') }
  return <>
    <div className="card" style={{ marginBottom: 12 }}>
      <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', alignItems: 'end' }}>
        <label className="small">From<input className="field" type="date" value={from} onChange={e => setFrom(e.target.value)} /></label>
        <label className="small">To<input className="field" type="date" value={to} onChange={e => setTo(e.target.value)} /></label>
        <label className="small">Site<select className="field" value={site} onChange={e => setSite(e.target.value)}><option value="">All sites</option>{sites.map(s => <option key={s.id} value={s.id}>{s.name}{s.town ? `, ${s.town}` : ''}</option>)}</select></label>
        <label className="small">Client<select className="field" value={client} onChange={e => setClient(e.target.value)}><option value="">All clients</option>{clients.map(([id, n]) => <option key={id} value={id}>{n}</option>)}</select></label>
        <label className="small">Filled in by<select className="field" value={person} onChange={e => setPerson(e.target.value)}><option value="">Anyone</option>{people.map(p => <option key={p}>{p}</option>)}</select></label>
        <label className="small">Type<select className="field" value={kind} onChange={e => setKind(e.target.value)}><option value="">All types</option>{Object.entries(KIND).map(([k, [l]]) => <option key={k} value={k}>{l}</option>)}</select></label>
        <label className="small">Search<input className="field" value={q} onChange={e => setQ(e.target.value)} placeholder="Ref, job or words" /></label>
        <div className="chips"><button className="btn" onClick={clear}>Clear filters</button></div>
      </div>
    </div>
    <div className="head" style={{ marginBottom: 8 }}>
      <p className="small"><b className="num">{shown.length}</b> records · <b className="num">{hours.toLocaleString('en-AU')}</b> hours · <b className="num">{money(value)}</b>{all.length !== shown.length && <span className="muted"> (of {all.length} in the dates)</span>}</p>
      <div className="chips">
        <button className="btn" disabled={!shown.length} onClick={async () => save(await xlsx('Work records', exportRows()), `Work Record Register ${from} to ${to}.xlsx`)}>⇩ Excel</button>
        <button className="btn" disabled={!shown.length} onClick={() => save(csv(exportRows()), `Work Record Register ${from} to ${to}.csv`)}>⇩ CSV</button>
      </div>
    </div>
    {rows.error && <div className="card t-bad">✕ Could not load: {rows.error}</div>}
    <div className="card" style={{ padding: 0, overflowX: 'auto' }}><table>
      <thead><tr><th>Date</th><th>Job</th><th>Client · site</th><th>Type</th><th>Description</th><th style={{ textAlign: 'right' }}>Hours</th><th style={{ textAlign: 'right' }}>Value</th><th>Filled in by</th></tr></thead>
      <tbody>{shown.map(r => { const p = pj(r.project_id), k = KIND[r.kind] ?? [r.kind, 't-info', '•']
        return <tr key={r.id}>
          <td className="num small" style={{ whiteSpace: 'nowrap' }}>{new Date(r.worked_on + 'T12:00').toLocaleDateString('en-AU')}{r.ref && <div className="muted">{r.ref}</div>}</td>
          <td className="small">{p ? <a href={`#/project/${p.job_no}`}>{p.name}</a> : '-'}<div className="muted">{p?.job_no}</div></td>
          <td className="small">{p?.clients?.name ?? '-'}<div className="muted">{p?.sites ? `${p.sites.name}${p.sites.town ? `, ${p.sites.town}` : ''}` : ''}</div></td>
          <td><span className={`status ${k[1]}`}><span aria-hidden="true">{k[2]}</span>{k[0]}</span>{r.kind !== 'contract' && <div className={`small ${r.priced ? 't-ok' : 't-warn'}`}>{r.priced ? '✓ Priced' : '! To price'}</div>}</td>
          <td className="small">{r.description}</td>
          <td className="num small" style={{ textAlign: 'right' }}>{r.hours ?? '-'}</td>
          <td className="num small" style={{ textAlign: 'right' }}>{r.value == null ? '-' : money(Number(r.value))}</td>
          <td className="small">{r.created_by_name ?? '-'}</td>
        </tr> })}
        {shown.length === 0 && <tr><td colSpan={8} className="muted">{rows.data ? 'No work records match these filters.' : 'Loading…'}</td></tr>}</tbody>
    </table></div>
  </>
}
