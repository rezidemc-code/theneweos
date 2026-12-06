import { OneByOne, useIsPhone } from './OneByOne'
import { useRef, useState } from 'react'
import { supabase, type Role, type Tag } from '../lib/supabase'
import { go } from '../lib/route'
import { DraftBar, useDraft } from './Draft'
import { capPhotos, extOf, MAX_PHOTOS, openStoredPhoto, uploadAll } from '../lib/photo'
import { enqueueTag } from '../lib/outbox'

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
const localDay = (plus = 0, from?: string) => { const d = from ? new Date(from) : new Date(); d.setDate(d.getDate() + plus); return d.toLocaleDateString('en-CA') }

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

export function Photos({ files, setFiles }: { files: File[]; setFiles: (f: File[]) => void }) {
  const ref = useRef<HTMLInputElement>(null)
  const [capNote, setCapNote] = useState<string | null>(null)
  return (
    <div style={{ padding: '14px 0', borderTop: '1px solid var(--line)' }}>
      <p style={{ fontWeight: 700, marginBottom: 8 }}>Photos <span className="muted small">(at least one)</span></p>
      <input ref={ref} type="file" accept="image/*" capture="environment" multiple hidden aria-label="Add photos"
        onChange={e => { const [next, note] = capPhotos(files, Array.from(e.target.files ?? [])); setFiles(next); setCapNote(note); if (ref.current) ref.current.value = '' }} />
      <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
        {files.map((f, i) => (
          <div key={i} style={{ position: 'relative' }}>
            <img src={URL.createObjectURL(f)} alt={`Photo ${i + 1}`} style={{ width: 96, height: 96, objectFit: 'cover', borderRadius: 10, border: '1px solid var(--line)' }} />
            <button type="button" className="btn" aria-label={`Remove photo ${i + 1}`} onClick={() => setFiles(files.filter((_, j) => j !== i))}
              style={{ position: 'absolute', top: -8, right: -8, minHeight: 32, width: 32, padding: 0, borderRadius: 99 }}>✕</button>
          </div>
        ))}
        {files.length < MAX_PHOTOS && <button type="button" className="btn" style={{ minHeight: 96, width: 96 }} onClick={() => ref.current?.click()}>＋ Photo</button>}
      </div>
      {capNote && <p className="small t-warn" role="status" style={{ marginTop: 6 }}>! {capNote}</p>}
    </div>
  )
}

async function uploadPhotos(projectId: string, tagNo: string, kind: string, files: File[]) {
  const stamp = Date.now()
  return uploadAll(files, (f, i) => `${projectId}/tags/${tagNo}/${kind}-${stamp}-${i}.${extOf(f)}`, { photos: true })
}

export type ZoneMap = Record<string, { a: ZoneAns | null; note: string }>
export interface TagJob { action: Action; tag: Tag; me: Me; zones: ZoneMap; yn: Record<string, boolean | null>; txt: Record<string, string>; notes: string; files: File[]; at?: string }

