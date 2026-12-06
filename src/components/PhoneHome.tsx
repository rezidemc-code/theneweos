import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'
import { idbDel, idbEntries } from '../lib/local'
import { ago } from '../lib/format'

// ---------------------------------------------------------------- S16: pick up where you left off
// Drafts already save to this phone every 2 seconds. This lists them, newest first, with Carry on and Discard.
type Saved = { v: Record<string, unknown> & { f?: { site?: string } }; at: string }
type DraftItem = { key: string; label: string; detail: string; href: string; at: string }
const TAG_ACTION: Record<string, string> = { initial: 'Initial inspection', reinspect: 'Re-inspection', dismantle: 'Dismantle check', 'out-of-service': 'Out of service' }
const HSE: Record<string, string> = { hazard: 'Hazard observation', prestart: 'Daily pre-start', take5: 'Take 5', incident: 'Incident report' }

export function draftItem(key: string, d: Saved): DraftItem | null {
  const form = key.slice(key.indexOf(':') + 1), [a, b, c] = form.split(':')
  const site = String(d.v?.f?.site ?? '').trim()
  if (a === 'hse' && HSE[b]) return { key, label: HSE[b], detail: site, href: `#/hse/new/${b}`, at: d.at }
  if (a === 'hse' && b === 'investigation') return { key, label: 'Investigation', detail: c && c !== 'new' ? c : '', href: c && c !== 'new' ? `#/hse/new/investigation/${c}` : '#/hse/new/investigation', at: d.at }
  if (a === 'tag' && b && TAG_ACTION[c]) return { key, label: TAG_ACTION[c], detail: b, href: `#/tag/${b}/${c}`, at: d.at }
  return null
}

export function useDrafts(userId: string) {
  const [items, setItems] = useState<DraftItem[]>([])
  const load = () => idbEntries<Saved>('drafts', `${userId}:`).then(rows => setItems(rows.map(([k, d]) => draftItem(k, d)).filter((x): x is DraftItem => !!x).sort((x, y) => y.at.localeCompare(x.at))))
  useEffect(() => { load() }, [userId]) // eslint-disable-line react-hooks/exhaustive-deps
  return { items, discard: async (key: string) => { await idbDel('drafts', key); load() } }
}

export function DraftsBanner({ userId, className = 'phone' }: { userId: string; className?: string }) {
  const { items, discard } = useDrafts(userId)
  const [armed, setArmed] = useState<string | null>(null)
  if (!items.length) return null
  const time = (at: string) => new Date(at).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })
  return (
    <section className={`${className} drafts`} aria-label="Unfinished forms">
      {items.slice(0, 3).map(d => (
        <div key={d.key} className="card draft-row">
          <div style={{ minWidth: 0 }}><b>{d.label}</b>{d.detail && <span className="muted">, {d.detail}</span>}
            <div className="small muted">Started {new Date(d.at).toDateString() === new Date().toDateString() ? time(d.at) : ago(d.at)} · saved on this phone</div></div>
          <div className="dock-row">
            {armed === d.key
              ? <><button className="btn" onClick={() => setArmed(null)}>Keep it</button><button className="btn t-bad dock-danger" onClick={() => { setArmed(null); discard(d.key) }}>Yes, discard</button></>
              : <><a className="btn primary" href={d.href}>Carry on</a><button className="btn" onClick={() => setArmed(d.key)}>Discard</button></>}
          </div>
        </div>
      ))}
      {items.length > 3 && <p className="small muted">{items.length - 3} more unfinished on this phone.</p>}
    </section>
  )
}

// ---------------------------------------------------------------- S17: arrive on site, see the site
// Location is read once when Home opens, only if the person has allowed it (or taps to allow it). It is never stored:
// only the matched site's project id is kept, so a no-signal start still shows the last site.
type P = { id: string; job_no: string; name: string; status: string; sites: { name: string; town: string; lat: number | null; lng: number | null } | null }
const NEAR_M = 300
const metres = (a: [number, number], b: [number, number]) => {
  const r = (x: number) => x * Math.PI / 180, R = 6371000
  const dLat = r(b[0] - a[0]), dLng = r(b[1] - a[1])
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(r(a[0])) * Math.cos(r(b[0])) * Math.sin(dLng / 2) ** 2
  return 2 * R * Math.asin(Math.sqrt(h))
}

