// Weekly crew schedule laid out like HR-REG-0017 Scaffold Human Resources Schedule (AV, 6 Dec 2026):
// personnel down the left, Monday to Sunday across, each day a stack of jobs with the crew and hours,
// then Yard, Training, On leave (AL, S, NS, NW) and Mine site, and current works down the right.
import { useState } from 'react'
import { supabase, type Role } from '../lib/supabase'
import { removeRow } from '../lib/safe'
import { useQuery } from '../lib/useQuery'
import { csv, save, xlsx } from '../lib/yard'

type Kind = 'job' | 'yard' | 'training' | 'leave' | 'mine'
interface Crew { id: string; name: string; classification: string; active: boolean }
interface Row { id: string; crew_id: string; project_id: string | null; day: string; hours: number | null; kind: Kind; leave_code: string | null; note: string | null }
interface Proj { id: string; job_no: string; name: string; status: string; clients?: { name: string } | null }
const LEAVE: Record<string, string> = { AL: 'Annual leave', S: 'Sick', NS: 'No show', NW: 'No work' }
const SECTIONS: { kind: Exclude<Kind, 'job'>; label: string; tone: string; icon: string }[] = [
  { kind: 'yard', label: 'Yard', tone: 't-info', icon: '▣' },
  { kind: 'training', label: 'Training', tone: 't-ok', icon: '✎' },
  { kind: 'leave', label: 'On leave', tone: 't-bad', icon: '✕' },
  { kind: 'mine', label: 'Mine site', tone: 't-warn', icon: '⛏' },
]
const GROUPS: { label: string; test: (c: string) => boolean }[] = [
  { label: 'Supervisors', test: c => /supervisor/i.test(c) },
  { label: 'Leading hands', test: c => /leading hand/i.test(c) },
  { label: 'Scaffolders', test: c => /scaffold/i.test(c) },
  { label: 'Yard hands', test: c => /yard/i.test(c) },
  { label: 'Trainees and others', test: () => true },
]
const monday = (d: Date) => { const x = new Date(d); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x }
const iso = (d: Date) => d.toLocaleDateString('en-CA')
const addDays = (d: Date, n: number) => { const x = new Date(d); x.setDate(x.getDate() + n); return x }
const ord = (n: number) => `${n}${[11, 12, 13].includes(n % 100) ? 'th' : ['th', 'st', 'nd', 'rd'][n % 10] ?? 'th'}`

