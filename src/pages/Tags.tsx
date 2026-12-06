import { TagMaterial } from '../components/TagMaterial'
import { useState } from 'react'
import { supabase, type Role, type Tag, type TagStatus } from '../lib/supabase'
import { TagAction, PhotoLinks, canAct, type Action } from '../components/TagActions'
import { useQuery } from '../lib/useQuery'
import { ago, day, daysUntil, TAG_STATUS } from '../lib/format'
import { extOf, shrinkPhoto } from '../lib/photo'
import { go } from '../lib/route'
import { TagStatusBadge } from '../components/Status'
import { QrCode, publicTagUrl } from '../components/Qr'
import { ClientNotices, RectifyCard, useOpenTask } from '../components/Loop'
import { TagDock } from '../components/TagDock'

const FILTERS: [string, (t: Tag) => boolean][] = [
  ['All', () => true],
  ['In service', t => t.status === 'in_service'],
  ['Due in 7 days', t => { const d = daysUntil(t.next_inspection_due); return t.status === 'in_service' && d != null && d <= 7 }],
  ['On hold', t => t.status === 'hold'],
  ['Not yet handed over', t => ['planned', 'design_required', 'erecting', 'awaiting_handover'].includes(t.status)],
]

export function Tags() {
  const [f, setF] = useState(0)
  const [q, setQ] = useState('')
  const tags = useQuery<Tag[]>(() => supabase.from('scaffold_tags').select('*, projects(job_no,name)').order('tag_no'), [], 'tags')
  const rows = (tags.data ?? []).filter(FILTERS[f][1]).filter(t => !q || `${t.tag_no} ${t.location} ${t.projects?.name}`.toLowerCase().includes(q.toLowerCase()))
  return (
    <main>
      <div className="head"><h1>Scaffold tags</h1><span className="muted small num">{rows.length} of {tags.data?.length ?? 0}</span></div>
      <div className="chips" style={{ marginBottom: 12 }}>
        {FILTERS.map(([l], i) => <button key={l} className={`chip ${i === f ? 'on' : ''}`} aria-pressed={i === f} onClick={() => setF(i)}>{l}</button>)}
      </div>
      <input className="field" placeholder="Search tag, location or project" value={q} onChange={e => setQ(e.target.value)} aria-label="Search tags" style={{ marginBottom: 12 }} />
      {tags.error && <div className="card">Could not load: {tags.error}</div>}
      <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
        <table>
          <thead><tr><th>Tag</th><th>Project</th><th>Location</th><th>Type</th><th>Next inspection</th><th>Status</th></tr></thead>
          <tbody>
            {rows.map(t => {
              const d = daysUntil(t.next_inspection_due)
              return (
                <tr key={t.id} className="row" onClick={() => go(`tag/${t.tag_no}`)}>
                  <td className="num"><a href={`#/tag/${t.tag_no}`}><b>{t.tag_no}</b></a></td>
                  <td className="small">{t.projects?.job_no} {t.projects?.name}</td>
                  <td>{t.location}</td><td className="small">{t.scaffold_type} · {t.duty}</td>
                  <td className={`num ${d != null && d <= 7 && t.status === 'in_service' ? 't-warn' : ''}`}>{day(t.next_inspection_due)}</td>
                  <td><TagStatusBadge s={t.status} /></td>
                </tr>
              )
            })}
            {!tags.loading && rows.length === 0 && <tr><td colSpan={6} className="muted">No tags match.</td></tr>}
          </tbody>
        </table>
      </div>
    </main>
  )
}

interface Check { id: string; kind: 'dismantle' | 'out_of_service'; outcome: string | null; by_name: string | null; created_at: string; answers: Record<string, unknown> & { photos?: string[] } }
const ACTIONS: [Action, string, string][] = [['initial', '✓ Initial inspection', ''], ['reinspect', '↻ Re-inspect', ''], ['dismantle', '▼ Dismantle', ''], ['out-of-service', '✕ Out of service', 't-bad']]

