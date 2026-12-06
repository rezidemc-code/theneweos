import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase, type Role } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'
import { money } from '../lib/format'
import { go } from '../lib/route'
import { Spark } from '../components/Charts'
import { BdStrategy } from '../components/BdStrategy'
import { BdMeeting } from '../components/BdMeeting'
import {
  STAGES, OPEN, LOST_REASONS, DEFAULT_ROT, DIVISIONS, SCOPES, type BdJob, type BdLog, type RotDays, type Stage, type Division, type Scope,
  historyRates, likelyOf, coldness, totals, short, today, addDays, toCsv,
} from '../lib/bd'

type Me = { id: string; name: string }
type Person = { id: string; full_name: string | null; email: string }
const SEL = '*,clients(name),quotes(quote_no,status,total,sent_on,title),projects(job_no,name)'
const STAGE_TONE: Record<Stage, [string, string]> = { 'Blue Sky': ['info', '◌'], Tendered: ['warn', '◔'], Active: ['ok', '●'], Completed: ['ok', '✓'], Lost: ['bad', '✕'] }
const StageBadge = ({ s }: { s: Stage }) => <span className={`status t-${STAGE_TONE[s][0]}`}><span aria-hidden="true">{STAGE_TONE[s][1]}</span>{s}</span>
const dd = (d: string | null) => d ? new Date(d + 'T00:00:00').toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: '2-digit' }) : '-'

async function logIt(job_id: string, note: string, me: Me, kind = 'change', contact_name?: string | null) {
  await supabase.from('bd_log').insert({ job_id, note, kind, contact_name: contact_name || null, by_id: me.id, by_name: me.name })
}

