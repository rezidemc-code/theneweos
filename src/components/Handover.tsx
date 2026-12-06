import { QrCode, publicTagUrl } from './Qr'
import { useEffect, useState } from 'react'
import { supabase, type Role, type TagStatus } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'
import { TAG_STATUS } from '../lib/format'
import { go } from '../lib/route'
import { canAct } from './TagActions'
import { JOB_TYPES } from '../lib/quoteCalc'
import { TagGroups } from './TagRows'
import { SharePdf } from './SharePdf'

// Tags start from the project (AV, 6 Dec 2026): allocate a tag, then hand it over with a certificate,
// and print the whole project's handover pack. The system never signs: signature lines print blank.

interface Me { id: string; name: string }
interface TagRow {
  id: string; tag_no: string; project_id: string; location: string; scaffold_type: string; duty: string; area_m2: number | null
  status: TagStatus; status_note: string | null; erected_on: string | null; next_inspection_due: string | null; engineered: boolean
  allocated_by_name: string | null; created_at: string; handed_over_on: string | null; handed_over_by_name: string | null; handed_over_to: string | null
}
interface Insp { id: string; tag_id: string; inspection_type: string; result: string; notes: string | null; inspector_name: string | null; inspected_at: string; answers: { zones?: Record<string, { a: string; note: string }>; photos?: string[]; placeholder_checklist?: boolean } | null }
interface Proj {
  id: string; client_id: string; job_no: string; name: string; handover_due: string | null; scope_of_works?: string | null
  clients?: { name: string } | null; sites?: { name: string; town: string } | null
}

const DUTIES = ['Light', 'Medium', 'Heavy', 'Special (engineered)']
const local = () => new Date().toLocaleDateString('en-CA')
const fmt = (d: string | null | undefined) => d ? new Date(d.length === 10 ? d + 'T12:00:00' : d).toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' }) : '-'

export function nextTagNo(jobNo: string, existing: string[]) {
  const prefix = `ETA-${jobNo}-`
  const n = Math.max(0, ...existing.filter(t => t.startsWith(prefix)).map(t => parseInt(t.slice(prefix.length), 10)).filter(x => !isNaN(x)))
  return `${prefix}${String(n + 1).padStart(3, '0')}`
}

