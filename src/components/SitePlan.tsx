import { useEffect, useRef, useState } from 'react'
import { supabase, type Role, type Tag } from '../lib/supabase'
import { daysUntil, TAG_STATUS, day } from '../lib/format'
import { go } from '../lib/route'
import { canAct } from './TagActions'
import { shrinkPhoto } from '../lib/photo'

// S16: the job's site plan with every tag as a pin in status colour and icon. Tap a pin to act.
// Upload a plan or aerial image once, then drop each tag on it once.

type PTag = Tag & { pin_x?: number | null; pin_y?: number | null }
const FILTERS = [['all', 'All'], ['due', 'Due in 7 days'], ['stop', 'Do not use']] as const

export function SitePlan({ project, tags, role, onChange }: { project: { id: string; job_no: string; site_plan_path?: string | null }; tags: PTag[]; role: Role | null; onChange: () => void }) {
  const [url, setUrl] = useState<string | null>(null)
  const [path, setPath] = useState(project.site_plan_path ?? null)
  const [placing, setPlacing] = useState<string | null>(null)
  const [sel, setSel] = useState<string | null>(null)
  const [f, setF] = useState<(typeof FILTERS)[number][0]>('all')
  const [z, setZ] = useState(1)
  const [pan, setPan] = useState({ x: 0, y: 0 })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [local, setLocal] = useState<Record<string, { x: number; y: number }>>({})
  const box = useRef<HTMLDivElement>(null)
  const img = useRef<HTMLImageElement>(null)
  const drag = useRef<{ x: number; y: number; px: number; py: number; moved: boolean } | null>(null)
  const edit = canAct(role)

  useEffect(() => {
    if (!path) { setUrl(null); return }
    supabase.storage.from('project-files').createSignedUrl(path, 3600).then(r => setUrl(r.data?.signedUrl ?? null))
  }, [path])

  const upload = async (file: File | undefined) => {
    if (!file) return
    setBusy(true); setErr(null)
    try {
      const small = await shrinkPhoto(file)
      const p = `${project.id}/site-plan-${Date.now()}.${small.type === 'image/png' ? 'png' : 'jpg'}`
      const up = await supabase.storage.from('project-files').upload(p, small, { contentType: small.type })
      if (up.error) throw new Error(up.error.message)
      const r = await supabase.from('projects').update({ site_plan_path: p }).eq('id', project.id)
      if (r.error) throw new Error(r.error.message)
      setPath(p); onChange()
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)) }
    setBusy(false)
  }

  const pinOf = (t: PTag) => local[t.id] ?? (t.pin_x != null && t.pin_y != null ? { x: Number(t.pin_x), y: Number(t.pin_y) } : null)
  const show = (t: PTag) => f === 'all' || (f === 'stop' ? TAG_STATUS[t.status].tone === 'bad' : (() => { const d = daysUntil(t.next_inspection_due); return t.status === 'in_service' && d != null && d <= 7 })())
  const live = tags.filter(t => t.status !== 'dismantled')
  const unpinned = live.filter(t => !pinOf(t))

  const place = async (e: React.PointerEvent) => {
    if (!placing || !img.current) return
    const r = img.current.getBoundingClientRect()
    const x = Math.min(1, Math.max(0, (e.clientX - r.left) / r.width)), y = Math.min(1, Math.max(0, (e.clientY - r.top) / r.height))
    const id = placing
    setLocal(l => ({ ...l, [id]: { x, y } })); setPlacing(null); setSel(id)
    const u = await supabase.from('scaffold_tags').update({ pin_x: +x.toFixed(4), pin_y: +y.toFixed(4) }).eq('id', id)
    if (u.error) setErr(u.error.message); else onChange()
  }

  const zoom = (k: number) => setZ(v => Math.min(4, Math.max(1, +(v * k).toFixed(2))))
  useEffect(() => { if (z === 1) setPan({ x: 0, y: 0 }) }, [z])
  const selTag = live.find(t => t.id === sel)

  return (
    <div className="card" style={{ padding: 0 }}>
      <div className="head" style={{ padding: 18, marginBottom: 0 }}>
        <div><h2>Site plan</h2><p className="muted small">{url ? `${live.length - unpinned.length} of ${live.length} tags on the plan.` : 'Upload a site plan, drawing or aerial photo, then drop each tag on it.'}</p></div>
        <div className="chips">
          {url && FILTERS.map(([k, l]) => <button key={k} className={`chip ${f === k ? 'on' : ''}`} aria-pressed={f === k} onClick={() => setF(k)}>{l}</button>)}
          {edit && <label className="btn" style={{ display: 'inline-flex', alignItems: 'center' }}>{busy ? 'Uploading…' : url ? 'Replace plan' : '+ Upload plan'}<input type="file" accept="image/*" hidden onChange={e => upload(e.target.files?.[0])} /></label>}
        </div>
      </div>
      {err && <p className="small t-bad" style={{ padding: '0 18px' }}>✕ {err}</p>}
      {url && <>
        {edit && unpinned.length > 0 && <div className="chips" style={{ padding: '0 18px 10px' }}>
          <span className="small muted" style={{ alignSelf: 'center' }}>{placing ? 'Now tap the plan where this scaffold is:' : 'Not on the plan yet:'}</span>
          {unpinned.map(t => <button key={t.id} className={`chip ${placing === t.id ? 'on' : ''}`} onClick={() => setPlacing(placing === t.id ? null : t.id)}>{t.tag_no}</button>)}
        </div>}
        <div ref={box} className={`plan ${placing ? 'placing' : ''}`}
          onWheel={e => { if (e.ctrlKey || e.metaKey) { e.preventDefault(); zoom(e.deltaY < 0 ? 1.2 : 1 / 1.2) } }}
          onPointerDown={e => { drag.current = { x: e.clientX, y: e.clientY, px: pan.x, py: pan.y, moved: false } }}
          onPointerMove={e => { const d = drag.current; if (!d || z === 1 || placing) return; const dx = e.clientX - d.x, dy = e.clientY - d.y; if (Math.abs(dx) + Math.abs(dy) > 4) d.moved = true; setPan({ x: d.px + dx, y: d.py + dy }) }}
          onPointerUp={e => { const d = drag.current; drag.current = null; if (placing && !d?.moved) place(e); else if (!d?.moved && (e.target as HTMLElement).tagName === 'IMG') setSel(null) }}>
          <div className="plan-inner" style={{ transform: `translate(${pan.x}px, ${pan.y}px) scale(${z})` }}>
            <img ref={img} src={url} alt={`Site plan for job ${project.job_no}`} draggable={false} />
            {live.filter(t => pinOf(t) && show(t)).map(t => {
              const p = pinOf(t)!, m = TAG_STATUS[t.status]
              return <button key={t.id} className={`pin t-${m.tone} ${sel === t.id ? 'on' : ''}`} style={{ left: `${p.x * 100}%`, top: `${p.y * 100}%`, transform: `translate(-50%, -100%) scale(${1 / z})` }}
                onPointerUp={e => { e.stopPropagation(); if (!placing) setSel(t.id) }} aria-label={`${t.tag_no}, ${m.label}`}>
                <span aria-hidden="true">{m.icon}</span> {t.tag_no.replace(/^ETA-\w+-/, '')}</button>
            })}
          </div>
        </div>
        <div className="chips" style={{ padding: '10px 18px' }}>
          <button className="btn" onClick={() => zoom(1.4)} aria-label="Zoom in">＋</button><button className="btn" onClick={() => zoom(1 / 1.4)} aria-label="Zoom out">−</button>
          {z > 1 && <button className="btn" onClick={() => setZ(1)}>Fit</button>}
          <span className="small muted" style={{ alignSelf: 'center' }}>{z > 1 ? 'Drag to move around.' : 'Pins show status colour, icon and number.'}</span>
        </div>
        {selTag && <div className="plan-pop" role="dialog" aria-label={selTag.tag_no}>
          <div><b className="num">{selTag.tag_no}</b> <span className={`t-${TAG_STATUS[selTag.status].tone}`}>{TAG_STATUS[selTag.status].icon} {TAG_STATUS[selTag.status].label}</span>
            <p className="small muted">{selTag.location} · next inspection {day(selTag.next_inspection_due)}</p></div>
          <span className="chips">
            <button className="btn primary" onClick={() => go(`tag/${selTag.tag_no}`)}>Open tag</button>
            {edit && selTag.status === 'in_service' && <button className="btn" onClick={() => go(`tag/${selTag.tag_no}/reinspect`)}>Re-inspect</button>}
            {edit && <button className="btn" onClick={() => { setPlacing(selTag.id); setSel(null) }}>Move pin</button>}
            <button className="btn" onClick={() => setSel(null)}>Close</button>
          </span>
        </div>}
      </>}
    </div>
  )
}
