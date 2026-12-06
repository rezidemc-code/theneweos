import { useEffect, useMemo, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'
import { money } from '../lib/format'
import { save as saveFile, xlsx } from '../lib/yard'
import {
  STAGES, LIKELY_STEPS, PRIORITIES, LOST_REASONS, type BdJob, type BdLog, type Stage,
  historyRates, likelyOf, today, addDays,
} from '../lib/bd'

// Meeting mode, as in the current BD register: walk the jobs in the view one at a time,
// change what was agreed, log what was said, then copy a summary for the minutes.
type Me = { id: string; name: string }
type Person = { id: string; full_name: string | null }
type Draft = { stage: Stage; owner_id: string | null; value: string; likely: number | null; priority: number | null; next_step: string; said: string; follow_up: string; lost_reason: string; lost_to: string }
type Change = { id: string; ref: number; client: string; project: string; changes: string[]; said: string | null }

const dd = (d: string | null) => d ? new Date(d + 'T00:00:00').toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: '2-digit' }) : '-'
const mon = (d: string | null) => d ? new Date(d + 'T00:00:00').toLocaleDateString('en-AU', { month: 'short', year: '2-digit' }) : ''
const draftOf = (j: BdJob): Draft => ({ stage: j.stage, owner_id: j.owner_id, value: String(j.value ?? 0), likely: j.likely, priority: j.priority, next_step: j.next_step ?? '', said: '', follow_up: j.follow_up ?? '', lost_reason: j.lost_reason ?? '', lost_to: j.lost_to ?? '' })