export function BdPage({ sub, arg, role, me }: { sub?: string; arg?: string; role: Role | null; me: Me }) {
  const [tick, setTick] = useState(0)
  const refresh = () => setTick(t => t + 1)
  const jobsQ = useQuery<BdJob[]>(() => supabase.from('bd_jobs').select(SEL).order('value', { ascending: false }), [tick], 'bd-jobs')
  const can = useQuery<boolean>(() => supabase.rpc('bd_can'), [me.id], 'bd-can')
  const members = useQuery<{ name: string; profile_id: string | null }[]>(() => supabase.from('bd_members').select('name,profile_id').order('name'), [tick], 'bd-members')
  const people = { data: (members.data ?? []).filter(m => m.profile_id).map(m => ({ id: m.profile_id!, full_name: m.name, email: '' })) as Person[] }
  const [access, setAccess] = useState(false)
  const rotQ = useQuery<{ value: RotDays }>(() => supabase.from('bd_settings').select('value').eq('key', 'rot_days').maybeSingle(), [tick])
  const [snapTick, setSnapTick] = useState(0)
  const snaps = useQuery<{ on_date: string; totals: Record<string, unknown> }[]>(() => supabase.from('bd_snapshots').select('on_date,totals').order('on_date', { ascending: false }).limit(90), [snapTick])
  useEffect(() => { supabase.rpc('bd_snapshot').then(() => setSnapTick(t => t + 1)) }, [tick])

  const [stages, setStages] = useState<Set<Stage>>(new Set(OPEN))
  const [owner, setOwner] = useState<string>('all')
  const [text, setText] = useState('')
  const [only, setOnly] = useState<'' | 'overdue' | 'cold' | 'est'>('')
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [toast, setToast] = useState<{ msg: string; undo?: () => Promise<void> } | null>(null)
  const [lostAsk, setLostAsk] = useState<{ ids: string[]; then?: () => void } | null>(null)
  const [adding, setAdding] = useState(false)
  const [rotEdit, setRotEdit] = useState(false)
  const [meeting, setMeeting] = useState<string[] | null>(null)
  // Three registers, as in the current BD register: Metro, Ropes, Regional. The last one used is kept on this device.
  const [div, setDivRaw] = useState<Division>(() => { const v = localStorage.getItem('eos-bd-division'); return (DIVISIONS as readonly string[]).includes(v ?? '') ? v as Division : 'Metro' })
  const setDiv = (d: Division) => { setDivRaw(d); localStorage.setItem('eos-bd-division', d); setSel(new Set()) }

  const allJobs = useMemo(() => jobsQ.data ?? [], [jobsQ.data])
  const jobs = useMemo(() => allJobs.filter(j => (j.division ?? 'Metro') === div), [allJobs, div])
  const rot = { ...DEFAULT_ROT, ...(rotQ.data?.value ?? {}) }
  // Win history uses the whole register, so a client's record counts in every division
  const hist = useMemo(() => historyRates(allJobs), [allJobs])
  const tot = useMemo(() => totals(jobs, hist), [jobs, hist])
  const ownerName = (id: string | null) => { const p = (people.data ?? []).find(x => x.id === id); return p ? (p.full_name ?? p.email) : '' }
  const strategy = sub === 'strategy'
  const open = strategy ? undefined : allJobs.find(j => String(j.ref) === arg)

  if (can.loading && can.data == null) return <main><p className="muted">Loading…</p></main>
  if (can.data !== true) return <main><div className="card"><h2>BD is locked</h2><p className="muted small">Only the named BD team can open it. Ask an admin to link your account if you should have access.</p>{role === 'admin' && <><p className="small">You are an admin, so you can set who has access.</p><BdAccess /></>}</div></main>

  const t = today()
  const list = jobs.filter(j => stages.has(j.stage))
    .filter(j => owner === 'all' || (owner === 'none' ? !j.owner_id : j.owner_id === owner))
    .filter(j => !text || `${j.clients?.name} ${j.project_name} ${j.next_step ?? ''} ${j.quotes?.quote_no ?? ''}`.toLowerCase().includes(text.toLowerCase()))
    .filter(j => only === '' || (only === 'overdue' ? !!j.follow_up && j.follow_up < t && OPEN.includes(j.stage) : only === 'cold' ? !!coldness(j, rot) : j.likely == null && OPEN.includes(j.stage)))
  const cold = jobs.map(j => ({ j, c: coldness(j, rot) })).filter(x => x.c).sort((a, b) => b.j.value - a.j.value)

  // One change for one or many jobs, logged per job, with an undo that restores the previous values
  const patch = async (ids: string[], p: Partial<BdJob>, note: string, contact?: string | null) => {
    if (p.stage === 'Lost' && !('lost_reason' in p)) { setLostAsk({ ids }); return }
    const before = jobs.filter(j => ids.includes(j.id)).map(j => ({ id: j.id, prev: Object.fromEntries(Object.keys(p).map(k => [k, (j as unknown as Record<string, unknown>)[k]])) }))
    const { error } = await supabase.from('bd_jobs').update(p).in('id', ids)
    if (error) { setToast({ msg: `✕ ${error.message}` }); return }
    await Promise.all(ids.map(id => logIt(id, note, me, contact ? 'contact' : 'change', contact)))
    setToast({ msg: `✓ ${note}${ids.length > 1 ? ` (${ids.length} jobs)` : ''}`, undo: async () => {
      for (const b of before) await supabase.from('bd_jobs').update(b.prev).eq('id', b.id)
      await Promise.all(ids.map(id => logIt(id, `Undid: ${note}`, me)))
      setToast({ msg: 'Undone' }); refresh()
    } })
    refresh()
  }
  const contacted = (ids: string[]) => patch(ids, { last_contact: t }, 'Contacted today')
  const snooze = (ids: string[], days: number) => patch(ids, { follow_up: addDays(t, days) }, `Follow-up moved to ${dd(addDays(t, days))}`)

  const exportCsv = () => {
    const blob = new Blob([toCsv(list, hist, ownerName)], { type: 'text/csv' })
    const a = document.createElement('a'); a.href = URL.createObjectURL(blob); a.download = `EOS-BD-${t}.csv`; a.click(); URL.revokeObjectURL(a.href)
  }

  const s = (snaps.data ?? []).slice().reverse()
  // Trend lines per register: each day's totals keep a by_division split (0041)
  const divTot = (x: { totals: Record<string, unknown> }) => (x.totals.by_division as Record<string, Record<string, number>> | undefined)?.[div]
  const series = (k: string) => s.filter(divTot).map(x => Number(divTot(x)![k] ?? 0))
  const weekAgo = (k: string) => { const r = (snaps.data ?? []).find(x => x.on_date <= addDays(t, -7) && divTot(x)); return r ? Number(divTot(r)![k] ?? 0) : null }
  const delta = (k: string, now: number, fmt: (n: number) => string) => { const w = weekAgo(k); if (w == null) return 'No history yet'; const d = now - w; return d === 0 ? 'No change in 7 days' : `${d > 0 ? '+' : '−'}${fmt(Math.abs(d))} in 7 days` }
  const ownerWeighted = jobs.filter(j => OPEN.includes(j.stage) && j.likely != null).reduce((a, j) => a + j.value * (j.likely ?? 0) / 100, 0)
  const tiles: { k: string; label: string; value: string; sub: string; spark?: number[]; click?: () => void }[] = [
    { k: 'pipeline_jobs', label: 'Pipeline jobs', value: String(tot.pipeline_jobs), sub: delta('pipeline_jobs', tot.pipeline_jobs, n => String(n)), spark: series('pipeline_jobs'), click: () => { setStages(new Set(OPEN)); setOnly('') } },
    { k: 'pipeline_value', label: 'Pipeline value', value: short(tot.pipeline_value), sub: delta('pipeline_value', tot.pipeline_value, short), spark: series('pipeline_value') },
    { k: 'weighted', label: 'Weighted', value: short(tot.weighted), sub: tot.estCount ? `Includes ${short(tot.estPart)} estimated on ${tot.estCount} job${tot.estCount === 1 ? '' : 's'}` : delta('weighted', ownerWeighted, short), spark: series('weighted'), click: () => { setStages(new Set(OPEN)); setOnly('est') } },
    { k: 'active_value', label: 'Active work', value: short(tot.active_value), sub: `${tot.active_jobs} job${tot.active_jobs === 1 ? '' : 's'} running`, spark: series('active_value'), click: () => { setStages(new Set(['Active'])); setOnly('') } },
    { k: 'overdue', label: 'Follow-ups overdue', value: String(tot.overdue), sub: delta('overdue', tot.overdue, n => String(n)), spark: series('overdue'), click: () => { setStages(new Set(OPEN)); setOnly('overdue') } },
    { k: 'cold', label: 'Going cold', value: String(cold.length), sub: 'Past their stage limit', click: () => { setStages(new Set(['Blue Sky', 'Tendered', 'Active'])); setOnly('cold') } },
  ]

  const allSel = list.length > 0 && list.every(j => sel.has(j.id))
  const toggle = (id: string) => setSel(x => { const n = new Set(x); if (n.has(id)) n.delete(id); else n.add(id); return n })
  const ids = [...sel].filter(id => jobs.some(j => j.id === id))
  const board = sub === 'board'

  return (
    <main>
      <div className="head">
        <div><p className="muted small">Business development</p><h1>{strategy ? 'Business strategy' : `${div} BD register`}</h1></div>
        {!strategy && <div className="chips">
          <a className={`chip ${!board ? 'on' : ''}`} href="#/bd" style={{ display: 'inline-flex', alignItems: 'center' }}>List</a>
          <a className={`chip ${board ? 'on' : ''}`} href="#/bd/board" style={{ display: 'inline-flex', alignItems: 'center' }}>Board</a>
          <button className="btn" onClick={exportCsv}>Export CSV</button>
          <button className="btn" onClick={() => setRotEdit(true)}>Going cold limits</button>
          {role === 'admin' && <button className="btn" onClick={() => setAccess(true)}>Who can use BD</button>}
          <button className="btn primary" onClick={() => setAdding(true)}>+ New BD job</button>
        </div>}
      </div>
      <nav className="bd-divtabs" aria-label="BD sections">
        {DIVISIONS.map(d => <a key={d} href={board ? '#/bd/board' : '#/bd'} onClick={() => setDiv(d)} className={!strategy && div === d ? 'on' : ''} aria-current={!strategy && div === d ? 'page' : undefined}>{d} <span className="num muted">{allJobs.filter(j => (j.division ?? 'Metro') === d && OPEN.includes(j.stage)).length}</span></a>)}
        <a href={`#/bd/strategy/${(SCOPES as readonly string[]).includes(arg ?? '') ? arg : div}`} className={strategy ? 'on' : ''} aria-current={strategy ? 'page' : undefined}>Business strategy</a>
      </nav>
      <p className="pill" style={{ marginBottom: 14 }}>Demo data. Real BD jobs come across from the BD register later.</p>
      {jobsQ.error && <div className="card t-bad" role="alert">✕ Could not load BD jobs: {jobsQ.error}. If this says the table does not exist, run migrations 0040_bd_pipeline.sql and 0041_bd_divisions_strategy_meeting.sql.</div>}
      {strategy ? <BdStrategy scope={(SCOPES as readonly string[]).includes(arg ?? '') ? arg as Scope : div} jobs={allJobs} people={people.data ?? []} /> : <>

      <div className="bd-tiles">
        {tiles.map(x => (
          <button key={x.k} className="card bd-tile" onClick={x.click} disabled={!x.click} aria-label={`${x.label} ${x.value}. ${x.sub}`}>
            <span className="muted small">{x.label}</span>
            <span className="kpi num">{x.value}</span>
            {x.spark && x.spark.length > 1 && <span className="desk" style={{ display: 'block', width: '100%' }}><Spark values={x.spark} height={34} /></span>}
            <span className="small muted">{x.sub}</span>
          </button>
        ))}
      </div>

      {cold.length > 0 && (
        <div className="card" style={{ margin: '14px 0' }}>
          <div className="head" style={{ marginBottom: 8 }}><h2>Going cold</h2><span className="muted small">Limits: Blue Sky {rot['Blue Sky']} days, Tendered {rot.Tendered}, Active {rot.Active}. Sorted by value at risk.</span></div>
          <div className="bd-cold">
            {cold.slice(0, 8).map(({ j, c }) => (
              <a key={j.id} href={`#/bd/${board ? 'board' : 'list'}/${j.ref}`} className={`bd-coldcard t-${c!.tone}`}>
                <b style={{ color: 'var(--text)' }}>{j.clients?.name}</b>
                <span className="small" style={{ color: 'var(--text)' }}>{j.project_name}</span>
                <span className="small"><span aria-hidden="true">{c!.tone === 'bad' ? '✕' : '!'}</span> {c!.never ? 'No contact logged' : `${c!.days} days since contact`} · {short(j.value)}</span>
              </a>
            ))}
          </div>
        </div>
      )}

      {!board && <div className="chips" style={{ margin: '14px 0', alignItems: 'center' }}>
        <button className="btn primary" onClick={() => setMeeting(list.map(j => j.id))} disabled={!list.length} title="Walk through the jobs in this view one at a time">Run meeting <span className="num">({list.length})</span></button>
        {STAGES.map(st => <button key={st} className={`chip ${stages.has(st) ? 'on' : ''}`} aria-pressed={stages.has(st)}
          onClick={() => setStages(x => { const n = new Set(x); if (n.has(st)) n.delete(st); else n.add(st); return n })}>{st} <span className="num">{jobs.filter(j => j.stage === st).length}</span></button>)}
        <select className="field" style={{ width: 170, marginTop: 0, minHeight: 44 }} value={owner} onChange={e => setOwner(e.target.value)} aria-label="Owner">
          <option value="all">All owners</option><option value={me.id}>Mine</option><option value="none">No owner</option>
          {(people.data ?? []).filter(p => p.id !== me.id).map(p => <option key={p.id} value={p.id}>{p.full_name ?? p.email}</option>)}
        </select>
        <input className="field" style={{ width: 220, marginTop: 0, minHeight: 44 }} placeholder="Search client, project, quote" value={text} onChange={e => setText(e.target.value)} aria-label="Search BD jobs" />
        {only && <button className="chip on" onClick={() => setOnly('')}>Showing {only === 'est' ? 'jobs with no Likely %' : only === 'cold' ? 'going cold' : 'overdue follow-ups'} ✕</button>}
      </div>}

      {board ? <div style={{ marginTop: 14 }}><Board jobs={jobs} rot={rot} hist={hist} ownerName={ownerName} move={(j, st) => patch([j.id], { stage: st, ...(st === 'Active' ? { likely: 100 } : {}) }, `Moved to ${st}`)} /></div>
        : <>
          {ids.length > 0 && <BulkBar n={ids.length} people={people.data ?? []} clear={() => setSel(new Set())}
            run={(p, note) => patch(ids, p, note)} contacted={() => contacted(ids)} />}
          <div className="card desk" style={{ padding: 0, overflowX: 'auto' }}>
            <table className="bd-table">
              <thead><tr>
                <th><input type="checkbox" className="bd-check" checked={allSel} onChange={() => setSel(allSel ? new Set() : new Set(list.map(j => j.id)))} aria-label="Select all shown" /></th>
                <th>Ref</th><th>Stage</th><th>Client</th><th>Project</th><th style={{ textAlign: 'right' }}>Value</th><th>Likely</th><th style={{ textAlign: 'right' }}>Weighted</th><th>Owner</th><th>Last contact</th><th>Next step</th><th>Follow-up</th><th>Quote</th>
              </tr></thead>
              <tbody>
                {list.map(j => {
                  const l = likelyOf(j, hist), c = coldness(j, rot), over = !!j.follow_up && j.follow_up < t && OPEN.includes(j.stage)
                  return (
                    <tr key={j.id} className={sel.has(j.id) ? 'bd-on' : ''}>
                      <td><input type="checkbox" className="bd-check" checked={sel.has(j.id)} onChange={() => toggle(j.id)} aria-label={`Select ${j.project_name}`} /></td>
                      <td className="num"><a href={`#/bd/list/${j.ref}`} className="bd-link">{j.ref}</a></td>
                      <td><StageBadge s={j.stage} /></td>
                      <td><a href={`#/client/${j.client_id}`} className="bd-link">{j.clients?.name}</a></td>
                      <td><a href={`#/bd/list/${j.ref}`} className="bd-link"><b>{j.project_name}</b></a>{j.projects && <div className="small muted">EOS job {j.projects.job_no}</div>}</td>
                      <td className="num" style={{ textAlign: 'right' }}>{money(j.value)}</td>
                      <td>{OPEN.includes(j.stage) ? <LikelyCell j={j} l={l} save={v => patch([j.id], { likely: v }, v == null ? 'Likely % cleared' : l?.est && v === l.pct ? `Accepted estimate of ${v}% (${l.basis})` : `Likely set to ${v}%`)} /> : <span className="num">{l?.pct ?? '-'}%</span>}</td>
                      <td className="num" style={{ textAlign: 'right' }}>{l ? <span className={l.est ? 'bd-est' : ''}>{money(j.value * l.pct / 100)}</span> : '-'}</td>
                      <td className="small">{ownerName(j.owner_id) || <span className="muted">None</span>}</td>
                      <td className="small num">{dd(j.last_contact)}{c && <div className={`t-${c.tone}`}><span aria-hidden="true">{c.tone === 'bad' ? '✕' : '!'}</span> {c.never ? 'none logged' : `${c.days} d`}</div>}</td>
                      <td style={{ minWidth: 200 }}><EditCell kind="text" value={j.next_step ?? ''} label={`Next step for ${j.project_name}`} save={v => patch([j.id], { next_step: v || null }, 'Next step changed')} /></td>
                      <td><EditCell kind="date" value={j.follow_up ?? ''} label={`Follow-up for ${j.project_name}`} tone={over ? 'bad' : ''} save={v => patch([j.id], { follow_up: v || null }, v ? `Follow-up set to ${dd(v)}` : 'Follow-up cleared')} /></td>
                      <td className="small">{j.quotes ? <QuoteBadge j={j} /> : <span className="muted">-</span>}</td>
                    </tr>)
                })}
                {!list.length && <tr><td colSpan={13} className="muted">{jobsQ.loading ? 'Loading…' : 'No BD jobs match these filters.'}</td></tr>}
              </tbody>
            </table>
          </div>
          <div className="phone">
            {list.map(j => {
              const l = likelyOf(j, hist), over = !!j.follow_up && j.follow_up < t && OPEN.includes(j.stage), c = coldness(j, rot)
              return (
                <div key={j.id} className="card bd-pcard">
                  <a href={`#/bd/list/${j.ref}`} style={{ display: 'block' }}>
                    <div style={{ display: 'flex', justifyContent: 'space-between', gap: 8 }}><b>{j.clients?.name}</b><StageBadge s={j.stage} /></div>
                    <div style={{ fontSize: 18, fontWeight: 700, margin: '4px 0' }}>{j.project_name}</div>
                    <div className="num">{money(j.value)} · {l ? <span className={l.est ? 'bd-est' : ''}>{l.est ? 'est. ' : ''}{l.pct}%</span> : 'Likely not set'}</div>
                    {j.next_step && <p className="small" style={{ margin: '6px 0' }}>{j.next_step}</p>}
                    <div className="small">Follow-up {dd(j.follow_up)} {over && <span className="status t-bad"><span aria-hidden="true">!</span>Overdue</span>} {c && <span className={`t-${c.tone}`}>· going cold</span>}</div>
                  </a>
                  {OPEN.includes(j.stage) || j.stage === 'Active' ? <div className="bd-pact">
                    <button className="btn primary" onClick={() => contacted([j.id])}>Contacted today</button>
                    <button className="btn" onClick={() => snooze([j.id], 7)}>Snooze a week</button>
                    <button className="btn" onClick={() => go(`bd/list/${j.ref}/note`)}>Log a note</button>
                  </div> : null}
                </div>)
            })}
            {!list.length && <p className="muted">No BD jobs match these filters.</p>}
          </div>
        </>}

      </>}
      {meeting && <BdMeeting title={`${div} BD meeting`} division={div} ids={meeting} jobs={allJobs} people={people.data ?? []} me={me} close={() => { setMeeting(null); refresh() }} refresh={refresh} />}
      {open && <JobSheet key={open.id + tick} job={open} people={people.data ?? []} hist={hist} me={me} noteFirst={rest(arg, sub)} back={() => go(board ? 'bd/board' : 'bd')} patch={patch} refresh={refresh} />}
      {lostAsk && <LostSheet n={lostAsk.ids.length} cancel={() => setLostAsk(null)} save={(reason, to) => { const x = lostAsk; setLostAsk(null); patch(x.ids, { stage: 'Lost', likely: null, lost_reason: reason, lost_to: to || null }, `Marked lost: ${reason}${to ? `, to ${to}` : ''}`) }} />}
      {adding && <NewJob me={me} division={div} close={() => setAdding(false)} done={ref => { setAdding(false); refresh(); go(`bd/list/${ref}`) }} />}
      {rotEdit && <RotSheet rot={rot} close={() => setRotEdit(false)} done={() => { setRotEdit(false); refresh() }} />}
      {access && <div className="modal" role="dialog" aria-modal="true" aria-label="Who can use BD" onClick={e => e.target === e.currentTarget && setAccess(false)}><div className="card modal-card"><div className="head"><h2>Who can use BD</h2><button className="btn" onClick={() => { setAccess(false); refresh() }}>Close</button></div><BdAccess /></div></div>}
      {toast && <div className="upload-prog" role="status" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
        <span className="small">{toast.msg}</span>
        {toast.undo && <button className="btn" onClick={() => toast.undo?.()}>Undo</button>}
        <button className="btn" onClick={() => setToast(null)} aria-label="Dismiss">✕</button>
      </div>}
    </main>
  )
}
// #/bd/list/12/note opens the job with the note box first
const rest = (_arg?: string, _sub?: string) => location.hash.endsWith('/note')

