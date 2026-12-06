import { useMemo, useState } from 'react'
import { supabase, type Role, type Tag } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'
import { day, daysUntil } from '../lib/format'
import { go } from '../lib/route'
import { TagAction, canAct } from './TagActions'
import { TagStatusBadge } from './Status'

// S15: inspection runs. Tags handed over together fall due together. This spreads the next five
// weeks by offering to inspect some earlier (never later than the 30 day due date), then Walk mode
// steps through one job's due tags in order, each still zone by zone.

type T = Tag & { projects: { job_no: string; name: string; sites?: { name: string; town: string } | null } | null }
const WEEKS = 5
const monday = (d: Date) => { const x = new Date(d); x.setHours(12, 0, 0, 0); x.setDate(x.getDate() - ((x.getDay() + 6) % 7)); return x }
const needs = (t: Tag) => (t.status === 'in_service' && t.next_inspection_due) || t.status === 'reinspection_required' || t.status === 'modified'

function useDueTags() {
  return useQuery<T[]>(() => supabase.from('scaffold_tags').select('*, projects(job_no,name,sites(name,town))').in('status', ['in_service', 'reinspection_required', 'modified']).order('next_inspection_due'))
}

export function weekOf(due: string | null, start: Date) {
  if (!due) return 0
  const d = new Date(due + 'T12:00:00')
  return Math.max(0, Math.floor((d.getTime() - start.getTime()) / (7 * 86400e3)))
}

// Pull work forward from overloaded weeks into lighter earlier weeks. Never moves anything later.
export function level(tags: { id: string; week: number }[], weeks = WEEKS) {
  const plan = new Map(tags.map(t => [t.id, t.week]))
  const count = Array.from({ length: weeks }, (_, w) => tags.filter(t => Math.min(t.week, weeks - 1) === w).length)
  const inRange = tags.filter(t => t.week < weeks)
  const target = Math.ceil(inRange.length / weeks)
  for (let w = weeks - 1; w > 0; w--) {
    const movable = inRange.filter(t => plan.get(t.id) === w)
    for (const t of movable) {
      if (count[w] <= target) break
      const e = count.findIndex((c, i) => i < w && c < target)
      if (e < 0) break
      plan.set(t.id, e); count[w]--; count[e]++
    }
  }
  return { plan, count, target }
}

export function InspectionRuns({ role }: { role: Role | null }) {
  const q = useDueTags()
  const start = monday(new Date())
  const tags = (q.data ?? []).filter(needs)
  const withWeek = tags.map(t => ({ t, week: t.status === 'in_service' ? weekOf(t.next_inspection_due, start) : 0 }))
  const before = Array.from({ length: WEEKS }, (_, w) => withWeek.filter(x => Math.min(x.week, WEEKS - 1) === w && x.week < WEEKS).length)
  const lv = useMemo(() => level(withWeek.map(x => ({ id: x.t.id, week: x.week }))), [q.data]) // eslint-disable-line react-hooks/exhaustive-deps
  const [useLevel, setUseLevel] = useState(true)
  const weekLabel = (w: number) => { const d = new Date(start); d.setDate(d.getDate() + w * 7); return w === 0 ? 'This week' : d.toLocaleDateString('en-AU', { day: 'numeric', month: 'short' }) }
  const planned = (id: string, w: number) => (useLevel ? lv.plan.get(id) : w)
  const moved = withWeek.filter(x => x.week < WEEKS && lv.plan.get(x.t.id) !== x.week)
  const max = Math.max(1, ...before, ...lv.count)
  return (
    <div>
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="head" style={{ marginBottom: 8 }}><div><h2>Inspections due, next {WEEKS} weeks</h2><p className="muted small">Weeks start Monday. Overdue tags count in this week.</p></div>
          {moved.length > 0 && <label className="small" style={{ display: 'flex', gap: 8, alignItems: 'center', minHeight: 48 }}><input type="checkbox" checked={useLevel} onChange={e => setUseLevel(e.target.checked)} style={{ width: 22, height: 22 }} /> Spread the load ({moved.length} inspected earlier)</label>}</div>
        <div className="runs-bars" role="img" aria-label={`Due per week: ${before.join(', ')}${useLevel ? `. Spread: ${lv.count.join(', ')}` : ''}`}>
          {before.map((b, w) => (
            <div key={w} className="runs-col">
              <span className="num small"><b>{useLevel ? lv.count[w] : b}</b>{useLevel && lv.count[w] !== b ? <span className="muted"> (was {b})</span> : null}</span>
              <div className="runs-bar"><i style={{ height: `${((useLevel ? lv.count[w] : b) / max) * 100}%` }} className={w === 0 ? 'now' : ''} /></div>
              <span className="small muted">{weekLabel(w)}</span>
            </div>))}
        </div>
        <p className="muted small" style={{ marginTop: 8 }}>A tag is never planned later than its due date. Pulling one forward restarts its 30 days from the earlier inspection. The supervisor decides.</p>
      </div>
      {Array.from({ length: WEEKS }, (_, w) => {
        const rows = withWeek.filter(x => x.week < WEEKS && planned(x.t.id, x.week) === w)
        if (!rows.length) return null
        const byJob = new Map<string, typeof rows>()
        rows.forEach(r => { const k = r.t.projects?.job_no ?? '-'; byJob.set(k, [...(byJob.get(k) ?? []), r]) })
        return (
          <div key={w} className="card" style={{ marginBottom: 16, padding: 0 }}>
            <div style={{ padding: '14px 18px' }}><h2>{weekLabel(w)} · {rows.length} inspection{rows.length === 1 ? '' : 's'}</h2></div>
            {[...byJob].map(([job, rs]) => (
              <div key={job} style={{ padding: '0 18px 14px' }}>
                <div className="head" style={{ marginBottom: 6 }}><p className="small"><b>Job {job}</b> {rs[0].t.projects?.name}{rs[0].t.projects?.sites ? ` · ${rs[0].t.projects.sites.town}` : ''}</p>
                  {canAct(role) && <a className="btn primary" style={{ display: 'inline-flex', alignItems: 'center' }} href={`#/walk/${encodeURIComponent(job)}/${w}`}>Start walk ({rs.length})</a>}</div>
                <div className="list small">{rs.map(({ t, week }) => {
                  const d = daysUntil(t.next_inspection_due)
                  return <div key={t.id}><a className="num" href={`#/tag/${t.tag_no}`}><b>{t.tag_no}</b></a><span>{t.location}</span>
                    <span className={`num ${d != null && d < 0 ? 't-bad' : d != null && d <= 7 ? 't-warn' : 'muted'}`}>{d != null && d < 0 ? `Overdue since ${day(t.next_inspection_due)}` : `Due ${day(t.next_inspection_due)}`}</span>
                    {useLevel && lv.plan.get(t.id) !== week && <span className="pill">Earlier, to spread the load</span>}</div>
                })}</div>
              </div>))}
          </div>
        )
      })}
      {q.error && <div className="card">Could not load: {q.error}</div>}
      {!q.loading && !tags.length && <div className="card muted">No inspections due.</div>}
    </div>
  )
}

