import { useEffect, useMemo, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'
import { money } from '../lib/format'
import { go } from '../lib/route'
import { TRUCKS } from '../lib/yard'

// Overview: today as a clock (AV, 6 Dec 2026). Each ring is a live site, outside in.
// Bright arc is time on the tools (from the signed pre-start to now), dots are today's events.
// Everything comes from EOS records; nothing on this screen is made up.

const TZ = 'Australia/Perth'
const FACE_START = 5 // the dial runs 05:00 to 17:00, 06 at the bottom, 12 at the top
type Tone = 'ok' | 'warn' | 'bad'
interface Ev { at: Date; tone: Tone; label: string }
interface Need { tone: Tone; title: string; detail: string; action: string; href: string }
interface Site {
  id: string; job: string; town: string; name: string; region: string | null; lat: number | null; lng: number | null
  planned: number; onTools: number; start: Date | null
  events: Ev[]; status: { tone: Tone; word: string }; needs: Need[]
}

const perthToday = () => new Date().toLocaleDateString('en-CA', { timeZone: TZ }) // yyyy-mm-dd
const perthHours = (d: Date) => {
  const p = new Intl.DateTimeFormat('en-GB', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false }).formatToParts(d)
  return Number(p.find(x => x.type === 'hour')!.value) + Number(p.find(x => x.type === 'minute')!.value) / 60
}
const hhmm = (d: Date) => d.toLocaleTimeString('en-AU', { timeZone: TZ, hour: '2-digit', minute: '2-digit', hour12: false })
// Angle in degrees, clockwise from 12 o'clock at the top
const ang = (h: number) => ((h - FACE_START - 1) / 12) * 360 + 180
const pt = (cx: number, cy: number, r: number, a: number) => [cx + r * Math.sin((a * Math.PI) / 180), cy - r * Math.cos((a * Math.PI) / 180)]
const arc = (cx: number, cy: number, r: number, a0: number, a1: number) => {
  if (a1 - a0 >= 359.9) a1 = a0 + 359.9
  const [x0, y0] = pt(cx, cy, r, a0), [x1, y1] = pt(cx, cy, r, a1)
  return `M${x0.toFixed(1)} ${y0.toFixed(1)}A${r} ${r} 0 ${a1 - a0 > 180 ? 1 : 0} 1 ${x1.toFixed(1)} ${y1.toFixed(1)}`
}
const TONE = { ok: 'var(--ok)', warn: 'var(--warn)', bad: 'var(--bad)' }
const ICON = { ok: '✓', warn: '!', bad: '✕' }