// ---------------------------------------------------------------- allocate a tag at scope
export function AllocateTag({ project, existing, me, onDone }: { project: { id: string; job_no: string }; existing: string[]; me: Me; onDone: () => void }) {
  const suggested = nextTagNo(project.job_no, existing)
  const [f, setF] = useState({ location: '', scaffold_type: '', duty: 'Medium', area_m2: '', engineered: false, status: 'planned' })
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (p: Partial<typeof f>) => setF(x => ({ ...x, ...p }))
  // Offline: EOS can't see the register, so it never guesses a number (AV, 6 Dec 2026)
  const [offline, setOffline] = useState(!navigator.onLine)
  useEffect(() => {
    const on = () => setOffline(false), off = () => setOffline(true)
    addEventListener('online', on); addEventListener('offline', off)
    return () => { removeEventListener('online', on); removeEventListener('offline', off) }
  }, [])
  const save = async () => {
    if (!f.location.trim() || !f.scaffold_type.trim()) return setErr('Give the location and the scaffold type.')
    if (!navigator.onLine) return setOffline(true)
    setBusy(true); setErr(null)
    // The next free number on this project's register, read fresh so two people allocating at once don't clash
    const cur = await supabase.from('scaffold_tags').select('tag_no').eq('project_id', project.id)
    if (cur.error && /fetch|network/i.test(cur.error.message)) { setBusy(false); return setOffline(true) }
    const tagNo = nextTagNo(project.job_no, [...existing, ...(cur.data ?? []).map(x => x.tag_no)])
    const r = await supabase.from('scaffold_tags').insert({
      tag_no: tagNo, project_id: project.id, location: f.location.trim(), scaffold_type: f.scaffold_type.trim(), duty: f.duty,
      area_m2: f.area_m2 ? Number(f.area_m2) : null, engineered: f.engineered || f.duty.startsWith('Special'),
      status: f.engineered || f.duty.startsWith('Special') ? 'design_required' : f.status, allocated_by_name: me.name,
    })
    setBusy(false)
    if (r.error) return setErr(r.error.code === '23505' ? `${tagNo} was just taken. Try again for the next number.` : r.error.message)
    await supabase.from('events').insert({ project_id: project.id, kind: 'tag', tone: 'info', title: `Tag ${tagNo} allocated`, detail: `${f.location.trim()} · ${f.scaffold_type.trim()} by ${me.name}` })
    onDone(); go(`tag/${tagNo}`)
  }
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <h2>Allocate a tag</h2>
      <p className="muted small">The tag number is allocated at scope. Material lists, the SWMS and the design attach to it. The physical tag goes on at handover.</p>
      <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', marginTop: 12 }}>
        <div className="small">Tag number<p className="field num" style={{ display: 'flex', alignItems: 'center', fontWeight: 700 }} aria-live="polite">{offline ? 'Offline' : suggested}</p></div>
        <label className="small">Location<input className="field" value={f.location} placeholder="For example: North facade, L1 to L4" onChange={e => set({ location: e.target.value })} /></label>
        <label className="small">Scaffold type<input className="field" list="tag-types" value={f.scaffold_type} onChange={e => set({ scaffold_type: e.target.value })} />
          <datalist id="tag-types">{['Facade', 'Birdcage', 'Stair tower', 'Mobile tower', 'Loading bay', 'Hung scaffold', ...JOB_TYPES].map(t => <option key={t} value={t} />)}</datalist></label>
        <label className="small">Duty<select className="field" value={f.duty} onChange={e => set({ duty: e.target.value })}>{DUTIES.map(d => <option key={d}>{d}</option>)}</select></label>
        <label className="small">Area m²<input className="field num" type="number" min={0} value={f.area_m2} onChange={e => set({ area_m2: e.target.value })} /></label>
        <label className="small">Starts as<select className="field" value={f.status} onChange={e => set({ status: e.target.value })}>
          <option value="planned">Planned</option><option value="design_required">Design required</option><option value="erecting">Erecting</option></select></label>
      </div>
      <label className="qb-check small"><input type="checkbox" checked={f.engineered} onChange={e => set({ engineered: e.target.checked })} /> Engineered scaffold (design and engineer sign-off needed)</label>
      <p className="muted small">EOS gives the next free number on this project's tag register.</p>
      {offline && <div role="alert" className="t-warn" style={{ marginTop: 10, padding: 12, border: '1px solid currentColor', borderRadius: 10 }}>
        <b>! You're offline.</b> EOS can't see the tag register, so it can't give you a number. Call your supervisor or direct line manager for the next tag number for job {project.job_no}.</div>}
      {err && <p className="small t-bad" role="alert" style={{ marginTop: 8 }}>✕ {err}</p>}
      <button className="btn primary" style={{ marginTop: 12 }} disabled={busy || offline} onClick={save}>{busy ? 'Allocating…' : offline ? 'Offline, call for the number' : `Allocate ${suggested}`}</button>
    </div>
  )
}

// ---------------------------------------------------------------- handover readiness
function lastPass(insps: Insp[], tagId: string) {
  return insps.filter(i => i.tag_id === tagId && i.result === 'pass').sort((a, b) => b.inspected_at.localeCompare(a.inspected_at))[0]
}
export function readiness(t: TagRow, pass: Insp | undefined): { ok: boolean; why: string } {
  if (t.status !== 'in_service') return { ok: false, why: `Tag is ${TAG_STATUS[t.status].label.toLowerCase()}. It must be in service with a passed inspection.` }
  if (!pass) return { ok: false, why: 'No passed inspection recorded.' }
  if (t.next_inspection_due && t.next_inspection_due < local()) return { ok: false, why: 'Inspection is overdue. Re-inspect first.' }
  return { ok: true, why: '' }
}