function QuoteBadge({ j }: { j: BdJob }) {
  const q = j.quotes!; const diff = q.total != null && Math.abs(Number(q.total) - j.value) > 1
  return <span><b className="num">{q.quote_no}</b> <span className="muted">{q.status.replace('_', ' ')}</span>{diff && <div className="t-warn"><span aria-hidden="true">!</span> EOS quote {money(Number(q.total))}</div>}</span>
}

// S06: click to edit in place. Enter saves, Escape cancels, Tab saves and moves on.
function EditCell({ kind, value, label, save, tone }: { kind: 'text' | 'date'; value: string; label: string; save: (v: string) => void; tone?: string }) {
  const [on, setOn] = useState(false)
  const [v, setV] = useState(value)
  const done = useRef(false)
  useEffect(() => { setV(value) }, [value])
  if (!on) return <button className={`bd-cell ${tone ? `t-${tone}` : ''}`} onClick={() => { done.current = false; setOn(true) }} aria-label={`${label}: ${value || 'not set'}. Edit`}>{kind === 'date' ? (value ? <>{dd(value)}{tone === 'bad' && <span style={{ display: 'block', fontWeight: 700 }}><span aria-hidden="true">! </span>Overdue</span>}</> : <span className="muted">Set date</span>) : (value || <span className="muted">Add next step</span>)}</button>
  const commit = () => { if (done.current) return; done.current = true; setOn(false); if (v !== value) save(v) }
  return <input autoFocus className="field bd-in" type={kind} value={v} aria-label={label} onChange={e => setV(e.target.value)} onBlur={commit}
    onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') { done.current = true; setV(value); setOn(false) } }} />
}

