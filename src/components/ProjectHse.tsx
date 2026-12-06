import { useRef, useState } from 'react'
import { supabase, type Role } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'
import { ago, day } from '../lib/format'
import { go } from '../lib/route'
import { KINDS, StatusChip } from '../pages/Hse'

// HSE for one project (AV, 6 Dec 2026): the project's safety stats, its HSE records and its HSE documents, SWMS included.
interface Me { id: string; name: string }
interface Item { id: string; ref: string; kind: keyof typeof KINDS; title: string; status: string; risk: string | null; raised_by_name: string | null; raised_at: string; occurred_at: string | null }
interface Doc { id: string; name: string; path: string; size: number | null; category: string | null; uploaded_by_name: string | null; created_at: string }
const CATS = ['SWMS', 'Permit', 'Risk assessment', 'Safety plan', 'Other HSE']
const canUpload = (r: Role | null) => r === 'admin' || r === 'management' || r === 'contract_admin' || r === 'supervisor'

export function ProjectHse({ project, role, me }: { project: { id: string; job_no: string }; role: Role | null; me: Me }) {
  const [tick, setTick] = useState(0)
  const items = useQuery<Item[]>(() => supabase.from('safety_items').select('id,ref,kind,title,status,risk,raised_by_name,raised_at,occurred_at').eq('project_id', project.id).order('raised_at', { ascending: false }), [project.id])
  const acts = useQuery<{ id: string; status: string; due_on: string | null; safety_items: { project_id: string } }[]>(() => supabase.from('corrective_actions').select('id,status,due_on,safety_items!inner(project_id)').eq('safety_items.project_id', project.id), [project.id])
  const docs = useQuery<Doc[]>(() => supabase.from('project_documents').select('*').is('deleted_at', null).eq('project_id', project.id).not('category', 'is', null).order('created_at', { ascending: false }), [project.id, tick])
  const [cat, setCat] = useState('SWMS')
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const input = useRef<HTMLInputElement>(null)
  const all = items.data ?? []
  const today = new Date().toLocaleDateString('en-CA')
  const since = new Date(Date.now() - 30 * 864e5).toISOString()
  const openActs = (acts.data ?? []).filter(a => a.status === 'open')
  const overdue = openActs.filter(a => a.due_on && a.due_on < today)
  const stats: [string, number, string][] = [
    ['Pre-starts, last 30 days', all.filter(i => i.kind === 'prestart' && (i.occurred_at ?? i.raised_at) >= since).length, ''],
    ['Take 5s, last 30 days', all.filter(i => i.kind === 'take5' && (i.occurred_at ?? i.raised_at) >= since).length, ''],
    ['Open hazards', all.filter(i => i.kind === 'hazard' && i.status !== 'closed').length, 't-warn'],
    ['Incidents, all time', all.filter(i => i.kind === 'incident').length, 't-bad'],
    ['Actions open · overdue', openActs.length, overdue.length ? 't-bad' : ''],
  ]
  const upload = async (files: FileList | null) => {
    if (!files?.length) return
    setBusy(true); setErr(null)
    for (const f of Array.from(files)) {
      const path = `${project.id}/hse-docs/${Date.now()}-${f.name.replace(/[^\w.\- ]+/g, '_')}`
      const up = await supabase.storage.from('project-files').upload(path, f, { contentType: f.type || undefined })
      if (up.error) { setErr(`${f.name}: ${up.error.message}`); continue }
      const ins = await supabase.from('project_documents').insert({ project_id: project.id, kind: 'other', category: cat, name: f.name, path, size: f.size, uploaded_by_name: me.name })
      if (ins.error) setErr(`${f.name}: ${ins.error.message}`)
    }
    await supabase.from('events').insert({ project_id: project.id, kind: 'safety', tone: 'info', title: `${cat} uploaded`, detail: `${files.length} file${files.length === 1 ? '' : 's'} by ${me.name}` })
    setBusy(false); setTick(t => t + 1); if (input.current) input.current.value = ''
  }
  const open = async (d: Doc) => {
    const r = await supabase.storage.from('project-files').createSignedUrl(d.path, 300)
    if (r.error || !r.data) return setErr(r.error?.message ?? 'Could not open file')
    window.open(r.data.signedUrl, '_blank', 'noopener')
  }
  const start = (k: string) => { sessionStorage.setItem('eos-hse-project', project.id); go(`hse/new/${k}`) }

  return (
    <div className="card" style={{ padding: 0 }}>
      <div className="head" style={{ padding: 18, marginBottom: 0 }}>
        <div><h2>HSE</h2><p className="muted small">Safety on this project: stats, records and documents, SWMS included.</p></div>
        <div className="chips">{(['prestart', 'take5', 'hazard', 'incident'] as const).map(k => <button key={k} className="btn" onClick={() => start(k)}><span aria-hidden="true">{KINDS[k].icon}</span> {KINDS[k].short}</button>)}</div>
      </div>
      <div style={{ display: 'grid', gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))', gap: 12, padding: '0 18px 16px' }}>
        {stats.map(([l, v, c], i) => <div key={l} style={{ background: 'var(--card2)', borderRadius: 12, padding: 12 }}><p className="muted small">{l}</p><div className={`kpi num ${c}`} style={{ fontSize: 26 }}>{v}{i === 4 ? <span className={overdue.length ? 't-bad' : 'muted'} style={{ fontSize: 18 }}> · {overdue.length}</span> : null}</div></div>)}
      </div>
      <div className="grid g2" style={{ padding: '0 18px 18px', alignItems: 'start' }}>
        <div>
          <p className="small" style={{ fontWeight: 700, marginBottom: 6 }}>HSE records</p>
          <div style={{ maxHeight: 360, overflowY: 'auto', border: '1px solid var(--line)', borderRadius: 12 }}>
            <table><tbody>{all.slice(0, 60).map(i => <tr key={i.id} className="row" onClick={() => go(`hse/item/${i.ref}`)}>
              <td className="num small"><a href={`#/hse/item/${i.ref}`}><b>{i.ref}</b></a></td><td className="small">{KINDS[i.kind]?.short}</td>
              <td className="small">{i.title}<div className="muted">{i.raised_by_name} · {ago(i.occurred_at ?? i.raised_at)}</div></td><td><StatusChip s={i.status} /></td></tr>)}
              {!items.loading && all.length === 0 && <tr><td className="muted small">No HSE records on this project yet.</td></tr>}</tbody></table>
          </div>
        </div>
        <div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'end', flexWrap: 'wrap', marginBottom: 6 }}>
            <p className="small" style={{ fontWeight: 700, flex: 1 }}>HSE documents</p>
            {canUpload(role) && <>
              <select className="field" style={{ width: 170, marginTop: 0 }} aria-label="Document type" value={cat} onChange={e => setCat(e.target.value)}>{CATS.map(c => <option key={c}>{c}</option>)}</select>
              <input ref={input} type="file" multiple hidden accept=".pdf,.docx,.doc,.xlsx,.png,.jpg,.jpeg" aria-label="Upload HSE documents" onChange={e => upload(e.target.files)} />
              <button className="btn primary" disabled={busy} onClick={() => input.current?.click()}>{busy ? 'Uploading…' : `+ Upload ${cat}`}</button>
            </>}
          </div>
          {err && <p className="small t-bad" role="alert">✕ {err}</p>}
          {CATS.map(c => { const list = (docs.data ?? []).filter(d => d.category === c); return list.length ? <div key={c} style={{ marginBottom: 8 }}>
            <p className="muted small" style={{ fontWeight: 700 }}>{c}</p>
            <div className="list small">{list.map(d => <div key={d.id}><span aria-hidden="true">▤</span><button className="linkbtn" onClick={() => open(d)}><b>{d.name}</b></button><span className="muted">{d.uploaded_by_name ?? ''} · {day(d.created_at)}</span></div>)}</div>
          </div> : null })}
          {!docs.loading && (docs.data ?? []).length === 0 && <p className="muted small">No SWMS or other HSE documents uploaded yet.</p>}
        </div>
      </div>
    </div>
  )
}