// ---------------------------------------------------------------- certificate and pack page: #/handover/<job>[/<tag>]
export function HandoverPage({ jobNo, tagNo, role, me }: { jobNo: string; tagNo?: string; role: Role | null; me: Me }) {
  const [tick, setTick] = useState(0)
  const p = useQuery<Proj>(() => supabase.from('projects').select('id,client_id,job_no,name,handover_due,scope_of_works,clients(name),sites(name,town)').eq('job_no', jobNo).single(), [jobNo])
  const tags = useQuery<TagRow[]>(() => p.data ? supabase.from('scaffold_tags').select('*').eq('project_id', p.data.id).order('tag_no') : Promise.resolve({ data: [], error: null }), [p.data?.id, tick])
  const ids = (tags.data ?? []).map(t => t.id)
  const insp = useQuery<Insp[]>(() => ids.length ? supabase.from('inspections').select('*').in('tag_id', ids).order('inspected_at', { ascending: false }) : Promise.resolve({ data: [], error: null }), [ids.join(',')])
  const docs = useQuery<{ name: string; kind: string; created_at: string }[]>(() => p.data ? supabase.from('project_documents').select('name,kind,created_at').is('deleted_at', null).eq('project_id', p.data.id).is('category', null).order('created_at') : Promise.resolve({ data: [], error: null }), [p.data?.id])
  if (!p.data) return <main><p className="muted">{p.loading ? 'Loading…' : `Project ${jobNo} not found.`}</p></main>
  const pr = p.data
  const all = (tags.data ?? []).filter(t => t.status !== 'dismantled')
  const single = tagNo ? all.find(t => t.tag_no === tagNo) ?? (tags.data ?? []).find(t => t.tag_no === tagNo) : undefined
  const list = tagNo ? (single ? [single] : []) : all
  const ins = insp.data ?? []
  const ready = list.filter(t => readiness(t, lastPass(ins, t.id)).ok)

  return (
    <main style={{ maxWidth: 960 }}>
      <div className="head no-print">
        <div><a href={tagNo ? `#/tag/${tagNo}` : `#/project/${pr.job_no}`} className="muted small">← {tagNo ?? `Job ${pr.job_no}`}</a>
          <h1>{tagNo ? 'Handover certificate' : 'Handover pack'}</h1>
          <p className="muted small">{tagNo ? 'Print or save as PDF. Signatures are signed on paper by the named people.' : `${ready.length} of ${list.length} tags ready for handover. Print or save as PDF.`}</p></div>
        <div className="chips">
          {!tagNo && <a className="btn" href={`#/project/${pr.job_no}`} style={{ display: 'inline-flex', alignItems: 'center' }}>Back to project</a>}
          <button className="btn" onClick={() => window.print()}>Print</button>
        </div>
      </div>
      <SendToClient pr={pr} tagNo={tagNo} me={me} />
      {tagNo && single && canAct(role) && <RecordHandover tag={single} pass={lastPass(ins, single.id)} me={me} onDone={() => setTick(x => x + 1)} />}
      {tagNo && !single && !tags.loading && <div className="card">Tag {tagNo} not found on job {pr.job_no}.</div>}

      {!tagNo && <section className="cd hp-page">
        <img src="/img/logo-green-black.svg" alt="Éire Total Access" className="cd-logo" style={{ width: 220 }} />
        <div className="cd-rule" />
        <p className="cd-label">SCAFFOLD HANDOVER PACK</p>
        <h1 style={{ color: '#10201a', fontSize: 32, margin: '6px 0 14px' }}>{pr.name}</h1>
        <table className="cd-table"><tbody>
          <tr><td><b>Job no.</b></td><td>{pr.job_no}</td><td><b>Client</b></td><td>{pr.clients?.name}</td></tr>
          <tr><td><b>Site</b></td><td>{pr.sites ? `${pr.sites.name}, ${pr.sites.town}` : '-'}</td><td><b>Handover due</b></td><td>{fmt(pr.handover_due)}</td></tr>
          <tr><td><b>Prepared</b></td><td>{fmt(local())}</td><td><b>Scaffold system</b></td><td>Ringlock</td></tr>
        </tbody></table>
        <h2 className="cd-h"><span>01</span> Tag schedule</h2>
        <table className="cd-table">
          <thead><tr><th>Tag</th><th>Location</th><th>Type</th><th>Duty</th><th>Status</th><th>Last passed inspection</th><th>Next due</th><th>Handed over</th></tr></thead>
          <tbody>{list.map(t => { const lp = lastPass(ins, t.id); const r = readiness(t, lp); return <tr key={t.id}>
            <td><b>{t.tag_no}</b></td><td>{t.location}</td><td>{t.scaffold_type}</td><td>{t.duty}{t.engineered ? ' · engineered' : ''}</td>
            <td>{r.ok ? '✓ Ready' : `✕ ${TAG_STATUS[t.status].label}`}</td><td>{lp ? `${fmt(lp.inspected_at)} · ${lp.inspector_name ?? ''}` : '-'}</td>
            <td>{fmt(t.next_inspection_due)}</td><td>{t.handed_over_on ? `${fmt(t.handed_over_on)} to ${t.handed_over_to ?? ''}` : '-'}</td></tr> })}
            {list.length === 0 && <tr><td colSpan={8}>No tags on this job yet.</td></tr>}</tbody>
        </table>
        {pr.scope_of_works && <><h2 className="cd-h"><span>02</span> Scope of works</h2><p style={{ whiteSpace: 'pre-wrap' }}>{pr.scope_of_works}</p></>}
        <h2 className="cd-h"><span>{pr.scope_of_works ? '03' : '02'}</span> Design and drawings on file</h2>
        {(docs.data ?? []).length ? <ul>{(docs.data ?? []).map(d => <li key={d.name + d.created_at}>{d.name} <small>({d.kind}, {fmt(d.created_at)})</small></li>)}</ul> : <p>None uploaded to the project.</p>}
        <p style={{ marginTop: 16 }}><small>A certificate follows for each tag ready for handover. Tags not ready are listed above and have no certificate.</small></p>
      </section>}

      {(tagNo ? list : ready).map(t => <Certificate key={t.id} pr={pr} t={t} insps={ins.filter(i => i.tag_id === t.id)} />)}

      <style>{`.hp-page{margin-bottom:24px} @media print { .hp-page{break-after:page;page-break-after:always;margin:0} @page{size:A4;margin:12mm} }`}</style>
    </main>
  )
}