function LikelyCell({ j, l, save }: { j: BdJob; l: ReturnType<typeof likelyOf>; save: (v: number | null) => void }) {
  const [on, setOn] = useState(false)
  const [v, setV] = useState(String(j.likely ?? ''))
  if (on) {
    const commit = () => { setOn(false); const n = v.trim() === '' ? null : Math.max(0, Math.min(100, Math.round(Number(v)))); if (n !== j.likely && !Number.isNaN(n)) save(n) }
    return <input autoFocus className="field bd-in" type="number" min={0} max={100} value={v} aria-label={`Likely % for ${j.project_name}`} style={{ width: 80 }}
      onChange={e => setV(e.target.value)} onBlur={commit} onKeyDown={e => { if (e.key === 'Enter') commit(); if (e.key === 'Escape') setOn(false) }} />
  }
  if (l?.est) return <span style={{ display: 'flex', gap: 4, alignItems: 'center' }}>
    <button className="bd-cell bd-est" title={`Estimate from ${l.basis}`} aria-label={`Estimated ${l.pct}% from ${l.basis}. Accept as the Likely %`} onClick={() => save(l.pct)}>est. {l.pct}% ✓</button>
    <button className="bd-cell" aria-label="Type a Likely %" onClick={() => setOn(true)}>✎</button></span>
  return <button className="bd-cell num" aria-label={`Likely ${l?.pct ?? 'not set'}%. Edit`} onClick={() => setOn(true)}>{l ? `${l.pct}%` : <span className="muted">Set</span>}</button>
}