export function SiteHere({ userId }: { userId: string }) {
  const key = `eos-last-site:${userId}`
  const projects = useQuery<P[]>(() => supabase.from('projects').select('id,job_no,name,status,sites(name,town,lat,lng)').eq('status', 'active'), [], 'home:sites')
  const [perm, setPerm] = useState<'granted' | 'prompt' | 'denied' | 'unknown'>('unknown')
  const [here, setHere] = useState<{ id: string; dist: number | null; cached: boolean } | null>(() => { try { const id = localStorage.getItem(key); return id ? { id, dist: null, cached: true } : null } catch { return null } })
  const [busy, setBusy] = useState(false)
  const [note, setNote] = useState('')

  useEffect(() => {
    if (!('geolocation' in navigator)) { setPerm('denied'); return }
    navigator.permissions?.query({ name: 'geolocation' as PermissionName }).then(s => { setPerm(s.state as typeof perm); s.onchange = () => setPerm(s.state as typeof perm) }, () => setPerm('prompt')) ?? setPerm('prompt')
  }, [])

  const locate = () => {
    const list = (projects.data ?? []).filter(p => p.sites?.lat != null && p.sites?.lng != null)
    if (!list.length) return
    setBusy(true); setNote('')
    navigator.geolocation.getCurrentPosition(pos => {
      const me: [number, number] = [pos.coords.latitude, pos.coords.longitude]
      const best = list.map(p => ({ p, d: metres(me, [p.sites!.lat!, p.sites!.lng!]) })).sort((a, b) => a.d - b.d)[0]
      setBusy(false)
      if (best && best.d <= NEAR_M) { setHere({ id: best.p.id, dist: best.d, cached: false }); try { localStorage.setItem(key, best.p.id) } catch { /* private mode */ } }
      else { setHere(null); setNote('You are not at an active ETA site right now.') }
    }, e => { setBusy(false); setNote(e.code === e.PERMISSION_DENIED ? 'Location is off for EOS. You can turn it on in the phone settings.' : 'Could not get your location just now.') }, { enableHighAccuracy: false, timeout: 10000, maximumAge: 120000 })
  }
  useEffect(() => { if (perm === 'granted' && projects.data) locate() }, [perm, projects.data]) // eslint-disable-line react-hooks/exhaustive-deps

  const p = here ? (projects.data ?? []).find(x => x.id === here.id) : null
  if (p) return <SiteCard p={p} dist={here!.dist} cached={here!.cached || !navigator.onLine} />
  if (perm === 'prompt') return (
    <div className="card phone site-ask">
      <div><b>Show the site you are on</b><p className="small muted" style={{ margin: '2px 0 0' }}>EOS checks your location once when Home opens and keeps nothing but the site it matched.</p></div>
      <button className="btn" disabled={busy || !projects.data} onClick={locate}>{busy ? 'Finding…' : 'Use my location'}</button>
      {note && <p className="small muted" role="status">{note}</p>}
    </div>
  )
  return note ? <p className="phone small muted" role="status">{note}</p> : null
}

function SiteCard({ p, dist, cached }: { p: P; dist: number | null; cached: boolean }) {
  const today = new Date().toLocaleDateString('en-CA'), soon = new Date(Date.now() + 7 * 864e5).toLocaleDateString('en-CA')
  const tags = useQuery<{ status: string; next_inspection_due: string | null }[]>(() => supabase.from('scaffold_tags').select('status,next_inspection_due').eq('project_id', p.id), [p.id], `here-tags:${p.id}`)
  const hse = useQuery<{ kind: string; status: string; occurred_at: string | null; raised_at: string }[]>(() => supabase.from('safety_items').select('kind,status,occurred_at,raised_at').eq('project_id', p.id), [p.id], `here-hse:${p.id}`)
  const t = tags.data ?? [], h = hse.data ?? []
  const stop = t.filter(x => x.status === 'hold' || x.status === 'reinspection_required').length
  const due = t.filter(x => x.status === 'in_service' && x.next_inspection_due && x.next_inspection_due <= soon).length
  const hazards = h.filter(x => x.kind === 'hazard' && x.status !== 'closed').length
  const prestart = h.some(x => x.kind === 'prestart' && (x.occurred_at ?? x.raised_at).slice(0, 10) === today)
  return (
    <section className="card phone site-here" aria-label="The site you are on">
      <p className="small muted" style={{ margin: 0 }}><span className="dot eos-pulse" aria-hidden="true" /> {cached ? 'Your last site' : `You are on site${dist != null ? `, ${Math.round(dist)} m from the site pin` : ''}`}</p>
      <h2 style={{ margin: '4px 0 2px' }}>{p.sites?.name}, {p.sites?.town}</h2>
      <p className="small muted" style={{ margin: 0 }}>Job {p.job_no} · {p.name}</p>
      <div className="pj-sum-grid" style={{ marginTop: 10 }}>
        <a href="#/hse/new/prestart"><span className="muted small">Pre-start</span><b className={prestart ? 't-ok' : 't-warn'}>{prestart ? '✓ Done' : '! To do'}</b></a>
        <a href={`#/project/${p.job_no}`}><span className="muted small">Do not use</span><b className={`num ${stop ? 't-bad' : ''}`}>{stop ? '✕ ' : ''}{stop}</b></a>
        <a href={`#/project/${p.job_no}`}><span className="muted small">Due in 7 days</span><b className={`num ${due ? 't-warn' : ''}`}>{due ? '! ' : ''}{due}</b></a>
        <a href="#/hse"><span className="muted small">Open hazards</span><b className={`num ${hazards ? 't-warn' : ''}`}>{hazards}</b></a>
      </div>
      <div className="dock-row" style={{ marginTop: 10 }}>
        {!prestart && <a className="btn primary" href="#/hse/new/prestart">Sign pre-start</a>}
        <a className="btn" href={`#/project/${p.job_no}`}>Tags and site plan</a>
      </div>
    </section>
  )
}
