import { useState } from 'react'
import { supabase, type Role, type TagStatus } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'
import { TAG_STATUS } from '../lib/format'
import { go } from '../lib/route'
import { canAct } from './TagActions'
import { JOB_TYPES } from '../lib/quoteCalc'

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
  id: string; job_no: string; name: string; handover_due: string | null; scope_of_works?: string | null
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
  const [f, setF] = useState({ tag_no: '', location: '', scaffold_type: '', duty: 'Medium', area_m2: '', engineered: false, status: 'planned' })
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const set = (p: Partial<typeof f>) => setF(x => ({ ...x, ...p }))
  const tagNo = (f.tag_no || suggested).trim()
  const save = async () => {
    if (!f.location.trim() || !f.scaffold_type.trim()) return setErr('Give the location and the scaffold type.')
    setBusy(true); setErr(null)
    const r = await supabase.from('scaffold_tags').insert({
      tag_no: tagNo, project_id: project.id, location: f.location.trim(), scaffold_type: f.scaffold_type.trim(), duty: f.duty,
      area_m2: f.area_m2 ? Number(f.area_m2) : null, engineered: f.engineered || f.duty.startsWith('Special'),
      status: f.engineered || f.duty.startsWith('Special') ? 'design_required' : f.status, allocated_by_name: me.name,
    })
    setBusy(false)
    if (r.error) return setErr(r.error.code === '23505' ? `${tagNo} is already used. Pick another number.` : r.error.message)
    await supabase.from('events').insert({ project_id: project.id, kind: 'tag', tone: 'info', title: `Tag ${tagNo} allocated`, detail: `${f.location.trim()} · ${f.scaffold_type.trim()} by ${me.name}` })
    onDone(); go(`tag/${tagNo}`)
  }
  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <h2>Allocate a tag</h2>
      <p className="muted small">The tag number is allocated at scope. Material lists, the SWMS and the design attach to it. The physical tag goes on at handover.</p>
      <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', marginTop: 12 }}>
        <label className="small">Tag number<input className="field num" value={tagNo} onChange={e => set({ tag_no: e.target.value.toUpperCase() })} /></label>
        <label className="small">Location<input className="field" value={f.location} placeholder="For example: North facade, L1 to L4" onChange={e => set({ location: e.target.value })} /></label>
        <label className="small">Scaffold type<input className="field" list="tag-types" value={f.scaffold_type} onChange={e => set({ scaffold_type: e.target.value })} />
          <datalist id="tag-types">{['Facade', 'Birdcage', 'Stair tower', 'Mobile tower', 'Loading bay', 'Hung scaffold', ...JOB_TYPES].map(t => <option key={t} value={t} />)}</datalist></label>
        <label className="small">Duty<select className="field" value={f.duty} onChange={e => set({ duty: e.target.value })}>{DUTIES.map(d => <option key={d}>{d}</option>)}</select></label>
        <label className="small">Area m²<input className="field num" type="number" min={0} value={f.area_m2} onChange={e => set({ area_m2: e.target.value })} /></label>
        <label className="small">Starts as<select className="field" value={f.status} onChange={e => set({ status: e.target.value })}>
          <option value="planned">Planned</option><option value="design_required">Design required</option><option value="erecting">Erecting</option></select></label>
      </div>
      <label className="qb-check small"><input type="checkbox" checked={f.engineered} onChange={e => set({ engineered: e.target.checked })} /> Engineered scaffold (design and engineer sign-off needed)</label>
      <p className="muted small">Who allocates tag numbers, and whether existing ETA tags keep their numbers, is still to be decided. The number above is the next one for this job.</p>
      {err && <p className="small t-bad" role="alert" style={{ marginTop: 8 }}>✕ {err}</p>}
      <button className="btn primary" style={{ marginTop: 12 }} disabled={busy} onClick={save}>{busy ? 'Allocating…' : `Allocate ${tagNo}`}</button>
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
  const p = useQuery<Proj>(() => supabase.from('projects').select('id,job_no,name,handover_due,scope_of_works,clients(name),sites(name,town)').eq('job_no', jobNo).single(), [jobNo])
  const tags = useQuery<TagRow[]>(() => p.data ? supabase.from('scaffold_tags').select('*').eq('project_id', p.data.id).order('tag_no') : Promise.resolve({ data: [], error: null }), [p.data?.id, tick])
  const ids = (tags.data ?? []).map(t => t.id)
  const insp = useQuery<Insp[]>(() => ids.length ? supabase.from('inspections').select('*').in('tag_id', ids).order('inspected_at', { ascending: false }) : Promise.resolve({ data: [], error: null }), [ids.join(',')])
  const docs = useQuery<{ name: string; kind: string; created_at: string }[]>(() => p.data ? supabase.from('project_documents').select('name,kind,created_at').eq('project_id', p.data.id).order('created_at') : Promise.resolve({ data: [], error: null }), [p.data?.id])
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
          <button className="btn primary" onClick={() => window.print()}>Print or save PDF</button>
        </div>
      </div>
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

function Certificate({ pr, t, insps }: { pr: Proj; t: TagRow; insps: Insp[] }) {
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
      <div className="cd-foot"><span>Éire Total Access · Job {pr.job_no} · {t.tag_no}</span><span>Scan the tag QR to check it is still safe before use</span></div>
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