// S05: bulk changes for the ticked jobs
function BulkBar({ n, people, run, contacted, clear }: { n: number; people: Person[]; run: (p: Partial<BdJob>, note: string) => void; contacted: () => void; clear: () => void }) {
  const t = today()
  return (
    <div className="card bd-bulk" role="region" aria-label="Change the ticked jobs">
      <b className="num">{n} ticked</b>
      <button className="btn primary" onClick={contacted}>Contacted today</button>
      <button className="btn" onClick={() => run({ follow_up: addDays(t, 7) }, `Follow-up set to ${dd(addDays(t, 7))}`)}>Follow-up +1 week</button>
      <button className="btn" onClick={() => run({ follow_up: addDays(t, 14) }, `Follow-up set to ${dd(addDays(t, 14))}`)}>+2 weeks</button>
      <input className="field" type="date" style={{ width: 160, marginTop: 0 }} aria-label="Set follow-up date" onChange={e => e.target.value && run({ follow_up: e.target.value }, `Follow-up set to ${dd(e.target.value)}`)} />
      <select className="field" style={{ width: 150, marginTop: 0 }} value="" aria-label="Set owner" onChange={e => { const p = people.find(x => x.id === e.target.value); if (e.target.value) run({ owner_id: e.target.value === 'none' ? null : e.target.value }, `Owner set to ${p ? (p.full_name ?? p.email) : 'nobody'}`) }}>
        <option value="">Set owner…</option><option value="none">No owner</option>{people.map(p => <option key={p.id} value={p.id}>{p.full_name ?? p.email}</option>)}
      </select>
      <select className="field" style={{ width: 140, marginTop: 0 }} value="" aria-label="Set stage" onChange={e => e.target.value && run({ stage: e.target.value as Stage }, `Moved to ${e.target.value}`)}>
        <option value="">Set stage…</option>{STAGES.map(s => <option key={s}>{s}</option>)}
      </select>
      <select className="field" style={{ width: 140, marginTop: 0 }} value="" aria-label="Set priority" onChange={e => e.target.value && run({ priority: e.target.value === '0' ? null : Number(e.target.value) }, e.target.value === '0' ? 'Priority cleared' : `Priority set to ${e.target.value}`)}>
        <option value="">Set priority…</option>{['1 Critical', '2 High', '3 Medium', '4 Low', '5 Watch'].map(p => <option key={p} value={p[0]}>{p}</option>)}<option value="0">No priority</option>
      </select>
      <button className="btn" onClick={clear}>Clear ticks</button>
    </div>
  )
}

