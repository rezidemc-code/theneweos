import { DraftsBanner } from '../components/PhoneHome'
import { lazy, Suspense, useState } from 'react'
import { supabase, type Role } from '../lib/supabase'
const HseDashboard = lazy(() => import('../components/HseDashboard').then(m => ({ default: m.HseDashboard })))
import { openStoredPhoto } from '../lib/photo'
import { useQuery } from '../lib/useQuery'
import { ago, day } from '../lib/format'
import { go } from '../lib/route'
import { MasterTagRegister } from '../components/Handover'
import { HazardForm, IncidentForm, InvestigationForm, PrestartForm, Take5Form } from './HseForms'

interface Me { id: string; name: string }
type Kind = 'prestart' | 'take5' | 'hazard' | 'incident' | 'investigation'
interface Item {
  id: string; ref: string; kind: Kind; title: string; detail: string | null; risk: string | null; category: string | null; severity: string | null; status: string
  triage_note: string | null; raised_by_name: string | null; raised_at: string; occurred_at: string | null; site: string | null; parent_id: string | null
  closed_at: string | null; closed_by_name: string | null; data: Record<string, unknown>; projects?: { job_no: string; name: string } | null
}
interface Action { id: string; safety_item_id: string; action: string; control_type: string | null; owner_name: string | null; due_on: string | null; status: string; done_on: string | null; notes: string | null }

export const KINDS: Record<Kind, { label: string; short: string; blurb: string; icon: string }> = {
  prestart: { label: 'Daily pre-start', short: 'Pre-start', blurb: 'Tasks, hazards and controls for the day, signed by everyone on site.', icon: '☀' },
  take5: { label: 'Take 5', short: 'Take 5', blurb: 'Stop and think before each task.', icon: '✋' },
  hazard: { label: 'Hazard observation', short: 'Hazard', blurb: 'Unsafe condition, unsafe act or a positive observation. Risk rated.', icon: '⚠' },
  incident: { label: 'Incident report', short: 'Incident', blurb: 'Incident, near miss or injury. WorkSafe check, photos and sign-off.', icon: '✚' },
  investigation: { label: 'Incident investigation', short: 'Investigation', blurb: 'Timeline, root cause, corrective actions and close-out.', icon: '⌕' },
}
const ROUTE: Record<string, Kind> = { prestart: 'prestart', take5: 'take5', hazard: 'hazard', incident: 'incident', investigation: 'investigation' }
const STATUS: Record<string, [string, string, string]> = {
  new: ['New', 't-warn', '●'], triaged: ['Triaged', 't-info', '◔'], action: ['Action open', 't-warn', '!'], investigation: ['Investigating', 't-bad', '⌕'], monitor: ['Monitoring', 't-info', '◑'], closed: ['Closed', 't-ok', '✓'],
}
const RISK_TONE: Record<string, string> = { Low: 't-ok', Medium: 't-warn', High: 't-bad', Extreme: 't-bad', Critical: 't-bad' }
const isMgmt = (r: Role | null) => r === 'admin' || r === 'management' || r === 'contract_admin'

export function StatusChip({ s }: { s: string }) {
  const m = STATUS[s] ?? STATUS.new
  return <span className={`status ${m[1]}`}><span aria-hidden="true">{m[2]}</span>{m[0]}</span>
}
function RiskChip({ r }: { r: string | null }) {
  if (!r) return <span className="muted small">-</span>
  return <span className={`status ${RISK_TONE[r] ?? ''}`}><span aria-hidden="true">{r === 'Low' ? '▿' : '▲'}</span>{r}</span>
}

export function HsePage({ sub, arg, role, me }: { sub?: string; arg?: string; role: Role | null; me: Me }) {
  if (sub === 'new' && arg && ROUTE[arg]) {
    const k = ROUTE[arg]
    if (k === 'hazard') return <HazardForm me={me} />
    if (k === 'prestart') return <PrestartForm me={me} />
    if (k === 'take5') return <Take5Form me={me} />
    if (k === 'incident') return <IncidentForm me={me} />
    return <InvestigationForm me={me} incidentRef={location.hash.split('/')[4]} />
  }
  if (sub === 'item' && arg) return <HseItem refNo={decodeURIComponent(arg)} role={role} />
  return <HseBoard tab={sub} role={role} me={me} />
}

