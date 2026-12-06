import { useEffect, useState } from 'react'
import { supabase, type Role, type Tag } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'
import { groupTags } from './TagRows'

// S08: phone summary for a project, then a sticky row of section links. Office sections fold under Office,
// and field roles (supervisor, yard) do not get the Office fold on a phone at all.
export const FIELD_ROLES: (Role | null)[] = ['supervisor', 'yard']
const short = (d: string | null | undefined) => d ? new Date(d + 'T12:00:00').toLocaleDateString('en-AU', { day: 'numeric', month: 'short' }) : '-'

export function PhoneSummary({ projectId, tags }: { projectId: string; tags: Tag[] }) {
  const today = new Date().toLocaleDateString('en-CA')
  const crew = useQuery<{ crew_id: string; crew: { name: string } | null }[]>(() => supabase.from('planner_assignments').select('crew_id, crew(name)').is('deleted_at', null).eq('day', today).eq('project_id', projectId), [projectId], `pj-crew:${projectId}`)
  const hse = useQuery<{ kind: string; status: string }[]>(() => supabase.from('safety_items').select('kind,status').eq('project_id', projectId), [projectId], `pj-hse:${projectId}`)
  const g = groupTags(tags, false)
  const nextDue = tags.filter(t => t.status === 'in_service' && t.next_inspection_due).map(t => t.next_inspection_due!).sort()[0]
  const hazards = (hse.data ?? []).filter(i => i.kind === 'hazard' && i.status !== 'closed').length
  const names = (crew.data ?? []).map(c => c.crew?.name).filter(Boolean) as string[]
  return (
    <div className="card phone pj-sum">
      <div className="pj-sum-grid">
        <a href="#pj-tags"><span className="muted small">Do not use</span><b className={`num ${g.stop.length ? 't-bad' : ''}`}>{g.stop.length ? '✕ ' : ''}{g.stop.length}</b></a>
        <a href="#pj-tags"><span className="muted small">Due in 7 days</span><b className={`num ${g.due.length ? 't-warn' : ''}`}>{g.due.length ? '! ' : ''}{g.due.length}</b></a>
        <a href="#pj-tags"><span className="muted small">In service</span><b className="num t-ok">✓ {g.service.length}</b></a>
        <a href="#pj-hse"><span className="muted small">Open hazards</span><b className={`num ${hazards ? 't-warn' : ''}`}>{hazards}</b></a>
      </div>
      <p className="small" style={{ margin: '10px 0 0' }}><span className="muted">Next inspection due </span><b className="num">{short(nextDue)}</b></p>
      <p className="small" style={{ margin: '4px 0 0' }}><span className="muted">Crew today </span>{names.length ? names.join(', ') : <span className="muted">none on the planner</span>}</p>
    </div>
  )
}

export function SectionNav({ office }: { office: boolean }) {
  const items: [string, string][] = [['pj-tags', 'Tags'], ['pj-hse', 'HSE'], ['pj-material', 'Material'], ['pj-docs', 'Documents'], ...(office ? [['pj-office', 'Office'] as [string, string]] : [])]
  const jump = (id: string) => (e: React.MouseEvent) => { e.preventDefault(); document.getElementById(id)?.scrollIntoView({ behavior: matchMedia('(prefers-reduced-motion: reduce)').matches ? 'auto' : 'smooth', block: 'start' }) }
  return <nav className="phone pj-nav" aria-label="Project sections">{items.map(([id, l]) => <a key={id} href={`#${id}`} onClick={jump(id)}>{l}</a>)}</nav>
}

// Remember whether this person keeps Office open on their phone
export function useOfficeOpen(userId: string): [boolean, (v: boolean) => void] {
  const key = `eos-pj-office:${userId}`
  const [open, setOpen] = useState(() => { try { return localStorage.getItem(key) === '1' } catch { return false } })
  useEffect(() => { try { localStorage.setItem(key, open ? '1' : '0') } catch { /* private mode */ } }, [key, open])
  return [open, setOpen]
}