// S15: board by stage. Drag on desktop; every card also has a Move to list for keyboard and touch.
function Board({ jobs, rot, hist, ownerName, move }: { jobs: BdJob[]; rot: RotDays; hist: ReturnType<typeof historyRates>; ownerName: (id: string | null) => string; move: (j: BdJob, s: Stage) => void }) {
  const q0 = (() => { const d = new Date(); return new Date(d.getFullYear(), Math.floor(d.getMonth() / 3) * 3, 1).toISOString() })()
  const cols: { k: string; label: string; to: Stage; items: BdJob[] }[] = [
    { k: 'bs', label: 'Blue Sky', to: 'Blue Sky', items: jobs.filter(j => j.stage === 'Blue Sky') },
    { k: 'td', label: 'Tendered', to: 'Tendered', items: jobs.filter(j => j.stage === 'Tendered') },
    { k: 'won', label: 'Won this quarter', to: 'Active', items: jobs.filter(j => (j.stage === 'Active' || j.stage === 'Completed') && j.stage_changed_at >= q0) },
    { k: 'lost', label: 'Lost this quarter', to: 'Lost', items: jobs.filter(j => j.stage === 'Lost' && j.stage_changed_at >= q0) },
  ]
  const [over, setOver] = useState<string | null>(null)
  return (
    <div className="bd-board">
      {cols.map(c => (
        <section key={c.k} className={`bd-col ${over === c.k ? 'bd-over' : ''}`} aria-label={c.label}
          onDragOver={e => { e.preventDefault(); setOver(c.k) }} onDragLeave={() => setOver(null)}
          onDrop={e => { e.preventDefault(); setOver(null); const j = jobs.find(x => x.id === e.dataTransfer.getData('text/plain')); if (j && j.stage !== c.to) move(j, c.to) }}>
          <div className="bd-colhead"><h2>{c.label}</h2><span className="num small muted">{c.items.length} · {short(c.items.reduce((a, j) => a + j.value, 0))}</span></div>
          {c.items.sort((a, b) => b.value - a.value).map(j => {
            const l = likelyOf(j, hist), cd = coldness(j, rot)
            return (
              <div key={j.id} className="card bd-bcard" draggable onDragStart={e => e.dataTransfer.setData('text/plain', j.id)}>
                <a href={`#/bd/board/${j.ref}`} style={{ display: 'block' }}>
                  <b>{j.clients?.name}</b><div className="small">{j.project_name}</div>
                  <div className="small num">{money(j.value)}{l && OPEN.includes(j.stage) ? <> · <span className={l.est ? 'bd-est' : ''}>{l.est ? 'est. ' : ''}{l.pct}%</span></> : null}</div>
                  <div className="small muted">{ownerName(j.owner_id) || 'No owner'}{cd && <span className={`t-${cd.tone}`}> · <span aria-hidden="true">!</span> going cold</span>}</div>
                </a>
                <select className="field" style={{ minHeight: 40 }} value="" aria-label={`Move ${j.project_name} to`} onChange={e => e.target.value && move(j, e.target.value as Stage)}>
                  <option value="">Move to…</option>{STAGES.filter(s => s !== j.stage).map(s => <option key={s}>{s}</option>)}
                </select>
              </div>)
          })}
          {!c.items.length && <p className="muted small">Nothing here. Drag a card in or use Move to.</p>}
        </section>
      ))}
    </div>
  )
}

function LostSheet({ n, save, cancel }: { n: number; save: (reason: string, to: string) => void; cancel: () => void }) {
  const [r, setR] = useState(''), [to, setTo] = useState('')
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Why was it lost" onClick={e => e.target === e.currentTarget && cancel()}>
      <div className="card modal-card">
        <h2>Why was {n === 1 ? 'it' : `each of the ${n}`} lost?</h2>
        <p className="muted small">Recorded reasons build the win/loss picture. Pick the closest.</p>
        <label className="small">Reason<select className="field" value={r} onChange={e => setR(e.target.value)}><option value="">Pick a reason</option>{LOST_REASONS.map(x => <option key={x}>{x}</option>)}</select></label>
        <label className="small" style={{ display: 'block', marginTop: 10 }}>Lost to (if known)<input className="field" value={to} onChange={e => setTo(e.target.value)} /></label>
        <div className="chips" style={{ marginTop: 14 }}><button className="btn primary" disabled={!r} onClick={() => save(r, to.trim())}>Mark lost</button><button className="btn" onClick={cancel}>Cancel</button></div>
      </div>
    </div>
  )
}

function RotSheet({ rot, close, done }: { rot: RotDays; close: () => void; done: () => void }) {
  const [v, setV] = useState<RotDays>(rot)
  const [msg, setMsg] = useState<string | null>(null)
  const save = async () => { const r = await supabase.from('bd_settings').update({ value: v, updated_at: new Date().toISOString() }).eq('key', 'rot_days'); if (r.error) setMsg(r.error.message); else done() }
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Going cold limits" onClick={e => e.target === e.currentTarget && close()}>
      <div className="card modal-card">
        <h2>Going cold limits</h2>
        <p className="muted small">Days without a logged contact before a job shows amber. Red at twice the limit. Applies to everyone.</p>
        {(['Tendered', 'Blue Sky', 'Active'] as Stage[]).map(s => <label key={s} className="small" style={{ display: 'block', marginTop: 10 }}>{s}<input className="field num" type="number" min={1} max={365} value={v[s] ?? ''} onChange={e => setV({ ...v, [s]: Number(e.target.value) })} /></label>)}
        {msg && <p className="t-bad small">✕ {msg}</p>}
        <div className="chips" style={{ marginTop: 14 }}><button className="btn primary" onClick={save}>Save</button><button className="btn" onClick={close}>Cancel</button></div>
      </div>
    </div>
  )
}

function NewJob({ me, division, close, done }: { me: Me; division: Division; close: () => void; done: (ref: number) => void }) {
  const clients = useQuery<{ id: string; name: string }[]>(() => supabase.from('clients').select('id,name').order('name'), [])
  const [f, setF] = useState({ client_id: '', project_name: '', stage: 'Blue Sky' as Stage, value: '', division })
  const [msg, setMsg] = useState<string | null>(null)
  const save = async () => {
    const r = await supabase.from('bd_jobs').insert({ client_id: f.client_id, division: f.division, project_name: f.project_name.trim(), stage: f.stage, value: Number(f.value) || 0, owner_id: me.id }).select('id,ref').single()
    if (r.error) { setMsg(r.error.message); return }
    await logIt(r.data.id, 'Job added', me); done(r.data.ref)
  }
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="New BD job" onClick={e => e.target === e.currentTarget && close()}>
      <div className="card modal-card">
        <h2>New BD job</h2>
        <label className="small">Client<select className="field" value={f.client_id} onChange={e => setF({ ...f, client_id: e.target.value })}><option value="">Pick a client</option>{(clients.data ?? []).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select></label>
        <label className="small" style={{ display: 'block', marginTop: 10 }}>Project<input className="field" value={f.project_name} onChange={e => setF({ ...f, project_name: e.target.value })} /></label>
        <div className="grid" style={{ gridTemplateColumns: '1fr 1fr 1fr', gap: 10, marginTop: 10 }}>
          <label className="small">Register<select className="field" value={f.division} onChange={e => setF({ ...f, division: e.target.value as Division })}>{DIVISIONS.map(d => <option key={d}>{d}</option>)}</select></label>
          <label className="small">Stage<select className="field" value={f.stage} onChange={e => setF({ ...f, stage: e.target.value as Stage })}>{STAGES.filter(s => s !== 'Lost').map(s => <option key={s}>{s}</option>)}</select></label>
          <label className="small">Value ($)<input className="field num" type="number" min={0} value={f.value} onChange={e => setF({ ...f, value: e.target.value })} /></label>
        </div>
        <p className="muted small">You are the owner. Change it on the job.</p>
        {msg && <p className="t-bad small">✕ {msg}</p>}
        <div className="chips" style={{ marginTop: 14 }}><button className="btn primary" disabled={!f.client_id || !f.project_name.trim()} onClick={save}>Add job</button><button className="btn" onClick={close}>Cancel</button></div>
      </div>
    </div>
  )
}