// Walk mode: one job's tags for the chosen week, in location order, one after the other.
export function WalkMode({ jobNo, week, role, me }: { jobNo: string; week: number; role: Role | null; me: { id: string; name: string } }) {
  const q = useDueTags()
  const [done, setDone] = useState<string[]>([])
  const [skipped, setSkipped] = useState<string[]>([])
  const start = monday(new Date())
  const all = (q.data ?? []).filter(t => needs(t) && t.projects?.job_no === jobNo)
  const lv = level(all.map(t => ({ id: t.id, week: t.status === 'in_service' ? weekOf(t.next_inspection_due, start) : 0 })))
  const queue = all.filter(t => (lv.plan.get(t.id) ?? 99) <= week).sort((a, b) => a.location.localeCompare(b.location))
  const left = queue.filter(t => !done.includes(t.id) && !skipped.includes(t.id))
  const cur = left[0]
  return (
    <main style={{ maxWidth: 900, margin: '0 auto' }}>
      <a href="#/planner/inspections" className="muted small">← Inspection runs</a>
      <div className="head" style={{ marginTop: 8 }}><div><p className="muted small">Walk mode · Job {jobNo}</p><h1>{done.length} of {queue.length} done</h1></div>
        {cur && <button className="btn" onClick={() => setSkipped(s => [...s, cur.id])}>Skip this tag</button>}</div>
      <div className="walk-steps" aria-hidden="true">{queue.map(t => <i key={t.id} className={done.includes(t.id) ? 'ok' : skipped.includes(t.id) ? 'skip' : t.id === cur?.id ? 'cur' : ''} />)}</div>
      {q.loading && <p className="muted">Loading…</p>}
      {cur && canAct(role) && <>
        <div className="card" style={{ marginBottom: 12 }}><div className="head" style={{ marginBottom: 0 }}><div><h2 className="num">{cur.tag_no}</h2><p className="small muted">{cur.location} · due {day(cur.next_inspection_due)}</p></div><TagStatusBadge s={cur.status} /></div></div>
        <TagAction key={cur.id} action="reinspect" tag={cur} me={me} onDone={() => undefined} after={() => { setDone(d => [...d, cur.id]); scrollTo(0, 0) }} />
      </>}
      {!q.loading && !cur && <div className="card"><h2>{queue.length ? '✓ Walk finished' : 'Nothing due on this job'}</h2>
        <p className="small">{done.length} inspected{skipped.length ? `, ${skipped.length} skipped` : ''}.</p>
        <span className="chips" style={{ marginTop: 10 }}>{skipped.length > 0 && <button className="btn" onClick={() => setSkipped([])}>Go back to skipped</button>}<button className="btn primary" onClick={() => go('planner/inspections')}>Back to runs</button></span></div>}
    </main>
  )
}
