import { InspectionRuns } from '../components/Runs'
import { OnboardingImport } from '../components/OnboardingImport'
import { useMemo, useRef, useState } from 'react'
import { supabase, type Role } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'
import { ago, day } from '../lib/format'
import { go } from '../lib/route'
import {
  GROUPS, TEMPLATE_PATH, TRUCKS, csv, erectionGroup, kg, onHire, onSite, pickingSlip, planLoads, qtyBack, qtyOut, save, tonnes, xlsx,
  type Kind, type Line, type Load, type Request, type Status, type Stock,
} from '../lib/yard'
import { CREW_ROLES } from '../lib/quoteCalc'

interface Me { id: string; name: string }
interface Proj { id: string; job_no: string; name: string; client_id: string; status: string; clients?: { name: string } | null; sites?: { name: string; town: string } | null }
interface Client { id: string; name: string }

const isYard = (r: Role | null) => r === 'admin' || r === 'management' || r === 'contract_admin' || r === 'yard'
const canRaise = (r: Role | null) => isYard(r) || r === 'supervisor'
const isOffice = (r: Role | null) => r === 'admin' || r === 'management' || r === 'contract_admin'
const today = () => new Date().toLocaleDateString('en-CA')

const KIND: Record<Kind, { label: string; icon: string; blurb: string }> = {
  order: { label: 'Material order', icon: '▲', blurb: 'Gear from the main yard to a job. Picking slip, truck loads and dispatch dockets.' },
  return: { label: 'Return to yard', icon: '▼', blurb: 'Gear coming back off a job. The yard counts it in.' },
  transfer: { label: 'Move to another job', icon: '⇄', blurb: 'Material movement from one job to another without coming back to the yard.' },
}
const STATUS: Record<Kind, Partial<Record<Status, [string, string, string]>>> = {
  order: { requested: ['Requested', 't-warn', '●'], approved: ['Approved', 't-info', '✓'], picking: ['Picking', 't-info', '◔'], picked: ['Picked, ready to load', 't-ok', '■'], en_route: ['On the truck', 't-info', '➜'], delivered: ['Delivered to site', 't-ok', '✓'], cancelled: ['Cancelled', 't-info', '✕'] },
  return: { requested: ['Return requested', 't-warn', '●'], approved: ['Return requested', 't-warn', '●'], en_route: ['Collected', 't-info', '➜'], delivered: ['Received at yard', 't-ok', '✓'], cancelled: ['Cancelled', 't-info', '✕'] },
  transfer: { requested: ['Move requested', 't-warn', '●'], approved: ['Move requested', 't-warn', '●'], en_route: ['Moving', 't-info', '➜'], delivered: ['Received at new job', 't-ok', '✓'], cancelled: ['Cancelled', 't-info', '✕'] },
}
export function ReqStatus({ r }: { r: Pick<Request, 'kind' | 'status'> }) {
  const m = STATUS[r.kind][r.status] ?? [r.status, 't-info', '○']
  return <span className={`status ${m[1]}`}><span aria-hidden="true">{m[2]}</span>{m[0]}</span>
}

const useStock = () => useQuery<Stock[]>(() => supabase.from('stock_items').select('*').order('sort', { nullsFirst: false }))
const useProjects = () => useQuery<Proj[]>(() => supabase.from('projects').select('id,job_no,name,client_id,status,clients(name),sites(name,town)').order('job_no'))
const useClients = () => useQuery<Client[]>(() => supabase.from('clients').select('id,name').order('name'))
const REQ_SELECT = '*, material_request_lines(*)'

function Tabs({ tab }: { tab: string }) {
  const t = [['', 'Requests'], ['stock', 'Stock']]
  return <div className="chips" role="tablist" style={{ marginBottom: 16 }}>
    {t.map(([k, l]) => <a key={k} role="tab" aria-selected={tab === k} className={`chip ${tab === k ? 'on' : ''}`} href={`#/yard${k ? '/' + k : ''}`} style={{ display: 'inline-flex', alignItems: 'center', minHeight: 48 }}>{l}</a>)}
  </div>
}

export function YardPage({ sub, arg, role, me }: { sub?: string; arg?: string; role: Role | null; me: Me }) {
  if (sub === 'new') return <NewRequest kind={(arg as Kind) in KIND ? arg as Kind : 'order'} projectJob={location.hash.split('/')[4]} tagNo={location.hash.split('/')[5]} role={role} me={me} />
  if (sub === 'req' && arg) return <RequestPage refNo={decodeURIComponent(arg)} role={role} me={me} />
  if (sub === 'docket' && arg) return <Dockets refNo={decodeURIComponent(arg)} />
  return (
    <main>
      <div className="head"><div><h1>Yard</h1><p className="muted small">Material orders, picking slips, truck loads, dispatch dockets, returns, moves between jobs and stock.</p></div></div>
      <Tabs tab={sub === 'stock' ? sub : ''} />
      {sub === 'stock' ? <StockPage role={role} /> : <Board role={role} />}
    </main>
  )
}

// ---------------------------------------------------------------- board
function Board({ role }: { role: Role | null }) {
  const [filter, setFilter] = useState<'open' | 'all' | Kind>('open')
  const reqs = useQuery<Request[]>(() => supabase.from('material_requests').select(REQ_SELECT).order('created_at', { ascending: false }).limit(400))
  const projects = useProjects()
  const stock = useStock()
  const sMap = useMemo(() => new Map((stock.data ?? []).map(s => [s.code, s])), [stock.data])
  const pMap = useMemo(() => new Map((projects.data ?? []).map(p => [p.id, p])), [projects.data])
  const all = reqs.data ?? []
  const open = all.filter(r => r.status !== 'delivered' && r.status !== 'cancelled')
  const rows = filter === 'open' ? open : filter === 'all' ? all : all.filter(r => r.kind === filter)
  const mass = (r: Request) => (r.material_request_lines ?? []).reduce((a, l) => a + qtyOut(l) * (sMap.get(l.item_code)?.unit_mass_kg ?? 0), 0)
  const hire = onHire(all)
  const hireKg = [...hire].reduce((a, [c, n]) => a + n * (sMap.get(c)?.unit_mass_kg ?? 0), 0)

  return <>
    <div className="grid g4" style={{ marginBottom: 16 }}>
      <div className="card"><p className="muted small">Waiting to approve</p><div className="kpi num t-warn">{open.filter(r => r.status === 'requested').length}</div></div>
      <div className="card"><p className="muted small">To pick</p><div className="kpi num">{open.filter(r => r.kind === 'order' && (r.status === 'approved' || r.status === 'picking')).length}</div></div>
      <div className="card"><p className="muted small">On the road</p><div className="kpi num">{open.filter(r => r.status === 'en_route' || r.status === 'picked').length}</div></div>
      <div className="card"><p className="muted small">Out on hire</p><div className="kpi num">{tonnes(hireKg)}</div><p className="muted small">From delivered orders less returns</p></div>
    </div>
    {canRaise(role) && <div className="grid g3" style={{ marginBottom: 16 }}>
      {(Object.keys(KIND) as Kind[]).map(k => <a key={k} className="card click" href={`#/yard/new/${k}`} style={{ padding: 16 }}><p style={{ fontSize: 22 }} aria-hidden="true">{KIND[k].icon}</p><h3>{KIND[k].label}</h3><p className="muted small">{KIND[k].blurb}</p></a>)}
    </div>}
    <div className="chips" style={{ marginBottom: 10 }}>
      {([['open', 'Open'], ['order', 'Orders'], ['return', 'Returns'], ['transfer', 'Moves'], ['all', 'Everything']] as const).map(([k, l]) =>
        <button key={k} className={`chip ${filter === k ? 'on' : ''}`} aria-pressed={filter === k} style={{ minHeight: 48 }} onClick={() => setFilter(k)}>{l}</button>)}
    </div>
    {reqs.error && <div className="card t-bad">Could not load: {reqs.error}</div>}
    <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
      <table>
        <thead><tr><th>Ref</th><th>Type</th><th>Project</th><th>Needed</th><th>Lines</th><th>Mass</th><th>Raised</th><th>Status</th></tr></thead>
        <tbody>
          {rows.map(r => {
            const p = pMap.get(r.project_id), to = r.to_project_id ? pMap.get(r.to_project_id) : null
            return <tr key={r.id} className="row" onClick={() => go(`yard/req/${r.ref}`)}>
              <td className="num"><a href={`#/yard/req/${r.ref}`}><b>{r.ref}</b></a></td>
              <td className="small">{KIND[r.kind].label}{r.kind === 'order' ? ` · stage ${r.stage}` : ''}</td>
              <td className="small">{p ? `${p.job_no} ${p.name}` : '-'}{to ? <div className="muted">to {to.job_no} {to.name}</div> : null}</td>
              <td className="small num">{day(r.needed_on)}</td>
              <td className="num">{r.material_request_lines?.length ?? 0}</td>
              <td className="num small">{tonnes(mass(r))}</td>
              <td className="small">{r.raised_by_name ?? '-'}<div className="muted">{ago(r.created_at)}</div></td>
              <td><ReqStatus r={r} /></td>
            </tr>
          })}
          {!reqs.loading && rows.length === 0 && <tr><td colSpan={8} className="muted">Nothing here.</td></tr>}
        </tbody>
      </table>
    </div>
  </>
}

