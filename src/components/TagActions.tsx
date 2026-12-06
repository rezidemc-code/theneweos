import { useRef, useState } from 'react'
import { supabase, type Role, type Tag } from '../lib/supabase'
import { go } from '../lib/route'
import { DraftBar, useDraft } from './Draft'

export type Action = 'initial' | 'reinspect' | 'dismantle' | 'out-of-service'
interface Me { id: string; name: string }
type ZoneAns = 'pass' | 'defect' | 'na'

// Placeholder zones until the compliance officer confirms the real list.
const ZONES = [
  'Foundations, soleboards and base jacks',
  'Standards, ledgers and transoms',
  'Bracing',
  'Ties and anchors',
  'Decks and planks complete and secure',
  'Guardrails, midrails and toe boards',
  'Access: ladders, stairs and gates',
  'Duty and load match the tag',
  'Containment and sheeting',
  'Clearances: power, traffic, public',
  'Changes since last inspection',
  'Weather or impact damage',
]

export const canAct = (r: Role | null) => r === 'admin' || r === 'management' || r === 'supervisor' || r === 'yard'
const localDay = (plus = 0) => { const d = new Date(); d.setDate(d.getDate() + plus); return d.toLocaleDateString('en-CA') }

function YesNo({ value, onChange, label }: { value: boolean | null; onChange: (v: boolean) => void; label: string }) {
  return (
    <div className="chips" role="group" aria-label={label}>
      <button type="button" className={`chip ${value === true ? 'on' : ''}`} aria-pressed={value === true} onClick={() => onChange(true)} style={{ minHeight: 48 }}>Yes</button>
      <button type="button" className={`chip ${value === false ? 'on' : ''}`} aria-pressed={value === false} onClick={() => onChange(false)} style={{ minHeight: 48 }}>No</button>
    </div>
  )
}

function Q({ n, text, children }: { n: number; text: string; children: React.ReactNode }) {
  return (
    <div style={{ padding: '14px 0', borderTop: '1px solid var(--line)' }}>
      <p style={{ fontWeight: 700, marginBottom: 8 }}><span className="muted num">{n}. </span>{text}</p>
      {children}
    </div>
  )
}

