import { PhoneSummary, SectionNav, useOfficeOpen, FIELD_ROLES } from '../components/PhoneProject'
import { TagGroups } from '../components/TagRows'
import { useState } from 'react'
import { supabase, type Project, type Role, type Tag } from '../lib/supabase'
import { DesignFiles, ScopeOfWorks, ProjectQuotes, WorkRecords } from '../components/ProjectWorkspace'
import { useQuery } from '../lib/useQuery'
import { day, money } from '../lib/format'
import { go } from '../lib/route'
import { TagStatusBadge } from '../components/Status'
import { MaterialOnSite } from './Yard'
import { ProjectHse } from '../components/ProjectHse'
import { Commercial } from '../components/Commercial'
import { AllocateTag } from '../components/Handover'
import { canAct } from '../components/TagActions'
import { SitePlan } from '../components/SitePlan'

const STATUSES = ['lead', 'quoted', 'awarded', 'mobilising', 'active', 'on_hold', 'demobilising', 'complete', 'lost']
const canAdd = (r: Role | null) => r === 'admin' || r === 'management' || r === 'contract_admin' || r === 'supervisor'
const isEditor = (r: Role | null) => r === 'admin' || r === 'management' || r === 'contract_admin'

export function Projects({ role }: { role: Role | null }) {
  const [tick, setTick] = useState(0)
  const [adding, setAdding] = useState(location.hash.includes('new'))
  const q = useQuery<Project[]>(() => supabase.from('projects').select('*, clients(name), sites(name,town,region)').order('job_no'), [tick], 'projects')
  return (
    <main>
      <div className="head">
        <div><h1>Projects</h1><span className="muted small">{q.data?.length ?? 0} projects</span></div>
        {canAdd(role) && <button className="btn primary" onClick={() => setAdding(a => !a)}>{adding ? 'Cancel' : '+ Add project'}</button>}
      </div>
      {adding && <AddProject role={role} jobNos={(q.data ?? []).map(p => p.job_no)} onDone={() => { setAdding(false); setTick(t => t + 1) }} />}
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
  const [allocating, setAllocating] = useState(false)
  const p = useQuery<Project & { scope_of_works?: string | null; scope_updated_at?: string | null; scope_updated_by_name?: string | null }>(() => supabase.from('projects').select('*, clients(id,name), client_divisions(name), sites(name,town,region)').eq('job_no', jobNo).single(), [jobNo, tick], `project:${jobNo}`)
  const tags = useQuery<Tag[]>(() => p.data ? supabase.from('scaffold_tags').select('*').eq('project_id', p.data.id).order('tag_no') : Promise.resolve({ data: [], error: null }), [p.data?.id, tick], `project-tags:${jobNo}`)
  const gates = useQuery<{ id: string; stage: string; label: string; done: boolean }[]>(() => p.data ? supabase.from('project_gates').select('id,stage,label,done').eq('project_id', p.data.id) : Promise.resolve({ data: [], error: null }), [p.data?.id])
  const contacts = useQuery<{ name: string; role: string; phone: string | null }[]>(() => p.data ? supabase.from('project_contacts').select('name,role,phone').eq('project_id', p.data.id) : Promise.resolve({ data: [], error: null }), [p.data?.id])

  const [officeOpen, setOfficeOpen] = useOfficeOpen(me.id)
  if (p.loading && !p.data) return <main><p className="muted">Loading…</p></main>
  if (!p.data) return <main><div className="card">Project {jobNo} not found. <a href="#/projects">Back to projects</a></div></main>
  const pr = p.data
  const office = !FIELD_ROLES.includes(role)
  return (
    <main className={`pj ${officeOpen ? 'pj-office-open' : ''}`}>
      <a href="#/projects" className="muted small pj-0">← Projects</a>
      <div className="head pj-0" style={{ marginTop: 8 }}>
        <div><p className="muted small num">Job {pr.job_no} · <a href={`#/client/${pr.clients?.id}`}>{pr.clients?.name}</a>{pr.client_divisions ? ` · ${pr.client_divisions.name}` : ''} · {pr.sites?.name}, {pr.sites?.town}</p><h1>{pr.name}</h1></div>
        <span className="pill">{pr.division} · Ringlock</span>
      </div>
      <PhoneSummary projectId={pr.id} tags={tags.data ?? []} />
      <SectionNav office={office} />
      <div className="grid g4 desk">
        <div className="card"><p className="muted small">Built</p><div className="kpi num">{pr.built_pct}%</div><div className="meter"><i className="eos-growx" style={{ width: `${pr.built_pct}%` }} /></div></div>
        <div className="card"><p className="muted small">Tags</p><div className="kpi num">{tags.data?.length ?? '…'}</div></div>
        <div className="card"><p className="muted small">Handover due</p><div className="kpi num">{day(pr.handover_due)}</div></div>
        <div className="card"><p className="muted small">Contract incl. variations</p><div className="kpi num">{pr.contract_value ? money(pr.contract_value + pr.approved_variations) : 'Hidden'}</div></div>
      </div>
      <div className="grid g2 pj-flat" style={{ marginTop: 16, alignItems: 'start' }}>
        <div id="pj-docs" className="pj-doc"><ScopeOfWorks key={pr.id + (pr.scope_updated_at ?? '')} project={pr} role={role} me={me} onSaved={() => setTick(t => t + 1)} />
</div>
        <div className="pj-doc"><DesignFiles project={pr} role={role} me={me} /></div>
      </div>
      {office && <button id="pj-office" className="btn phone pj-office-h" aria-expanded={officeOpen} onClick={() => setOfficeOpen(!officeOpen)}>
        <span>Office <span className="muted small">quotes, rates, commercial control</span></span><span aria-hidden="true">{officeOpen ? '▾' : '▸'}</span></button>}
      <div className="pj-office" style={{ marginTop: 16 }}><ProjectQuotes project={pr} role={role} /></div>
      <div className="pj-office" style={{ marginTop: 16 }}><Commercial project={pr as never} role={role} me={me} onChanged={() => setTick(t => t + 1)} /></div>
      <div className="pj-work" style={{ marginTop: 16 }}><WorkRecords project={pr} role={role} me={me} /></div>
      <div className="pj-doc" style={{ marginTop: 16 }}><SitePlan project={pr as typeof pr & { site_plan_path?: string | null }} tags={tags.data ?? []} role={role} onChange={() => setTick(t => t + 1)} /></div>
      <div id="pj-hse" className="pj-hse" style={{ marginTop: 16 }}><ProjectHse project={pr} role={role} me={me} /></div>
      <div id="pj-material" className="pj-mat" style={{ marginTop: 16 }}><MaterialOnSite project={{ ...pr, client_id: pr.clients?.id ?? (pr as unknown as { client_id: string }).client_id }} role={role} /></div>
      <div className="grid g2 pj-flat" style={{ marginTop: 16 }}>
        <div id="pj-tags" className="card pj-tags" style={{ padding: 0, overflowX: 'auto' }}>
          <div style={{ padding: 18 }} className="head">
            <div><h2>Scaffold tags</h2><p className="muted small">{tags.data?.length ?? 0} tags · {(tags.data ?? []).filter(t => t.status === 'in_service').length} in service</p></div>
            <div className="chips">
              {canAct(role) && <button className="btn primary" onClick={() => setAllocating(a => !a)}>{allocating ? 'Cancel' : '+ Allocate tag'}</button>}
              <a className="btn" href={`#/handover/${pr.job_no}`} style={{ display: 'inline-flex', alignItems: 'center' }}>Handover pack</a>
              <a className="btn" href={`#/labels/${encodeURIComponent(pr.job_no)}`} style={{ display: 'inline-flex', alignItems: 'center' }}>QR labels</a>
            </div>
          </div>
          {allocating && <div style={{ padding: '0 18px' }}><AllocateTag project={pr} existing={(tags.data ?? []).map(t => t.tag_no)} me={me} onDone={() => { setAllocating(false); setTick(t => t + 1) }} /></div>}
          <div className="phone" style={{ padding: '0 12px 12px' }}><TagGroups tags={tags.data ?? []} empty="No tags on this job yet." /></div>
          <table className="desk"><thead><tr><th>Tag</th><th>Location</th><th>Type</th><th>Next inspection</th><th>Status</th></tr></thead>
            <tbody>{(tags.data ?? []).map(t => (
              <tr key={t.id} className="row" onClick={() => go(`tag/${t.tag_no}`)}>
                <td className="num"><b>{t.tag_no}</b></td><td>{t.location}</td><td className="small">{t.scaffold_type} · {t.duty}</td>
                <td className="num">{day(t.next_inspection_due)}</td><td><TagStatusBadge s={t.status} /></td>
              </tr>))}</tbody></table>
        </div>
        <div className="grid pj-doc" style={{ alignContent: 'start' }}>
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

function AddProject({ role, jobNos, onDone }: { role: Role | null; jobNos: string[]; onDone: () => void }) {
  const editor = isEditor(role)
  const next = String(Math.max(0, ...jobNos.map(j => parseInt(j, 10)).filter(n => !isNaN(n))) + 1)
  const clients = useQuery<{ id: string; name: string }[]>(() => supabase.from('clients').select('id,name').order('name'))
  const divisions = useQuery<{ id: string; client_id: string; name: string }[]>(() => supabase.from('client_divisions').select('id,client_id,name').is('deleted_at', null).order('name'))
  const sites = useQuery<{ id: string; client_id: string; name: string; town: string }[]>(() => supabase.from('sites').select('id,client_id,name,town').order('name'))
  const [f, setF] = useState({ client_id: '', client_division_id: '', job_no: '', name: '', site_id: '', site_name: '', site_town: '', site_region: 'Metro', status: 'lead', handover_due: '' })
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (p: Partial<typeof f>) => setF(x => ({ ...x, ...p }))
  const jobNo = f.job_no || next
  const cDivs = (divisions.data ?? []).filter(d => d.client_id === f.client_id)
  const cSites = (sites.data ?? []).filter(x => x.client_id === f.client_id)
  const newSite = f.site_id === '__new'

  const create = async () => {
    if (!f.client_id || !f.name.trim()) return setErr('Choose the client and give the project a name.')
    if (newSite && (!f.site_name.trim() || !f.site_town.trim())) return setErr('Give the new site a name and town.')
    setBusy(true); setErr(null)
    let site_id: string | null = f.site_id && !newSite ? f.site_id : null
    if (newSite) {
      const s = await supabase.from('sites').insert({ client_id: f.client_id, name: f.site_name.trim(), town: f.site_town.trim(), region: f.site_region }).select('id').single()
      if (s.error || !s.data) { setBusy(false); return setErr(s.error?.message ?? 'Could not add the site.') }
      site_id = s.data.id
    }
    const r = await supabase.from('projects').insert({
      job_no: jobNo.trim(), name: f.name.trim(), client_id: f.client_id, client_division_id: f.client_division_id || null, site_id,
      status: editor ? f.status : 'lead', handover_due: f.handover_due || null, contract_value: 0,
    }).select('job_no').single()
    setBusy(false)
    if (r.error || !r.data) return setErr(r.error?.code === '23505' ? `Job ${jobNo} already exists. Use another number.` : r.error?.message ?? 'Could not add the project.')
    onDone(); go(`project/${r.data.job_no}`)
  }

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <h2>Add project</h2>
      <p className="muted small">{editor ? 'Fill in what you know now. The rest can be added on the project page.' : 'Supervisors add projects as a lead. Management moves them on.'}</p>
      <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', marginTop: 12 }}>
        <label className="small">Client
          <select className="field" value={f.client_id} onChange={e => set({ client_id: e.target.value, client_division_id: '', site_id: '' })}>
            <option value="">Choose client</option>{(clients.data ?? []).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
          </select></label>
        <label className="small">Division
          <select className="field" value={f.client_division_id} disabled={!f.client_id} onChange={e => set({ client_division_id: e.target.value })}>
            <option value="">No division</option>{cDivs.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
          </select></label>
        <label className="small">Job no.<input className="field num" value={jobNo} onChange={e => set({ job_no: e.target.value })} /></label>
        <label className="small">Project name<input className="field" value={f.name} onChange={e => set({ name: e.target.value })} placeholder="For example: Piazza refurbishment" /></label>
        <label className="small">Site
          <select className="field" value={f.site_id} disabled={!f.client_id} onChange={e => set({ site_id: e.target.value })}>
            <option value="">No site yet</option>{cSites.map(x => <option key={x.id} value={x.id}>{x.name}, {x.town}</option>)}
            {editor && <option value="__new">+ New site</option>}
          </select></label>
        {newSite && <>
          <label className="small">Site name<input className="field" value={f.site_name} onChange={e => set({ site_name: e.target.value })} /></label>
          <label className="small">Town or suburb<input className="field" value={f.site_town} onChange={e => set({ site_town: e.target.value })} /></label>
          <label className="small">Region<select className="field" value={f.site_region} onChange={e => set({ site_region: e.target.value })}><option>Metro</option><option>Regional</option></select></label>
        </>}
        {editor && <label className="small">Status
          <select className="field" value={f.status} onChange={e => set({ status: e.target.value })}>{STATUSES.map(x => <option key={x} value={x}>{x.replace('_', ' ')}</option>)}</select></label>}
        <label className="small">Handover due<input className="field" type="date" value={f.handover_due} onChange={e => set({ handover_due: e.target.value })} /></label>
      </div>
      {err && <p className="small t-bad" role="alert" style={{ marginTop: 8 }}>✕ {err}</p>}
      <button className="btn primary" style={{ marginTop: 12 }} disabled={busy} onClick={create}>{busy ? 'Adding…' : 'Add project'}</button>
    </div>
  )
}