// The full job: every field, the quote and project links (S11, S18), and the log with a microphone
function JobSheet({ job, people, hist, me, noteFirst, back, patch, refresh }: { job: BdJob; people: Person[]; hist: ReturnType<typeof historyRates>; me: Me; noteFirst: boolean; back: () => void; patch: (ids: string[], p: Partial<BdJob>, note: string, contact?: string | null) => Promise<void>; refresh: () => void }) {
  const [f, setF] = useState<BdJob>(job)
  const [note, setNote] = useState(''), [who, setWho] = useState('')
  const [listening, setListening] = useState(false)
  const rec = useRef<{ stop: () => void } | null>(null)
  const log = useQuery<BdLog[]>(() => supabase.from('bd_log').select('*').eq('job_id', job.id).order('created_at', { ascending: false }), [job.id, job.updated_at])
  const quotes = useQuery<{ id: string; quote_no: string; title: string; status: string; total: number | null }[]>(() => supabase.from('quotes').select('id,quote_no,title,status,total').eq('client_id', job.client_id).order('created_at', { ascending: false }), [job.client_id])
  const projects = useQuery<{ id: string; job_no: string; name: string }[]>(() => supabase.from('projects').select('id,job_no,name').eq('client_id', job.client_id).order('job_no'), [job.client_id])
  const noteRef = useRef<HTMLTextAreaElement>(null)
  useEffect(() => { if (noteFirst) noteRef.current?.focus() }, [noteFirst])
  const l = likelyOf(f, hist)
  const set = <K extends keyof BdJob>(k: K, v: BdJob[K]) => setF(x => ({ ...x, [k]: v }))
  const fields: (keyof BdJob)[] = ['project_name', 'division', 'stage', 'value', 'likely', 'owner_id', 'priority', 'start_on', 'finish_on', 'next_step', 'follow_up', 'quote_id', 'project_id', 'lost_reason', 'lost_to']
  const changed = fields.filter(k => (f[k] ?? null) !== (job[k] ?? null))
  const save = async () => {
    if (!changed.length) { back(); return }
    const p = Object.fromEntries(changed.map(k => [k, f[k] === '' ? null : f[k]])) as Partial<BdJob>
    if (p.stage === 'Lost' && !f.lost_reason) { alert('Pick a lost reason first.'); return }
    await patch([job.id], p, `Changed ${changed.map(k => String(k).replace('_id', '').replace('_', ' ')).join(', ')}`)
  }
  const addNote = async (contact: boolean) => {
    if (!note.trim()) return
    await logIt(job.id, note.trim(), me, contact ? 'contact' : 'note', who.trim())
    if (contact) await supabase.from('bd_jobs').update({ last_contact: today() }).eq('id', job.id)
    setNote(''); setWho(''); refresh()
  }
  const SR = (window as unknown as { SpeechRecognition?: new () => any; webkitSpeechRecognition?: new () => any }).SpeechRecognition ?? (window as unknown as { webkitSpeechRecognition?: new () => any }).webkitSpeechRecognition
  const mic = () => {
    if (rec.current) { rec.current.stop(); return }
    const r = new SR!(); r.lang = 'en-AU'; r.continuous = true; r.interimResults = false
    r.onresult = (e: any) => { for (let i = e.resultIndex; i < e.results.length; i++) if (e.results[i].isFinal) setNote(n => (n ? n.replace(/\s*$/, ' ') : '') + e.results[i][0].transcript.trim() + '. ') }
    r.onend = () => { rec.current = null; setListening(false) }
    r.start(); rec.current = r; setListening(true)
  }
  const q = quotes.data?.find(x => x.id === f.quote_id)
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label={job.project_name} onClick={e => e.target === e.currentTarget && back()}>
      <div className="card modal-card bd-sheet">
        <div className="head" style={{ marginBottom: 10 }}>
          <div><p className="muted small">BD {job.ref} · <a href={`#/client/${job.client_id}`}>{job.clients?.name}</a></p><h2>{job.project_name}</h2></div>
          <button className="btn" onClick={back}>Close</button>
        </div>
        <section className="bd-notebox">
          <label className="small" htmlFor="bdnote"><b>Log a note or contact</b></label>
          <textarea id="bdnote" ref={noteRef} className="field" rows={3} value={note} onChange={e => setNote(e.target.value)} placeholder="e.g. Called Sam, pricing review next week" />
          <div className="chips" style={{ marginTop: 8 }}>
            <input className="field" style={{ width: 180, marginTop: 0 }} placeholder="Spoke with (optional)" value={who} onChange={e => setWho(e.target.value)} aria-label="Spoke with" />
            {SR && <button className="btn" onClick={mic} aria-pressed={listening}>{listening ? '■ Stop' : '🎙 Talk'}</button>}
            <button className="btn primary" disabled={!note.trim()} onClick={() => addNote(true)}>Log contact today</button>
            <button className="btn" disabled={!note.trim()} onClick={() => addNote(false)}>Add note only</button>
          </div>
        </section>
        <div className="bd-form">
          <label className="small">Project<input className="field" value={f.project_name} onChange={e => set('project_name', e.target.value)} /></label>
          <label className="small">Stage<select className="field" value={f.stage} onChange={e => set('stage', e.target.value as Stage)}>{STAGES.map(s => <option key={s}>{s}</option>)}</select></label>
          <label className="small">Register<select className="field" value={f.division ?? 'Metro'} onChange={e => set('division', e.target.value as Division)}>{DIVISIONS.map(d => <option key={d}>{d}</option>)}</select></label>
          <label className="small">Value ($)<input className="field num" type="number" min={0} value={f.value} onChange={e => set('value', Number(e.target.value))} /></label>
          <label className="small">Likely %<input className="field num" type="number" min={0} max={100} value={f.likely ?? ''} placeholder={l?.est ? `est. ${l.pct}` : ''} onChange={e => set('likely', e.target.value === '' ? null : Number(e.target.value))} />
            {l?.est && <span className="bd-est small">Estimate {l.pct}% from {l.basis}. <button className="bd-cell" onClick={() => set('likely', l.pct)}>Use it</button></span>}</label>
          <label className="small">Owner<select className="field" value={f.owner_id ?? ''} onChange={e => set('owner_id', e.target.value || null)}><option value="">No owner</option>{people.map(p => <option key={p.id} value={p.id}>{p.full_name ?? p.email}</option>)}</select></label>
          <label className="small">Priority<select className="field" value={f.priority ?? ''} onChange={e => set('priority', e.target.value ? Number(e.target.value) : null)}><option value="">None</option>{['1 Critical', '2 High', '3 Medium', '4 Low', '5 Watch'].map(p => <option key={p} value={p[0]}>{p}</option>)}</select></label>
          <label className="small">Start<input className="field" type="date" value={f.start_on ?? ''} onChange={e => set('start_on', e.target.value || null)} /></label>
          <label className="small">Finish<input className="field" type="date" value={f.finish_on ?? ''} onChange={e => set('finish_on', e.target.value || null)} /></label>
          <label className="small bd-wide">Next step<input className="field" value={f.next_step ?? ''} onChange={e => set('next_step', e.target.value)} /></label>
          <label className="small">Follow-up<input className="field" type="date" value={f.follow_up ?? ''} onChange={e => set('follow_up', e.target.value || null)} /></label>
          <div className="small"><span>Quick dates</span><div className="chips" style={{ marginTop: 4 }}>{[3, 7, 14, 28].map(d => <button key={d} className="chip" onClick={() => set('follow_up', addDays(today(), d))}>+{d < 7 ? `${d} days` : `${d / 7} wk`}</button>)}</div></div>
          <label className="small">EOS quote<select className="field" value={f.quote_id ?? ''} onChange={e => set('quote_id', e.target.value || null)}><option value="">Not linked</option>{(quotes.data ?? []).map(x => <option key={x.id} value={x.id}>{x.quote_no} · {x.title} · {x.status.replace('_', ' ')}</option>)}</select>
            {q && <span className="small">{q.status.replace('_', ' ')} · {money(Number(q.total ?? 0))} {Math.abs(Number(q.total ?? 0) - f.value) > 1 && <span className="t-warn"><span aria-hidden="true">!</span> differs from the BD value. <button className="bd-cell" onClick={() => set('value', Number(q.total ?? 0))}>Use quote value</button></span>} <a href="#/quotes">Open quotes</a></span>}
            {!quotes.data?.length && <span className="muted small">No EOS quotes for this client yet.</span>}</label>
          <label className="small">EOS project<select className="field" value={f.project_id ?? ''} onChange={e => set('project_id', e.target.value || null)}><option value="">Not linked</option>{(projects.data ?? []).map(x => <option key={x.id} value={x.id}>{x.job_no} · {x.name}</option>)}</select>
            {job.projects && <a className="small" href={`#/project/${job.projects.job_no}`}>Open project {job.projects.job_no}</a>}</label>
          {f.stage === 'Lost' && <>
            <label className="small">Lost reason<select className="field" value={f.lost_reason ?? ''} onChange={e => set('lost_reason', e.target.value || null)}><option value="">Pick a reason</option>{LOST_REASONS.map(x => <option key={x}>{x}</option>)}</select></label>
            <label className="small">Lost to<input className="field" value={f.lost_to ?? ''} onChange={e => set('lost_to', e.target.value)} /></label>
          </>}
        </div>
        <div className="chips" style={{ margin: '14px 0' }}><button className="btn primary" onClick={save}>{changed.length ? `Save ${changed.length} change${changed.length === 1 ? '' : 's'}` : 'Done'}</button><button className="btn" onClick={back}>Cancel</button></div>
        <h3>History</h3>
        <div className="list small">
          {(log.data ?? []).map(x => <div key={x.id}><span className="num muted" style={{ minWidth: 70 }}>{dd(x.on_date)}</span><span><b>{x.by_name ?? 'Someone'}</b>{x.contact_name ? ` with ${x.contact_name}` : ''}: {x.note}</span></div>)}
          {!log.data?.length && <div className="muted">Nothing logged yet.</div>}
        </div>
      </div>
    </div>
  )
}