function useToday() {
  const today = perthToday()
  const from = `${today}T00:00:00+08:00`
  const [now, setNow] = useState(new Date())
  const [tick, setTick] = useState(0)
  useEffect(() => { const t = setInterval(() => setNow(new Date()), 30000); return () => clearInterval(t) }, [])
  useEffect(() => {
    const ch = supabase.channel('overview-feed').on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'events' }, () => setTick(t => t + 1)).subscribe()
    return () => { supabase.removeChannel(ch) }
  }, [])

  const projects = useQuery<{ id: string; job_no: string; name: string; status: string; sites: { name: string; town: string; region: string | null; lat: number | null; lng: number | null } | null }[]>(
    () => supabase.from('projects').select('id,job_no,name,status,sites(name,town,region,lat,lng)').in('status', ['active', 'awarded']), [tick])
  const crew = useQuery<{ id: string; name: string; phone: string | null }[]>(() => supabase.from('crew').select('id,name,phone'))
  const latest = useQuery<{ title: string; detail: string | null; tone: string; at: string }[]>(() => supabase.from('events').select('title,detail,tone,at').gte('at', from).order('at', { ascending: false }).limit(1), [from, tick])
  const pendingVars = useQuery<{ quote_no: string; total: number | null }[]>(() => supabase.from('quotes').select('quote_no,total').eq('is_variation', true).eq('status', 'submitted'), [tick])
  const pendingReqs = useQuery<{ ref: string }[]>(() => supabase.from('material_requests').select('ref').eq('status', 'requested'), [tick])
  const plan = useQuery<{ project_id: string; crew_id: string }[]>(() => supabase.from('planner_assignments').select('project_id,crew_id').is('deleted_at', null).eq('day', today), [today, tick])
  const safety = useQuery<{ ref: string; kind: string; project_id: string | null; title: string; detail: string | null; status: string; occurred_at: string | null; raised_at: string; data: Record<string, unknown> | null }[]>(
    () => supabase.from('safety_items').select('ref,kind,project_id,title,detail,status,occurred_at,raised_at,data').or(`raised_at.gte.${from},occurred_at.gte.${from}`), [from, tick])
  const tags = useQuery<{ id: string; tag_no: string; project_id: string; location: string | null; status: string; status_note: string | null; next_inspection_due: string | null }[]>(
    () => supabase.from('scaffold_tags').select('id,tag_no,project_id,location,status,status_note,next_inspection_due'), [tick])
  const insp = useQuery<{ tag_id: string; result: string; inspected_at: string }[]>(() => supabase.from('inspections').select('tag_id,result,inspected_at').gte('inspected_at', from), [from, tick])
  const loads = useQuery<{ id: string; load_no: number; truck: string; mass_kg: number; driver_name: string | null; deliver_on: string | null; deliver_time: string | null; dispatched_at: string | null; delivered_at: string | null; material_requests: { project_id: string; ref: string; kind: string } | null }[]>(
    () => supabase.from('dispatch_loads').select('id,load_no,truck,mass_kg,driver_name,deliver_on,deliver_time,dispatched_at,delivered_at,material_requests(project_id,ref,kind)').or(`deliver_on.eq.${today},dispatched_at.gte.${from},delivered_at.gte.${from}`), [today, tick])
  const work = useQuery<{ project_id: string; priced: boolean; value: number | null; hours: number | null; worked_on: string | null }[]>(() => supabase.from('work_records').select('project_id,priced,value,hours,worked_on').is('deleted_at', null), [tick])

  const loading = projects.loading || plan.loading || safety.loading || tags.loading
  const err = projects.error || plan.error || safety.error || tags.error || insp.error || loads.error || work.error

  const sites: Site[] = useMemo(() => {
    const tagProj = new Map((tags.data ?? []).map(t => [t.id, t.project_id]))
    return (projects.data ?? []).map(p => {
      const planned = new Set((plan.data ?? []).filter(a => a.project_id === p.id).map(a => a.crew_id)).size
      const mine = (safety.data ?? []).filter(s => s.project_id === p.id)
      const pre = mine.filter(s => s.kind === 'prestart' && (s.occurred_at ?? s.raised_at) >= from)
      const signedPeople = pre.reduce((n, s) => n + (((s.data?.people as { signed_at?: string }[]) ?? []).filter(x => x.signed_at).length), 0)
      const start = pre.length ? new Date(Math.min(...pre.map(s => new Date(s.occurred_at ?? s.raised_at).getTime()))) : null
      const take5 = mine.filter(s => s.kind === 'take5')
      const stopped = take5.filter(s => (s.data?.safe_to_start as string) === 'No')
      const events: Ev[] = [
        ...pre.map(s => ({ at: new Date(s.occurred_at ?? s.raised_at), tone: 'ok' as Tone, label: `Pre-start signed` })),
        ...take5.map(s => ({ at: new Date(s.occurred_at ?? s.raised_at), tone: ((s.data?.safe_to_start as string) === 'No' ? 'bad' : 'ok') as Tone, label: s.title })),
        ...mine.filter(s => s.kind === 'hazard').map(s => ({ at: new Date(s.raised_at), tone: 'warn' as Tone, label: `Hazard: ${s.title}` })),
        ...mine.filter(s => s.kind === 'incident').map(s => ({ at: new Date(s.occurred_at ?? s.raised_at), tone: 'bad' as Tone, label: `Incident: ${s.title}` })),
        ...(insp.data ?? []).filter(i => tagProj.get(i.tag_id) === p.id).map(i => ({ at: new Date(i.inspected_at), tone: (i.result === 'pass' ? 'ok' : 'bad') as Tone, label: `Inspection ${i.result}` })),
        ...(loads.data ?? []).filter(l => l.material_requests?.project_id === p.id).flatMap(l => [
          l.delivered_at ? { at: new Date(l.delivered_at), tone: 'ok' as Tone, label: 'Truck delivered' } : null,
          !l.delivered_at && l.deliver_on === today && l.deliver_time ? { at: new Date(`${today}T${l.deliver_time}+08:00`), tone: 'warn' as Tone, label: `Truck due ${l.deliver_time.slice(0, 5)}` } : null,
        ].filter(Boolean) as Ev[]),
      ].filter(e => e.at.toLocaleDateString('en-CA', { timeZone: TZ }) === today)

      const ptags = (tags.data ?? []).filter(t => t.project_id === p.id)
      const hold = ptags.filter(t => t.status === 'hold')
      const due = ptags.filter(t => t.status === 'reinspection_required' || (t.status === 'in_service' && t.next_inspection_due != null && t.next_inspection_due <= today))
      const needs: Site['needs'] = []
      hold.forEach(t => needs.push({ tone: 'bad', title: 'Do not use', detail: `${t.tag_no} · ${p.sites?.town ?? p.name}${t.location ? `, ${t.location}` : ''}`, action: 'Tag', href: `#/tag/${encodeURIComponent(t.tag_no)}` }))
      stopped.forEach(s => needs.push({ tone: 'bad', title: 'Take 5: not safe to start', detail: `${p.job_no} ${p.sites?.town ?? p.name} · ${(s.data?.note as string) || s.title}`, action: 'Open', href: `#/hse/item/${s.ref}` }))
      if (planned > 0 && !pre.length) {
        const phones = (plan.data ?? []).filter(a => a.project_id === p.id).map(a => (crew.data ?? []).find(c => c.id === a.crew_id)?.phone).filter(Boolean) as string[]
        needs.push({ tone: 'warn', title: 'Pre-start not sent', detail: `${p.job_no} ${p.sites?.town ?? p.name} · ${planned} crew planned`, action: 'Chase',
          href: phones.length ? `sms:${phones.join(',')}?&body=${encodeURIComponent(`Pre-start for job ${p.job_no} has not been sent in EOS yet. Please complete it before starting work.`)}` : `#/project/${p.job_no}` })
      }
      if (due.length) needs.push({ tone: 'warn', title: 'Inspection due', detail: `${p.job_no} ${p.sites?.town ?? p.name} · ${due.length} tag${due.length === 1 ? '' : 's'}`, action: 'Inspect', href: `#/project/${p.job_no}` })

      const status = hold.length ? { tone: 'bad' as Tone, word: 'Do not use' }
        : stopped.length ? { tone: 'bad' as Tone, word: 'Stopped' }
        : due.length ? { tone: 'warn' as Tone, word: 'Inspection due' }
        : planned > 0 && !pre.length ? { tone: 'warn' as Tone, word: 'Not sent' }
        : { tone: 'ok' as Tone, word: signedPeople ? `${signedPeople} crew` : planned ? `${planned} planned` : 'No crew today' }
      return { id: p.id, job: p.job_no, town: p.sites?.town ?? '', name: p.name, region: p.sites?.region ?? null, lat: p.sites?.lat ?? null, lng: p.sites?.lng ?? null, planned, onTools: signedPeople, start, events: events.sort((a, b) => +a.at - +b.at), status, needs }
    }).sort((a, b) => b.onTools - a.onTools || b.planned - a.planned || a.job.localeCompare(b.job))
  }, [projects.data, plan.data, crew.data, safety.data, tags.data, insp.data, loads.data, today, from])

  const onTools = sites.reduce((n, s) => n + s.onTools, 0)
  const take5 = (safety.data ?? []).filter(s => s.kind === 'take5')
  const take5ok = take5.filter(s => (s.data?.safe_to_start as string) !== 'No').length
  const sitesWithCrew = sites.filter(s => s.planned > 0 || s.onTools > 0)
  const prestarts = sitesWithCrew.filter(s => s.start).length
  const openTags = (tags.data ?? []).filter(t => !['dismantled', 'planned'].includes(t.status)).length
  const trucksToday = (loads.data ?? []).filter(l => l.deliver_on === today || (l.dispatched_at ?? '') >= from)
  const trucksDone = trucksToday.filter(l => l.delivered_at).length
  const dockets = (work.data ?? []).filter(w => w.worked_on === today).length
  const unpriced = (work.data ?? []).filter(w => !w.priced && sites.some(s => s.id === w.project_id)).reduce((n, w) => n + Number(w.value ?? 0), 0)
  const needs = sites.flatMap(s => s.needs).sort((a, b) => (a.tone === 'bad' ? 0 : 1) - (b.tone === 'bad' ? 0 : 1))

  const monday = new Date(`${today}T12:00:00+08:00`); monday.setDate(monday.getDate() - ((monday.getDay() + 6) % 7))
  const weekFrom = monday.toLocaleDateString('en-CA', { timeZone: TZ })
  const hoursWeek = (work.data ?? []).filter(w => (w.worked_on ?? '') >= weekFrom && (w.worked_on ?? '') <= today).reduce((n, w) => n + Number(w.hours ?? 0), 0)
  const docketsToday = (work.data ?? []).filter(w => w.worked_on === today)
  const plannedTotal = sites.reduce((n, s) => n + s.planned, 0)
  const holdCount = (tags.data ?? []).filter(t => t.status === 'hold').length
  const stoppedCount = take5.length - take5ok
  return { today, now, loading, err, sites, onTools, take5, take5ok, sitesWithCrew, prestarts, openTags, trucksToday, trucksDone, dockets, unpriced, needs,
    hoursWeek, docketsToday, plannedTotal, holdCount, stoppedCount, latest: latest.data?.[0] ?? null, pendingVars: pendingVars.data ?? [], pendingReqs: pendingReqs.data ?? [], loads: loads.data ?? [] }
}
type Today = ReturnType<typeof useToday>

