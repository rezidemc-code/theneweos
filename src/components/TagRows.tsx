import type { TagStatus } from '../lib/supabase'
import { TAG_STATUS } from '../lib/format'

// S03: phone tag list. One 64px row per tag, grouped so the tags that need someone come first.
// Due and Do not use are never folded. In service folds with a count. Dismantled only shows when asked for.
export type RowTag = { id: string; tag_no: string; location: string; status: TagStatus; next_inspection_due: string | null; projects?: { job_no: string; name: string } | null }

const local = () => new Date().toLocaleDateString('en-CA')
const soonDay = () => new Date(Date.now() + 7 * 864e5).toLocaleDateString('en-CA')
const short = (d: string | null) => d ? new Date(d + 'T12:00:00').toLocaleDateString('en-AU', { day: 'numeric', month: 'short' }) : ''
const STOP: TagStatus[] = ['hold', 'reinspection_required']
const BUILD: TagStatus[] = ['planned', 'design_required', 'erecting', 'awaiting_handover', 'modified', 'dismantling']

export function groupTags<T extends RowTag>(tags: T[], withDismantled: boolean) {
  const today = local(), soon = soonDay()
  const g = { stop: [] as T[], due: [] as T[], build: [] as T[], service: [] as T[], gone: [] as T[] }
  for (const t of tags) {
    if (STOP.includes(t.status)) g.stop.push(t)
    else if (t.status === 'in_service' && t.next_inspection_due && t.next_inspection_due <= soon) g.due.push(t)
    else if (t.status === 'in_service') g.service.push(t)
    else if (t.status === 'dismantled') { if (withDismantled) g.gone.push(t) }
    else if (BUILD.includes(t.status)) g.build.push(t)
    else g.build.push(t)
  }
  g.due.sort((a, b) => (a.next_inspection_due ?? '').localeCompare(b.next_inspection_due ?? ''))
  return { ...g, today }
}

export function TagRow({ t, today, showJob }: { t: RowTag; today: string; showJob?: boolean }) {
  const m = TAG_STATUS[t.status]
  const over = t.status === 'in_service' && !!t.next_inspection_due && t.next_inspection_due < today
  const due = t.status === 'in_service' && t.next_inspection_due
  return (
    <a className="trow" href={`#/tag/${encodeURIComponent(t.tag_no)}`}>
      <span className="trow-main">
        <b className="num">{t.tag_no}</b>
        <span className="muted trow-sub">{showJob && t.projects ? `${t.projects.job_no} · ` : ''}{t.location}</span>
      </span>
      <span className="trow-side">
        <span className={`trow-st t-${m.tone}`}><span aria-hidden="true">{m.icon}</span>{m.label}</span>
        {due && <span className={`small num ${over ? 't-bad' : 'muted'}`}>{over ? '! Overdue ' : 'Due '}{short(t.next_inspection_due)}</span>}
      </span>
    </a>
  )
}

export function TagGroups({ tags, withDismantled = false, showJob = false, empty = 'No tags match.' }: { tags: RowTag[]; withDismantled?: boolean; showJob?: boolean; empty?: string }) {
  const g = groupTags(tags, withDismantled)
  const block = (title: string, rows: RowTag[], tone = '') => rows.length > 0 && (
    <section className="tgroup" key={title}>
      <h3 className={`tgroup-h ${tone}`}>{title} <span className="num">{rows.length}</span></h3>
      <div className="card tlist">{rows.map(t => <TagRow key={t.id} t={t} today={g.today} showJob={showJob} />)}</div>
    </section>
  )
  const total = g.stop.length + g.due.length + g.build.length + g.service.length + g.gone.length
  if (!total) return <p className="muted">{empty}</p>
  return <>
    {block('Do not use', g.stop, 't-bad')}
    {block('Inspection due in 7 days or overdue', g.due, 't-warn')}
    {block('Being built, changed or awaiting handover', g.build)}
    {g.service.length > 0 && (
      <details className="tgroup" open={g.stop.length + g.due.length + g.build.length === 0}>
        <summary className="tgroup-h t-ok">In service <span className="num">{g.service.length}</span><span className="muted small"> · tap to show</span></summary>
        <div className="card tlist">{g.service.map(t => <TagRow key={t.id} t={t} today={g.today} showJob={showJob} />)}</div>
      </details>
    )}
    {block('Dismantled', g.gone)}
  </>
}