// ---------------------------------------------------------------- new request
function NewRequest({ kind, projectJob, tagNo, role, me }: { kind: Kind; projectJob?: string; tagNo?: string; role: Role | null; me: Me }) {
  const projects = useProjects(), clients = useClients(), stock = useStock()
  const all = useQuery<Request[]>(() => supabase.from('material_requests').select(REQ_SELECT).eq('status', 'delivered'))
  const [f, setF] = useState({ project_id: '', client_id: '', to_project_id: '', needed_on: '', stage: 1, site: '', quote_no: '', notes: '' })
  const [qty, setQty] = useState<Record<string, number>>({})
  // Ordering a tag's material list: lines come from the tag and the order is linked to it
  const tagQ = useQuery<{ id: string; tag_no: string; tag_material_lines: { item_code: string; qty: number }[] } | null>(() => tagNo ? supabase.from('scaffold_tags').select('id,tag_no,tag_material_lines(item_code,qty)').eq('tag_no', decodeURIComponent(tagNo)).maybeSingle() : Promise.resolve({ data: null, error: null }), [tagNo])
  const [prefilled, setPrefilled] = useState(false)
  if (tagQ.data && !prefilled) { setPrefilled(true); setQty(Object.fromEntries(tagQ.data.tag_material_lines.filter(l => l.qty > 0).map(l => [l.item_code, l.qty]))) }
  const [search, setSearch] = useState('')
  const [cat, setCat] = useState('')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (p: Partial<typeof f>) => setF(x => ({ ...x, ...p }))
  const plist = projects.data ?? []
  const pinned = projectJob ? plist.find(p => p.job_no === decodeURIComponent(projectJob)) : undefined
  const pid = f.project_id || pinned?.id || ''
  const proj = plist.find(p => p.id === pid)
  const clientId = f.client_id || proj?.client_id || ''
  const sMap = useMemo(() => new Map((stock.data ?? []).map(s => [s.code, s])), [stock.data])
  const live = (stock.data ?? []).filter(s => s.active && s.category)
  const cats = [...new Set(live.map(s => s.category!))]
  const there = proj ? onSite(proj.id, all.data ?? [], proj.client_id).get(clientId) ?? new Map<string, number>() : new Map<string, number>()
  const choices = kind === 'order'
    ? live.filter(s => (!cat || s.category === cat) && (!search || `${s.code} ${s.description}`.toLowerCase().includes(search.toLowerCase())))
    : [...there.keys()].map(c => sMap.get(c) ?? ({ code: c, description: c } as Stock))
  const picked = Object.entries(qty).filter(([, n]) => n > 0)
  const mass = picked.reduce((a, [c, n]) => a + n * (sMap.get(c)?.unit_mass_kg ?? 0), 0)

  if (!canRaise(role)) return <main><div className="card">Your role cannot raise yard requests.</div></main>
  const submit = async () => {
    if (!proj) return setErr('Choose the project.')
    if (kind === 'transfer' && (!f.to_project_id || f.to_project_id === proj.id)) return setErr('Choose the job the material is moving to.')
    if (!picked.length) return setErr('Add at least one line.')
    const over = kind !== 'order' ? picked.filter(([c, n]) => n > (there.get(c) ?? 0)) : []
    if (over.length) return setErr(`More than is on site for ${over.map(([c]) => c).join(', ')}.`)
    setBusy(true); setErr(null)
    const r = await supabase.from('material_requests').insert({
      kind, project_id: proj.id, client_id: clientId || null, to_project_id: kind === 'transfer' ? f.to_project_id : null, needed_on: f.needed_on || null,
      stage: f.stage || 1, site: f.site || (proj.sites ? `${proj.sites.name}, ${proj.sites.town}` : null), quote_no: f.quote_no || null, notes: f.notes || null,
      status: 'requested', raised_by_name: me.name, tag_id: kind === 'order' ? tagQ.data?.id ?? null : null,
    }).select('id,ref').single()
    if (r.error || !r.data) { setBusy(false); return setErr(r.error?.message ?? 'Could not save.') }
    const l = await supabase.from('material_request_lines').insert(picked.map(([c, n]) => ({ request_id: r.data.id, item_code: c, qty_requested: n })))
    if (l.error) { setBusy(false); return setErr(`Saved ${r.data.ref} but the lines failed: ${l.error.message}`) }
    await supabase.from('events').insert({ project_id: proj.id, kind: 'yard', tone: 'info', title: `${r.data.ref} ${KIND[kind].label.toLowerCase()} raised`, detail: `${picked.length} lines, ${tonnes(mass)} by ${me.name}` })
    go(`yard/req/${r.data.ref}`)
  }

  return (
    <main style={{ maxWidth: 1100 }}>
      <a href="#/yard" className="muted small">← Yard</a>
      <div className="head" style={{ marginTop: 8 }}><div><h1>{KIND[kind].label}</h1><p className="muted small">{KIND[kind].blurb}{tagQ.data && kind === 'order' ? ` Lines filled from tag ${tagQ.data.tag_no}'s material list.` : ''}</p></div>
        <div className="chips">{(Object.keys(KIND) as Kind[]).map(k => <a key={k} className={`chip ${k === kind ? 'on' : ''}`} href={`#/yard/new/${k}${projectJob ? '/' + projectJob : ''}`} style={{ display: 'inline-flex', alignItems: 'center', minHeight: 48 }}>{KIND[k].label}</a>)}</div></div>
      <div className="card">
        <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))' }}>
          <label className="small">{kind === 'transfer' ? 'From project' : 'Project'}
            <select className="field" value={pid} onChange={e => { set({ project_id: e.target.value, client_id: '' }); setQty({}) }}>
              <option value="">Choose project</option>{plist.map(p => <option key={p.id} value={p.id}>{p.job_no} {p.name}</option>)}
            </select></label>
          <label className="small">Client the material is for
            <select className="field" value={clientId} onChange={e => { set({ client_id: e.target.value }); setQty({}) }} disabled={!proj}>
              {(clients.data ?? []).map(c => <option key={c.id} value={c.id}>{c.name}{c.id === proj?.client_id ? ' (project client)' : ''}</option>)}
            </select></label>
          {kind === 'transfer' && <label className="small">To project
            <select className="field" value={f.to_project_id} onChange={e => set({ to_project_id: e.target.value })}>
              <option value="">Choose project</option>{plist.filter(p => p.id !== pid).map(p => <option key={p.id} value={p.id}>{p.job_no} {p.name}</option>)}
            </select></label>}
          <label className="small">{kind === 'order' ? 'Needed on site' : 'Pick-up date'}<input className="field" type="date" value={f.needed_on} onChange={e => set({ needed_on: e.target.value })} /></label>
          {kind === 'order' && <label className="small">Stage<input className="field num" type="number" min={1} value={f.stage} onChange={e => set({ stage: +e.target.value || 1 })} /></label>}
          {kind === 'order' && <label className="small">Quote no. (for the picking slip)<input className="field" value={f.quote_no} onChange={e => set({ quote_no: e.target.value })} /></label>}
          <label className="small">Site address<input className="field" value={f.site} placeholder={proj?.sites ? `${proj.sites.name}, ${proj.sites.town}` : ''} onChange={e => set({ site: e.target.value })} /></label>
        </div>
        <label className="small" style={{ display: 'block', marginTop: 12 }}>Notes for the yard<textarea className="field" rows={2} value={f.notes} onChange={e => set({ notes: e.target.value })} /></label>
      </div>

      <div className="grid g2" style={{ marginTop: 16, alignItems: 'start' }}>
        <div className="card" style={{ padding: 0 }}>
          <div style={{ padding: 18, display: 'grid', gap: 10 }}>
            <h2>{kind === 'order' ? 'Ringlock stock list' : 'On site for this client'}</h2>
            {kind === 'order' ? <div style={{ display: 'grid', gap: 10, gridTemplateColumns: '1fr 1fr' }}>
              <input className="field" placeholder="Search code or description" aria-label="Search stock" value={search} onChange={e => setSearch(e.target.value)} />
              <select className="field" aria-label="Category" value={cat} onChange={e => setCat(e.target.value)}><option value="">All categories</option>{cats.map(c => <option key={c}>{c}</option>)}</select>
            </div> : !proj ? <p className="muted small">Choose the project first.</p> : there.size === 0 ? <p className="muted small">Nothing delivered to this project for this client yet.</p> : null}
          </div>
          <div style={{ maxHeight: 520, overflowY: 'auto' }}>
            <table><thead><tr><th>Code</th><th>Description</th><th>kg</th>{kind !== 'order' && <th>On site</th>}<th>Qty</th></tr></thead>
              <tbody>{choices.slice(0, 250).map(s => (
                <tr key={s.code}><td className="num small">{s.code}</td><td className="small">{s.description}</td><td className="num small">{s.unit_mass_kg ?? '-'}</td>
                  {kind !== 'order' && <td className="num">{there.get(s.code)}</td>}
                  <td style={{ width: 110 }}><input className="field num" type="number" min={0} inputMode="numeric" aria-label={`Quantity ${s.code}`} value={qty[s.code] ?? ''} onChange={e => setQty(q => ({ ...q, [s.code]: Math.max(0, parseInt(e.target.value, 10) || 0) }))} style={{ marginTop: 0 }} /></td></tr>))}
              </tbody></table>
          </div>
        </div>
        <div className="card" style={{ position: 'sticky', top: 90 }}>
          <h2>This {kind === 'order' ? 'order' : kind === 'return' ? 'return' : 'move'}</h2>
          <div className="list small" style={{ marginTop: 8 }}>
            {picked.map(([c, n]) => <div key={c}><b className="num">{n}</b><span>{sMap.get(c)?.description ?? c}</span><span className="muted num" style={{ marginLeft: 'auto' }}>{c}</span></div>)}
            {!picked.length && <div className="muted">No lines yet.</div>}
          </div>
          <p style={{ marginTop: 10 }}><b>{picked.reduce((a, [, n]) => a + n, 0)}</b> pieces · <b>{tonnes(mass)}</b></p>
          {err && <p className="small t-bad" role="alert">✕ {err}</p>}
          <button className="btn primary" style={{ marginTop: 10, width: '100%', minHeight: 48 }} disabled={busy} onClick={submit}>{busy ? 'Saving…' : 'Raise request'}</button>
        </div>
      </div>
    </main>
  )
}