// Admin only: link each named BD person to their EOS account. A name with no account linked has no access.
function BdAccess() {
  const [tick, setTick] = useState(0)
  const [msg, setMsg] = useState<string | null>(null)
  const m = useQuery<{ name: string; profile_id: string | null }[]>(() => supabase.from('bd_members').select('name,profile_id').order('name'), [tick])
  const staff = useQuery<{ id: string; full_name: string | null; email: string; role: string | null }[]>(() => supabase.from('profiles').select('id,full_name,email,role').not('role', 'is', null).neq('role', 'client').order('full_name'), [])
  const link = async (name: string, id: string) => {
    const r = await supabase.from('bd_members').update({ profile_id: id || null, linked_at: id ? new Date().toISOString() : null }).eq('name', name)
    setMsg(r.error ? `✕ ${r.error.message}` : id ? `✓ ${name} linked.` : `${name} unlinked. No BD access.`); setTick(t => t + 1)
  }
  return (
    <div className="list small">
      {(m.data ?? []).map(x => (
        <div key={x.name} style={{ alignItems: 'center' }}>
          <span className={x.profile_id ? 't-ok' : 't-warn'} aria-hidden="true">{x.profile_id ? '✓' : '!'}</span>
          <b style={{ minWidth: 140 }}>{x.name}</b>
          <select className="field" style={{ marginTop: 0, minHeight: 44 }} value={x.profile_id ?? ''} onChange={e => link(x.name, e.target.value)} aria-label={`EOS account for ${x.name}`}>
            <option value="">Not linked: no access</option>
            {(staff.data ?? []).map(p => <option key={p.id} value={p.id}>{p.full_name ?? p.email} ({p.email})</option>)}
          </select>
        </div>))}
      {m.error && <div className="t-bad">✕ {m.error}</div>}
      {msg && <div role="status">{msg}</div>}
      <div className="muted">The seven names are fixed by AV. Each person signs up to EOS first, then appears in the list.</div>
    </div>
  )
}