function Photos({ files, setFiles }: { files: File[]; setFiles: (f: File[]) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  return (
    <div style={{ padding: '14px 0', borderTop: '1px solid var(--line)' }}>
      <p style={{ fontWeight: 700, marginBottom: 8 }}>Photos <span className="muted small">(at least one)</span></p>
      <input ref={ref} type="file" accept="image/*" capture="environment" multiple hidden aria-label="Add photos"
        onChange={e => { setFiles([...files, ...Array.from(e.target.files ?? [])]); if (ref.current) ref.current.value = '' }} />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        {files.map((f, i) => (
          <div key={i} style={{ position: 'relative' }}>
            <img src={URL.createObjectURL(f)} alt={`Photo ${i + 1}`} style={{ width: 96, height: 96, objectFit: 'cover', borderRadius: 10, border: '1px solid var(--line)' }} />
            <button type="button" className="btn" aria-label={`Remove photo ${i + 1}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}
              style={{ position: 'absolute', top: -8, right: -8, minHeight: 32, width: 32, padding: 0, borderRadius: 99 }}>✕</button>
          </div>
        ))}
        <button type="button" className="btn" style={{ minHeight: 96, width: 96 }} onClick={() => ref.current?.click()}>＋ Photo</button>
      </div>
    </div>
  )
}

async function uploadPhotos(projectId: string, tagNo: string, kind: string, files: File[]) {
  const paths: string[] = []
  for (const f of files) {
    const ext = (f.name.split('.').pop() || 'jpg').replace(/[^\w]/g, '')
    const path = `${projectId}/tags/${tagNo}/${kind}-${Date.now()}-${paths.length}.${ext}`
    const r = await supabase.storage.from('project-files').upload(path, f, { contentType: f.type || 'image/jpeg' })
    if (r.error) throw new Error(`Photo upload failed: ${r.error.message}`)
    paths.push(path)
  }
  return paths
}

export function TagAction({ action, tag, me, onDone }: { action: Action; tag: Tag; me: Me; onDone: () => void }) {
  const [zones, setZones] = useState<Record<string, { a: ZoneAns | null; note: string }>>(() => Object.fromEntries(ZONES.map(z => [z, { a: null, note: '' }])))
  const [yn, setYn] = useState<Record<string, boolean | null>>({})
  const [txt, setTxt] = useState<Record<string, string>>({})
  const [notes, setNotes] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [attest, setAttest] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const setY = (k: string, v: boolean) => setYn(x => ({ ...x, [k]: v }))
  const setT = (k: string, v: string) => setTxt(x => ({ ...x, [k]: v }))
  const t = (k: string) => (txt[k] ?? '').trim()
  const draft = useDraft(`tag:${tag.tag_no}:${action}`, me.id, { zones, yn, txt, notes, files },
    d => { setZones(d.zones); setYn(d.yn); setTxt(d.txt); setNotes(d.notes); setFiles(d.files ?? []) })

  // What is still missing before submit
  const missing: string[] = []
  if (action === 'reinspect' || action === 'initial') {
    const open = ZONES.filter(z => !zones[z].a).length
    if (open) missing.push(`${open} zone${open === 1 ? '' : 's'} not answered`)
    if (ZONES.some(z => zones[z].a === 'defect' && !zones[z].note.trim())) missing.push('a note on every defect')
    if (ZONES.some(z => zones[z].a === 'na' && !zones[z].note.trim())) missing.push('a reason on every N/A')
  }
  if (action === 'dismantle') {
    if (yn.clean == null) missing.push('question 1')
    if (yn.left == null) missing.push('question 2')
    if (yn.left && !t('left_what')) missing.push('what material is left')
    if (yn.safe == null) missing.push('question 3')
  }
  if (action === 'out-of-service') {
    if (!t('why')) missing.push('why it is out of service')
    if (yn.client == null) missing.push('client told?')
    if (yn.client && !t('client_who')) missing.push('who at the client')
    if (yn.sup == null) missing.push('supervisor told?')
    if (yn.sup && !t('sup_who')) missing.push('which supervisor')
    if (!t('why_not_today')) missing.push('why it could not be fixed today')
  }
  if (files.length === 0) missing.push('at least one photo')
  if (!attest) missing.push('your sign-off')

  const submit = async () => {
    if (missing.length) return
    setBusy(true); setErr(null)
    try {
      const kind = action === 'initial' ? 'initial' : action === 'reinspect' ? 'reinspection' : action === 'dismantle' ? 'dismantle' : 'out_of_service'
      const photos = await uploadPhotos(tag.project_id, tag.tag_no, kind, files)
      let status: Tag['status']; let status_note: string | null; let extra: Record<string, unknown> = {}
      let ev: { tone: string; title: string; detail: string }
      let next: string | null = null

      if (action === 'reinspect' || action === 'initial') {
        const first = action === 'initial'
        const defects = ZONES.filter(z => zones[z].a === 'defect')
        const pass = defects.length === 0
        const r = await supabase.from('inspections').insert({
          tag_id: tag.id, inspection_type: first ? 'Initial (handover)' : 'Re-inspection', result: pass ? 'pass' : 'fail', inspector_name: me.name,
          notes: pass ? (notes.trim() || null) : defects.map(z => `${z}: ${zones[z].note.trim()}`).join('; '),
          answers: { zones, photos, notes: notes.trim() || null, placeholder_checklist: true },
        })
        if (r.error) throw new Error(r.error.message)
        status = pass ? 'in_service' : 'hold'
        status_note = pass ? null : `Defect found on ${first ? 'initial inspection' : 're-inspection'}: ${defects.join(', ')}`
        extra = pass ? { next_inspection_due: localDay(30), ...(first && !tag.erected_on ? { erected_on: localDay() } : {}) } : {}
        const what = first ? 'initial inspection' : 're-inspection'
        ev = pass ? { tone: 'ok', title: `Tag ${tag.tag_no} ${first ? 'passed initial inspection' : 're-inspected'}`, detail: first ? 'Pass, ready for handover' : 'Pass, safe to use' } : { tone: 'bad', title: `Tag ${tag.tag_no} failed ${what}`, detail: `${defects.length} defect${defects.length === 1 ? '' : 's'}, do not use` }
        if (first && pass) next = tag.projects?.job_no ? `handover/${tag.projects.job_no}/${tag.tag_no}` : null
      } else if (action === 'dismantle') {
        const cleared = yn.clean === true && yn.left === false && yn.safe === true
        const answers = { clean: yn.clean, material_left: yn.left, material_left_what: t('left_what') || null, safe_to_hand_back: yn.safe, notes: notes.trim() || null, photos }
        const r = await supabase.from('tag_checklists').insert({ tag_id: tag.id, kind: 'dismantle', answers, outcome: cleared ? 'cleared' : 'not_cleared', by_name: me.name })
        if (r.error) throw new Error(r.error.message)
        status = cleared ? 'dismantled' : 'dismantling'
        const why = [yn.clean === false && 'area not clean', yn.left && `material left: ${t('left_what')}`, yn.safe === false && 'not safe to hand back'].filter(Boolean).join('; ')
        status_note = cleared ? 'Dismantled, area handed back' : `Dismantle check not cleared: ${why}`
        ev = cleared ? { tone: 'ok', title: `Tag ${tag.tag_no} dismantled`, detail: 'Area clean, safe to hand back' } : { tone: 'warn', title: `Tag ${tag.tag_no} dismantle not cleared`, detail: why }
      } else {
        const answers = { why: t('why'), client_told: yn.client, client_who: t('client_who') || null, supervisor_told: yn.sup, supervisor_who: t('sup_who') || null, why_not_today: t('why_not_today'), photos }
        const r = await supabase.from('tag_checklists').insert({ tag_id: tag.id, kind: 'out_of_service', answers, outcome: 'out_of_service', by_name: me.name })
        if (r.error) throw new Error(r.error.message)
        status = 'hold'; status_note = `Out of service: ${t('why')}`
        ev = { tone: 'bad', title: `Tag ${tag.tag_no} out of service`, detail: t('why') }
      }

      const u = await supabase.from('scaffold_tags').update({ status, status_note, updated_at: new Date().toISOString(), ...extra }).eq('id', tag.id)
      if (u.error) throw new Error(u.error.message)
      await supabase.from('events').insert({ project_id: tag.project_id, kind: 'tag', tone: ev.tone, title: ev.title, detail: ev.detail })
      await draft.clear()
      onDone(); go(next ?? `tag/${tag.tag_no}`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    }
    setBusy(false)
  }

  const title = action === 'initial' ? 'Initial inspection' : action === 'reinspect' ? 'Re-inspection' : action === 'dismantle' ? 'Dismantle check' : 'Out of service'
  return (
    <div className="card" style={{ marginBottom: 16, borderColor: action === 'out-of-service' ? 'var(--bad)' : 'var(--acc)' }}>
      <div className="head" style={{ marginBottom: 4 }}>
        <h2>{title}: <span className="num">{tag.tag_no}</span></h2>
        <a className="btn" style={{ display: 'inline-flex', alignItems: 'center' }} href={`#/tag/${tag.tag_no}`}>Cancel</a>
      </div>
      <p className="muted small">{tag.location} · {tag.scaffold_type} · {tag.duty}</p>
      <DraftBar d={draft} />

      {(action === 'reinspect' || action === 'initial') && <>
        {action === 'initial' && <p className="small" style={{ marginTop: 8 }}>The first inspection before the scaffold is handed over. A pass puts the tag in service and takes you to the handover.</p>}
        <p className="small t-warn" style={{ marginTop: 8 }}><span aria-hidden="true">!</span> Placeholder checklist, compliance officer to confirm.</p>
        <p className="muted small">Answer every zone. A defect needs a note. N/A needs a reason. Any defect puts the tag on hold.</p>
        {ZONES.map((z, i) => {
          const v = zones[z]
          const set = (p: Partial<typeof v>) => setZones(x => ({ ...x, [z]: { ...x[z], ...p } }))
          return (
            <Q key={z} n={i + 1} text={z}>
              <div className="chips" role="group" aria-label={z}>
                {([['pass', '✓ Pass', 't-ok'], ['defect', '✕ Defect', 't-bad'], ['na', '– N/A', 'muted']] as [ZoneAns, string, string][]).map(([k, l, c]) => (
                  <button key={k} type="button" className={`chip ${v.a === k ? 'on' : ''}`} aria-pressed={v.a === k} onClick={() => set({ a: k })} style={{ minHeight: 48 }}>
                    <span className={v.a === k ? c : ''}>{l}</span></button>
                ))}
              </div>
              {(v.a === 'defect' || v.a === 'na') && <input className="field" style={{ marginTop: 8, width: '100%' }} value={v.note} onChange={e => set({ note: e.target.value })}
                placeholder={v.a === 'defect' ? 'What is wrong and where' : 'Why it does not apply'} aria-label={`${z} note`} />}
            </Q>
          )
        })}
        <Q n={ZONES.length + 1} text="Other notes (optional)"><textarea className="field" rows={2} style={{ width: '100%' }} value={notes} onChange={e => setNotes(e.target.value)} /></Q>
      </>}

      {action === 'dismantle' && <>
        <Q n={1} text="Is the area clean and tidy?"><YesNo label="Area clean and tidy" value={yn.clean ?? null} onChange={v => setY('clean', v)} /></Q>
        <Q n={2} text="Is there any material left (sole boards, jacks etc.)?">
          <YesNo label="Material left" value={yn.left ?? null} onChange={v => setY('left', v)} />
          {yn.left && <input className="field" style={{ marginTop: 8, width: '100%' }} value={txt.left_what ?? ''} onChange={e => setT('left_what', e.target.value)} placeholder="What is left and where" aria-label="Material left" />}
        </Q>
        <Q n={3} text="Is the area safe to hand back to the client?"><YesNo label="Safe to hand back" value={yn.safe ?? null} onChange={v => setY('safe', v)} /></Q>
        <Q n={4} text="Notes (optional)"><textarea className="field" rows={2} style={{ width: '100%' }} value={notes} onChange={e => setNotes(e.target.value)} /></Q>
        <p className="muted small">All three clear marks the tag Dismantled. Otherwise it stays Dismantling until the area is cleared.</p>
      </>}

      {action === 'out-of-service' && <>
        <Q n={1} text="Why is this scaffold out of service?"><textarea className="field" rows={2} style={{ width: '100%' }} value={txt.why ?? ''} onChange={e => setT('why', e.target.value)} aria-label="Why out of service" /></Q>
        <Q n={2} text="Have you let the client know? Who?">
          <YesNo label="Client told" value={yn.client ?? null} onChange={v => setY('client', v)} />
          {yn.client && <input className="field" style={{ marginTop: 8, width: '100%' }} value={txt.client_who ?? ''} onChange={e => setT('client_who', e.target.value)} placeholder="Name at the client" aria-label="Who at the client" />}
          {yn.client === false && <p className="small t-warn" style={{ marginTop: 6 }}>! Let the client know as soon as you can.</p>}
        </Q>
        <Q n={3} text="Have you let your supervisor know? Who?">
          <YesNo label="Supervisor told" value={yn.sup ?? null} onChange={v => setY('sup', v)} />
          {yn.sup && <input className="field" style={{ marginTop: 8, width: '100%' }} value={txt.sup_who ?? ''} onChange={e => setT('sup_who', e.target.value)} placeholder="Supervisor's name" aria-label="Which supervisor" />}
          {yn.sup === false && <p className="small t-warn" style={{ marginTop: 6 }}>! Let your supervisor know now.</p>}
        </Q>
        <Q n={4} text="Why couldn't the scaffold be rectified today?"><textarea className="field" rows={2} style={{ width: '100%' }} value={txt.why_not_today ?? ''} onChange={e => setT('why_not_today', e.target.value)} aria-label="Why not fixed today" /></Q>
        <p className="muted small">Submitting puts the tag on hold: SCAFFOLD NOT TO BE USED.</p>
      </>}

      <Photos files={files} setFiles={setFiles} />

      <label className="small" style={{ display: 'flex', gap: 10, alignItems: 'center', minHeight: 48, borderTop: '1px solid var(--line)', paddingTop: 10 }}>
        <input type="checkbox" checked={attest} onChange={e => setAttest(e.target.checked)} style={{ width: 22, height: 22 }} />
        I, <b>{me.name}</b>, did this check myself and the answers are true.
      </label>
      {missing.length > 0 && <p className="small muted" style={{ marginTop: 6 }}>Still needed: {missing.join(', ')}.</p>}
      {err && <p className="small t-bad" role="alert" style={{ marginTop: 6 }}>✕ {err}</p>}
      <button className="btn primary" style={{ marginTop: 10 }} disabled={busy || missing.length > 0} onClick={submit}>{busy ? 'Saving…' : `Submit ${title.toLowerCase()}`}</button>
    </div>
  )
}

// Photos saved with a check, opened through short-lived links
export function PhotoLinks({ paths }: { paths?: string[] | null }) {
  if (!paths?.length) return null
  const open = async (p: string) => {
    const r = await supabase.storage.from('project-files').createSignedUrl(p, 300)
    if (r.data) window.open(r.data.signedUrl, '_blank', 'noopener')
  }
  return <span>{paths.map((p, i) => <button key={p} className="linkbtn small" style={{ marginRight: 8 }} onClick={() => open(p)}>Photo {i + 1}</button>)}</span>
}