function HseBoard({ tab, role, me }: { tab?: string; role: Role | null; me: Me }) {
  const [kind, setKind] = useState<'all' | Kind>('all')
  const [open, setOpen] = useState(true)
  const items = useQuery<Item[]>(() => supabase.from('safety_items').select('*, projects(job_no,name)').order('raised_at', { ascending: false }).limit(300))
  const acts = useQuery<Action[]>(() => supabase.from('corrective_actions').select('*').order('due_on', { ascending: true, nullsFirst: false }))
  const all = items.data ?? []
  const today = new Date().toLocaleDateString('en-CA')
  const rows = all.filter(i => (kind === 'all' || i.kind === kind) && (!open || i.status !== 'closed'))
  const openActs = (acts.data ?? []).filter(a => a.status === 'open')
  const overdue = openActs.filter(a => a.due_on && a.due_on < today)
  const byRef = new Map(all.map(i => [i.id, i]))
  const showActions = tab === 'actions'
  const showTags = tab === 'scaffold'
  const showStats = tab === 'stats'

  return (
    <main>
      <div className="head"><div><h1>HSE</h1><p className="muted small">Pre-starts, Take 5s, hazards, incidents, investigations and corrective actions.</p></div></div>
      <div className={`grid g4 ${showTags ? 'desk' : ''}`} style={{ marginBottom: 16 }}>
        <div className="card"><p className="muted small">Pre-starts today</p><div className="kpi num">{all.filter(i => i.kind === 'prestart' && (i.occurred_at ?? i.raised_at).slice(0, 10) === today).length}</div></div>
        <div className="card"><p className="muted small">Open hazards</p><div className="kpi num t-warn">{all.filter(i => i.kind === 'hazard' && i.status !== 'closed').length}</div></div>
        <div className="card"><p className="muted small">Open incidents</p><div className="kpi num t-bad">{all.filter(i => i.kind === 'incident' && i.status !== 'closed').length}</div></div>
        <div className="card"><p className="muted small">Actions open · overdue</p><div className="kpi num">{openActs.length} <span className={overdue.length ? 't-bad' : 'muted'} style={{ fontSize: 22 }}>· {overdue.length}</span></div></div>
      </div>

      {!showTags && <DraftsBanner userId={me.id} />}
      <h2 className={showTags ? 'desk' : ''} style={{ marginBottom: 10 }}>Start a form</h2>
      <div className={`grid ${showTags ? 'desk' : ''}`} style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(210px,1fr))', marginBottom: 20 }}>
        {(Object.keys(KINDS) as Kind[]).map(k => (
          <a key={k} className="card click" href={`#/hse/new/${k}`} style={{ padding: 16 }}>
            <p style={{ fontSize: 22 }} aria-hidden="true">{KINDS[k].icon}</p><h3>{KINDS[k].label}</h3><p className="muted small">{KINDS[k].blurb}</p>
          </a>
        ))}
      </div>

      <div className="head" style={{ marginBottom: 10 }}>
        {/* Section and filters as drop-down selectors (AV, 6 Dec 2026) */}
        <div className="pickers">
          <label className="picker"><span className="small muted">View</span>
            <select className="field" value={showStats ? 'stats' : showTags ? 'scaffold' : showActions ? 'actions' : ''} onChange={e => { location.hash = `#/hse${e.target.value ? `/${e.target.value}` : ''}` }}>
              <option value="stats">Dashboard and TRIFR</option>
              <option value="">Register</option>
              <option value="scaffold">Scaffold tags</option>
              <option value="actions">Corrective actions{overdue.length ? ` (${overdue.length} overdue)` : ''}</option>
            </select>
          </label>
          {!showActions && !showTags && !showStats && <>
            <label className="picker"><span className="small muted">Form type</span>
              <select className="field" value={kind} onChange={e => setKind(e.target.value as typeof kind)}>
                {(['all', 'prestart', 'take5', 'hazard', 'incident', 'investigation'] as const).map(k => <option key={k} value={k}>{k === 'all' ? 'All forms' : KINDS[k].short}</option>)}
              </select>
            </label>
            <label className="picker"><span className="small muted">Status</span>
              <select className="field" value={open ? 'open' : 'all'} onChange={e => setOpen(e.target.value === 'open')}>
                <option value="open">Open only</option>
                <option value="all">Open and closed</option>
              </select>
            </label>
          </>}
        </div>
      </div>
      {(items.error || acts.error) && <div className="card t-bad">Could not load: {items.error ?? acts.error}</div>}

      {!showActions && !showTags && !showStats && <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
        <table>
          <thead><tr><th>Ref</th><th>Type</th><th>What</th><th>Project</th><th>By</th><th>When</th><th>Risk</th><th>Status</th></tr></thead>
          <tbody>
            {rows.map(i => (
              <tr key={i.id} className="row" onClick={() => go(`hse/item/${i.ref}`)}>
                <td className="num"><a href={`#/hse/item/${i.ref}`}><b>{i.ref}</b></a></td>
                <td className="small">{KINDS[i.kind]?.short ?? i.kind}</td>
                <td>{i.title}<div className="muted small">{i.detail}</div></td>
                <td className="small">{i.projects ? `${i.projects.job_no} ${i.projects.name}` : '-'}</td>
                <td className="small">{i.raised_by_name ?? '-'}</td>
                <td className="small num">{ago(i.occurred_at ?? i.raised_at)}</td>
                <td><RiskChip r={i.risk} /></td><td><StatusChip s={i.status} /></td>
              </tr>
            ))}
            {!items.loading && rows.length === 0 && <tr><td colSpan={8} className="muted">Nothing here.</td></tr>}
          </tbody>
        </table>
      </div>}

      {showStats && <Suspense fallback={<div className="card muted">Loading…</div>}><HseDashboard role={role} /></Suspense>}
      {showTags && <MasterTagRegister />}
      {showActions && <ActionsTable actions={acts.data ?? []} byId={byRef} role={role} />}
    </main>
  )
}