export function TagPage({ tagNo, action, role, me }: { tagNo: string; action?: string; role: Role | null; me: { id: string; name: string } }) {
  const [tick, setTick] = useState(0)
  const t = useQuery<Tag>(() => supabase.from('scaffold_tags').select('*, projects(job_no,name)').eq('tag_no', tagNo).single(), [tagNo, tick], `tag:${tagNo}`)
  const insp = useQuery<{ id: string; inspection_type: string; result: string; notes: string | null; inspector_name: string | null; inspected_at: string; answers: { photos?: string[] } | null }[]>(
    () => t.data ? supabase.from('inspections').select('*').eq('tag_id', t.data.id).order('inspected_at', { ascending: false }) : Promise.resolve({ data: [], error: null }), [t.data?.id, tick], `tag-insp:${tagNo}`)
  const checks = useQuery<Check[]>(() => t.data ? supabase.from('tag_checklists').select('*').eq('tag_id', t.data.id).order('created_at', { ascending: false }) : Promise.resolve({ data: [], error: null }), [t.data?.id, tick])
  const tasks = useOpenTask(t.data?.id, tick)
  const openTask = (tasks.data ?? []).find(x => x.status === 'open')
  const act = ACTIONS.find(a => a[0] === action)?.[0]
  if (t.loading && !t.data) return <main><p className="muted">Loading…</p></main>
  if (!t.data) return <main><div className="card">Tag {tagNo} not found. <a href="#/hse/scaffold">Back to the scaffold tag register</a></div></main>
  const tag = t.data
  const publicUrl = publicTagUrl(tag.tag_no)
  const inspected = (insp.data ?? []).length > 0
  const handed = (tag as { handed_over_on?: string | null }).handed_over_on
  // S05: the same next step the card shows, for the phone dock
  const next = !canAct(role) || act || tag.status === 'dismantled' || insp.loading || openTask ? null
    : !inspected ? { label: 'Start initial inspection', href: `#/tag/${tag.tag_no}/initial` }
    : !handed && tag.status === 'in_service' && tag.projects?.job_no ? { label: 'Go to handover', href: `#/handover/${tag.projects.job_no}/${tag.tag_no}` }
    : null
  const dock = !act && tag.status !== 'dismantled'
  return (
    <main className={dock ? 'has-dock' : ''}>
      <a href="#/hse/scaffold" className="muted small">← HSE · Scaffold tags</a>
      <div className="head" style={{ marginTop: 8 }}>
        <div><p className="muted small num">{tag.projects?.job_no} {tag.projects?.name}</p><h1 className="num">{tag.tag_no}</h1></div>
        <TagStatusBadge s={tag.status} />
      </div>
      {(() => {
        // Next step after a tag is entered: initial inspection, then handover (AV, 6 Dec 2026)
        if (act || tag.status === 'dismantled' || insp.loading) return null
        if (openTask) return <RectifyCard task={openTask} tag={tag} me={me} canAct={canAct(role)} onDone={() => setTick(x => x + 1)} />
        const inspected = (insp.data ?? []).length > 0
        const handed = (tag as { handed_over_on?: string | null }).handed_over_on
        if (!inspected && canAct(role)) return <div className="card" style={{ marginBottom: 16, borderColor: 'var(--acc)' }}><div className="head" style={{ marginBottom: 0 }}><div><p className="muted small">Next step</p><h2>Initial inspection</h2><p className="muted small">Every zone Pass, Defect or N/A, with photos. A pass goes straight to the handover.</p></div><a className="btn primary desk" style={{ display: 'inline-flex', alignItems: 'center' }} href={`#/tag/${tag.tag_no}/initial`}>Start initial inspection</a></div></div>
        if (inspected && !handed && tag.status === 'in_service' && tag.projects?.job_no) return <div className="card" style={{ marginBottom: 16, borderColor: 'var(--acc)' }}><div className="head" style={{ marginBottom: 0 }}><div><p className="muted small">Next step</p><h2>Hand over to the client</h2><p className="muted small">The certificate includes the inspection. Send it to the client or save the PDF.</p></div><a className="btn primary desk" style={{ display: 'inline-flex', alignItems: 'center' }} href={`#/handover/${tag.projects.job_no}/${tag.tag_no}`}>Go to handover</a></div></div>
        return null
      })()}
      {canAct(role) && !act && tag.status !== 'dismantled' && (
        <div className="chips desk" style={{ marginBottom: 16 }}>
          {ACTIONS.filter(([k]) => ((insp.data ?? []).length ? k !== 'initial' : k !== 'reinspect') && !(openTask && k === 'reinspect')).map(([k, l, c]) => <a key={k} className={`btn ${c}`} style={{ display: 'inline-flex', alignItems: 'center', minHeight: 48 }} href={`#/tag/${tag.tag_no}/${k}`}>{l}</a>)}
        </div>
      )}
      {act && canAct(role) && <TagAction key={act} action={act} tag={tag} me={me} onDone={() => setTick(x => x + 1)} />}
      {(tag as Tag & { concern_at?: string | null }).concern_at && <div className="card" style={{ marginBottom: 16, borderColor: 'var(--warn)' }}>
        <div className="head" style={{ marginBottom: 0 }}><div><p className="t-warn"><b>! Concern reported by someone on site {ago((tag as Tag & { concern_at: string }).concern_at)}</b></p>
          <p className="small">{(tag as Tag & { concern_note?: string | null }).concern_note} <a href="#/hse" className="muted">See it on the HSE board</a></p>
          <p className="small muted">The tag status has not changed. Check the scaffold, then clear the concern or put the tag out of service.</p></div>
          {canAct(role) && <span className="chips"><button className="btn" onClick={async () => { await supabase.from('scaffold_tags').update({ concern_at: null, concern_note: null }).eq('id', tag.id); await supabase.from('events').insert({ project_id: tag.project_id, kind: 'tag', tone: 'ok', title: `Concern on ${tag.tag_no} checked`, detail: me.name }); setTick(x => x + 1) }}>Checked, clear it</button>
            <a className="btn t-bad" style={{ display: 'inline-flex', alignItems: 'center' }} href={`#/tag/${tag.tag_no}/out-of-service`}>Out of service</a></span>}</div>
      </div>}
      <ClientNotices tagId={tag.id} me={me} canSend={canAct(role) || role === 'contract_admin'} tick={tick} />
      {tag.status === 'hold' && <div className="card t-bad" style={{ marginBottom: 16, borderColor: 'var(--bad)' }}><b>✕ SCAFFOLD NOT TO BE USED.</b> {tag.status_note}</div>}
      <div className="grid g2">
        <div className="card">
          <h2>Inspection history</h2>
          <div className="list small" style={{ marginTop: 8 }}>
            {(insp.data ?? []).map(i => (
              <div key={i.id}><span className={i.result === 'pass' ? 't-ok' : 't-bad'}>{i.result === 'pass' ? '✓ Pass' : '✕ Fail'}</span>
                <span className="num">{day(i.inspected_at)}</span><span>{i.inspection_type}</span><span className="muted">{i.inspector_name}{i.notes ? ` · ${i.notes}` : ''}</span><PhotoLinks paths={i.answers?.photos} /></div>
            ))}
            {insp.data?.length === 0 && <div className="muted">No inspections recorded yet.</div>}
          </div>
          {(checks.data ?? []).length > 0 && <>
            <h2 style={{ marginTop: 18 }}>Dismantle and out of service</h2>
            <div className="list small" style={{ marginTop: 8 }}>
              {(checks.data ?? []).map(c => {
                const a = c.answers
                const label = c.kind === 'out_of_service' ? <span className="t-bad">✕ Out of service</span> : c.outcome === 'cleared' ? <span className="t-ok">✓ Dismantled</span> : <span className="t-warn">! Dismantle not cleared</span>
                const detail = c.kind === 'out_of_service'
                  ? `${a.why}. ${a.notified_by_eos ? 'Supervisors and client notice raised by EOS' : `Client: ${a.client_told ? a.client_who : 'not told'}. Supervisor: ${a.supervisor_told ? a.supervisor_who : 'not told'}`}. Not fixed today: ${a.why_not_today}`
                  : `Clean: ${a.clean ? 'yes' : 'no'}. Material left: ${a.material_left ? a.material_left_what : 'none'}. Safe to hand back: ${a.safe_to_hand_back ? 'yes' : 'no'}`
                return <div key={c.id} style={{ flexWrap: 'wrap' }}>{label}<span className="num">{day(c.created_at)}</span><span className="muted">{c.by_name} · {detail}</span><PhotoLinks paths={a.photos} /></div>
              })}
            </div>
          </>}
        </div>
        <div className="card">
          <h2>Details</h2>
          <div className="list small" style={{ marginTop: 8 }}>
            <div><span className="muted">Location</span><span style={{ marginLeft: 'auto' }}>{tag.location}</span></div>
            <div><span className="muted">Type</span><span style={{ marginLeft: 'auto' }}>{tag.scaffold_type}</span></div>
            <div><span className="muted">Duty</span><span style={{ marginLeft: 'auto' }}>{tag.duty}</span></div>
            <div><span className="muted">Erected</span><span className="num" style={{ marginLeft: 'auto' }}>{day(tag.erected_on)}</span></div>
            <div><span className="muted">Next inspection</span><span className="num" style={{ marginLeft: 'auto' }}>{day(tag.next_inspection_due)}</span></div>
          </div>
          <p className="small chips" style={{ marginTop: 12 }}><a className="btn" style={{ display: 'inline-flex', alignItems: 'center' }} href={`#/t/${tag.tag_no}`}>Open public QR page</a>
            {tag.projects?.job_no && <a className="btn" style={{ display: 'inline-flex', alignItems: 'center' }} href={`#/handover/${tag.projects.job_no}/${tag.tag_no}`}>Handover certificate</a>}</p>
          <div style={{ display: 'flex', gap: 12, alignItems: 'center', marginTop: 12 }}>
            <QrCode value={publicUrl} size={112} label={`QR code for ${tag.tag_no}`} />
            <p className="muted small" style={{ wordBreak: 'break-all' }}>Anyone on site can scan this to see if the scaffold is safe to use.<br />{publicUrl}</p>
          </div>
        </div>
      </div>
      <TagMaterial tag={tag} role={role} me={me} />
      {dock && <TagDock tag={tag} next={next} canAct={canAct(role)} secondary={canAct(role) ? ACTIONS.filter(([k]) => k !== 'out-of-service' && (inspected ? k !== 'initial' : k !== 'reinspect') && !(openTask && k === 'reinspect') && !(next && next.href.endsWith(`/${k}`))).map(([k, l]) => ({ label: l, href: `#/tag/${tag.tag_no}/${k}` })) : []} publicUrl={publicUrl} />}
    </main>
  )
}