// ---------------------------------------------------------------- request page
function RequestPage({ refNo, role, me }: { refNo: string; role: Role | null; me: Me }) {
  const [tick, setTick] = useState(0)
  const q = useQuery<Request>(() => supabase.from('material_requests').select(REQ_SELECT).eq('ref', refNo).single(), [refNo, tick])
  const loadsQ = useQuery<Load[]>(() => q.data ? supabase.from('dispatch_loads').select('*').eq('request_id', q.data.id).order('load_no') : Promise.resolve({ data: [], error: null }), [q.data?.id, tick])
  const projects = useProjects(), clients = useClients(), stock = useStock()
  const sMap = useMemo(() => new Map((stock.data ?? []).map(s => [s.code, s])), [stock.data])
  const [edit, setEdit] = useState<Record<string, number>>({})
  const [truck, setTruck] = useState('hiab_10t')
  const [slot, setSlot] = useState<{ on: string; time: string } | null>(null)
  const [drivers, setDrivers] = useState<Record<number, string>>({})
  const [msg, setMsg] = useState<{ tone: string; text: string } | null>(null)
  const [busy, setBusy] = useState(false)
  if (q.loading && !q.data) return <main><p className="muted">Loading…</p></main>
  if (!q.data) return <main><div className="card">Request {refNo} not found. <a href="#/yard">Back to the yard</a></div></main>
  const r = q.data
  const lines = [...(r.material_request_lines ?? [])].sort((a, b) => erectionGroup(sMap.get(a.item_code)) - erectionGroup(sMap.get(b.item_code)) || (sMap.get(a.item_code)?.sort ?? 999) - (sMap.get(b.item_code)?.sort ?? 999))
  const proj = projects.data?.find(p => p.id === r.project_id), to = projects.data?.find(p => p.id === r.to_project_id)
  const client = clients.data?.find(c => c.id === (r.client_id ?? proj?.client_id))
  const loads = (loadsQ.data ?? []).filter(l => l.lines.length)
  const field = r.kind === 'return' && r.status === 'en_route' ? 'qty_returned' : 'qty_picked'
  const editing = isYard(role) && ((r.kind === 'order' && r.status === 'picking') || (r.kind === 'return' && r.status === 'en_route'))
  const val = (l: Line) => edit[l.id!] ?? (field === 'qty_returned' ? qtyBack(l) : (l.qty_picked ?? l.qty_requested))
  const totalKg = lines.reduce((a, l) => a + (editing ? val(l) : r.kind === 'return' && r.status === 'delivered' ? qtyBack(l) : qtyOut(l)) * (sMap.get(l.item_code)?.unit_mass_kg ?? 0), 0)
  const unweighed = lines.filter(l => !sMap.get(l.item_code)?.unit_mass_kg).map(l => l.item_code)
  const offTicket = lines.filter(l => !sMap.get(l.item_code)?.ticket_cell).map(l => l.item_code)
  const ok = (text: string) => setMsg({ tone: 't-ok', text })
  const bad = (text: string) => setMsg({ tone: 't-bad', text })

  const event = (title: string, tone = 'info') => supabase.from('events').insert({ project_id: r.project_id, kind: 'yard', tone, title: `${r.ref} ${title}`, detail: `by ${me.name}` })
  const saveQty = async () => {
    // every line gets its count, so a line picked or returned in full is recorded too
    for (const l of lines) {
      const n = val(l)
      if (l[field] === n) continue
      const e = await supabase.from('material_request_lines').update({ [field]: n }).eq('id', l.id!)
      if (e.error) return e.error.message
    }
    setEdit({}); return null
  }
  const stockMove = async (sign: 1 | -1, qtyOf: (l: Line) => number) => {
    if (!(role === 'yard' || role === 'admin')) return
    for (const l of lines) {
      const s = sMap.get(l.item_code)
      if (!s?.counted) continue
      await supabase.from('stock_items').update({ yard_qty: s.yard_qty + sign * qtyOf(l) }).eq('code', s.code)
    }
  }
  const move = async (status: Status, patch: Record<string, unknown> = {}, title?: string) => {
    setBusy(true); setMsg(null)
    const e = await supabase.from('material_requests').update({ status, updated_at: new Date().toISOString(), ...patch }).eq('id', r.id)
    setBusy(false)
    if (e.error) return bad(e.error.message)
    await event(title ?? (STATUS[r.kind][status]?.[0] ?? status).toLowerCase(), status === 'cancelled' ? 'warn' : 'ok')
    setTick(t => t + 1)
  }
  const setLoad = async (ld: Load, p: Partial<Load>) => {
    const e = await supabase.from('dispatch_loads').update(p).eq('id', ld.id!)
    if (e.error) bad(e.error.message); else setTick(t => t + 1)
  }
  const doPlan = async () => {
    setBusy(true); setMsg(null)
    try {
      const fresh = lines.map(l => ({ ...l, qty_picked: edit[l.id!] ?? l.qty_picked }))
      const plan = planLoads(fresh, sMap, truck, r.id)
      const when = { deliver_on: (slot?.on ?? r.needed_on) || null, deliver_time: slot?.time || null }
      plan.loads = plan.loads.map(l => ({ ...l, ...when }))
      const keep = Math.max(plan.loads.length, loadsQ.data?.length ?? 0)
      const rows = Array.from({ length: keep }, (_, i) => plan.loads[i] ?? { request_id: r.id, load_no: i + 1, truck, mass_kg: 0, lines: [], driver_name: null, yard_signed_by: null, site_signed_by: null, dispatched_at: null, delivered_at: null })
      const up = await supabase.from('dispatch_loads').upsert(rows.map(({ id: _id, ...x }) => x), { onConflict: 'request_id,load_no' })
      if (up.error) throw new Error(up.error.message)
      await supabase.from('material_requests').update({ truck }).eq('id', r.id)
      ok(`${plan.loads.length} ${TRUCKS[truck].label} load${plan.loads.length === 1 ? '' : 's'} planned.${plan.note ? ' ' + plan.note : ''}${plan.unweighed.length ? ` Unweighed, not in the mass: ${plan.unweighed.join(', ')}.` : ''}`)
      setTick(t => t + 1)
    } catch (e) { bad(String((e as Error).message ?? e)) }
    setBusy(false)
  }
  const header = () => ({ quote: r.quote_no ?? '', job_no: proj?.job_no ?? '', customer: client?.name ?? '', site: r.site ?? '', date: (r.needed_on ?? today()) })
  const exportSlip = async () => {
    setBusy(true); setMsg(null)
    try {
      const { blob, notOnTicket } = await pickingSlip(lines.map(l => ({ code: l.item_code, qty: editing ? val(l) : qtyOut(l) })), sMap, header())
      save(blob, `${r.quote_no ? r.quote_no + ' ' : ''}${proj?.job_no ?? ''} - Picking Slip - Stage ${r.stage} - ${r.ref}.xlsm`)
      ok(notOnTicket.length ? `Picking slip downloaded. Not on the pick ticket, add by hand: ${notOnTicket.map(x => `${x.qty} x ${x.code}`).join(', ')}.` : 'Picking slip downloaded. Excel recalculates the totals and the Quantify Import sheet when it opens.')
    } catch (e) { bad(String((e as Error).message ?? e)) }
    setBusy(false)
  }
  const listRows = () => [['Code', 'Description', 'Group', 'Unit kg', 'Requested', r.kind === 'return' ? 'Returned' : 'Picked', 'Total kg', 'On pick ticket'],
    ...lines.map(l => { const s = sMap.get(l.item_code); const n = r.kind === 'return' ? qtyBack(l) : qtyOut(l); return [l.item_code, s?.description ?? '', GROUPS[erectionGroup(s) - 1], s?.unit_mass_kg ?? null, l.qty_requested, n, s?.unit_mass_kg ? Math.round(n * s.unit_mass_kg * 100) / 100 : null, s?.ticket_cell ? 'Yes' : 'No, add by hand'] })]
  const fname = `${r.ref} ${proj?.job_no ?? ''} material list`

  const actions: React.ReactNode[] = []
  if (r.status === 'requested' && r.kind === 'order' && isYard(role)) actions.push(<button key="a" className="btn primary" disabled={busy} onClick={() => move('approved', { approved_by_name: me.name })}>Approve</button>)
  if (r.status === 'approved' && r.kind === 'order' && isYard(role)) actions.push(<button key="p" className="btn primary" disabled={busy} onClick={() => move('picking')}>Start picking</button>)
  if (r.status === 'picking' && isYard(role)) actions.push(<button key="d" className="btn primary" disabled={busy} onClick={async () => { const e = await saveQty(); if (e) return bad(e); move('picked', { picked_by_name: me.name, picked_at: new Date().toISOString() }) }}>Picking done</button>)
  if (r.status === 'picked' && isYard(role)) actions.push(<button key="s" className="btn primary" disabled={busy || !loads.length} title={loads.length ? '' : 'Plan the truck loads first'} onClick={async () => {
    for (const ld of loads) await supabase.from('dispatch_loads').update({ driver_name: drivers[ld.load_no] ?? ld.driver_name, dispatched_at: new Date().toISOString() }).eq('id', ld.id!)
    await stockMove(-1, qtyOut); move('en_route', { dispatched_at: new Date().toISOString() }, 'dispatched')
  }}>Dispatch {loads.length ? `${loads.length} load${loads.length === 1 ? '' : 's'}` : ''}</button>)
  if (r.status === 'en_route' && r.kind === 'order' && (isYard(role) || role === 'supervisor')) actions.push(<button key="r" className="btn primary" disabled={busy} onClick={async () => {
    for (const ld of loads) await supabase.from('dispatch_loads').update({ delivered_at: new Date().toISOString() }).eq('id', ld.id!)
    move('delivered', { delivered_at: new Date().toISOString() })
  }}>Delivered to site</button>)
  if (r.kind !== 'order' && (r.status === 'requested' || r.status === 'approved') && (isYard(role) || role === 'supervisor')) actions.push(<button key="c" className="btn primary" disabled={busy} onClick={() => move('en_route', { dispatched_at: new Date().toISOString() }, r.kind === 'return' ? 'collected from site' : 'moving')}>{r.kind === 'return' ? 'Collected from site' : 'Material moving'}</button>)
  if (r.kind === 'return' && r.status === 'en_route' && isYard(role)) actions.push(<button key="y" className="btn primary" disabled={busy} onClick={async () => { const e = await saveQty(); if (e) return bad(e); const fresh = lines.map(l => ({ ...l, qty_returned: edit[l.id!] ?? l.qty_returned })); await stockMove(1, l => qtyBack(fresh.find(x => x.id === l.id) ?? l)); move('delivered', { delivered_at: new Date().toISOString() }) }}>Counted in at yard</button>)
  if (r.kind === 'transfer' && r.status === 'en_route' && (isYard(role) || role === 'supervisor')) actions.push(<button key="t" className="btn primary" disabled={busy} onClick={() => move('delivered', { delivered_at: new Date().toISOString() })}>Received at new job</button>)
  if (['requested', 'approved', 'picking', 'picked'].includes(r.status) && (isYard(role))) actions.push(<CancelBtn key="x" onConfirm={() => move('cancelled')} />)

  return (
    <main>
      <a href="#/yard" className="muted small">← Yard</a>
      <div className="head" style={{ marginTop: 8 }}>
        <div><p className="muted small num">{KIND[r.kind].label}{r.kind === 'order' ? ` · stage ${r.stage}` : ''} · {proj ? <a href={`#/project/${proj.job_no}`}>Job {proj.job_no} {proj.name}</a> : ''}{to ? <> → <a href={`#/project/${to.job_no}`}>Job {to.job_no} {to.name}</a></> : null} · {client?.name}</p>
          <h1 className="num">{r.ref}</h1></div>
        <ReqStatus r={r} />
      </div>
      <div className="grid g4" style={{ marginBottom: 16 }}>
        <div className="card"><p className="muted small">{r.kind === 'order' ? 'Needed on site' : 'Pick-up'}</p><div className="kpi num" style={{ fontSize: 24 }}>{day(r.needed_on)}</div></div>
        <div className="card"><p className="muted small">Pieces</p><div className="kpi num" style={{ fontSize: 24 }}>{lines.reduce((a, l) => a + (editing ? val(l) : qtyOut(l)), 0)}</div></div>
        <div className="card"><p className="muted small">Mass</p><div className="kpi num" style={{ fontSize: 24 }}>{tonnes(totalKg)}</div>{unweighed.length > 0 && <p className="small t-warn">! {unweighed.length} unweighed</p>}</div>
        <div className="card small"><p className="muted">Raised by {r.raised_by_name ?? '-'} {ago(r.created_at)}</p>{r.approved_by_name && <p>Approved by {r.approved_by_name}</p>}{r.picked_by_name && <p>Picked by {r.picked_by_name}</p>}{r.site && <p className="muted">{r.site}</p>}</div>
      </div>
      {r.notes && <div className="card small" style={{ marginBottom: 16 }}><b>Notes:</b> {r.notes}</div>}
      <div className="head" style={{ marginBottom: 10 }}>
        <div className="chips">{actions}</div>
        <div className="chips">
          {r.kind === 'order' && <button className="btn" disabled={busy} onClick={exportSlip}>⇩ Picking slip (.xlsm)</button>}
          <button className="btn" onClick={async () => save(await xlsx('Material list', listRows()), `${fname}.xlsx`)}>⇩ Excel</button>
          <button className="btn" onClick={() => save(csv(listRows()), `${fname}.csv`)}>⇩ CSV</button>
        </div>
      </div>
      {msg && <p className={`small ${msg.tone}`} role="status" style={{ marginBottom: 10 }}>{msg.tone === 't-ok' ? '✓' : '✕'} {msg.text}</p>}
      {offTicket.length > 0 && r.kind === 'order' && <p className="small t-warn" style={{ marginBottom: 10 }}>! Not on the ETA pick ticket, add by hand: {offTicket.join(', ')}</p>}

      <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
        <table>
          <thead><tr><th>Code</th><th>Description</th><th>Sequence</th><th>Unit kg</th><th>Requested</th><th>{r.kind === 'return' ? 'Counted in' : 'Picked'}</th><th>Total kg</th></tr></thead>
          <tbody>{lines.map(l => {
            const s = sMap.get(l.item_code), n = editing ? val(l) : r.kind === 'return' ? (l.qty_returned ?? null) : l.qty_picked
            return <tr key={l.id}>
              <td className="num small">{l.item_code}{!s?.ticket_cell && r.kind === 'order' ? <div className="t-warn">not on ticket</div> : null}</td>
              <td className="small">{s?.description ?? <span className="t-warn">Not in the stock list</span>}</td>
              <td className="small">{GROUPS[erectionGroup(s) - 1]}</td>
              <td className="num small">{s?.unit_mass_kg ?? '-'}</td>
              <td className="num">{l.qty_requested}</td>
              <td style={{ width: 130 }}>{editing
                ? <input className="field num" type="number" min={0} inputMode="numeric" aria-label={`${r.kind === 'return' ? 'Counted' : 'Picked'} ${l.item_code}`} style={{ marginTop: 0 }} value={val(l)} onChange={e => setEdit(x => ({ ...x, [l.id!]: Math.max(0, parseInt(e.target.value, 10) || 0) }))} />
                : <span className={`num ${n != null && n !== l.qty_requested ? 't-warn' : ''}`}>{n ?? '-'}</span>}</td>
              <td className="num small">{s?.unit_mass_kg ? kg((editing ? val(l) : r.kind === 'return' ? qtyBack(l) : qtyOut(l)) * s.unit_mass_kg) : '-'}</td>
            </tr>
          })}</tbody>
        </table>
      </div>
      {editing && <button className="btn" style={{ marginTop: 10 }} disabled={busy || !Object.keys(edit).length} onClick={async () => { setBusy(true); const e = await saveQty(); setBusy(false); if (e) bad(e); else { ok('Counts saved.'); setTick(t => t + 1) } }}>Save counts</button>}

      {r.kind === 'order' && ['picking', 'picked', 'en_route', 'delivered'].includes(r.status) && <div className="card" style={{ marginTop: 16 }}>
        <div className="head" style={{ marginBottom: 8 }}>
          <div><h2>Truck loads and dispatch dockets</h2><p className="muted small">Packed in erection order, base kit first, whole pieces, up to the load size (10 t hiab 8 t, 3 t truck 2.5 t). A load is one stage.</p></div>
          {loads.length > 0 && <a className="btn" href={`#/yard/docket/${r.ref}`} style={{ display: 'inline-flex', alignItems: 'center' }}>Dispatch dockets (A4)</a>}
        </div>
        {(r.status === 'picking' || r.status === 'picked') && isYard(role) && <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end', marginBottom: 10 }}>
          <div><p className="small">Truck type</p><div className="chips">{Object.entries(TRUCKS).map(([k, t]) => <button key={k} className={`chip ${truck === k ? 'on' : ''}`} aria-pressed={truck === k} style={{ minHeight: 48 }} onClick={() => setTruck(k)}>{t.label} · {t.t} t</button>)}</div></div>
          <label className="small">Delivery date<input className="field" type="date" value={slot?.on ?? r.needed_on ?? ''} onChange={e => setSlot({ on: e.target.value, time: slot?.time ?? '' })} /></label>
          <label className="small">Delivery time<input className="field" type="time" step={900} value={slot?.time ?? ''} onChange={e => setSlot({ on: slot?.on ?? r.needed_on ?? '', time: e.target.value })} /></label>
          <button className="btn primary" disabled={busy} onClick={doPlan}>{loads.length ? 'Re-plan loads' : 'Plan loads'}</button>
        </div>}
        {(r.status === 'picking' || r.status === 'picked') && isYard(role) && loads.length > 0 && <p className="muted small" style={{ marginBottom: 8 }}>Each load can have its own date, time and truck below. Changing a load's truck does not move gear between loads: re-plan if a load goes over its size.</p>}
        {loads.length === 0 ? <p className="muted small">No loads planned yet.</p> : <table>
          <thead><tr><th>Load</th><th>Truck</th><th>Delivery</th><th>Carries</th><th>Mass</th><th>Fill</th><th>Driver</th><th>Status</th></tr></thead>
          <tbody>{loads.map(ld => {
            const cap = (TRUCKS[ld.truck]?.t ?? 8) * 1000
            return <tr key={ld.load_no}>
              <td className="num"><b>{ld.load_no} of {loads.length}</b></td>
              <td className="small">{r.status === 'picked' || r.status === 'picking' ? isYard(role) ? <select className="field" style={{ marginTop: 0, minHeight: 44 }} aria-label={`Truck for load ${ld.load_no}`} value={ld.truck} onChange={e => setLoad(ld, { truck: e.target.value })}>
                {Object.entries(TRUCKS).map(([k, t]) => <option key={k} value={k}>{t.label}</option>)}</select> : TRUCKS[ld.truck]?.label : TRUCKS[ld.truck]?.label ?? ld.truck}</td>
              <td className="small">{(r.status === 'picked' || r.status === 'picking') && isYard(role) ? <span style={{ display: 'flex', gap: 6 }}>
                <input className="field" style={{ marginTop: 0, minHeight: 44 }} type="date" aria-label={`Delivery date load ${ld.load_no}`} value={ld.deliver_on ?? ''} onChange={e => setLoad(ld, { deliver_on: e.target.value || null })} />
                <input className="field" style={{ marginTop: 0, minHeight: 44, width: 110 }} type="time" step={900} aria-label={`Delivery time load ${ld.load_no}`} value={ld.deliver_time?.slice(0, 5) ?? ''} onChange={e => setLoad(ld, { deliver_time: e.target.value || null })} /></span>
                : <span className="num">{slotText(ld)}</span>}</td>
              <td className="small">{[...new Set(ld.lines.map(x => x.group))].join(', ')}</td>
              <td className="num">{tonnes(ld.mass_kg)}</td>
              <td style={{ minWidth: 100 }}><div className="meter"><i style={{ width: `${Math.min(100, ld.mass_kg / cap * 100)}%` }} /></div><span className={`small num ${ld.mass_kg > cap ? 't-bad' : ''}`}>{ld.mass_kg > cap ? '✕ over, ' : ''}{Math.round(ld.mass_kg / cap * 100)}%</span></td>
              <td>{r.status === 'picked' && isYard(role) ? <input className="field" style={{ marginTop: 0 }} aria-label={`Driver load ${ld.load_no}`} placeholder="Driver name" value={drivers[ld.load_no] ?? ld.driver_name ?? ''} onChange={e => setDrivers(d => ({ ...d, [ld.load_no]: e.target.value }))} /> : <span className="small">{ld.driver_name ?? '-'}</span>}</td>
              <td>{ld.delivered_at ? <span className="status t-ok"><span aria-hidden="true">✓</span>Delivered</span> : ld.dispatched_at ? <span className="status t-info"><span aria-hidden="true">➜</span>On the road</span> : <span className="status t-info"><span aria-hidden="true">○</span>In the yard</span>}</td>
            </tr>
          })}</tbody></table>}
      </div>}
    </main>
  )
}

function CancelBtn({ onConfirm }: { onConfirm: () => void }) {
  const [armed, setArmed] = useState(false)
  return <button className="btn" style={armed ? { borderColor: 'var(--bad)', color: 'var(--bad)' } : undefined} onClick={() => { if (armed) onConfirm(); else { setArmed(true); setTimeout(() => setArmed(false), 4000) } }}>{armed ? 'Tap again to cancel request' : 'Cancel request'}</button>
}

// ---------------------------------------------------------------- dispatch dockets, A4, one load a page
function Dockets({ refNo }: { refNo: string }) {
  const q = useQuery<Request>(() => supabase.from('material_requests').select(REQ_SELECT).eq('ref', refNo).single(), [refNo])
  const loadsQ = useQuery<Load[]>(() => q.data ? supabase.from('dispatch_loads').select('*').eq('request_id', q.data.id).order('load_no') : Promise.resolve({ data: [], error: null }), [q.data?.id])
  const projects = useProjects(), clients = useClients(), stock = useStock()
  const sMap = useMemo(() => new Map((stock.data ?? []).map(s => [s.code, s])), [stock.data])
  if (!q.data) return <main><p className="muted">Loading…</p></main>
  const r = q.data
  const proj = projects.data?.find(p => p.id === r.project_id)
  const client = clients.data?.find(c => c.id === (r.client_id ?? proj?.client_id))
  const loads = (loadsQ.data ?? []).filter(l => l.lines.length)
  return (
    <main style={{ maxWidth: 900 }}>
      <div className="head no-print"><a href={`#/yard/req/${r.ref}`} className="muted small">← {r.ref}</a><button className="btn primary" onClick={() => window.print()}>Print dockets</button></div>
      {loads.map(ld => {
        const cap = (TRUCKS[ld.truck]?.t ?? 8) * 1000
        const groups = [...new Set(ld.lines.map(x => x.group))]
        const off = ld.lines.filter(x => !sMap.get(x.code)?.ticket_cell)
        return <section key={ld.load_no} className="cd docket" style={{ marginBottom: 24, padding: 32, fontSize: 12 }}>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', borderBottom: '3px solid #339037', paddingBottom: 10 }}>
            <img src="/img/logo-green-black.svg" alt="Éire Total Access" style={{ width: 150, height: 'auto', aspectRatio: '1000 / 759' }} />
            <div style={{ textAlign: 'right' }}><h2 style={{ color: '#10201a' }}>Dispatch docket</h2><p style={{ fontSize: 18, fontWeight: 800 }}>Load {ld.load_no} of {loads.length}</p></div>
          </div>
          <table className="cd-table" style={{ marginTop: 10 }}><tbody>
            <tr><td><b>Job</b></td><td>{proj?.name}</td><td><b>Job no.</b></td><td>{proj?.job_no}</td></tr>
            <tr><td><b>Client</b></td><td>{client?.name}</td><td><b>Request</b></td><td>{r.ref}{r.quote_no ? ` · ${r.quote_no}` : ''}</td></tr>
            <tr><td><b>Stage</b></td><td>Stage {r.stage}</td><td><b>Deliver</b></td><td>{slotText(ld)}{ld.dispatched_at ? ` · dispatched ${new Date(ld.dispatched_at).toLocaleDateString('en-AU')}` : ''}</td></tr>
            <tr><td><b>Truck</b></td><td>{TRUCKS[ld.truck]?.label}, {TRUCKS[ld.truck]?.t} t load size</td><td><b>Load mass</b></td><td><b>{tonnes(ld.mass_kg)}</b> ({Math.round(ld.mass_kg / cap * 100)}% of load size)</td></tr>
            <tr><td><b>From</b></td><td>ETA yard</td><td><b>Deliver to</b></td><td>{r.site}</td></tr>
            <tr><td><b>Carries</b></td><td colSpan={3}>{groups.join(', ')}</td></tr>
          </tbody></table>
          <table className="cd-table" style={{ marginTop: 10 }}>
            <thead><tr><th>Code</th><th>Description</th><th>Sequence</th><th>Qty</th><th>Unit kg</th><th>Total kg</th><th>Check</th></tr></thead>
            <tbody>{ld.lines.map((x, i) => <tr key={i}><td>{x.code}</td><td>{x.description}{!sMap.get(x.code)?.ticket_cell ? <b style={{ color: '#a33' }}> NOT ON PICK TICKET</b> : null}</td><td>{x.group}</td><td>{x.qty}</td><td>{x.unit_kg ?? '-'}</td><td>{x.kg ?? 'unweighed'}</td><td style={{ width: 40, border: '1px solid #9aa8a0' }}></td></tr>)}</tbody>
            <tfoot><tr><td colSpan={3}><b>Total</b></td><td><b>{ld.lines.reduce((a, x) => a + x.qty, 0)}</b></td><td></td><td><b>{ld.mass_kg.toLocaleString('en-AU')}</b></td><td></td></tr></tfoot>
          </table>
          {ld.load_no === 1 && groups.includes('Base kit') && <p style={{ marginTop: 8 }}>First truck: base kit on board so erection can start.</p>}
          {off.length > 0 && <p style={{ marginTop: 8 }}>{off.length} line(s) not on the picking slip ({off.map(x => x.code).join(', ')}): the yard adds them to the slip by hand.</p>}
          {ld.lines.some(x => x.kg == null) && <p style={{ marginTop: 8 }}>Unweighed lines are not in the load mass. Weigh or check before loading.</p>}
          <div style={{ display: 'grid', gridTemplateColumns: 'repeat(3,1fr)', gap: 12, marginTop: 16 }}>
            {[['Yard', 'Picked, counted and loaded'], ['Driver', 'Load checked and restrained'], ['Site', 'Received complete and undamaged']].map(([t, d]) => (
              <div key={t} style={{ border: '1px solid #9aa8a0', padding: 10 }}><b>{t}</b><p style={{ fontSize: 11 }}>{d}</p>
                <p className="cd-line">Name {t === 'Driver' && ld.driver_name ? <b style={{ color: '#10201a' }}>{ld.driver_name}</b> : null}</p><p className="cd-line">Signature</p><p className="cd-line">Date and time</p></div>))}
          </div>
          <p style={{ marginTop: 12, fontSize: 10, color: '#5b6b63' }}>Éire Total Access · {r.ref} · Load {ld.load_no} of {loads.length} · Job {proj?.job_no}</p>
        </section>
      })}
      {loads.length === 0 && <div className="card">No truck loads planned for {r.ref} yet.</div>}
      <style>{`@media print { .docket { break-after: page; page-break-after: always; margin: 0 !important; padding: 0 !important } @page { size: A4; margin: 12mm } }`}</style>
    </main>
  )
}

// ---------------------------------------------------------------- stock
function StockPage({ role }: { role: Role | null }) {
  const [tick, setTick] = useState(0)
  const stock = useQuery<Stock[]>(() => supabase.from('stock_items').select('*').order('sort', { nullsFirst: false }), [tick])
  const reqs = useQuery<Request[]>(() => supabase.from('material_requests').select(REQ_SELECT).eq('status', 'delivered'))
  const tpl = useQuery<{ name: string; updated_at: string }[]>(() => supabase.storage.from('project-files').list('templates'), [tick])
  const [search, setSearch] = useState('')
  const [cat, setCat] = useState('')
  const [count, setCount] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState<string | null>(null)
  const file = useRef<HTMLInputElement>(null)
  const hire = onHire(reqs.data ?? [])
  const live = (stock.data ?? []).filter(s => s.active && s.category)
  const cats = [...new Set(live.map(s => s.category!))]
  const rows = live.filter(s => (!cat || s.category === cat) && (!search || `${s.code} ${s.description}`.toLowerCase().includes(search.toLowerCase())))
  const canCount = role === 'yard' || role === 'admin'
  const template = (tpl.data ?? []).find(f => f.name === TEMPLATE_PATH.split('/')[1])
  const hireKg = [...hire].reduce((a, [c, n]) => a + n * ((stock.data ?? []).find(s => s.code === c)?.unit_mass_kg ?? 0), 0)

  const saveCount = async (s: Stock) => {
    const n = parseInt(count[s.code], 10)
    if (isNaN(n) || n < 0) return
    const e = await supabase.from('stock_items').update({ yard_qty: n, counted: true, counted_at: new Date().toISOString() }).eq('code', s.code)
    setMsg(e.error ? `✕ ${e.error.message}` : `✓ ${s.code} counted: ${n} in the yard.`)
    setCount(c => { const x = { ...c }; delete x[s.code]; return x }); setTick(t => t + 1)
  }
  const upload = async (f: File) => {
    const e = await supabase.storage.from('project-files').upload(TEMPLATE_PATH, f, { upsert: true, contentType: 'application/vnd.ms-excel.sheet.macroEnabled.12' })
    setMsg(e.error ? `✕ ${e.error.message}` : '✓ Picking slip template uploaded.'); setTick(t => t + 1)
  }
  const exportRows = () => [['Code', 'Description', 'Category', 'Unit kg', 'Rack qty', 'Pick ticket cell', 'In yard', 'Counted', 'Out on hire'],
    ...rows.map(s => [s.code, s.description, s.category, s.unit_mass_kg, s.rack_qty, s.ticket_cell, s.counted ? s.yard_qty : null, s.counted_at ? s.counted_at.slice(0, 10) : 'Not counted', hire.get(s.code) ?? 0])]

  return <>
    <div className="grid g4" style={{ marginBottom: 16 }}>
      <div className="card"><p className="muted small">Ringlock stock lines</p><div className="kpi num">{live.length}</div><p className="muted small">From the ETA stock list</p></div>
      <div className="card"><p className="muted small">Counted</p><div className="kpi num">{live.filter(s => s.counted).length}</div><p className="muted small">The rest show Not counted</p></div>
      <div className="card"><p className="muted small">Out on hire</p><div className="kpi num">{tonnes(hireKg)}</div></div>
      <div className="card"><p className="muted small">Picking slip template</p>
        <p className={`status ${template ? 't-ok' : 't-warn'}`} style={{ marginTop: 6 }}><span aria-hidden="true">{template ? '✓' : '!'}</span>{template ? 'Uploaded' : 'Not uploaded'}</p>
        {isYard(role) && <><input ref={file} type="file" accept=".xlsm" hidden aria-label="Picking slip template" onChange={e => { const f = e.target.files?.[0]; if (f) upload(f) }} />
          <button className="btn" style={{ marginTop: 8, minHeight: 48 }} onClick={() => file.current?.click()}>{template ? 'Replace template' : 'Upload template'}</button></>}
      </div>
    </div>
    {msg && <p className="small" role="status" style={{ marginBottom: 10 }}>{msg}</p>}
    <div className="head" style={{ marginBottom: 10 }}>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap' }}>
        <input className="field" style={{ width: 260, marginTop: 0 }} placeholder="Search code or description" aria-label="Search stock" value={search} onChange={e => setSearch(e.target.value)} />
        <select className="field" style={{ width: 260, marginTop: 0 }} aria-label="Category" value={cat} onChange={e => setCat(e.target.value)}><option value="">All categories</option>{cats.map(c => <option key={c}>{c}</option>)}</select>
      </div>
      <div className="chips">
        <button className="btn" onClick={async () => save(await xlsx('Stock', exportRows()), `ETA stock ${today()}.xlsx`)}>⇩ Excel</button>
        <button className="btn" onClick={() => save(csv(exportRows()), `ETA stock ${today()}.csv`)}>⇩ CSV</button>
      </div>
    </div>
    <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
      <table>
        <thead><tr><th>Code</th><th>Description</th><th>Category</th><th>Unit kg</th><th>Rack qty</th><th>In yard</th><th>Out on hire</th>{canCount && <th>Count</th>}</tr></thead>
        <tbody>{rows.map(s => <tr key={s.code}>
          <td className="num small">{s.code}</td><td className="small">{s.description}</td><td className="small muted">{s.category}</td>
          <td className="num small">{s.unit_mass_kg}</td><td className="num small">{s.rack_qty}</td>
          <td>{s.counted ? <span className="num"><b>{s.yard_qty}</b><div className="muted small">{day(s.counted_at)}</div></span> : <span className="status t-info"><span aria-hidden="true">○</span>Not counted</span>}</td>
          <td className="num">{hire.get(s.code) ?? 0}</td>
          {canCount && <td style={{ whiteSpace: 'nowrap' }}><input className="field num" style={{ width: 90, display: 'inline-block', marginTop: 0 }} type="number" min={0} aria-label={`Count ${s.code}`} value={count[s.code] ?? ''} onChange={e => setCount(c => ({ ...c, [s.code]: e.target.value }))} />
            <button className="btn" style={{ marginLeft: 6, minHeight: 48 }} disabled={!count[s.code]} onClick={() => saveCount(s)}>Save</button></td>}
        </tr>)}</tbody>
      </table>
    </div>
    {!canCount && <p className="muted small" style={{ marginTop: 8 }}>Stock counts are entered by the yard.</p>}
  </>
}

// ---------------------------------------------------------------- material on site, for the project page
export function MaterialOnSite({ project, role }: { project: { id: string; job_no: string; client_id: string; name: string }; role: Role | null }) {
  const reqs = useQuery<Request[]>(() => supabase.from('material_requests').select(REQ_SELECT).or(`project_id.eq.${project.id},to_project_id.eq.${project.id}`).order('created_at', { ascending: false }), [project.id])
  const clients = useClients(), stock = useStock()
  const sMap = useMemo(() => new Map((stock.data ?? []).map(s => [s.code, s])), [stock.data])
  const all = reqs.data ?? []
  const site = onSite(project.id, all, project.client_id)
  const name = (id: string) => clients.data?.find(c => c.id === id)?.name ?? 'Client'
  const multi = site.size > 1
  const order = [...site.keys()].sort((a, b) => (a === project.client_id ? -1 : b === project.client_id ? 1 : name(a).localeCompare(name(b))))
  const massOf = (m: Map<string, number>) => [...m].reduce((a, [c, n]) => a + n * (sMap.get(c)?.unit_mass_kg ?? 0), 0)
  const total = [...site.values()].reduce((a, m) => a + massOf(m), 0)
  const open = all.filter(r => r.status !== 'delivered' && r.status !== 'cancelled')
  const exportRows = () => [['Client', 'Code', 'Description', 'Group', 'Qty on site', 'Unit kg', 'Total kg'],
    ...order.flatMap(c => [...site.get(c)!].sort((a, b) => (sMap.get(a[0])?.sort ?? 999) - (sMap.get(b[0])?.sort ?? 999)).map(([code, n]) => { const s = sMap.get(code); return [name(c), code, s?.description ?? '', GROUPS[erectionGroup(s) - 1], n, s?.unit_mass_kg ?? null, s?.unit_mass_kg ? Math.round(n * s.unit_mass_kg * 100) / 100 : null] }))]

  return (
    <div className="card" style={{ padding: 0 }}>
      <div style={{ padding: 18 }} className="head">
        <div><h2>Material on site</h2><p className="muted small">Delivered orders and moves in, less returns counted in and moves out.{multi ? ' Split by client.' : ''}</p></div>
        <div className="chips">
          {canRaise(role) && <><a className="btn" href={`#/yard/new/order/${project.job_no}`} style={{ display: 'inline-flex', alignItems: 'center' }}>+ Order</a>
            <a className="btn" href={`#/yard/new/return/${project.job_no}`} style={{ display: 'inline-flex', alignItems: 'center' }}>Return</a>
            <a className="btn" href={`#/yard/new/transfer/${project.job_no}`} style={{ display: 'inline-flex', alignItems: 'center' }}>Move to job</a></>}
          {site.size > 0 && <button className="btn" onClick={async () => save(await xlsx('On site', exportRows()), `Job ${project.job_no} material on site ${today()}.xlsx`)}>⇩ Excel</button>}
        </div>
      </div>
      {reqs.error && <p className="t-bad small" style={{ padding: '0 18px' }}>Could not load: {reqs.error}</p>}
      {site.size === 0 && !reqs.loading && <p className="muted small" style={{ padding: '0 18px 18px' }}>Nothing on site yet.</p>}
      {site.size > 0 && <p style={{ padding: '0 18px 10px' }}><b>{tonnes(total)}</b> on site{multi ? ` across ${site.size} clients` : ''}</p>}
      {order.map(c => {
        const m = site.get(c)!
        const items = [...m].sort((a, b) => (sMap.get(a[0])?.sort ?? 999) - (sMap.get(b[0])?.sort ?? 999))
        return <details key={c} open={!multi || order.length <= 2} style={{ borderTop: '1px solid var(--line)' }}>
          <summary style={{ minHeight: 48, display: 'flex', alignItems: 'center', gap: 10, padding: '0 18px', cursor: 'pointer' }}>
            <b>{name(c)}</b>{c === project.client_id && multi ? <span className="pill">Project client</span> : null}
            <span className="muted small" style={{ marginLeft: 'auto' }}>{items.reduce((a, [, n]) => a + n, 0)} pieces · {tonnes(massOf(m))}</span></summary>
          <div style={{ overflowX: 'auto' }}><table>
            <thead><tr><th>Code</th><th>Description</th><th>Qty</th><th>Mass</th></tr></thead>
            <tbody>{items.map(([code, n]) => { const s = sMap.get(code); return <tr key={code}><td className="num small">{code}</td><td className="small">{s?.description ?? code}</td><td className={`num ${n < 0 ? 't-bad' : ''}`}><b>{n}</b>{n < 0 ? <div className="small">more returned than sent</div> : null}</td><td className="num small">{s?.unit_mass_kg ? kg(n * s.unit_mass_kg) : '-'}</td></tr> })}</tbody>
          </table></div>
        </details>
      })}
      {open.length > 0 && <div style={{ padding: 18, borderTop: '1px solid var(--line)' }}>
        <p className="small" style={{ fontWeight: 700 }}>Open yard requests</p>
        <div className="list small">{open.map(r => <div key={r.id}><a href={`#/yard/req/${r.ref}`}><b className="num">{r.ref}</b></a><span>{KIND[r.kind].label}</span><span style={{ marginLeft: 'auto' }}><ReqStatus r={r} /></span></div>)}</div>
      </div>}
    </div>
  )
}

const slotText = (ld: Load) => ld.deliver_on ? `${new Date(ld.deliver_on + 'T12:00').toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' })}${ld.deliver_time ? `, ${ld.deliver_time.slice(0, 5)}` : ''}` : 'Not set'

// ---------------------------------------------------------------- planner, its own section (AV, 6 Dec 2026)
export function PlannerPage({ sub, role }: { sub?: string; role: Role | null }) {
  const crew = sub === 'crew', runs = sub === 'inspections'
  return (
    <main>
      <div className="head"><div><h1>Planner</h1><p className="muted small">Who is on which job each day. Crew come from the crew register.</p></div></div>
      <div className="chips" role="tablist" style={{ marginBottom: 16 }}>
        {[['', 'Week'], ['inspections', 'Inspection runs'], ['crew', 'Crew register']].map(([k, l]) => <a key={k} role="tab" aria-selected={(sub ?? '') === k} className={`chip ${(sub ?? '') === k ? 'on' : ''}`} href={`#/planner${k ? '/' + k : ''}`} style={{ display: 'inline-flex', alignItems: 'center', minHeight: 48 }}>{l}</a>)}
      </div>
      {crew ? <Crew role={role} /> : runs ? <InspectionRuns role={role} /> : <Planner role={role} />}
    </main>
  )
}

interface CrewRow { id: string; name: string; classification: string; phone: string | null; active: boolean; onboarding_id?: string | null; email?: string | null }
interface Assign { id: string; crew_id: string; project_id: string | null; day: string; note: string | null }
const monday = (d: Date) => { const x = new Date(d); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x }
const iso = (d: Date) => d.toLocaleDateString('en-CA')

function Planner({ role }: { role: Role | null }) {
  const [start, setStart] = useState(() => monday(new Date()))
  const [tick, setTick] = useState(0)
  const [msg, setMsg] = useState<string | null>(null)
  const days = Array.from({ length: 7 }, (_, i) => { const d = new Date(start); d.setDate(d.getDate() + i); return d })
  const crew = useQuery<CrewRow[]>(() => supabase.from('crew').select('*').eq('active', true).order('name'), [tick])
  const plan = useQuery<Assign[]>(() => supabase.from('planner_assignments').select('*').gte('day', iso(days[0])).lte('day', iso(days[6])), [iso(start), tick])
  const projects = useProjects()
  const live = (projects.data ?? []).filter(p => !['complete', 'lost'].includes(p.status))
  const can = isOffice(role)
  const at = (c: string, d: string) => (plan.data ?? []).find(a => a.crew_id === c && a.day === d)
  const setCell = async (c: string, d: string, pid: string) => {
    const cur = at(c, d)
    const e = !pid ? (cur ? await supabase.from('planner_assignments').delete().eq('id', cur.id) : { error: null })
      : await supabase.from('planner_assignments').upsert({ crew_id: c, day: d, project_id: pid }, { onConflict: 'crew_id,day' })
    setMsg(e.error ? `✕ ${e.error.message}` : null); setTick(t => t + 1)
  }
  const shift = (n: number) => { const d = new Date(start); d.setDate(d.getDate() + n); setStart(d) }
  const pjob = (id: string | null) => live.find(p => p.id === id) ?? projects.data?.find(p => p.id === id)
  const exportRows = () => [['Crew', 'Classification', ...days.map(d => d.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric', month: 'short' }))],
    ...(crew.data ?? []).map(c => [c.name, c.classification, ...days.map(d => { const a = at(c.id, iso(d)); const p = a ? pjob(a.project_id) : null; return p ? `${p.job_no} ${p.name}` : '' })])]
  const perJob = new Map<string, number>()
  for (const a of plan.data ?? []) if (a.project_id) perJob.set(a.project_id, (perJob.get(a.project_id) ?? 0) + 1)

  return <>
    <div className="head" style={{ marginBottom: 10 }}>
      <div className="chips">
        <button className="btn" onClick={() => shift(-7)} aria-label="Previous week">←</button>
        <button className="btn" onClick={() => setStart(monday(new Date()))}>This week</button>
        <button className="btn" onClick={() => shift(7)} aria-label="Next week">→</button>
        <span className="pill">Week of {days[0].toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric' })}</span>
      </div>
      <div className="chips">
        <button className="btn" onClick={async () => save(await xlsx('Planner', exportRows()), `ETA planner week of ${iso(days[0])}.xlsx`)}>⇩ Excel</button>
        <button className="btn" onClick={() => save(csv(exportRows()), `ETA planner week of ${iso(days[0])}.csv`)}>⇩ CSV</button>
      </div>
    </div>
    {msg && <p className="small t-bad" role="alert">{msg}</p>}
    {!can && <p className="muted small" style={{ marginBottom: 8 }}>Management and contract admin set the planner. You can view it.</p>}
    <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
      <table>
        <thead><tr><th>Crew</th>{days.map(d => <th key={iso(d)} className={iso(d) === today() ? 't-ok' : ''}>{d.toLocaleDateString('en-AU', { weekday: 'short', day: 'numeric' })}</th>)}</tr></thead>
        <tbody>{(crew.data ?? []).map(c => <tr key={c.id}>
          <td style={{ whiteSpace: 'nowrap' }}><b>{c.name}</b><div className="muted small">{c.classification}</div></td>
          {days.map(d => { const a = at(c.id, iso(d)); const p = a ? pjob(a.project_id) : null
            return <td key={iso(d)} style={{ minWidth: 130 }}>{can
              ? <select className="field small" style={{ marginTop: 0 }} aria-label={`${c.name} ${d.toLocaleDateString('en-AU')}`} value={a?.project_id ?? ''} onChange={e => setCell(c.id, iso(d), e.target.value)}>
                  <option value="">Free</option>{live.map(p => <option key={p.id} value={p.id}>{p.job_no} {p.name}</option>)}</select>
              : <span className="small">{p ? `${p.job_no} ${p.name}` : <span className="muted">Free</span>}</span>}</td> })}
        </tr>)}</tbody>
      </table>
    </div>
    {perJob.size > 0 && <div className="card" style={{ marginTop: 16 }}><h2>Crew days this week by job</h2>
      <div className="list small" style={{ marginTop: 8 }}>{[...perJob].sort((a, b) => b[1] - a[1]).map(([id, n]) => { const p = pjob(id); return <div key={id}><b className="num">{n}</b><span>{p ? <a href={`#/project/${p.job_no}`}>{p.job_no} {p.name}</a> : 'Job'}</span></div> })}</div></div>}
  </>
}

// ---------------------------------------------------------------- crew register
function Crew({ role }: { role: Role | null }) {
  const [tick, setTick] = useState(0)
  const crew = useQuery<CrewRow[]>(() => supabase.from('crew').select('*').order('active', { ascending: false }).order('name'), [tick])
  const [f, setF] = useState({ name: '', classification: '', phone: '' })
  const [err, setErr] = useState<string | null>(null)
  const can = isOffice(role)
  const add = async () => {
    if (!f.name.trim() || !f.classification.trim()) return setErr('Name and classification are needed.')
    const e = await supabase.from('crew').insert({ name: f.name.trim(), classification: f.classification.trim(), phone: f.phone.trim() || null })
    if (e.error) return setErr(e.error.message)
    setF({ name: '', classification: '', phone: '' }); setErr(null); setTick(t => t + 1)
  }
  const toggle = async (c: CrewRow) => { const e = await supabase.from('crew').update({ active: !c.active }).eq('id', c.id); setErr(e.error?.message ?? null); setTick(t => t + 1) }
  const rows = crew.data ?? []
  const exportRows = () => [['Name', 'Classification', 'Phone', 'Active'], ...rows.map(c => [c.name, c.classification, c.phone, c.active ? 'Yes' : 'No'])]
  return <>
    {can && <OnboardingImport have={new Set(rows.map(c => c.onboarding_id).filter(Boolean) as string[])} linked={rows.filter(c => c.onboarding_id)} onDone={() => setTick(t => t + 1)} />}
    {can && <div className="card" style={{ marginBottom: 16 }}>
      <h2>Add crew member</h2>
      <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', marginTop: 10 }}>
        <label className="small">Name<input className="field" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></label>
        <label className="small">Classification<input className="field" list="crew-classes" value={f.classification} onChange={e => setF({ ...f, classification: e.target.value })} />
          <datalist id="crew-classes">{[...new Set([...CREW_ROLES, ...rows.map(c => c.classification)])].map(c => <option key={c} value={c} />)}</datalist></label>
        <label className="small">Phone<input className="field" type="tel" value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} /></label>
      </div>
      {err && <p className="small t-bad" role="alert" style={{ marginTop: 8 }}>✕ {err}</p>}
      <button className="btn primary" style={{ marginTop: 12 }} onClick={add}>Add to register</button>
    </div>}
    <div className="head" style={{ marginBottom: 10 }}><span className="muted small">{rows.filter(c => c.active).length} active · {rows.filter(c => !c.active).length} inactive</span>
      <div className="chips"><button className="btn" onClick={async () => save(await xlsx('Crew', exportRows()), `ETA crew register ${today()}.xlsx`)}>⇩ Excel</button></div></div>
    <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
      <table><thead><tr><th>Name</th><th>Classification</th><th>Phone</th><th>Status</th>{can && <th></th>}</tr></thead>
        <tbody>{rows.map(c => <tr key={c.id}><td><b>{c.name}</b></td><td>{c.classification}</td><td className="num">{c.phone ? <a href={`tel:${c.phone.replace(/\s/g, '')}`}>{c.phone}</a> : '-'}</td>
          <td>{c.active ? <span className="status t-ok"><span aria-hidden="true">✓</span>Active</span> : <span className="status t-info"><span aria-hidden="true">○</span>Inactive</span>}</td>
          {can && <td><button className="btn" onClick={() => toggle(c)}>{c.active ? 'Set inactive' : 'Set active'}</button></td>}</tr>)}</tbody></table>
    </div>
  </>
}