export function Certificate({ pr, t, insps }: { pr: Proj; t: TagRow; insps: Insp[] }) {
  const lp = insps.filter(i => i.result === 'pass').sort((a, b) => b.inspected_at.localeCompare(a.inspected_at))[0]
  const r = readiness(t, lp)
  const zones = lp?.answers?.zones ? Object.entries(lp.answers.zones) : []
  return (
    <section className="cd hp-page">
      <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 16, flexWrap: 'wrap' }}>
        <img src="/img/logo-green-black.svg" alt="Éire Total Access" className="cd-logo" style={{ width: 180, marginBottom: 0 }} />
        <div style={{ textAlign: 'right' }}><p className="cd-label">SCAFFOLD HANDOVER CERTIFICATE</p><p style={{ fontSize: 28, fontWeight: 800 }}>{t.tag_no}</p></div>
      </div>
      <div className="cd-rule" />
      {!r.ok && <p style={{ background: '#fdecec', color: '#8a1c1c', padding: '8px 12px', fontWeight: 700 }}>✕ NOT READY FOR HANDOVER. {r.why}</p>}
      <table className="cd-table"><tbody>
        <tr><td><b>Project</b></td><td>{pr.name}</td><td><b>Job no.</b></td><td>{pr.job_no}</td></tr>
        <tr><td><b>Client</b></td><td>{pr.clients?.name}</td><td><b>Site</b></td><td>{pr.sites ? `${pr.sites.name}, ${pr.sites.town}` : '-'}</td></tr>
        <tr><td><b>Location</b></td><td>{t.location}</td><td><b>Scaffold type</b></td><td>{t.scaffold_type} · Ringlock</td></tr>
        <tr><td><b>Duty</b></td><td>{t.duty}</td><td><b>Area</b></td><td>{t.area_m2 ? `${t.area_m2} m²` : '-'}</td></tr>
        <tr><td><b>Engineered</b></td><td>{t.engineered ? 'Yes' : 'No'}</td><td><b>Erected</b></td><td>{fmt(t.erected_on)}</td></tr>
        <tr><td><b>Inspected</b></td><td>{lp ? `${fmt(lp.inspected_at)} · ${lp.inspection_type}` : '-'}</td><td><b>Inspected by</b></td><td>{lp?.inspector_name ?? '-'}</td></tr>
        <tr><td><b>Next inspection due</b></td><td><b>{fmt(t.next_inspection_due)}</b></td><td><b>Status</b></td><td>{r.ok ? '✓ In service, safe to use at the duty shown' : TAG_STATUS[t.status].label}</td></tr>
      </tbody></table>
      {zones.length > 0 && <>
        <h2 className="cd-h"><span>✓</span> Inspection checklist <small>{lp?.answers?.placeholder_checklist ? 'Placeholder checklist, compliance officer to confirm' : ''}</small></h2>
        <table className="cd-table"><thead><tr><th>Item</th><th>Result</th><th>Note</th></tr></thead>
          <tbody>{zones.map(([k, v]) => <tr key={k}><td>{k}</td><td>{v.a === 'pass' ? '✓ Pass' : v.a === 'na' ? 'N/A' : '✕ Defect'}</td><td>{v.note}</td></tr>)}</tbody></table>
      </>}
      {lp?.notes && <p style={{ marginTop: 8 }}><b>Inspector notes:</b> {lp.notes}</p>}
      <p className="cd-note">The scaffold above has been inspected and is handed over in service for use at the duty shown. It must be re-inspected by the due date above, after any significant weather event, and after any change. Do not alter the scaffold. Report damage to ETA straight away. <i>Wording to be confirmed by ETA.</i></p>
      <div className="cd-pair" style={{ gridTemplateColumns: '1fr 1fr', marginTop: 8 }}>
        {[['Handed over by (ETA)', t.handed_over_by_name], ['Received by (client)', t.handed_over_to]].map(([h, n]) => (
          <div key={h as string} style={{ border: '1px solid #dde5e0', padding: 12 }}><b>{h}</b>
            <p className="cd-line">Name {n ? <b style={{ color: '#10201a' }}>{n}</b> : null}</p><p className="cd-line">Signature</p><p className="cd-line">Date {t.handed_over_on ? <b style={{ color: '#10201a' }}>{fmt(t.handed_over_on)}</b> : null}</p></div>))}
      </div>
      <div className="cd-foot" style={{ alignItems: 'center' }}><span>Éire Total Access · Job {pr.job_no} · {t.tag_no}</span><span style={{ display: 'flex', gap: 10, alignItems: 'center' }}>Scan to check it is still safe before use<QrCode value={publicTagUrl(t.tag_no)} size={72} label={`QR code for ${t.tag_no}`} /></span></div>
    </section>
  )
}