function ActionsTable({ actions, byId, role, onChange }: { actions: Action[]; byId: Map<string, Item>; role: Role | null; onChange?: () => void }) {
  const [local, setLocal] = useState<Record<string, string>>({})
  const [err, setErr] = useState<string | null>(null)
  const today = new Date().toLocaleDateString('en-CA')
  const setStatus = async (a: Action, status: string) => {
    const r = await supabase.from('corrective_actions').update({ status, done_on: status === 'open' ? null : (a.done_on ?? today) }).eq('id', a.id)
    if (r.error) setErr(r.error.message); else { setLocal(x => ({ ...x, [a.id]: status })); onChange?.() }
  }
  const can = isMgmt(role) || role === 'yard'
  const A_STATUS: Record<string, [string, string, string]> = { open: ['Open', 't-warn', '○'], done: ['Done', 't-ok', '✓'], effective: ['Effective', 't-ok', '✓✓'], not_effective: ['Not effective', 't-bad', '✕'] }
  return (
    <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
      {err && <p className="small t-bad" role="alert" style={{ padding: '10px 18px' }}>✕ {err}</p>}
      <table>
        <thead><tr><th>Action</th><th>From</th><th>Control</th><th>Who</th><th>Due</th><th>Status</th>{can && <th>Update</th>}</tr></thead>
        <tbody>
          {actions.map(a => {
            const s = local[a.id] ?? a.status
            const m = A_STATUS[s] ?? A_STATUS.open
            const src = byId.get(a.safety_item_id)
            const late = s === 'open' && a.due_on && a.due_on < today
            return (
              <tr key={a.id}>
                <td>{a.action}</td>
                <td className="small num">{src ? <a href={`#/hse/item/${src.ref}`}>{src.ref}</a> : '-'}</td>
                <td className="small">{a.control_type ?? '-'}</td><td className="small">{a.owner_name ?? '-'}</td>
                <td className={`small num ${late ? 't-bad' : ''}`}>{a.due_on ? `${late ? '! ' : ''}${day(a.due_on)}` : '-'}</td>
                <td><span className={`status ${m[1]}`}><span aria-hidden="true">{m[2]}</span>{m[0]}</span></td>
                {can && <td><select className="field" style={{ minHeight: 40 }} value={s} onChange={e => setStatus(a, e.target.value)} aria-label={`Update ${a.action}`}>
                  {Object.entries(A_STATUS).map(([k, v]) => <option key={k} value={k}>{v[0]}</option>)}</select></td>}
              </tr>
            )
          })}
          {actions.length === 0 && <tr><td colSpan={7} className="muted">No corrective actions.</td></tr>}
        </tbody>
      </table>
    </div>
  )
}