export function Overview({ sub }: { sub?: string }) {
  const d = useToday()
  const atlas = sub === 'atlas'
  return (
    <main className="ov">
      <div role="tablist" aria-label="Overview views" className="chips" style={{ marginBottom: 12 }}>
        {[['', 'Clock'], ['atlas', 'Atlas']].map(([k, l]) => <a key={k} role="tab" aria-selected={atlas === !!k} className={`chip ${atlas === !!k ? 'on' : ''}`} href={`#/overview${k ? '/' + k : ''}`} style={{ display: 'inline-flex', alignItems: 'center', minHeight: 48 }}>{l}</a>)}
      </div>
      {atlas ? <Atlas d={d} /> : <Clock d={d} />}
    </main>
  )
}

function Clock({ d }: { d: Today }) {
  const { now, loading, err, sites, onTools, take5, take5ok, sitesWithCrew, prestarts, openTags, trucksToday, trucksDone, dockets, unpriced, needs } = d
  // Dial geometry
  const S = 640, C = S / 2, R0 = 290, Rin = 92
  const step = sites.length ? Math.min(22, (R0 - Rin - 20) / sites.length) : 22
  const nowH = perthHours(now)
  const nowA = ang(Math.min(Math.max(nowH, FACE_START), FACE_START + 12))
  const ticks = Array.from({ length: 48 }, (_, i) => FACE_START + i / 4)

  return (
    <>
      <div className="ov-grid">
        <section className="ov-left" aria-label="Sites today">
          <h1 className="ov-title">Today, as a clock.</h1>
          <p className="muted small">Each ring is a live site, outside in. The bright arc is time on the tools since the signed pre-start; dots are today's events.</p>
          <span className="pill" style={{ marginTop: 6 }}>{new Date().toLocaleDateString('en-AU', { timeZone: TZ, weekday: 'long', day: 'numeric', month: 'long' })}</span>
          {err && <p className="small t-bad" role="alert">✕ Could not load: {err}</p>}
          <table className="ov-sites">
            <tbody>
              {loading && !sites.length ? <tr><td className="muted">Loading sites…</td></tr> : sites.length === 0 ? <tr><td className="muted">No active or awarded projects.</td></tr> : sites.map(s => (
                <tr key={s.id} className="click" tabIndex={0} role="link" onClick={() => go(`project/${s.job}`)} onKeyDown={e => e.key === 'Enter' && go(`project/${s.job}`)}>
                  <td className="num"><b>{s.job}</b></td><td>{s.town || s.name}</td>
                  <td className="num" style={{ textAlign: 'right', color: TONE[s.status.tone], whiteSpace: 'nowrap' }}><span aria-hidden="true">{ICON[s.status.tone]} </span>{s.status.word}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </section>

        <section className="ov-dial" aria-label={`Clock of today. ${onTools} crew on the tools at ${hhmm(now)}.`}>
          <svg viewBox={`0 0 ${S} ${S}`} role="img">
            {ticks.map((h, i) => {
              const a = ang(h), major = i % 4 === 0, [x0, y0] = pt(C, C, R0 + 14, a), [x1, y1] = pt(C, C, R0 + (major ? 30 : 20), a), [tx, ty] = pt(C, C, R0 + 46, a)
              return <g key={i}><line x1={x0} y1={y0} x2={x1} y2={y1} stroke="var(--muted)" strokeWidth={major ? 2 : 1} opacity={major ? 0.9 : 0.4} />
                {major && h < FACE_START + 12 && <text x={tx} y={ty + 5} textAnchor="middle" className="ov-hr">{String(Math.round(h) % 24).padStart(2, '0')}</text>}</g>
            })}
            {sites.map((s, i) => {
              const r = R0 - i * step
              const startH = s.start ? perthHours(s.start) : null
              const a0 = startH != null ? ang(Math.max(startH, FACE_START)) : null
              return <g key={s.id}>
                <circle cx={C} cy={C} r={r} fill="none" stroke="var(--line)" strokeWidth={Math.max(4, step * 0.36)} opacity={0.9} />
                {a0 != null && nowA > a0 && <path d={arc(C, C, r, a0, nowA)} fill="none" stroke="var(--text)" strokeWidth={Math.max(4, step * 0.36)} strokeLinecap="round" />}
                {s.events.map((e, j) => { const [x, y] = pt(C, C, r, ang(Math.min(Math.max(perthHours(e.at), FACE_START), FACE_START + 12))); return <circle key={j} cx={x} cy={y} r={Math.max(4, step * 0.26)} fill={TONE[e.tone]} stroke="var(--bg)" strokeWidth={1.5}><title>{`${s.job} ${hhmm(e.at)} ${e.label}`}</title></circle> })}
              </g>
            })}
            {sites.map((s, i) => <text key={s.id} x={C + 6} y={C - (R0 - i * step) + 4} className="ov-ring">{s.job}</text>)}
            {(() => { const [x0, y0] = pt(C, C, Rin, nowA), [x1, y1] = pt(C, C, R0 + 8, nowA); return <line x1={x0} y1={y0} x2={x1} y2={y1} stroke="var(--acc)" strokeWidth={2} className="ov-hand" /> })()}
            <circle cx={C} cy={C} r={Rin - 6} fill="var(--card)" stroke="var(--line)" />
            <text x={C} y={C - 34} textAnchor="middle" className="ov-now">{hhmm(now)} AWST</text>
            <text x={C} y={C + 22} textAnchor="middle" className="ov-big">{loading ? '…' : onTools}</text>
            <text x={C} y={C + 48} textAnchor="middle" className="ov-cap">crew on the tools</text>
          </svg>
          <p className="muted small" style={{ textAlign: 'center' }}>On the tools = people signed on today's pre-starts. Hover or tap a dot for the event.</p>
        </section>

        <section className="ov-right" aria-label="Needs you and today's numbers">
          <span className="pill ov-live"><span className="dot eos-pulse" />Live</span>
          <p className="ov-label">Needs you</p>
          {needs.length === 0 ? <div className="ov-need"><b className="t-ok">✓ Nothing needs you</b><div className="muted small">No holds, stops or missing pre-starts today.</div></div>
            : needs.slice(0, 5).map((n, i) => <NeedRow key={i} n={n} />)}
          {needs.length > 5 && <p className="muted small">+{needs.length - 5} more</p>}
          <div className="ov-stats">
            {[
              ['Take 5', `${take5ok}/${take5.length}`, 'safe to start, today', 'hse'],
              ['Pre-starts', `${prestarts}/${sitesWithCrew.length}`, 'sites with crew', 'hse'],
              ['Open tags', String(openTags), 'not dismantled', 'hse/scaffold'],
              ['Trucks', `${trucksDone}/${trucksToday.length}`, 'delivered today', 'yard'],
              ['Dockets', String(dockets), 'work records today', 'projects'],
              ['At risk', money(unpriced) || '$0', 'unpriced work, live jobs', 'projects'],
            ].map(([l, v, sub, href]) => <a key={l} href={`#/${href}`} className="ov-stat"><span className="ov-label">{l}</span><b className="num">{loading ? '…' : v}</b><span className="muted small">{sub}</span></a>)}
          </div>
        </section>
      </div>
    </>
  )
}

function NeedRow({ n }: { n: Need }) {
  return (
    <div className="ov-need ov-needrow">
      <div><b style={{ color: TONE[n.tone] }}><span aria-hidden="true">{ICON[n.tone]} </span>{n.title}</b><div className="muted small">{n.detail}</div></div>
      <a className="btn" href={n.href}>{n.action}</a>
    </div>
  )
}

// ---------------------------------------------------------------- Atlas: the sites on a map of WA
// Coastline simplified by hand from public outlines, about 40 points. Positions are approximate.
const WA: [number, number][] = [[129, -14.9], [128, -15.3], [127.5, -14], [126, -13.9], [125, -14.6], [124.4, -15.5], [123.5, -16.4], [122.2, -17], [122.2, -18], [121, -19.5], [119.5, -20], [118.2, -20.4], [117, -20.6], [116, -20.9], [114.7, -21.8], [114.1, -21.8], [113.7, -22.6], [113.6, -24], [113.4, -24.5], [114, -26], [113.5, -26.5], [114.2, -27.7], [114.6, -28.8], [115, -29.6], [115, -30.5], [115.7, -31.7], [115.7, -32.5], [115.6, -33.3], [115, -33.6], [115, -34.3], [116, -34.9], [117.9, -35.1], [119, -34.5], [120, -33.9], [121.9, -33.8], [123.6, -33.9], [124.2, -33], [125.5, -32.5], [127, -32.3], [129, -31.7]]
const KX = Math.cos((25 * Math.PI) / 180) // equirectangular, squashed for WA's middle latitude
const px = (lng: number, lat: number) => [(lng - 112) * KX * 10, (-13 - lat) * 10]
const AREAS: Record<string, { label: string; box: [number, number, number, number] }> = { // lng0, lat0, lng1, lat1
  all: { label: 'All WA', box: [112.2, -13.4, 129.4, -35.6] },
  metro: { label: 'Perth metro', box: [115.3, -31.3, 116.4, -32.8] },
  pilbara: { label: 'Pilbara', box: [114.5, -19.3, 121.8, -24] },
}
const inBox = (s: Site, b: [number, number, number, number]) => s.lat != null && s.lng != null && s.lng >= b[0] && s.lng <= b[2] && s.lat <= b[1] && s.lat >= b[3]

function usePerthWeather() {
  const [w, setW] = useState<{ t: number; wind: number } | null>(null)
  useEffect(() => {
    fetch('https://api.open-meteo.com/v1/forecast?latitude=-31.95&longitude=115.86&current=temperature_2m,wind_speed_10m&timezone=Australia%2FPerth')
      .then(r => r.json()).then(j => j?.current && setW({ t: Math.round(j.current.temperature_2m), wind: Math.round(j.current.wind_speed_10m) })).catch(() => setW(null))
  }, [])
  return w
}

function Atlas({ d }: { d: Today }) {
  const [area, setArea] = useState<keyof typeof AREAS>('all')
  const [zoom, setZoom] = useState(1)
  const w = usePerthWeather()
  const shown = d.sites.filter(s => area === 'all' || inBox(s, AREAS[area].box))
  const noPos = d.sites.filter(s => s.lat == null || s.lng == null)
  const b = AREAS[area].box
  const [x0, y0] = px(b[0], b[1]), [x1, y1] = px(b[2], b[3])
  const cw = (x1 - x0) / zoom, ch = (y1 - y0) / zoom, cx = (x0 + x1) / 2, cy = (y0 + y1) / 2
  const vb = `${cx - cw / 2} ${cy - ch / 2} ${cw} ${ch}`
  const unit = cw / 60 // pin size follows the zoom
  const needSites = d.sites.filter(s => s.needs.length).length
  const onRoad = d.loads.filter(l => l.dispatched_at && !l.delivered_at)
  const truckRows = [...d.loads].sort((a, b2) => (a.delivered_at ? 1 : 0) - (b2.delivered_at ? 1 : 0) || (a.deliver_time ?? '').localeCompare(b2.deliver_time ?? ''))
  const varTotal = d.pendingVars.reduce((n, q) => n + Number(q.total ?? 0), 0)
  const approvals = d.pendingVars.length + d.pendingReqs.length
  const date = d.now.toLocaleDateString('en-AU', { timeZone: TZ, weekday: 'short', day: 'numeric', month: 'short' })

  return (
    <div className="atlas">
      <section className="atlas-map card" aria-label="Map of live sites">
        <div className="atlas-top">
          <div className="chips" role="group" aria-label="Area">
            {(Object.keys(AREAS) as (keyof typeof AREAS)[]).map(k => <button key={k} className={`chip ${area === k ? 'on' : ''}`} aria-pressed={area === k} style={{ minHeight: 48 }} onClick={() => { setArea(k); setZoom(1) }}>{AREAS[k].label}</button>)}
          </div>
        </div>
        <div className="atlas-hero card">
          <h1 className="ov-title" style={{ margin: 0 }}>{d.loading ? 'Loading sites…' : <>{d.sites.length} site{d.sites.length === 1 ? '' : 's'} live.<br />{needSites ? `${needSites} need${needSites === 1 ? 's' : ''} you.` : 'None need you.'}</>}</h1>
          <p className="muted small" style={{ marginTop: 8 }}>{date} · {hhmm(d.now)} AWST{w ? ` · Perth ${w.t}° · wind ${w.wind} km/h` : ''}</p>
          {d.latest && <p className="small" style={{ marginTop: 4 }}><span className="dot" style={{ background: d.latest.tone === 'bad' ? 'var(--bad)' : d.latest.tone === 'warn' ? 'var(--warn)' : 'var(--ok)', boxShadow: 'none' }} aria-hidden="true" /> {hhmm(new Date(d.latest.at))} · {d.latest.title}</p>}
          {d.err && <p className="small t-bad" role="alert">✕ Could not load: {d.err}</p>}
        </div>
        <svg viewBox={vb} className="atlas-svg" role="img" aria-label={`${shown.length} sites shown in ${AREAS[area].label}`}>
          <path d={'M' + WA.map(([lo, la]) => px(lo, la).map(v => v.toFixed(1)).join(' ')).join('L') + 'Z'} fill="var(--card2)" stroke="var(--line)" strokeWidth={cw / 400} />
          {shown.map(s => {
            const [x, y] = px(s.lng!, s.lat!), t = s.status.tone
            return <a key={s.id} href={`#/project/${s.job}`} aria-label={`Job ${s.job} ${s.town}: ${s.status.word}`}>
              <circle cx={x} cy={y} r={unit * 2.2} fill={TONE[t]} opacity={0.14} />
              <circle cx={x} cy={y} r={unit * 1.1} fill="var(--bg)" stroke={TONE[t]} strokeWidth={unit * 0.35} />
              <text x={x} y={y + unit * 0.5} textAnchor="middle" fontSize={unit * 1.3} fill={TONE[t]} fontWeight={800}>{ICON[t]}</text>
              <text x={x + unit * 1.8} y={y + unit * 0.5} fontSize={unit * 1.3} fill="var(--text)" fontWeight={800}>{s.job}</text>
              <title>{`${s.job} ${s.town}: ${s.status.word}`}</title>
            </a>
          })}
        </svg>
        <div className="atlas-zoom">
          <button className="btn" aria-label="Zoom in" onClick={() => setZoom(z => Math.min(8, z * 1.6))}>+</button>
          <button className="btn" aria-label="Zoom out" onClick={() => setZoom(z => Math.max(1, z / 1.6))}>−</button>
          <button className="btn" aria-label="Reset map" onClick={() => { setZoom(1); setArea('all') }}>⌂</button>
        </div>
        <p className="muted small atlas-note">Approximate positions from each site's map point.{noPos.length ? ` No map point: ${noPos.map(s => s.job).join(', ')}.` : ''}</p>
      </section>

      <aside className="atlas-side">
        <div className="card">
          <div className="head"><p className="ov-label">Needs you now</p>{d.needs.length > 0 && <span className="t-bad small">✕ {d.needs.length}</span>}</div>
          {d.needs.length === 0 ? <p className="t-ok small">✓ Nothing needs you right now.</p> : d.needs.slice(0, 6).map((n, i) => <NeedRow key={i} n={n} />)}
          <div className="ov-needrow ov-need">
            <div><b>{approvals} approval{approvals === 1 ? '' : 's'}</b><div className="muted small">{[...d.pendingVars.map(q => q.quote_no), ...d.pendingReqs.map(r => r.ref)].slice(0, 4).join(', ') || 'Variations sent and material orders waiting'}</div></div>
            <b className="num">{money(varTotal) || '$0'}</b>
          </div>
          <div className="ov-needrow ov-need">
            <div><b>Money at risk</b><div className="muted small">Work done on live jobs and not yet priced</div></div>
            <b className="num">{money(d.unpriced) || '$0'}</b>
          </div>
        </div>
        <div className="card">
          <div className="head"><p className="ov-label">Trucks today</p><span className="muted small">{onRoad.length} of {d.loads.length} on the road</span></div>
          {truckRows.length === 0 ? <p className="muted small">No loads booked, dispatched or delivered today.</p> : truckRows.map(l => {
            const st = l.delivered_at ? { tone: 'ok' as Tone, w: 'Delivered', t: hhmm(new Date(l.delivered_at)) } : l.dispatched_at ? { tone: 'ok' as Tone, w: 'En route', t: hhmm(new Date(l.dispatched_at)) } : { tone: 'warn' as Tone, w: 'Booked', t: l.deliver_time?.slice(0, 5) ?? 'no time' }
            const site = d.sites.find(s => s.id === l.material_requests?.project_id)
            return <div key={l.id} className="ov-needrow ov-need">
              <div><b>{site ? `${site.job} ${site.town}` : 'Job not live'}</b><div className="muted small num">{l.material_requests?.ref} · load {l.load_no} · {TRUCKS[l.truck]?.label ?? l.truck} · {(Number(l.mass_kg) / 1000).toFixed(1)} t{l.driver_name ? ` · ${l.driver_name}` : ''}</div></div>
              <div style={{ textAlign: 'right' }}><b style={{ color: TONE[st.tone] }}>{ICON[st.tone]} {st.w}</b><div className="muted small num">{st.t}</div></div>
            </div>
          })}
        </div>
      </aside>

      <section className="atlas-stats card" aria-label="Today's numbers">
        {[
          ['Crew on site', <>{d.onTools}<small>/{d.plannedTotal}</small></>, d.plannedTotal - d.onTools > 0 ? `! ${d.plannedTotal - d.onTools} planned, not signed on` : '✓ all signed on', d.plannedTotal - d.onTools > 0 ? 'warn' : 'ok'],
          ['Pre-starts', <>{d.prestarts}<small>/{d.sitesWithCrew.length}</small></>, d.sitesWithCrew.length - d.prestarts > 0 ? `! ${d.sitesWithCrew.length - d.prestarts} not sent` : '✓ all sent', d.sitesWithCrew.length - d.prestarts > 0 ? 'warn' : 'ok'],
          ['Take 5', <>{d.take5ok}<small>/{d.take5.length}</small></>, d.stoppedCount ? `✕ ${d.stoppedCount} not safe to start` : '✓ none stopped', d.stoppedCount ? 'bad' : 'ok'],
          ['Open tags', <>{d.openTags}</>, d.holdCount ? `✕ ${d.holdCount} do not use` : '✓ none on hold', d.holdCount ? 'bad' : 'ok'],
          ['Dockets today', <>{d.docketsToday.length}</>, `${money(d.docketsToday.filter(x => !x.priced).reduce((n, x) => n + Number(x.value ?? 0), 0)) || '$0'} not priced`, 'muted'],
          ['Hours this week', <>{d.hoursWeek.toLocaleString('en-AU')}</>, 'on work records, from Monday', 'muted'],
        ].map(([l, v, sub, tone]) => <div key={l as string} className="ov-stat"><span className="ov-label">{l}</span><b className="num">{d.loading ? '…' : v}</b><span className={`small ${tone === 'muted' ? 'muted' : `t-${tone}`}`}>{sub}</span></div>)}
      </section>
    </div>
  )
}