function RecordHandover({ tag, pass, me, onDone }: { tag: TagRow; pass: Insp | undefined; me: Me; onDone: () => void }) {
  const r = readiness(tag, pass)
  const [to, setTo] = useState(tag.handed_over_to ?? '')
  const [on, setOn] = useState(tag.handed_over_on ?? local())
  const [msg, setMsg] = useState<string | null>(null)
  const save = async () => {
    if (!to.trim()) return setMsg('✕ Name the client person receiving the scaffold.')
    const e = await supabase.from('scaffold_tags').update({ handed_over_on: on, handed_over_to: to.trim(), handed_over_by_name: me.name, updated_at: new Date().toISOString() }).eq('id', tag.id)
    if (e.error) return setMsg(`✕ ${e.error.message}`)
    await supabase.from('events').insert({ project_id: tag.project_id, kind: 'tag', tone: 'ok', title: `Tag ${tag.tag_no} handed over`, detail: `to ${to.trim()} by ${me.name}` })
    setMsg('✓ Handover recorded. Print the certificate for both signatures.'); onDone()
  }
  return (
    <div className="card no-print" style={{ marginBottom: 16 }}>
      <h2>Record handover</h2>
      {!r.ok ? <p className="small t-bad" style={{ marginTop: 6 }}>✕ {r.why}</p> : <>
        <p className="muted small">Records who the scaffold was handed to. Your name goes on the certificate as the ETA person handing over. Both people sign the printed copy.</p>
        <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', marginTop: 10 }}>
          <label className="small">Received by (client)<input className="field" value={to} onChange={e => setTo(e.target.value)} /></label>
          <label className="small">Date<input className="field" type="date" value={on} onChange={e => setOn(e.target.value)} /></label>
        </div>
        <button className="btn primary" style={{ marginTop: 12 }} onClick={save}>{tag.handed_over_on ? 'Update handover' : 'Record handover'}</button>
      </>}
      {msg && <p className="small" role="status" style={{ marginTop: 8 }}>{msg}</p>}
    </div>
  )
}