// Public page a worker reaches by scanning the tag QR. No sign-in needed.
export function PublicTag({ tagNo }: { tagNo: string }) {
  const q = useQuery<{ tag_no: string; location: string; duty: string; status: TagStatus; status_note: string | null; last_inspected: string | null; next_inspection_due: string | null; concern_at?: string | null }[]>(
    async () => { const r = await supabase.rpc('public_tag_view', { p_tag_no: tagNo }); return r.error ? supabase.rpc('public_tag_status', { p_tag_no: tagNo }) : r }, [tagNo])
  const t = q.data?.[0]
  const m = t ? TAG_STATUS[t.status] : null
  const safe = t?.status === 'in_service'
  return (
    <div className="center">
      <div className="card auth" style={{ textAlign: 'center', borderColor: t ? (safe ? 'var(--ok)' : 'var(--bad)') : undefined }}>
        <p className="brand" style={{ justifyContent: 'center' }}><span className="dot" />EOS scaffold tag</p>
        {q.loading && <p className="muted">Checking tag…</p>}
        {q.error && <p>Could not check this tag right now. Do not use this scaffold until a supervisor confirms it.</p>}
        {!q.loading && !q.error && !t && <p>Tag {tagNo} not found. Do not use this scaffold until a supervisor confirms it.</p>}
        {t && m && <>
          <h1 className="num" style={{ margin: '16px 0 8px' }}>{t.tag_no}</h1>
          <div className={`status t-${safe ? 'ok' : 'bad'}`} style={{ fontSize: 18, padding: '8px 16px' }}>{m.icon} {safe ? 'Safe to use' : 'Do not use'}</div>
          <p style={{ marginTop: 12 }}>{m.label}{t.status_note ? `: ${t.status_note}` : ''}</p>
          <div className="list small" style={{ textAlign: 'left', marginTop: 12 }}>
            <div><span className="muted">Location</span><span style={{ marginLeft: 'auto' }}>{t.location}</span></div>
            <div><span className="muted">Duty</span><span style={{ marginLeft: 'auto' }}>{t.duty}</span></div>
            <div><span className="muted">Last inspected</span><span className="num" style={{ marginLeft: 'auto' }}>{day(t.last_inspected)}</span></div>
            <div><span className="muted">Next inspection</span><span className="num" style={{ marginLeft: 'auto' }}>{day(t.next_inspection_due)}</span></div>
          </div>
          {t.concern_at && <p className="small t-warn" style={{ marginTop: 12 }}><b>! Concern reported {ago(t.concern_at)}.</b> A supervisor has been told and will check it.</p>}
          <ReportConcern tagNo={t.tag_no} />
        </>}
      </div>
    </div>
  )
}