// Does the work of one tag action. Used by the form online, and by the outbox
// when a record made offline is sent later. `at` is the real device time the
// person submitted it; a late record never moves a tag that changed after it.
export async function runTagAction({ action, tag, me, zones, yn, txt, notes, files, at }: TagJob): Promise<{ next: string | null; held: boolean }> {
  const t = (k: string) => (txt[k] ?? '').trim()
  // Real device time and the person, even when sent later
  const stamp = at ? { sent_late: true, done_at_device: at } : {}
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
      tag_id: tag.id, inspection_type: first ? 'Initial (handover)' : 'Re-inspection', result: pass ? 'pass' : 'fail', inspector_name: me.name, ...(at ? { inspected_at: at } : {}),
      notes: pass ? (notes.trim() || null) : defects.map(z => `${z}: ${zones[z].note.trim()}`).join('; '),
      answers: { zones, photos, notes: notes.trim() || null, placeholder_checklist: true, by_user: me.id, ...stamp },
    })
    if (r.error) throw new Error(r.error.message)
    status = pass ? 'in_service' : 'hold'
    status_note = pass ? null : `Defect found on ${first ? 'initial inspection' : 're-inspection'}: ${defects.join(', ')}`
    extra = pass ? { next_inspection_due: localDay(30, at), ...(first && !tag.erected_on ? { erected_on: localDay(0, at) } : {}) } : {}
    const what = first ? 'initial inspection' : 're-inspection'
    ev = pass ? { tone: 'ok', title: `Tag ${tag.tag_no} ${first ? 'passed initial inspection' : 're-inspected'}`, detail: first ? 'Pass, ready for handover' : 'Pass, safe to use' } : { tone: 'bad', title: `Tag ${tag.tag_no} failed ${what}`, detail: `${defects.length} defect${defects.length === 1 ? '' : 's'}, do not use` }
    if (first && pass) next = tag.projects?.job_no ? `handover/${tag.projects.job_no}/${tag.tag_no}` : null
  } else if (action === 'dismantle') {
    const cleared = yn.clean === true && yn.left === false && yn.safe === true
    const answers = { clean: yn.clean, material_left: yn.left, material_left_what: t('left_what') || null, safe_to_hand_back: yn.safe, notes: notes.trim() || null, photos, by_user: me.id, ...stamp }
    const r = await supabase.from('tag_checklists').insert({ tag_id: tag.id, kind: 'dismantle', answers, outcome: cleared ? 'cleared' : 'not_cleared', by_name: me.name, ...(at ? { created_at: at } : {}) })
    if (r.error) throw new Error(r.error.message)
    status = cleared ? 'dismantled' : 'dismantling'
    if (cleared) extra = { dismantled_on: localDay(0, at) } // hire stops here (claims)
    const why = [yn.clean === false && 'area not clean', yn.left && `material left: ${t('left_what')}`, yn.safe === false && 'not safe to hand back'].filter(Boolean).join('; ')
    status_note = cleared ? 'Dismantled, area handed back' : `Dismantle check not cleared: ${why}`
    ev = cleared ? { tone: 'ok', title: `Tag ${tag.tag_no} dismantled`, detail: 'Area clean, safe to hand back' } : { tone: 'warn', title: `Tag ${tag.tag_no} dismantle not cleared`, detail: why }
  } else {
    const answers = { why: t('why'), notified_by_eos: true, why_not_today: t('why_not_today'), photos, by_user: me.id, ...stamp }
    const r = await supabase.from('tag_checklists').insert({ tag_id: tag.id, kind: 'out_of_service', answers, outcome: 'out_of_service', by_name: me.name, ...(at ? { created_at: at } : {}) })
    if (r.error) throw new Error(r.error.message)
    status = 'hold'; status_note = `Out of service: ${t('why')}`
    ev = { tone: 'bad', title: `Tag ${tag.tag_no} out of service`, detail: t('why') }
  }

  // Queued offline: if someone else changed the tag after this was done, keep the record but leave the status alone.
  let held = false
  if (at) {
    const cur = await supabase.from('scaffold_tags').select('updated_at').eq('id', tag.id).single()
    held = !!cur.data?.updated_at && new Date(cur.data.updated_at as string) > new Date(at)
  }
  if (!held) {
    const u = await supabase.from('scaffold_tags').update({ status, status_note, updated_at: new Date().toISOString(), ...extra }).eq('id', tag.id)
    if (u.error) throw new Error(u.error.message)
    await supabase.from('events').insert({ project_id: tag.project_id, kind: 'tag', tone: ev.tone, title: ev.title, detail: at ? `${ev.detail} (done offline, sent later)` : ev.detail })
  } else {
    await supabase.from('events').insert({ project_id: tag.project_id, kind: 'tag', tone: 'warn', title: `Tag ${tag.tag_no}: late record kept, status not changed`, detail: `${me.name} did this offline at ${new Date(at!).toLocaleString('en-AU')}; the tag changed after that. Check it.` })
  }
  return { next, held }
}