// ---------------------------------------------------------------- master register: every project's tags, kept in HSE (AV, 6 Dec 2026)
export function MasterTagRegister() {
  const tags = useQuery<(TagRow & { projects?: { job_no: string; name: string; clients?: { name: string } | null } | null })[]>(() => supabase.from('scaffold_tags').select('*, projects(job_no,name,clients(name))').order('tag_no'))
  const insp = useQuery<Pick<Insp, 'tag_id' | 'result' | 'inspected_at' | 'inspector_name'>[]>(() => supabase.from('inspections').select('tag_id,result,inspected_at,inspector_name').eq('result', 'pass').order('inspected_at', { ascending: false }))
  const mat = useQuery<{ tag_id: string; qty: number; stock_items: { unit_mass_kg: number | null } | null }[]>(() => supabase.from('tag_material_lines').select('tag_id,qty,stock_items(unit_mass_kg)'))
  const wt = new Map<string, number>()
  for (const m of mat.data ?? []) wt.set(m.tag_id, (wt.get(m.tag_id) ?? 0) + m.qty * (m.stock_items?.unit_mass_kg ?? 0))
  const t1 = (n: number | undefined) => n ? `${(n / 1000).toFixed(2)} t` : '-'
  const [job, setJob] = useState('')
  const [f, setF] = useState<'all' | 'service' | 'due' | 'stop' | 'gone'>('all')
  const [q, setQ] = useState('')
  const today = local()
  const soon = new Date(Date.now() + 7 * 864e5).toLocaleDateString('en-CA')
  const last = new Map<string, Pick<Insp, 'inspected_at' | 'inspector_name'>>()
  for (const i of insp.data ?? []) if (!last.has(i.tag_id)) last.set(i.tag_id, i)
  const all = tags.data ?? []
  const jobs = [...new Map(all.filter(t => t.projects).map(t => [t.projects!.job_no, t.projects!])).values()]
  const due = (t: TagRow) => t.status === 'in_service' && !!t.next_inspection_due && t.next_inspection_due <= soon
  const rows = all.filter(t => (!job || t.projects?.job_no === job)
    && (f === 'all' || (f === 'service' && t.status === 'in_service') || (f === 'due' && due(t)) || (f === 'stop' && ['hold', 'reinspection_required'].includes(t.status)) || (f === 'gone' && t.status === 'dismantled'))
    && (!q || `${t.tag_no} ${t.location} ${t.projects?.name}`.toLowerCase().includes(q.toLowerCase())))
  const exportRows = () => [['Tag', 'Job', 'Project', 'Client', 'Location', 'Type', 'Duty', 'Engineered', 'Status', 'Material kg', 'Last passed inspection', 'Inspector', 'Next due', 'Handed over', 'Handed over to'],
    ...rows.map(t => { const l = last.get(t.id); return [t.tag_no, t.projects?.job_no ?? '', t.projects?.name ?? '', t.projects?.clients?.name ?? '', t.location, t.scaffold_type, t.duty, t.engineered ? 'Yes' : 'No', TAG_STATUS[t.status].label, wt.get(t.id) ? Math.round(wt.get(t.id)! * 10) / 10 : '', l ? l.inspected_at.slice(0, 10) : '', l?.inspector_name ?? '', t.next_inspection_due ?? '', t.handed_over_on ?? '', t.handed_over_to ?? ''] })]
  const dl = async () => { const { xlsx, save } = await import('../lib/yard'); save(await xlsx('Scaffold tag register', exportRows()), `ETA scaffold tag register ${today}.xlsx`) }
  return <>
    <div className="grid g4 desk" style={{ marginBottom: 12 }}>
      <div className="card"><p className="muted small">Tags on register</p><div className="kpi num">{all.length}</div></div>
      <div className="card"><p className="muted small">In service</p><div className="kpi num t-ok">{all.filter(t => t.status === 'in_service').length}</div></div>
      <div className="card"><p className="muted small">Inspection due in 7 days or overdue</p><div className="kpi num t-warn">{all.filter(due).length}</div></div>
      <div className="card"><p className="muted small">Do not use</p><div className="kpi num t-bad">{all.filter(t => t.status === 'hold').length}</div></div>
    </div>
    {/* S03: phones get a sticky filter of drop-downs and one-line rows grouped by status */}
    <div className="phone tfilter">
      <label className="picker"><span className="small muted">Show</span>
        <select className="field" value={f} onChange={e => setF(e.target.value as typeof f)}>
          {([['all', 'All live tags'], ['service', 'In service'], ['due', 'Due soon'], ['stop', 'Do not use'], ['gone', 'Dismantled']] as const).map(([k, l]) => <option key={k} value={k}>{l}</option>)}
        </select></label>
      <label className="picker"><span className="small muted">Project</span>
        <select className="field" value={job} onChange={e => setJob(e.target.value)}><option value="">All projects</option>{jobs.map(p => <option key={p.job_no} value={p.job_no}>{p.job_no} {p.name}</option>)}</select></label>
      <input className="field" type="search" placeholder="Search tag or location" aria-label="Search tags" value={q} onChange={e => setQ(e.target.value)} />
    </div>
    <div className="phone">{tags.loading && !all.length ? <p className="muted">Loading tags…</p> : <TagGroups tags={rows} withDismantled={f === 'gone'} showJob={!job} />}</div>
    <div className="head desk" style={{ marginBottom: 10 }}>
      <div className="chips">
        {([['all', 'All'], ['service', 'In service'], ['due', 'Due soon'], ['stop', 'Do not use'], ['gone', 'Dismantled']] as const).map(([k, l]) => <button key={k} className={`chip ${f === k ? 'on' : ''}`} aria-pressed={f === k} style={{ minHeight: 48 }} onClick={() => setF(k)}>{l}</button>)}
      </div>
      <div className="chips">
        <select className="field" style={{ marginTop: 0, width: 240 }} aria-label="Project" value={job} onChange={e => setJob(e.target.value)}><option value="">All projects</option>{jobs.map(p => <option key={p.job_no} value={p.job_no}>{p.job_no} {p.name}</option>)}</select>
        <input className="field" style={{ marginTop: 0, width: 200 }} placeholder="Search" aria-label="Search tags" value={q} onChange={e => setQ(e.target.value)} />
        <button className="btn" onClick={dl}>⇩ Excel</button>
      </div>
    </div>
    {tags.error && <div className="card t-bad">Could not load: {tags.error}</div>}
    <div className="card desk" style={{ padding: 0, overflowX: 'auto' }}>
      <table>
        <thead><tr><th>Tag</th><th>Project</th><th>Location</th><th>Type · duty</th><th>Weight</th><th>Last passed</th><th>Next due</th><th>Handed over</th><th>Status</th></tr></thead>
        <tbody>{rows.map(t => { const l = last.get(t.id); const m = TAG_STATUS[t.status]; const over = t.status === 'in_service' && t.next_inspection_due && t.next_inspection_due < today
          return <tr key={t.id} className="row" onClick={() => go(`tag/${t.tag_no}`)}>
            <td className="num"><a href={`#/tag/${t.tag_no}`}><b>{t.tag_no}</b></a></td>
            <td className="small">{t.projects ? <a href={`#/project/${t.projects.job_no}`} onClick={e => e.stopPropagation()}>{t.projects.job_no} {t.projects.name}</a> : '-'}<div className="muted">{t.projects?.clients?.name}</div></td>
            <td className="small">{t.location}</td><td className="small">{t.scaffold_type} · {t.duty}{t.engineered ? ' · engineered' : ''}</td>
            <td className="small num">{t1(wt.get(t.id))}</td>
            <td className="small num">{l ? fmt(l.inspected_at) : '-'}<div className="muted">{l?.inspector_name}</div></td>
            <td className={`small num ${over ? 't-bad' : due(t) ? 't-warn' : ''}`}>{over ? '! Overdue ' : ''}{fmt(t.next_inspection_due)}</td>
            <td className="small">{t.handed_over_on ? `${fmt(t.handed_over_on)} to ${t.handed_over_to ?? ''}` : '-'}</td>
            <td><span className={`status t-${m.tone}`}><span aria-hidden="true">{m.icon}</span>{m.label}</span></td>
          </tr> })}
          {!tags.loading && rows.length === 0 && <tr><td colSpan={9} className="muted">No tags match.</td></tr>}</tbody>
      </table>
    </div>
  </>
}