// Readable view of any saved form
const LABELS: Record<string, string> = {
  shift: 'Shift', location: 'Location', types: 'Type', critical_risks: 'Reasons for raising', people_eire: 'People, Éire', people_other: 'People, other', job_stopped: 'Job stopped',
  done_now: 'Done now', done_detail: 'Details', best_fix: 'Best fix', fix_detail: 'Fix details', follow_up: 'Follow-up', told_supervisor: 'Told supervisor', risk: 'Risk',
  project_id: '', site: 'Site', date: 'Date', start: 'Start time', by: 'Taken by', maxT: 'Max °C', gusts: 'Gusts km/h', weatherNote: 'Weather notes', tasks: 'Tasks', hazards: 'Hazards and controls',
  high_risk_work: 'High-risk work', toolbox: 'Toolbox topic', muster: 'Muster point', firstAid: 'First aider', hospital: 'Nearest hospital', other: 'Anything else', people: 'Everyone on site',
  task: 'Task', stopped_and_looked: 'Stopped and looked', ppe_right: 'Right PPE and tools', permits_in_place: 'Permits in place', safe_to_start: 'Safe to start', note: 'Note',
  what_happened: 'What happened', actual_outcome: 'Actual outcome', injury: 'Injury', treatment: 'Treatment', immediate_actions: 'Done straight away', worksafe_notifiable: 'Could be notifiable to WorkSafe WA',
  supervisor_told: 'Supervisor told', supervisor_who: 'Supervisor', client_told: 'Client told', client_who: 'Client contact', witnesses: 'Witnesses',
  incident_ref: 'Incident', timeline: 'Timeline', contributing_factors: 'Contributing factors', root_cause: 'Root cause', team: 'Investigation team',
}
function show(v: unknown): string {
  if (v == null || v === '') return '-'
  if (typeof v === 'boolean') return v ? 'Yes' : 'No'
  if (Array.isArray(v)) return v.length ? v.map(x => (typeof x === 'object' && x ? Object.entries(x).filter(([k]) => k !== 'signed_at').map(([, y]) => y).filter(Boolean).join(' · ') + ((x as { signed_at?: string }).signed_at ? ` · ✓ signed ${new Date((x as { signed_at: string }).signed_at).toLocaleTimeString('en-AU', { hour: '2-digit', minute: '2-digit' })}` : '') : String(x))).join('\n') : 'None'
  if (typeof v === 'object' && v && 'band' in v && 'score' in v) { const r = v as { consequence: string; likelihood: string; score: number; band: string }; return `${r.band} (${r.consequence} × ${r.likelihood} = ${r.score})` }
  if (typeof v === 'object') return Object.values(v as object).filter(x => x != null && x !== '').join(' · ')
  return String(v)
}

