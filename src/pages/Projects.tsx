import { useState } from 'react'
import { supabase, type Project, type Role, type Tag } from '../lib/supabase'
import { DesignFiles, ScopeOfWorks, ProjectQuotes, WorkRecords } from '../components/ProjectWorkspace'
import { useQuery } from '../lib/useQuery'
import { day, money } from '../lib/format'
import { go } from '../lib/route'
import { TagStatusBadge } from '../components/Status'

export function Projects() {
  const q = useQuery<Project[]>(() => supabase.from('projects').select('*, clients(name), sites(name,town,region)').order('job_no'))
  return (
    <main>
      <div className="head"><h1>Projects</h1><span className="muted small">{q.data?.length ?? 0} projects</span></div>
      {q.error && <div className="card">Could not load: {q.error}</div>}
      <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
        <table>
          <thead><tr><th>Job</th><th>Project</th><th>Client</th><th>Site</th><th>Built</th><th>Handover</th><th>Status</th></tr></thead>
          <tbody>
            {(q.data ?? []).map(p => (
              <tr key={p.id} className="row" onClick={() => go(`project/${p.job_no}`)}>
                <td className="num"><a href={`#/project/${p.job_no}`}>{p.job_no}</a></td>
                <td><b>{p.name}</b></td><td>{p.clients?.name}</td><td>{p.sites?.town} <span className="muted small">{p.sites?.region}</span></td>
                <td style={{ minWidth: 120 }}><div className="meter"><i className="eos-growx" style={{ width: `${p.built_pct}%` }} /></div><span className="small num">{p.built_pct}%</span></td>
                <td className="num">{day(p.handover_due)}</td><td><span className="pill">{p.status.replace('_', ' ')}</span></td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </main>
  )
}

export function ProjectPage({ jobNo, role, me }: { jobNo: string; role: Role | null; me: { id: string; name: string } }) {
  const [tick, setTick] = useState(0)
  const p = useQuery<Project & { scope_of_works?: string | null; scope_updated_at?: string | null; scope_updated_by_name?: string | null }>(() => supabase.from('projects').select('*, clients(id,name), client_divisions(name), sites(name,town,region)').eq('job_no', jobNo).single(), [jobNo, tick])
  const tags = useQuery<Tag[]>(() => p.data ? supabase.from('scaffold_tags').select('*').eq('project_id', p.data.id).order('tag_no') : Promise.resolve({ data: [], error: null }), [p.data?.id])
  const gates = useQuery<{ id: string; stage: string; label: string; done: boolean }[]>(() => p.data ? supabase.from('project_gates').select('id,stage,label,done').eq('project_id', p.data.id) : Promise.resolve({ data: [], error: null }), [p.data?.id])
  const contacts = useQuery<{ name: string; role: string; phone: string | null }[]>(() => p.data ? supabase.from('project_contacts').select('name,role,phone').eq('project_id', p.data.id) : Promise.resolve({ data: [], error: null }), [p.data?.id])

  if (p.loading && !p.data) return <main><p className="muted">Loading…</p></main>
  if (!p.data) return <main><div className="card">Project {jobNo} not found. <a href="#/projects">Back to projects</a></div></main>
  const pr = p.data
  return (
    <main>
      <a href="#/projects" className="muted small">← Projects</a>
      <div className="head" style={{ marginTop: 8 }}>
        <div><p className="muted small num">Job {pr.job_no} · <a href={`#/client/${pr.clients?.id}`}>{pr.clients?.name}</a>{pr.client_divisions ? ` · ${pr.client_divisions.name}` : ''} · {pr.sites?.name}, {pr.sites?.town}</p><h1>{pr.name}</h1></div>
        <span className="pill">{pr.division} · Ringlock</span>
      </div>
      <div className="grid g4">
        <div className="card"><p className="muted small">Built</p><div className="kpi num">{pr.built_pct}%</div><div className="meter"><i className="eos-growx" style={{ width: `${pr.built_pct}%` }} /></div></div>
        <div className="card"><p className="muted small">Tags</p><div className="kpi num">{tags.data?.length ?? '…'}</div></div>
        <div className="card"><p className="muted small">Handover due</p><div className="kpi num">{day(pr.handover_due)}</div></div>
        <div className="card"><p className="muted small">Contract incl. variations</p><div className="kpi num">{pr.contract_value ? money(pr.contract_value + pr.approved_variations) : 'Hidden'}</div></div>
      </div>
      <div className="grid g2" style={{ marginTop: 16, alignItems: 'start' }}>
        <ScopeOfWorks key={pr.id + (pr.scope_updated_at ?? '')} project={pr} role={role} me={me} onSaved={() => setTick(t => t + 1)} />
        <DesignFiles project={pr} role={role} me={me} />
      </div>
      <div style={{ marginTop: 16 }}><ProjectQuotes project={pr} role={role} /></div>
      <div style={{ marginTop: 16 }}><WorkRecords project={pr} role={role} me={me} /></div>
      <div className="grid g2" style={{ marginTop: 16 }}>
        <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
          <div style={{ padding: 18 }}><h2>Scaffold tags</h2></div>
          <table><thead><tr><th>Tag</th><th>Location</th><th>Type</th><th>Next inspection</th><th>Status</th></tr></thead>
            <tbody>{(tags.data ?? []).map(t => (
              <tr key={t.id} className="row" onClick={() => go(`tag/${t.tag_no}`)}>
                <td className="num"><b>{t.tag_no}</b></td><td>{t.location}</td><td className="small">{t.scaffold_type} · {t.duty}</td>
                <td className="num">{day(t.next_inspection_due)}</td><td><TagStatusBadge s={t.status} /></td>
              </tr>))}</tbody></table>
        </div>
        <div className="grid" style={{ alignContent: 'start' }}>
          <div className="card"><h2>Gates</h2><div className="list small" style={{ marginTop: 8 }}>
            {(gates.data ?? []).map(g => <div key={g.id}><span className={g.done ? 't-ok' : 'muted'}>{g.done ? '✓' : '○'}</span>{g.label}<span className="muted" style={{ marginLeft: 'auto' }}>{g.stage === 'before_tags' ? 'Before tags' : 'Before handover'}</span></div>)}
            {gates.data?.length === 0 && <div className="muted">No gates set.</div>}
          </div></div>
          <div className="card"><h2>Contacts</h2><div className="list small" style={{ marginTop: 8 }}>
            {(contacts.data ?? []).map(c => <div key={c.name}><b>{c.name}</b><span className="muted">{c.role}</span></div>)}
            {contacts.data?.length === 0 && <div className="muted">No contacts yet.</div>}
          </div></div>
        </div>
      </div>
    </main>
  )
}