// ---------------------------------------------------------------- send to client or save the PDF (AV, 6 Dec 2026)
function SendToClient({ pr, tagNo, me }: { pr: Proj; tagNo?: string; me: Me }) {
  const contacts = useQuery<{ name: string; email: string | null; is_current: boolean; client_divisions: { name: string } | null }[]>(
    () => supabase.from('division_contacts').select('name,email,is_current,client_divisions!inner(client_id,name)').is('deleted_at', null).eq('client_divisions.client_id', pr.client_id), [pr.client_id])
  const withEmail = (contacts.data ?? []).filter(c => c.email)
  const [to, setTo] = useState('')
  const [busy, setBusy] = useState<'' | 'pdf' | 'send'>('')
  const [msg, setMsg] = useState<{ tone: string; text: string } | null>(null)
  const email = to || withEmail.find(c => c.is_current)?.email || withEmail[0]?.email || ''
  const what = tagNo ? `Scaffold handover certificate ${tagNo}` : `Scaffold handover pack, job ${pr.job_no}`
  const file = `${tagNo ? `${tagNo} handover certificate` : `Job ${pr.job_no} handover pack`} ${local()}.pdf`
  const build = async () => {
    const { sectionsToPdf } = await import('../lib/pdf')
    const els = [...document.querySelectorAll<HTMLElement>('.hp-page')]
    if (!els.length) throw new Error('Nothing to put in the PDF yet.')
    return sectionsToPdf(els)
  }
  const savePdf = async () => {
    setBusy('pdf'); setMsg(null)
    try { const { save } = await import('../lib/yard'); save(await build(), file); setMsg({ tone: 't-ok', text: `Saved ${file}.` }) }
    catch (e) { setMsg({ tone: 't-bad', text: String((e as Error).message ?? e) }) }
    setBusy('')
  }
  const send = async () => {
    if (!/^[^@\s]+@[^@\s]+\.[^@\s]+$/.test(email)) return setMsg({ tone: 't-bad', text: 'Enter the client email address.' })
    setBusy('send'); setMsg(null)
    try {
      const blob = await build()
      const path = `${pr.id}/tags/${tagNo ?? 'handover-pack'}/${Date.now()}-${file.replace(/[^\w. -]/g, '')}`
      const up = await supabase.storage.from('project-files').upload(path, blob, { contentType: 'application/pdf' })
      if (up.error) throw new Error(`Could not save the PDF: ${up.error.message}`)
      const link = await supabase.storage.from('project-files').createSignedUrl(path, 60 * 60 * 24 * 30)
      const { save } = await import('../lib/yard'); save(blob, file)
      await supabase.from('events').insert({ project_id: pr.id, kind: 'tag', tone: 'ok', title: `${what} sent`, detail: `to ${email} by ${me.name}` })
      const body = [`Hi,`, ``, `Please find the ${what.toLowerCase()} for ${pr.name} attached.`, ``,
        link.data?.signedUrl ? `You can also download it here (link works for 30 days):\n${link.data.signedUrl}` : '', ``,
        `Before using the scaffold, scan the tag QR code to check it is still safe to use.`, ``, `Regards,`, me.name, `Éire Total Access`].join('\n')
      location.href = `mailto:${encodeURIComponent(email)}?subject=${encodeURIComponent(`${what} - ${pr.name}`)}&body=${encodeURIComponent(body)}`
      setMsg({ tone: 't-ok', text: `PDF saved to the project and downloaded as ${file}. Your email app should open with the message filled in: attach the downloaded PDF, check it, then press send.` })
    } catch (e) { setMsg({ tone: 't-bad', text: String((e as Error).message ?? e) }) }
    setBusy('')
  }
  return (
    <div className="card no-print" style={{ marginBottom: 16 }}>
      <h2>Send to client</h2>
      <p className="muted small">Saves the PDF to the project, downloads a copy, and opens your email (Outlook or your default) with the message and a download link filled in. Nothing is sent until you press send.</p>
      <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit,minmax(240px,1fr))', marginTop: 10, alignItems: 'end' }}>
        <label className="small">Client email<input className="field" type="email" list="client-emails" value={email} onChange={e => setTo(e.target.value)} placeholder="name@client.com.au" />
          <datalist id="client-emails">{withEmail.map(c => <option key={c.email!} value={c.email!}>{c.name}{c.client_divisions ? ` · ${c.client_divisions.name}` : ''}</option>)}</datalist></label>
        <div className="chips">
          <button className="btn primary" disabled={!!busy} onClick={send}>{busy === 'send' ? 'Making the PDF…' : '✉ Send to client'}</button>
          <button className="btn" disabled={!!busy} onClick={savePdf}>{busy === 'pdf' ? 'Making the PDF…' : '⇩ Save PDF'}</button>
          <SharePdf className="phone" pick=".hp-page" name={file} title={what} text={`${what} - ${pr.name}`} what={what} projectId={pr.id} />
        </div>
      </div>
      {msg && <p className={`small ${msg.tone}`} role="status" style={{ marginTop: 8 }}>{msg.tone === 't-ok' ? '✓' : '✕'} {msg.text}</p>}
    </div>
  )
}