export function TagAction({ action, tag, me, onDone, after }: { action: Action; tag: Tag; me: Me; onDone: () => void; after?: () => void }) {
  const phone = useIsPhone()
  const [zones, setZones] = useState<Record<string, { a: ZoneAns | null; note: string }>>(() => Object.fromEntries(ZONES.map(z => [z, { a: null, note: '' }])))
  const [yn, setYn] = useState<Record<string, boolean | null>>({})
  // S05: the reason typed in the phone's More actions sheet carries into the form
  const [txt, setTxt] = useState<Record<string, string>>(() => {
    if (action !== 'out-of-service') return {} as Record<string, string>
    const k = `eos-oos-why:${tag.tag_no}`, why = sessionStorage.getItem(k); sessionStorage.removeItem(k)
    return (why ? { why } : {}) as Record<string, string>
  })
  const [notes, setNotes] = useState('')
  const [files, setFiles] = useState<File[]>([])
  const [attest, setAttest] = useState(false)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [queued, setQueued] = useState(false)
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
    if (!t('why_not_today')) missing.push('why it could not be fixed today')
  }
  if (files.length === 0) missing.push('at least one photo')
  if (!attest) missing.push('your sign-off')

  const submit = async () => {
    if (missing.length) return
    setBusy(true); setErr(null)
    const job: TagJob = { action, tag, me, zones, yn, txt, notes, files }
    try {
      if (!navigator.onLine) {
        await enqueueTag({ ...job, at: new Date().toISOString() })
        await draft.clear()
        setQueued(true); setBusy(false); scrollTo(0, 0)
        return
      }
      const { next } = await runTagAction(job)
      await draft.clear()
      onDone(); if (after) after(); else go(next ?? `tag/${tag.tag_no}`)
    } catch (e) {
      setErr(e instanceof Error ? e.message : String(e))
    }
    setBusy(false)
  }

  const title = action === 'initial' ? 'Initial inspection' : action === 'reinspect' ? 'Re-inspection' : action === 'dismantle' ? 'Dismantle check' : 'Out of service'
  if (queued) return (
    <div className="card" role="status" style={{ marginBottom: 16, borderColor: 'var(--warn)' }}>
      <h2>⏳ {title} waiting to send: <span className="num">{tag.tag_no}</span></h2>
      <p style={{ marginTop: 8 }}>No signal, so this is kept on this phone with your name and the time you did it ({new Date().toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })}). It sends by itself when signal comes back. Keep EOS open or open it again later.</p>
      <p className="small muted" style={{ marginTop: 6 }}>The tag status on the server changes only once it has sent.</p>
      <div style={{ display: 'flex', gap: 8, marginTop: 12, flexWrap: 'wrap' }}>
        <button className="btn primary" onClick={() => { onDone(); if (after) after(); else go(`tag/${tag.tag_no}`) }}>{after ? 'Next tag' : 'Done'}</button>
      </div>
    </div>
  )
  return (
    <div className="card" style={{ marginBottom: 16, borderColor: action === 'out-of-service' ? 'var(--bad)' : 'var(--acc)' }}>
      <div className="head" style={{ marginBottom: 4 }}>
        <h2>{title}: <span className="num">{tag.tag_no}</span></h2>
        <a className="btn" style={{ display: 'inline-flex', alignItems: 'center' }} href={`#/tag/${tag.tag_no}`}>Cancel</a>
      </div>
      <p className="muted small">{tag.location} · {tag.scaffold_type} · {tag.duty}</p>
      <DraftBar d={draft} />

      {(() => {
        const body = <>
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
        <div className="card" style={{ margin: '10px 0', background: 'var(--card2)' }}>
          <p className="small"><b>EOS tells people for you.</b> On submit, supervisors and management get a notice straight away, a rectification task opens for the crew, and a client notice is drafted for you to send from the tag page.</p>
        </div>
        <Q n={2} text="Why couldn't the scaffold be rectified today?"><textarea className="field" rows={2} style={{ width: '100%' }} value={txt.why_not_today ?? ''} onChange={e => setT('why_not_today', e.target.value)} aria-label="Why not fixed today" /></Q>
        <p className="muted small">Submitting puts the tag on hold: SCAFFOLD NOT TO BE USED.</p>
      </>}

      <Photos files={files} setFiles={setFiles} />

      <label className="small" style={{ display: 'flex', gap: 10, alignItems: 'center', minHeight: 48, borderTop: '1px solid var(--line)', paddingTop: 10 }}>
        <input type="checkbox" checked={attest} onChange={e => setAttest(e.target.checked)} style={{ width: 22, height: 22 }} />
        I, <b>{me.name}</b>, did this check myself and the answers are true.
      </label>
        </>
        const foot = <>
      <div className="sticky-act">
        {missing.length > 0 && <p className="small muted" style={{ marginTop: 6 }}>Still needed: {missing.join(', ')}.</p>}
        {err && <p className="small t-bad" role="alert" style={{ marginTop: 6 }}>✕ {err}</p>}
        <button className="btn primary" style={{ marginTop: 10, width: '100%', maxWidth: 420 }} disabled={busy || missing.length > 0} onClick={submit}>{busy ? 'Saving…' : `Submit ${title.toLowerCase()}`}</button>
        {!navigator.onLine && <p className="small muted" style={{ marginTop: 6 }}>No signal: this will be kept on this phone and sent when signal returns.</p>}
      </div>
        </>
        // Phones: one question at a time (AV, 6 Dec 2026)
        return phone ? <OneByOne footer={foot} onBack={() => go(`tag/${tag.tag_no}`)} backLabel="Cancel" label={title} scrollOnStart>{body}</OneByOne> : <>{body}{foot}</>
      })()}
    </div>
  )
}

// Photos saved with a check: only a link in lists; the photo downloads once when tapped, then comes from the phone
export function PhotoLinks({ paths }: { paths?: string[] | null }) {
  if (!paths?.length) return null
  const open = (p: string) => openStoredPhoto(p)
  return <span>{paths.map((p, i) => <button key={p} className="linkbtn small" style={{ marginRight: 8 }} onClick={() => open(p)}>Photo {i + 1}</button>)}</span>
}