export function BdMeeting({ title, division, ids, jobs, people, me, close, refresh }: {
  title: string; division: string; ids: string[]; jobs: BdJob[]; people: Person[]; me: Me; close: () => void; refresh: () => void
}) {
  const [i, setI] = useState(0)
  const [phase, setPhase] = useState<'walk' | 'summary'>('walk')
  const [changes, setChanges] = useState<Change[]>([])
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const meetingId = useRef<string | null>(null)
  const hist = useMemo(() => historyRates(jobs), [jobs])
  const job = jobs.find(j => j.id === ids[i])
  const [d, setD] = useState<Draft | null>(job ? draftOf(job) : null)
  useEffect(() => { const j = jobs.find(x => x.id === ids[i]); setD(j ? draftOf(j) : null); setMsg(null) }, [i]) // eslint-disable-line react-hooks/exhaustive-deps

  // One meeting row per sitting, so the minutes can be found later
  useEffect(() => {
    supabase.from('bd_meetings').insert({ division, job_count: ids.length, by_id: me.id, by_name: me.name }).select('id').single()
      .then(r => { if (r.data) meetingId.current = r.data.id })
  }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const saveMeeting = (c: Change[], end: boolean) => meetingId.current
    ? supabase.from('bd_meetings').update({ changes: c, ...(end ? { ended_at: new Date().toISOString() } : {}) }).eq('id', meetingId.current).then(() => undefined)
    : Promise.resolve()

  const lastNote = useQuery<BdLog | null>(() => job ? supabase.from('bd_log').select('*').eq('job_id', job.id).in('kind', ['note', 'contact']).order('created_at', { ascending: false }).limit(1).maybeSingle() : Promise.resolve({ data: null, error: null }), [job?.id])
  const ownerName = (id: string | null) => people.find(p => p.id === id)?.full_name ?? 'No owner'

  const diff = (j: BdJob, x: Draft) => {
    const out: { patch: Partial<BdJob>; words: string[] } = { patch: {}, words: [] }
    const v = Number(x.value) || 0
    if (x.stage !== j.stage) { out.patch.stage = x.stage; out.words.push(`Status ${j.stage} to ${x.stage}`) }
    if (x.owner_id !== j.owner_id) { out.patch.owner_id = x.owner_id; out.words.push(`Owner to ${ownerName(x.owner_id)}`) }
    if (v !== Number(j.value)) { out.patch.value = v; out.words.push(`Value ${money(Number(j.value))} to ${money(v)}`) }
    if (x.likely !== j.likely) { out.patch.likely = x.likely; out.words.push(x.likely == null ? 'Likely % cleared' : `Likely ${j.likely ?? '-'}% to ${x.likely}%`) }
    if (x.priority !== j.priority) { out.patch.priority = x.priority; out.words.push(x.priority == null ? 'Priority cleared' : `Priority to ${x.priority} ${PRIORITIES.find(p => p[0] === x.priority)?.[1] ?? ''}`) }
    if (x.next_step.trim() !== (j.next_step ?? '')) { out.patch.next_step = x.next_step.trim() || null; out.words.push(`Next step: ${x.next_step.trim() || 'cleared'}`) }
    if ((x.follow_up || null) !== j.follow_up) { out.patch.follow_up = x.follow_up || null; out.words.push(x.follow_up ? `Follow-up ${dd(x.follow_up)}` : 'Follow-up cleared') }
    if (x.stage === 'Lost') {
      if (x.lost_reason !== (j.lost_reason ?? '')) out.patch.lost_reason = x.lost_reason || null
      if (x.lost_to.trim() !== (j.lost_to ?? '')) out.patch.lost_to = x.lost_to.trim() || null
      if (x.stage !== j.stage) out.patch.likely = null
    }
    if (x.stage === 'Active' && j.stage !== 'Active') out.patch.likely = 100
    return out
  }
  const dirty = !!(job && d && (diff(job, d).words.length || d.said.trim()))

  const next = () => { if (i < ids.length - 1) setI(i + 1); else end() }
  const end = () => { saveMeeting(changes, true); setPhase('summary') }
  const saveAndNext = async () => {
    if (!job || !d) return
    const { patch, words } = diff(job, d)
    const said = d.said.trim()
    if (d.stage === 'Lost' && !d.lost_reason) { setMsg('Pick why it was lost before saving.'); return }
    if (!words.length && !said) { next(); return }
    setBusy(true)
    if (said) patch.last_contact = today()
    if (Object.keys(patch).length) {
      const r = await supabase.from('bd_jobs').update(patch).eq('id', job.id)
      if (r.error) { setBusy(false); setMsg(`✕ ${r.error.message}`); return }
    }
    if (words.length) await supabase.from('bd_log').insert({ job_id: job.id, kind: 'change', note: `BD meeting: ${words.join('; ')}`, by_id: me.id, by_name: me.name })
    if (said) await supabase.from('bd_log').insert({ job_id: job.id, kind: 'contact', note: said, by_id: me.id, by_name: me.name })
    const c: Change = { id: job.id, ref: job.ref, client: job.clients?.name ?? '', project: job.project_name, changes: words, said: said || null }
    const all = [...changes.filter(x => x.id !== job.id), c]
    setChanges(all); saveMeeting(all, false)
    setBusy(false); refresh(); next()
  }

  // Arrow keys move when nobody is typing and the card has no unsaved change
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      if (phase !== 'walk') return
      const t = e.target as HTMLElement
      if (['INPUT', 'TEXTAREA', 'SELECT'].includes(t.tagName)) return
      if (e.key === 'Escape') { end(); return }
      if (dirty) return
      if (e.key === 'ArrowRight') next()
      if (e.key === 'ArrowLeft' && i > 0) setI(i - 1)
    }
    addEventListener('keydown', on); return () => removeEventListener('keydown', on)
  })

  const summary = () => {
    const lines = [`${title}, ${new Date().toLocaleDateString('en-AU', { weekday: 'long', day: 'numeric', month: 'long', year: 'numeric' })}`, `Run by ${me.name}. ${changes.length} of ${ids.length} jobs changed.`, '']
    for (const c of changes) {
      lines.push(`#${c.ref} ${c.client}, ${c.project}`)
      for (const w of c.changes) lines.push(`  - ${w}`)
      if (c.said) lines.push(`  - Said: ${c.said}`)
    }
    return lines.join('\n')
  }
  const [copied, setCopied] = useState(false)
  const copy = async () => { await navigator.clipboard.writeText(summary()); setCopied(true); setTimeout(() => setCopied(false), 2500) }
  const excel = async () => {
    const rows: (string | number | null)[][] = [['Ref', 'Client', 'Project', 'What changed', 'What was said']]
    for (const c of changes) rows.push([c.ref, c.client, c.project, c.changes.join('; '), c.said])
    saveFile(await xlsx('BD meeting', rows), `BD meeting ${division} ${today()}.xlsx`)
  }

  const l = job ? likelyOf(job, hist) : null
  const h = job ? hist(job.client_id) : null
  const set = <K extends keyof Draft>(k: K, v: Draft[K]) => setD(x => x ? { ...x, [k]: v } : x)
  const changedPanel = (
    <aside className="card bd-mside" aria-label="Changed this meeting">
      <h3>Changed this meeting <span className="num muted">{changes.length}</span></h3>
      {!changes.length && <p className="muted small">Nothing changed yet.</p>}
      <div className="list small">
        {changes.map(c => <div key={c.id} style={{ display: 'block' }}>
          <b>#{c.ref} {c.client}</b> <span className="muted">{c.project}</span>
          {c.changes.map((w, k) => <div key={k}>{w}</div>)}
          {c.said && <div className="muted">Said: {c.said}</div>}
        </div>)}
      </div>
    </aside>
  )

  return (
    <div className="bd-meet" role="dialog" aria-modal="true" aria-label={title}>
      <header className="bd-mhead">
        <h2>{title}</h2>
        <div style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
          {phase === 'walk' ? <b className="num">{Math.min(i + 1, ids.length)} of {ids.length}</b> : <b>Summary</b>}
          {phase === 'walk' && <button className="btn" onClick={end}>End meeting</button>}
        </div>
      </header>

      {phase === 'summary' ? (
        <div className="bd-mbody">
          <section>
            <h3 className="num">{changes.length} of {ids.length} jobs changed</h3>
            <div className="chips" style={{ margin: '10px 0' }}>
              <button className="btn primary" onClick={copy} disabled={!changes.length}>{copied ? '✓ Copied' : 'Copy summary for the minutes'}</button>
              <button className="btn" onClick={excel} disabled={!changes.length}>⇩ Excel</button>
              <button className="btn" onClick={() => { setPhase('walk'); setI(0) }}>Back to the jobs</button>
              <button className="btn" onClick={close}>Close</button>
            </div>
            <p className="muted small">The summary lists job fields only, no contact phone numbers or emails.</p>
            <div className="card">{changes.length ? <pre className="bd-minutes">{summary()}</pre> : <p className="muted" style={{ textAlign: 'center' }}>No jobs were changed in this meeting.</p>}</div>
          </section>
          {changedPanel}
        </div>
      ) : !job || !d ? (
        <div className="bd-mbody"><section className="card"><p className="muted">No jobs in this view. Close and pick another view.</p><button className="btn" onClick={close}>Close</button></section>{changedPanel}</div>
      ) : (
        <div className="bd-mbody">
          <section className="card bd-mcard">
            <div className="chips" style={{ alignItems: 'center' }}>
              <span className="pill">{job.stage}</span>
              {job.priority && <span className={`pill ${job.priority <= 2 ? 't-bad' : ''}`}><b className="num">{job.priority}</b> {PRIORITIES.find(p => p[0] === job.priority)?.[1]}</span>}
              <span className="muted num">#{job.ref}</span>
            </div>
            <h2 style={{ margin: '6px 0 0', fontSize: 26 }}>{job.clients?.name}</h2>
            <p style={{ margin: '2px 0', fontSize: 18 }}>{job.project_name}</p>
            <p className="muted small num">{money(Number(job.value))}{l ? ` · ${l.est ? 'est. ' : ''}${l.pct}% likely · weighted ${money(Number(job.value) * l.pct / 100)}` : ''}{job.start_on ? ` · ${mon(job.start_on)} to ${mon(job.finish_on)}` : ''}</p>
            {lastNote.data && <div className="bd-lastnote small"><b>Last note</b> {dd(lastNote.data.on_date)} {lastNote.data.note}</div>}

            <div className="bd-form" style={{ marginTop: 12 }}>
              <label className="small">Status<select className="field" value={d.stage} onChange={e => set('stage', e.target.value as Stage)}>{STAGES.map(s => <option key={s}>{s}</option>)}</select></label>
              <label className="small">Owner<select className="field" value={d.owner_id ?? ''} onChange={e => set('owner_id', e.target.value || null)}><option value="">No owner</option>{people.map(p => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select></label>
              <label className="small">Value ($, ex GST)<input className="field num" type="number" min={0} value={d.value} onChange={e => set('value', e.target.value)} /></label>
              <label className="small">Likely %<select className="field" value={d.likely ?? ''} onChange={e => set('likely', e.target.value === '' ? null : Number(e.target.value))}>
                <option value="">Not set</option>
                {d.likely != null && !LIKELY_STEPS.some(s => s[0] === d.likely) && <option value={d.likely}>{d.likely}%</option>}
                {LIKELY_STEPS.map(([p, w]) => <option key={p} value={p}>{p}% {w}</option>)}
              </select></label>
              {h && <p className="small bd-wide bd-hist" style={{ margin: 0 }}><b>History says {h.pct}%</b> from {h.basis}{job.likely != null ? ` · team says ${job.likely}%` : ''}{d.likely == null && <> <button className="bd-cell" onClick={() => set('likely', h.pct)}>Use {h.pct}%</button></>}</p>}
              {d.stage === 'Lost' && <>
                <label className="small">Lost reason<select className="field" value={d.lost_reason} onChange={e => set('lost_reason', e.target.value)}><option value="">Pick a reason</option>{LOST_REASONS.map(x => <option key={x}>{x}</option>)}</select></label>
                <label className="small">Lost to (if known)<input className="field" value={d.lost_to} onChange={e => set('lost_to', e.target.value)} /></label>
              </>}
              <div className="small bd-wide"><span>Priority (1 = top)</span>
                <div className="chips" style={{ marginTop: 4 }} role="group" aria-label="Priority">
                  {PRIORITIES.map(([n, w]) => <button key={n} className={`chip ${d.priority === n ? 'on' : ''}`} aria-pressed={d.priority === n} onClick={() => set('priority', n)}><b className="num">{n}</b> {w}</button>)}
                  <button className={`chip ${d.priority == null ? 'on' : ''}`} aria-pressed={d.priority == null} onClick={() => set('priority', null)}>Not set</button>
                </div></div>
              <label className="small bd-wide">Next step<textarea className="field" rows={2} value={d.next_step} onChange={e => set('next_step', e.target.value)} /></label>
              <label className="small bd-wide">What was said (adds to history, sets last contact to today)<textarea className="field" rows={2} value={d.said} onChange={e => set('said', e.target.value)} /></label>
              <label className="small">Follow-up due<input className="field" type="date" value={d.follow_up} onChange={e => set('follow_up', e.target.value)} /></label>
              <div className="small"><span>Quick dates</span><div className="chips" style={{ marginTop: 4 }}>{[[3, '3 days'], [7, '1 week'], [14, '2 weeks'], [28, '4 weeks']].map(([n, w]) => <button key={n} className="chip" onClick={() => set('follow_up', addDays(today(), Number(n)))}>{w}</button>)}</div></div>
            </div>
            {msg && <p className="t-bad small" role="alert">{msg}</p>}
          </section>
          {changedPanel}
        </div>
      )}

      {phase === 'walk' && job && <footer className="bd-mfoot">
        <button className="btn" disabled={i === 0 || busy} onClick={() => setI(i - 1)}>Previous</button>
        <span className="muted small desk">{dirty ? 'Unsaved changes on this job. Save and next keeps them.' : 'Arrow keys move when you are not typing'}</span>
        <button className="btn primary" disabled={busy} onClick={saveAndNext}>{busy ? 'Saving…' : dirty ? 'Save and next' : i === ids.length - 1 ? 'Finish' : 'Next'}</button>
      </footer>}
    </div>
  )
}
