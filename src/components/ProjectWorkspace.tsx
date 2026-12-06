import { OneByOne, useIsPhone } from './OneByOne'
import { useRef, useState } from 'react'
import { supabase, type Role } from '../lib/supabase'
import { removeRow } from '../lib/safe'
import { sendOrQueue } from '../lib/outbox'
import { useQuery } from '../lib/useQuery'
import { day, money } from '../lib/format'
import { go } from '../lib/route'

interface Me { id: string; name: string }
interface Proj { id: string; job_no: string; name: string; scope_of_works?: string | null; scope_updated_at?: string | null; scope_updated_by_name?: string | null; clients?: { id?: string; name: string } | null }
const localDay = () => { const d = new Date(); return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}` }
const none = Promise.resolve({ data: [], error: null })
const isEditor = (r: Role | null) => r === 'admin' || r === 'management' || r === 'contract_admin'
const canWork = (r: Role | null) => isEditor(r) || r === 'supervisor'
const kb = (n: number | null) => (n == null ? '' : n > 1048576 ? `${(n / 1048576).toFixed(1)} MB` : `${Math.max(1, Math.round(n / 1024))} KB`)

function Err({ text }: { text: string | null }) {
  return text ? <p className="small t-bad" role="alert" style={{ marginTop: 8 }}><span aria-hidden="true">✕</span> {text}</p> : null
}

/* ---------- Design upload ---------- */
interface DocRow { id: string; name: string; path: string; size: number | null; kind: string; uploaded_by_name: string | null; created_at: string }
export function DesignFiles({ project, role, me }: { project: Proj; role: Role | null; me: Me }) {
  const [tick, setTick] = useState(0)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const docs = useQuery<DocRow[]>(() => supabase.from('project_documents').select('*').is('deleted_at', null).eq('project_id', project.id).is('category', null).order('created_at', { ascending: false }), [project.id, tick])

  const upload = async (files: FileList | null) => {
    if (!files?.length) return
    setBusy(true); setErr(null)
    for (const f of Array.from(files)) {
      const safe = f.name.replace(/[^\w.\- ]+/g, '_')
      const path = `${project.id}/${Date.now()}-${safe}`
      const up = await supabase.storage.from('project-files').upload(path, f, { contentType: f.type || undefined })
      if (up.error) { setErr(`${f.name}: ${up.error.message}`); continue }
      const ins = await supabase.from('project_documents').insert({ project_id: project.id, kind: 'design', name: f.name, path, size: f.size, uploaded_by_name: me.name })
      if (ins.error) setErr(`${f.name}: ${ins.error.message}`)
    }
    setBusy(false); setTick(t => t + 1)
    if (input.current) input.current.value = ''
  }
  const open = async (d: DocRow) => {
    const r = await supabase.storage.from('project-files').createSignedUrl(d.path, 300)
    if (r.error || !r.data) return setErr(r.error?.message ?? 'Could not open file')
    window.open(r.data.signedUrl, '_blank', 'noopener')
  }
  const remove = async (d: DocRow) => {
    setErr(null)
    // The file stays in storage so a manager can restore the document
    const r = await removeRow('project_documents', d.id)
    if (r.error) return setErr(r.error.message)
    setTick(t => t + 1)
  }

  return (
    <div className="card">
      <div className="head" style={{ marginBottom: 4 }}>
        <h2>Design</h2>
        {canWork(role) && <>
          <input ref={input} type="file" multiple hidden accept=".pdf,.dwg,.dxf,.png,.jpg,.jpeg,.ifc,.zip,.xlsx,.docx" onChange={e => upload(e.target.files)} aria-label="Upload design files" />
          <button className="btn primary" disabled={busy} onClick={() => input.current?.click()}>{busy ? 'Uploading…' : '+ Upload design'}</button>
        </>}
      </div>
      <p className="muted small">Scaffold designs, drawings and engineering certificates. PDF, DWG, DXF, images, up to 50 MB each.</p>
      <Err text={err ?? docs.error} />
      <div className="list small" style={{ marginTop: 8 }}>
        {(docs.data ?? []).map(d => (
          <div key={d.id} style={{ alignItems: 'center' }}>
            <span aria-hidden="true">▤</span>
            <button className="linkbtn" onClick={() => open(d)} title="Open file"><b>{d.name}</b></button>
            <span className="muted">{kb(d.size)} · {d.uploaded_by_name ?? 'Unknown'} · {day(d.created_at)}</span>
            {canWork(role) && <button className="btn" style={{ marginLeft: 'auto', minHeight: 40 }} onClick={() => remove(d)} aria-label={`Remove ${d.name}`}>✕</button>}
          </div>
        ))}
        {!docs.loading && docs.data?.length === 0 && <div className="muted">No design uploaded yet.</div>}
      </div>
    </div>
  )
}

/* ---------- Scope of works ---------- */
export function ScopeOfWorks({ project, role, me, onSaved }: { project: Proj; role: Role | null; me: Me; onSaved: () => void }) {
  const [text, setText] = useState(project.scope_of_works ?? '')
  const [state, setState] = useState<'idle' | 'saving' | 'saved'>('idle')
  const [err, setErr] = useState<string | null>(null)
  const editable = isEditor(role)
  const dirty = text !== (project.scope_of_works ?? '')
  const [clash, setClash] = useState<string | null>(null)
  const [theirs, setTheirs] = useState<string>('')
  const save = async (force = false) => {
    setState('saving'); setErr(null)
    // Saves only if nobody else saved the scope since this page loaded (AV, 6 Dec 2026)
    let q = supabase.from('projects').update({ scope_of_works: text.trim() || null, scope_updated_at: new Date().toISOString(), scope_updated_by_name: me.name }).eq('id', project.id)
    if (!force) q = project.scope_updated_at ? q.eq('scope_updated_at', project.scope_updated_at) : q.is('scope_updated_at', null)
    const r = await q.select('id')
    if (r.error) { setErr(r.error.message); setState('idle'); return }
    if (!r.data?.length) {
      const cur = await supabase.from('projects').select('scope_of_works,scope_updated_at,scope_updated_by_name').eq('id', project.id).maybeSingle()
      setTheirs(cur.data?.scope_of_works ?? '')
      setClash(`${cur.data?.scope_updated_by_name ?? 'Someone else'} saved the scope${cur.data?.scope_updated_at ? ` at ${new Date(cur.data.scope_updated_at).toLocaleString('en-AU', { hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short' })}` : ''}, after you opened it. Saving now would overwrite their wording.`)
      setState('idle'); return
    }
    setClash(null); setState('saved'); onSaved()
  }
  return (
    <div className="card">
      <div className="head" style={{ marginBottom: 4 }}>
        <h2>Scope of works</h2>
        {editable && <button className="btn primary" disabled={!dirty || state === 'saving'} onClick={() => save()}>{state === 'saving' ? 'Saving…' : 'Save scope'}</button>}
      </div>
      <p className="muted small">
        {project.scope_updated_at ? `Last saved ${day(project.scope_updated_at)} by ${project.scope_updated_by_name ?? 'unknown'}` : 'Not written yet.'}
        {state === 'saved' && !dirty && <span className="t-ok"> · ✓ Saved</span>}
      </p>
      {editable
        ? <textarea className="field" rows={8} style={{ width: '100%', marginTop: 8 }} value={text} onChange={e => { setText(e.target.value); setState('idle') }}
            placeholder="What ETA is supplying on this project: areas, scaffold types, duty, access, staging, exclusions." aria-label="Scope of works" />
        : <p style={{ whiteSpace: 'pre-wrap', marginTop: 8 }}>{project.scope_of_works || <span className="muted">No scope written yet.</span>}</p>}
      {clash && <div className="t-warn small" role="alert" style={{ marginTop: 8 }}>
        <b>! Not saved yet.</b> {clash}
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 6 }}>
          <button className="btn" onClick={() => { navigator.clipboard?.writeText(text).catch(() => {}); setText(theirs); onSaved(); setClash(null) }}>Copy mine, then load theirs</button>
          <button className="btn" onClick={() => save(true)}>Save mine over theirs</button>
        </div>
      </div>}
      <Err text={err} />
    </div>
  )
}

/* ---------- Quick quotes with project rates ---------- */
interface CardRow { id: string; name: string; client_id: string | null; is_standard: boolean; project_id: string | null }
interface ItemRow { id: string; card_id: string; category: string; code: string | null; description: string; unit: string; rate: number | null; cost: number | null; sort: number }
interface QuoteRow { id: string; quote_no: string; kind: string; title: string; status: string; total: number; created_at: string }
const QSTATUS: Record<string, [string, string, string]> = {
  quoting: ['Draft', 't-info', '✎'], submitted: ['Submitted', 't-warn', '◔'], won: ['Won', 't-ok', '✓'], lost: ['Lost', 't-bad', '✕'], on_hold: ['On hold', 't-info', '‖'],
}
export function ProjectQuotes({ project, role }: { project: Proj; role: Role | null }) {
  const [tick, setTick] = useState(0)
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const cards = useQuery<CardRow[]>(() => supabase.from('rate_cards').select('id,name,client_id,is_standard,project_id'), [tick])
  const items = useQuery<ItemRow[]>(() => supabase.from('rate_card_items').select('*').is('deleted_at', null).order('sort'), [tick])
  const quotes = useQuery<QuoteRow[]>(() => supabase.from('quotes').select('id,quote_no,kind,title,status,total,created_at').eq('project_id', project.id).order('created_at', { ascending: false }), [project.id])
  const all = cards.data ?? []
  const own = all.find(c => c.project_id === project.id)
  const clientCard = all.find(c => !c.project_id && c.client_id && c.client_id === project.clients?.id)
  const std = all.find(c => c.is_standard)
  const using = own ?? clientCard ?? std
  const ci = (items.data ?? []).filter(i => i.card_id === using?.id)
  const editor = isEditor(role)

  const setRates = async () => {
    const from = clientCard ?? std
    setBusy(true); setErr(null)
    const r = await supabase.from('rate_cards').insert({ name: `Job ${project.job_no} rates`, project_id: project.id, notes: `Set for ${project.name}. Copied from ${from?.name ?? 'blank'}.` }).select('id').single()
    if (r.error || !r.data) { setErr(r.error?.message ?? 'Could not create card'); setBusy(false); return }
    const base = (items.data ?? []).filter(i => i.card_id === from?.id)
    if (base.length) {
      const e = await supabase.from('rate_card_items').insert(base.map(({ category, code, description, unit, rate, cost, sort }) => ({ card_id: r.data.id, category, code, description, unit, rate, cost, sort })))
      if (e.error) setErr(e.error.message)
    }
    setBusy(false); setTick(t => t + 1)
  }
  const saveRate = async (id: string, rate: number | null) => {
    const r = await supabase.from('rate_card_items').update({ rate }).eq('id', id)
    if (r.error) setErr(r.error.message); else setTick(t => t + 1)
  }
  const shown = ci.filter(i => i.category !== 'Crew')
  const unset = shown.filter(i => i.rate == null).length

  return (
    <div className="card">
      <div className="head" style={{ marginBottom: 4 }}>
        <h2>Quick quotes</h2>
        {canWork(role) && <a className="btn primary" style={{ display: 'inline-flex', alignItems: 'center' }} href={`#/quotes/quick/new/${project.id}`}>+ Quick quote for this project</a>}
      </div>
      <p className="small" style={{ marginTop: 4 }}>
        Priced on <b>{using?.name ?? 'no rates card'}</b>
        <span className="muted"> {own ? '(project rates)' : clientCard ? '(client rates, no project rates set)' : '(standard rates, no project rates set)'}</span>
        {unset > 0 && <span className="status t-warn" style={{ marginLeft: 8 }}><span aria-hidden="true">!</span>{unset} not set</span>}
      </p>
      {editor && !own && <button className="btn" style={{ marginTop: 8 }} disabled={busy || cards.loading} onClick={setRates}>{busy ? 'Creating…' : `Set project rates (copy from ${clientCard ? 'client' : 'standard'} card)`}</button>}
      <Err text={err ?? quotes.error} />

      {own && (
        <details style={{ marginTop: 10 }}>
          <summary className="small" style={{ cursor: 'pointer', minHeight: 48, display: 'flex', alignItems: 'center' }}>▸ Project rates ({shown.length} items){editor ? ', tap to view and edit' : ''}</summary>
          <table style={{ marginTop: 6 }}>
            <thead><tr><th>Item</th><th>Unit</th><th style={{ textAlign: 'right' }}>Rate (ex GST)</th></tr></thead>
            <tbody>{shown.map(i => (
              <tr key={i.id}><td className="small">{i.description}</td><td className="small muted">{i.unit}</td>
                <td style={{ textAlign: 'right' }}>{editor
                  ? <input className="field num" type="number" min={0} step="any" placeholder="Not set" defaultValue={i.rate ?? ''} style={{ width: 120, textAlign: 'right', minHeight: 40, borderColor: i.rate == null ? 'var(--warn)' : undefined }}
                      onBlur={e => { const v = e.target.value === '' ? null : Number(e.target.value); if (v !== i.rate) saveRate(i.id, v) }} aria-label={`Project rate for ${i.description}`} />
                  : i.rate == null ? <span className="t-warn small">! Not set</span> : <span className="num">{money(i.rate)}</span>}</td></tr>
            ))}</tbody>
          </table>
          {editor && <p className="small" style={{ marginTop: 6 }}><a href="#/quotes/rates">Open in Rates Card</a> for crew rates and internal costs.</p>}
        </details>
      )}

      <div className="list small" style={{ marginTop: 10 }}>
        {(quotes.data ?? []).map(qr => {
          const s = QSTATUS[qr.status] ?? QSTATUS.quoting
          return (
            <div key={qr.id} className="row" style={{ alignItems: 'center', cursor: 'pointer' }} onClick={() => go(`quotes/${qr.kind}/${qr.quote_no}`)}>
              <a className="num" href={`#/quotes/${qr.kind}/${qr.quote_no}`}><b>{qr.quote_no}</b></a>
              <span>{qr.title}<span className="muted"> · {qr.kind === 'quick' ? 'Quick quote' : 'Estimate'}</span></span>
              <span className="num" style={{ marginLeft: 'auto' }}>{money(qr.total)}</span>
              <span className={`status ${s[1]}`}><span aria-hidden="true">{s[2]}</span>{s[0]}</span>
            </div>
          )
        })}
        {!quotes.loading && quotes.data?.length === 0 && <div className="muted">No quotes on this project yet.</div>}
      </div>
    </div>
  )
}