function HseItem({ refNo, role }: { refNo: string; role: Role | null }) {
  const [tick, setTick] = useState(0)
  const it = useQuery<Item>(() => supabase.from('safety_items').select('*, projects(job_no,name)').eq('ref', refNo).single(), [refNo, tick])
  const acts = useQuery<Action[]>(() => it.data ? supabase.from('corrective_actions').select('*').eq('safety_item_id', it.data.id) : Promise.resolve({ data: [], error: null }), [it.data?.id, tick])
  const linked = useQuery<{ id: string; ref: string; kind: Kind; title: string; status: string }[]>(() => it.data ? supabase.from('safety_items').select('id,ref,kind,title,status').or(`parent_id.eq.${it.data.id}${it.data.parent_id ? `,id.eq.${it.data.parent_id}` : ''}`) : Promise.resolve({ data: [], error: null }), [it.data?.id])
  const [note, setNote] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  if (it.loading && !it.data) return <main><p className="muted">Loading…</p></main>
  if (!it.data) return <main><div className="card">{refNo} not found. <a href="#/hse">Back to HSE</a></div></main>
  const i = it.data
  const photos = (i.data.photos as string[] | undefined) ?? []
  const statements = (i.data.witness_statements as { name: string; path: string }[] | undefined) ?? []
  const openPhoto = (p: string) => openStoredPhoto(p)
  const mgmt = isMgmt(role) || role === 'yard'
  const update = async (status: string) => {
    setErr(null)
    const r = await supabase.from('safety_items').update({ status, triage_note: note ?? i.triage_note, ...(status === 'closed' ? { closed_at: new Date().toISOString() } : { closed_at: null }) }).eq('id', i.id)
    if (r.error) setErr(r.error.message); else setTick(t => t + 1)
  }
  const order = Object.keys(LABELS)
  const entries = Object.entries(i.data).filter(([k]) => k !== 'photos' && k !== 'witness_statements' && k !== 'project_id' && k !== 'placeholder_checklist')
    .sort(([a], [b]) => (order.indexOf(a) + 1 || 999) - (order.indexOf(b) + 1 || 999))

  return (
    <main style={{ maxWidth: 980, margin: '0 auto' }}>
      <a href="#/hse" className="muted small">← HSE</a>
      <div className="head" style={{ marginTop: 8 }}>
        <div><p className="muted small num">{i.ref} · {KINDS[i.kind]?.label} · {i.projects ? `${i.projects.job_no} ${i.projects.name}` : 'No project'}</p><h1>{i.title}</h1>
          <p className="muted small">Raised by {i.raised_by_name ?? 'unknown'} · {day(i.occurred_at ?? i.raised_at)} {new Date(i.occurred_at ?? i.raised_at).toLocaleTimeString('en-AU', { hour: '2-digit', minute: '2-digit' })}{i.site ? ` · ${i.site}` : ''}</p></div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}><RiskChip r={i.risk} /><StatusChip s={i.status} /></div>
      </div>
      <div className="grid g2" style={{ alignItems: 'start' }}>
        <div className="card">
          {i.detail && <p style={{ whiteSpace: 'pre-wrap', marginBottom: 10 }}>{i.detail}</p>}
          <div className="list small">
            {entries.map(([k, v]) => <div key={k} style={{ alignItems: 'flex-start' }}><span className="muted" style={{ minWidth: 170 }}>{LABELS[k] ?? k}</span><span style={{ whiteSpace: 'pre-wrap' }}>{show(v)}</span></div>)}
          </div>
          {statements.length > 0 && <div style={{ marginTop: 12 }}><p className="small" style={{ fontWeight: 700 }}>Witness statements</p>
            {statements.map(st => <button key={st.path} className="btn" style={{ margin: '6px 8px 0 0' }} onClick={() => openPhoto(st.path)}>▤ {st.name}</button>)}</div>}
          {photos.length > 0 && <p style={{ marginTop: 12 }}>{photos.map((p, n) => <button key={p} className="btn" style={{ marginRight: 8 }} onClick={() => openPhoto(p)}>Photo {n + 1}</button>)}</p>}
        </div>
        <div className="grid" style={{ alignContent: 'start' }}>
          {i.kind !== 'prestart' && <div className="card">
            <h2>Triage</h2>
            {i.triage_note && <p className="small" style={{ marginTop: 6 }}>{i.triage_note}</p>}
            {mgmt ? <>
              <textarea className="field" rows={3} style={{ width: '100%', marginTop: 8 }} placeholder="Triage note" value={note ?? i.triage_note ?? ''} onChange={e => setNote(e.target.value)} aria-label="Triage note" />
              <div className="chips" style={{ marginTop: 8 }}>
                {Object.keys(STATUS).map(s => <button key={s} className={`chip ${i.status === s ? 'on' : ''}`} aria-pressed={i.status === s} onClick={() => update(s)}>{STATUS[s][2]} {STATUS[s][0]}</button>)}
              </div>
            </> : <p className="muted small">Management triages this.</p>}
            {err && <p className="small t-bad" role="alert">✕ {err}</p>}
          </div>}
          {i.kind === 'incident' && <a className="btn primary" style={{ display: 'inline-flex', alignItems: 'center', justifyContent: 'center' }} href={`#/hse/new/investigation/${i.ref}`}>Start investigation</a>}
          {(linked.data ?? []).filter(l => l.id !== i.id).length > 0 && <div className="card"><h2>Linked</h2><div className="list small" style={{ marginTop: 6 }}>
            {(linked.data ?? []).filter(l => l.id !== i.id).map(l => <div key={l.id}><a className="num" href={`#/hse/item/${l.ref}`}><b>{l.ref}</b></a><span>{KINDS[l.kind]?.short}</span><span style={{ marginLeft: 'auto' }}><StatusChip s={l.status} /></span></div>)}
          </div></div>}
        </div>
      </div>
      <h2 style={{ margin: '18px 0 10px' }}>Corrective actions</h2>
      <ActionsTable actions={acts.data ?? []} byId={new Map([[i.id, i]])} role={role} onChange={() => setTick(t => t + 1)} />
    </main>
  )
}