// S10: anyone who scans can report a problem. No login. Never changes the tag status.
function ReportConcern({ tagNo }: { tagNo: string }) {
  const [open, setOpen] = useState(false)
  const [f, setF] = useState({ text: '', name: '', phone: '', trap: '' })
  const [file, setFile] = useState<File | null>(null)
  const [busy, setBusy] = useState(false)
  const [done, setDone] = useState<string | null>(null)
  const [err, setErr] = useState<string | null>(null)
  if (done) return <p className="small t-ok" role="status" style={{ marginTop: 14, textAlign: 'left' }}>✓ Thanks. Your report {done !== 'ok' ? `(${done}) ` : ''}has gone to the ETA supervisors. If someone is in danger, stop work and call the site emergency number now.</p>
  if (!open) return <button className="btn" style={{ marginTop: 14, width: '100%' }} onClick={() => setOpen(true)}>! Report a problem with this scaffold</button>
  const send = async () => {
    setBusy(true); setErr(null)
    try {
      let photo = ''
      if (file) {
        const small = await shrinkPhoto(file)
        photo = `public-reports/${tagNo}/${Date.now()}.${extOf(small)}`
        const up = await supabase.storage.from('project-files').upload(photo, small, { contentType: small.type })
        if (up.error) photo = ''
      }
      const r = await supabase.rpc('report_concern', { p_tag_no: tagNo, p_text: f.text, p_name: f.name, p_phone: f.phone, p_photo: photo, p_trap: f.trap })
      if (r.error) throw new Error(r.error.message)
      setDone(String(r.data ?? 'ok'))
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)) }
    setBusy(false)
  }
  return (
    <form style={{ marginTop: 14, textAlign: 'left', display: 'grid', gap: 8 }} onSubmit={e => { e.preventDefault(); send() }}>
      <p className="small"><b>Report a problem.</b> It goes straight to the ETA supervisors. If someone is in danger, stop work and call the site emergency number first.</p>
      <textarea className="field" rows={3} required value={f.text} onChange={e => setF({ ...f, text: e.target.value })} placeholder="What is wrong and where, e.g. toe board missing on the north end" aria-label="What is wrong" />
      <input className="field" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} placeholder="Your name (optional)" aria-label="Your name" />
      <input className="field" value={f.phone} onChange={e => setF({ ...f, phone: e.target.value })} placeholder="Phone, so we can call back (optional)" aria-label="Phone" inputMode="tel" />
      <input tabIndex={-1} autoComplete="off" value={f.trap} onChange={e => setF({ ...f, trap: e.target.value })} aria-hidden="true" style={{ position: 'absolute', left: -9999, width: 1, height: 1 }} />
      <label className="btn" style={{ display: 'flex', alignItems: 'center', justifyContent: 'center' }}>{file ? `✓ Photo added: ${file.name}` : '＋ Add a photo (optional)'}
        <input type="file" accept="image/*" capture="environment" hidden onChange={e => setFile(e.target.files?.[0] ?? null)} /></label>
      {err && <p className="small t-bad" role="alert">✕ {err}</p>}
      <button className="btn primary" disabled={busy || f.text.trim().length < 5}>{busy ? 'Sending…' : 'Send report'}</button>
    </form>
  )
}