export function Schedule({ role }: { role: Role | null }) {
  const [start, setStart] = useState(() => monday(new Date()))
  const [tick, setTick] = useState(0)
  const [msg, setMsg] = useState<string | null>(null)
  const [extra, setExtra] = useState<Record<string, string[]>>({})
  const [dayIdx, setDayIdx] = useState(() => (new Date().getDay() + 6) % 7)
  const days = Array.from({ length: 7 }, (_, i) => addDays(start, i))
  const crew = useQuery<Crew[]>(() => supabase.from('crew').select('id,name,classification,active').eq('active', true).order('name'), [tick])
  const plan = useQuery<Row[]>(() => supabase.from('planner_assignments').select('*').is('deleted_at', null).gte('day', iso(days[0])).lte('day', iso(days[6])), [iso(start), tick])
  const projects = useQuery<Proj[]>(() => supabase.from('projects').select('id,job_no,name,status,clients(name)').order('name'))
  const can = role === 'admin' || role === 'management' || role === 'contract_admin'
  const live = (projects.data ?? []).filter(p => !['complete', 'lost'].includes(p.status))
  const rows = plan.data ?? []
  const people = crew.data ?? []
  const who = (id: string) => people.find(c => c.id === id)
  const proj = (id: string | null) => (projects.data ?? []).find(p => p.id === id)
  const title = `${days[0].toLocaleDateString('en-AU', { month: 'short' })} ${ord(days[0].getDate())} - ${days[0].getMonth() !== days[6].getMonth() ? days[6].toLocaleDateString('en-AU', { month: 'short' }) + ' ' : ''}${ord(days[6].getDate())}`

  const put = async (crew_id: string, day: string, p: Partial<Row>) => {
    const r = await supabase.from('planner_assignments').upsert({ crew_id, day, kind: 'job', project_id: null, hours: null, leave_code: null, deleted_at: null, deleted_by: null, deleted_by_name: null, ...p }, { onConflict: 'crew_id,day' })
    setMsg(r.error ? `✕ ${r.error.message}` : null); setTick(t => t + 1)
  }
  const patch = async (id: string, p: Partial<Row>) => { const r = await supabase.from('planner_assignments').update(p).eq('id', id); setMsg(r.error ? `✕ ${r.error.message}` : null); setTick(t => t + 1) }
  const drop = async (id: string) => { const r = await removeRow('planner_assignments', id); setMsg(r.error ? `✕ ${r.error.message}` : null); setTick(t => t + 1) }
  const copyLastWeek = async () => {
    const prev = await supabase.from('planner_assignments').select('crew_id,project_id,day,hours,kind,leave_code').is('deleted_at', null).gte('day', iso(addDays(start, -7))).lte('day', iso(addDays(start, -1)))
    if (prev.error) return setMsg(`✕ ${prev.error.message}`)
    const taken = new Set(rows.map(r => `${r.crew_id}|${r.day}`))
    const next = (prev.data ?? []).filter(r => r.kind !== 'leave').map(r => ({ ...r, day: iso(addDays(new Date(r.day + 'T12:00'), 7)) })).filter(r => !taken.has(`${r.crew_id}|${r.day}`))
    if (!next.length) return setMsg('Nothing to copy: last week is empty or this week is already filled.')
    const r = await supabase.from('planner_assignments').upsert(next.map(x => ({ ...x, deleted_at: null, deleted_by: null, deleted_by_name: null })), { onConflict: 'crew_id,day' })
    setMsg(r.error ? `✕ ${r.error.message}` : `✓ Copied ${next.length} placements from last week. Leave was not copied.`); setTick(t => t + 1)
  }

  const dayView = (d: Date) => {
    const k = iso(d), dayRows = rows.filter(r => r.day === k)
    const jobIds = [...new Set([...dayRows.filter(r => r.kind === 'job' && r.project_id).map(r => r.project_id!), ...(extra[k] ?? [])])]
      .sort((a, b) => (proj(a)?.name ?? '').localeCompare(proj(b)?.name ?? ''))
    const placed = new Set(dayRows.map(r => r.crew_id))
    const free = people.filter(c => !placed.has(c.id))
    const addSel = (onPick: (id: string) => void, label: string) => can && free.length > 0 && (
      <select className="field small sch-add" value="" aria-label={label} onChange={e => e.target.value && onPick(e.target.value)}>
        <option value="">+ Add person</option>{free.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}</select>)
    const person = (r: Row) => (
      <div key={r.id} className="sch-person">
        <span className="sch-name">{who(r.crew_id)?.name ?? 'Unknown'}</span>
        {r.kind === 'leave'
          ? (can ? <select className="field small" style={{ width: 74 }} value={r.leave_code ?? ''} aria-label={`Leave type for ${who(r.crew_id)?.name}`} onChange={e => patch(r.id, { leave_code: e.target.value || null })}>
              <option value="">?</option>{Object.keys(LEAVE).map(c => <option key={c} value={c} title={LEAVE[c]}>{c}</option>)}</select>
            : <span className="small t-bad">{r.leave_code ?? ''}</span>)
          : (can ? <input className="field small num" style={{ width: 56 }} type="number" min={0} max={24} step={0.5} defaultValue={r.hours ?? ''} key={`${r.id}${r.hours}`} placeholder="hrs" aria-label={`Hours for ${who(r.crew_id)?.name}`}
              onBlur={e => { const v = e.target.value === '' ? null : Number(e.target.value); if (v !== r.hours) patch(r.id, { hours: v }) }} />
            : r.hours != null && <span className="small num">{r.hours}</span>)}
        {can && <button className="sch-x" onClick={() => drop(r.id)} aria-label={`Take ${who(r.crew_id)?.name} off`}>✕</button>}
      </div>)
    return (
      <div className="sch-day" key={k}>
        <div className={`sch-dayhead ${k === iso(new Date()) ? 'today' : ''}`}>{d.toLocaleDateString('en-AU', { weekday: 'long' }).toUpperCase()} <span className="num">{d.getDate()}</span>
          <div className="muted small" style={{ fontWeight: 500 }}>{dayRows.filter(r => r.kind === "job").length} on jobs</div></div>
        {jobIds.map(pid => { const p = proj(pid); const on = dayRows.filter(r => r.kind === 'job' && r.project_id === pid)
          return <div className="sch-block" key={pid}>
            <div className="sch-job"><b>{p?.name ?? 'Job'}</b><span className="muted small">{p?.job_no}{p?.clients?.name ? ` · ${p.clients.name}` : ''}</span></div>
            {on.map(person)}
            {on.length === 0 && <p className="small t-warn">! Nobody on it yet</p>}
            {addSel(id => put(id, k, { kind: 'job', project_id: pid }), `Add person to ${p?.name} on ${k}`)}
          </div> })}
        {can && <select className="field small sch-add" value="" aria-label={`Add a job on ${k}`} onChange={e => e.target.value && setExtra({ ...extra, [k]: [...(extra[k] ?? []), e.target.value] })}>
          <option value="">+ Add job to this day</option>{live.filter(p => !jobIds.includes(p.id)).map(p => <option key={p.id} value={p.id}>{p.name} ({p.job_no})</option>)}</select>}
        {SECTIONS.map(s => { const on = dayRows.filter(r => r.kind === s.kind)
          if (!on.length && !can) return null
          return <div className="sch-block sch-sec" key={s.kind}>
            <div className={`sch-job ${s.tone}`}><b><span aria-hidden="true">{s.icon}</span> {s.label.toUpperCase()}</b></div>
            {on.map(person)}
            {addSel(id => put(id, k, { kind: s.kind, leave_code: s.kind === 'leave' ? 'AL' : null }), `Add person to ${s.label} on ${k}`)}
          </div> })}
        {free.length > 0 && <p className="small muted" style={{ marginTop: 6 }}>Not placed: {free.length}</p>}
      </div>)
  }

  const exportRows = () => {
    const cols = days.map(d => { const k = iso(d), dr = rows.filter(r => r.day === k), out: string[] = []
      const jobs = [...new Set(dr.filter(r => r.kind === 'job' && r.project_id).map(r => r.project_id!))]
      for (const pid of jobs) { out.push((proj(pid)?.name ?? 'Job').toUpperCase()); for (const r of dr.filter(x => x.project_id === pid && x.kind === 'job')) out.push(`${who(r.crew_id)?.name ?? ''}${r.hours != null ? ` - ${r.hours}` : ''}`); out.push('') }
      for (const s of SECTIONS) { const on = dr.filter(r => r.kind === s.kind); if (!on.length) continue; out.push(s.label.toUpperCase()); for (const r of on) out.push(`${who(r.crew_id)?.name ?? ''}${r.kind === 'leave' && r.leave_code ? ` - ${r.leave_code}` : r.hours != null ? ` - ${r.hours}` : ''}`); out.push('') }
      return out })
    const left: string[] = []
    for (const g of grouped) { left.push(g.label.toUpperCase()); for (const c of g.people) left.push(c.name); left.push('') }
    const right = ['CURRENT WORKS', ...[...new Set(live.map(p => p.clients?.name ?? ''))].filter(Boolean).sort()]
    const n = Math.max(left.length, right.length, ...cols.map(c => c.length))
    return [['SCAFF PERSONNEL', ...days.map(d => `${d.toLocaleDateString('en-AU', { weekday: 'long' }).toUpperCase()} ${d.getDate()}`), 'CURRENT WORKS'],
      ...Array.from({ length: n }, (_, i) => [left[i] ?? '', ...cols.map(c => c[i] ?? ''), right[i + 1] ?? ''])]
  }

  const seen = new Set<string>()
  const grouped = GROUPS.map(g => { const ps = people.filter(c => !seen.has(c.id) && g.test(c.classification)); ps.forEach(c => seen.add(c.id)); return { label: g.label, people: ps } }).filter(g => g.people.length)
  const daysOn = (id: string) => rows.filter(r => r.crew_id === id && r.kind !== 'leave').length
  const works = live.map(p => ({ p, n: rows.filter(r => r.project_id === p.id && r.kind === 'job').length })).filter(x => x.n > 0).sort((a, b) => b.n - a.n)

  return <>
    <div className="head" style={{ marginBottom: 10 }}>
      <div className="chips">
        <button className="btn" onClick={() => setStart(addDays(start, -7))} aria-label="Previous week">←</button>
        <button className="btn" onClick={() => setStart(monday(new Date()))}>This week</button>
        <button className="btn" onClick={() => setStart(addDays(start, 7))} aria-label="Next week">→</button>
        <span className="pill">{title}</span>
      </div>
      <div className="chips">
        {can && <button className="btn" onClick={copyLastWeek}>Copy last week</button>}
        <button className="btn" onClick={async () => save(await xlsx(title, exportRows()), `HR Schedule ${title}.xlsx`)}>⇩ Excel</button>
        <button className="btn" onClick={() => save(csv(exportRows()), `HR Schedule ${title}.csv`)}>⇩ CSV</button>
      </div>
    </div>
    {msg && <p className={`small ${msg.startsWith('✓') ? 't-ok' : 't-bad'}`} role="status">{msg}</p>}
    {!can && <p className="muted small" style={{ marginBottom: 8 }}>Management and contract admin set the schedule. You can view it.</p>}
    <div className="chips sch-daytabs" role="tablist" aria-label="Day">{days.map((d, i) => <button key={i} role="tab" aria-selected={dayIdx === i} className={`chip ${dayIdx === i ? 'on' : ''}`} onClick={() => setDayIdx(i)}>{d.toLocaleDateString('en-AU', { weekday: 'short' })} {d.getDate()}</button>)}</div>
    <div className="sch">
      <aside className="sch-side card">
        <h3>Scaff personnel</h3>
        {grouped.map(g => <div key={g.label} className="sch-group"><p className="small sch-glabel">{g.label}</p>
          {g.people.map(c => <div key={c.id} className="sch-pline small"><span>{c.name}</span><span className="num muted">{daysOn(c.id)}/7</span></div>)}</div>)}
        {people.length === 0 && <p className="small muted">No active crew. Add them in the crew register.</p>}
      </aside>
      <div className="sch-week">{days.map((d, i) => <div key={i} className={`sch-col ${dayIdx === i ? 'on' : ''}`}>{dayView(d)}</div>)}</div>
      <aside className="sch-side card">
        <h3>Current works</h3>
        {works.length === 0 && <p className="small muted">No crew placed this week.</p>}
        {works.map(({ p, n }) => <a key={p.id} href={`#/project/${p.job_no}`} className="sch-pline small"><span>{p.name}<span className="muted"> · {p.clients?.name}</span></span><b className="num">{n}</b></a>)}
        <p className="small muted" style={{ marginTop: 10 }}>Crew days this week by job.</p>
        <h3 style={{ marginTop: 14 }}>Key</h3>
        <div className="small">{Object.entries(LEAVE).map(([c, l]) => <div key={c}><b>{c}</b> {l}</div>)}</div>
      </aside>
    </div>
  </>
}