/* ---------- Work records ---------- */
interface WR { id: string; ref: string | null; kind: 'contract' | 'variation' | 'unsure'; description: string; hours: number | null; value: number | null; priced: boolean; worked_on: string; created_by_name: string | null }
const KIND: Record<WR['kind'], [string, string, string]> = { contract: ['Contract', 't-ok', '✓'], variation: ['Variation', 't-warn', '±'], unsure: ['Unsure', 't-info', '?'] }
export function WorkRecords({ project, role, me }: { project: Proj; role: Role | null; me: Me }) {
  const phone = useIsPhone()
  const [tick, setTick] = useState(0)
  const [adding, setAdding] = useState(false)
  const [armed, setArmed] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  const [f, setF] = useState({ kind: 'contract' as WR['kind'], description: '', hours: '', value: '', worked_on: localDay() })
  const rows = useQuery<WR[]>(() => canWork(role) ? supabase.from('work_records').select('*').is('deleted_at', null).eq('project_id', project.id).order('worked_on', { ascending: false }) : none, [project.id, tick])
  const editor = isEditor(role)
  if (!canWork(role)) return null
  const list = rows.data ?? []
  const hours = list.reduce((a, r) => a + Number(r.hours ?? 0), 0)
  const toPrice = list.filter(r => r.kind !== 'contract' && !r.priced).length

  const add = async () => {
    if (!f.description.trim()) return setErr('Add a description.')
    setErr(null)
    const row = {
      id: crypto.randomUUID(), project_id: project.id, kind: f.kind, description: f.description.trim(), worked_on: f.worked_on,
      hours: f.hours === '' ? null : Number(f.hours), value: editor && f.value !== '' ? Number(f.value) : null, created_by_name: me.name,
    }
    // With no signal the record waits on this phone and sends by itself (AV, 6 Dec 2026)
    let sent: boolean
    try { sent = await sendOrQueue(me.id, { label: `Work record, ${row.description}`, steps: [{ table: 'work_records', insert: row }] }) }
    catch (e) { return setErr(e instanceof Error ? e.message : String(e)) }
    setF({ ...f, description: '', hours: '', value: '' }); setAdding(false); setTick(t => t + 1)
    if (!sent) setErr('No signal: saved on this phone. It sends by itself when signal returns.')
  }
  const removeRec = async (w: WR) => {
    if (armed !== w.id) { setArmed(w.id); return }
    setArmed(null)
    const r = await removeRow('work_records', w.id)
    if (r.error) setErr(r.error.message); else setTick(t => t + 1)
  }
  const togglePriced = async (w: WR) => {
    const r = await supabase.from('work_records').update({ priced: !w.priced }).eq('id', w.id)
    if (r.error) setErr(r.error.message); else setTick(t => t + 1)
  }

  const wrFields = <>
          <label className="small">Type
            <select className="field" value={f.kind} onChange={e => setF({ ...f, kind: e.target.value as WR['kind'] })}>
              <option value="contract">Contract works</option><option value="variation">Variation</option><option value="unsure">Unsure, check with PM</option>
            </select></label>
          <label className="small">Date<input className="field" type="date" value={f.worked_on} onChange={e => setF({ ...f, worked_on: e.target.value })} /></label>
          <label className="small">Hours<input className="field num" type="number" min={0} step="0.5" value={f.hours} onChange={e => setF({ ...f, hours: e.target.value })} /></label>
          {editor && <label className="small">Value ex GST<input className="field num" type="number" min={0} step="any" value={f.value} onChange={e => setF({ ...f, value: e.target.value })} placeholder="Optional" /></label>}
          <label className="small" style={{ gridColumn: '1 / -1' }}>What was done
            <textarea className="field" rows={3} style={{ width: '100%' }} value={f.description} onChange={e => setF({ ...f, description: e.target.value })} placeholder="Where, what, who asked for it" /></label>
  </>
  return (
    <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
      <div style={{ padding: '16px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
        <div><h2>Work records</h2><p className="muted small num">{list.length} record{list.length === 1 ? '' : 's'} · {hours} hrs{toPrice > 0 ? ` · ${toPrice} variation or unsure not priced` : ''}</p></div>
        <button className="btn primary" onClick={() => setAdding(a => !a)}>{adding ? 'Cancel' : '+ Add work record'}</button>
      </div>
      {adding && (phone
        ? <div style={{ padding: '0 12px 12px' }}><OneByOne label="Work record" onBack={() => setAdding(false)} backLabel="Cancel" footer={<button className="btn primary" onClick={add}>Save work record</button>}>
          {wrFields}
        </OneByOne></div>
        : <div style={{ padding: '0 18px 16px', display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))' }}>
          {wrFields}
          <div style={{ gridColumn: '1 / -1' }}><button className="btn primary" onClick={add}>Save work record</button></div>
        </div>
      )}
      {err && <div style={{ padding: '0 18px' }}><Err text={err} /></div>}
      <table>
        <thead><tr><th>Ref</th><th>Date</th><th>Type</th><th>What was done</th><th style={{ textAlign: 'right' }}>Hours</th>{editor && <th style={{ textAlign: 'right' }}>Value</th>}<th>Priced</th>{editor && <th />}</tr></thead>
        <tbody>
          {list.map(w => {
            const k = KIND[w.kind]
            return (
              <tr key={w.id}>
                <td className="num small">{w.ref ?? '-'}</td><td className="num small">{day(w.worked_on)}</td>
                <td><span className={`status ${k[1]}`}><span aria-hidden="true">{k[2]}</span>{k[0]}</span></td>
                <td>{w.description}<div className="muted small">{w.created_by_name ?? ''}</div></td>
                <td className="num" style={{ textAlign: 'right' }}>{w.hours ?? '-'}</td>
                {editor && <td className="num" style={{ textAlign: 'right' }}>{w.value == null ? '-' : money(w.value)}</td>}
                <td>{w.kind === 'contract' ? <span className="muted small">n/a</span>
                  : <button className={`chip ${w.priced ? 'on' : ''}`} aria-pressed={w.priced} onClick={() => togglePriced(w)} disabled={!editor}>{w.priced ? '✓ Priced' : '○ Not priced'}</button>}</td>
                {editor && <td><button className="btn" style={{ minHeight: 40 }} onClick={() => removeRec(w)} aria-label={`Remove work record ${w.ref ?? ''}`}>{armed === w.id ? 'Tap to confirm' : '✕'}</button></td>}
              </tr>
            )
          })}
          {!rows.loading && list.length === 0 && <tr><td colSpan={8} className="muted">No work records yet.</td></tr>}
        </tbody>
      </table>
    </div>
  )
}
