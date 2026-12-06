import { OneByOne, useIsPhone } from '../components/OneByOne'
import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'
import { go } from '../lib/route'
import { enqueueOp } from '../lib/outbox'
import { Choice, Field, FilePicker, Multi, PhotoPicker, Rows, Section, nowLocal, uploadHseFiles, uploadHsePhotos } from '../components/HseKit'
import { DraftBar, useDraft, type Draft } from '../components/Draft'
import { HazardControls, MIN_BY_HAND, byHand, type HazardRow } from '../components/HazardControls'

interface Me { id: string; name: string }
type Proj = { id: string; job_no: string; name: string; sites: { name: string; town: string; lat: number | null; lng: number | null } | null }
type Act = { action: string; owner: string; due: string }

function useProjects() {
  return useQuery<Proj[]>(() => supabase.from('projects').select('id,job_no,name,sites(name,town,lat,lng)').order('job_no'))
}
function ProjectPick({ value, onChange, projects }: { value: string; onChange: (v: string) => void; projects: Proj[] }) {
  return (
    <label className="small" style={{ display: 'block' }}>Project
      <select className="field" style={{ width: '100%' }} value={value} onChange={e => onChange(e.target.value)}>
        <option value="">Choose project</option>{projects.map(p => <option key={p.id} value={p.id}>{p.job_no} {p.name}</option>)}
      </select>
    </label>
  )
}

// A form started from a project's HSE section opens with that project chosen
function startProject() { const v = sessionStorage.getItem('eos-hse-project') ?? ''; sessionStorage.removeItem('eos-hse-project'); return v }

async function save(row: Record<string, unknown>, actions: Act[], event: { tone: string; title: string; detail: string }) {
  const r = await supabase.from('safety_items').insert(row).select('id,ref').single()
  if (r.error || !r.data) throw new Error(r.error?.message ?? 'Could not save')
  const acts = actions.filter(a => a.action.trim())
  if (acts.length) {
    const e = await supabase.from('corrective_actions').insert(acts.map(a => ({ safety_item_id: r.data.id, action: a.action.trim(), owner_name: a.owner.trim() || null, due_on: a.due || null, control_type: (a as Act & { control?: string }).control ?? null })))
    if (e.error) throw new Error(e.error.message)
  }
  await supabase.from('events').insert({ project_id: row.project_id ?? null, kind: 'safety', ...event })
  return r.data.ref as string
}

// Pre-starts and Take 5s (AV, 6 Dec 2026): with no signal the record waits on this phone and sends when signal
// returns, with the real time it was done. Photos need signal, so a form with photos still waits for it.
const netFail = (e: unknown) => !navigator.onLine || /fetch|network|load failed|reach/i.test(e instanceof Error ? e.message : String(e))
async function saveOrQueue(meId: string, kind: string, files: File[], row: Record<string, unknown> & { data: Record<string, unknown> }, event: { tone: string; title: string; detail: string }): Promise<string | null> {
  const queue = async () => {
    if (files.length) throw new Error('No signal. Photos need signal to send: submit again when you have signal, or take the photos off to send it later on its own.')
    await enqueueOp(meId, { label: String(row.title ?? kind), steps: [
      { table: 'safety_items', insert: { ...row, id: crypto.randomUUID(), data: { ...row.data, photos: [], queued_offline: true } } },
      { table: 'events', insert: { project_id: row.project_id ?? null, kind: 'safety', ...event } },
    ] })
    return null
  }
  if (!navigator.onLine) return queue()
  try {
    const photos = await uploadHsePhotos(kind, files)
    return await save({ ...row, data: { ...row.data, photos } }, [], event)
  } catch (e) { if (netFail(e)) return queue(); throw e }
}

function Shell({ title, sub, step, steps, children, footer, draft, onBack }: { title: string; sub: string; step?: number; steps?: string[]; children: React.ReactNode; footer: React.ReactNode; draft?: Draft; onBack?: () => void }) {
  const phone = useIsPhone()
  // Going back a form step on a phone lands on that step's last question
  const prev = useRef(step ?? 0); const back = (step ?? 0) < prev.current
  useEffect(() => { prev.current = step ?? 0 }, [step])
  return (
    <main style={{ maxWidth: 820, margin: '0 auto' }}>
      <a href="#/hse" className="muted small">← HSE</a>
      <div className="head" style={{ marginTop: 8, marginBottom: 8 }}><div><p className="muted small">{sub}</p><h1>{title}</h1></div></div>
      {steps && step != null && <>
        <div style={{ display: 'grid', gridTemplateColumns: `repeat(${steps.length},1fr)`, gap: 6 }} aria-hidden="true">
          {steps.map((_, i) => <i key={i} style={{ height: 4, borderRadius: 4, background: i <= step ? 'var(--acc)' : 'var(--line)' }} />)}
        </div>
        <p className="small muted" style={{ margin: '6px 0 0' }}>Step {step + 1} of {steps.length} · {steps[step]}</p>
      </>}
      {draft && <div style={{ marginTop: 10 }}><DraftBar d={draft} /></div>}
      {phone
        ? <OneByOne footer={footer} resetKey={step} startAtEnd={back} onBack={onBack ?? (() => go('hse'))} backLabel={onBack && step ? 'Back' : 'Cancel'} label={steps && step != null ? steps[step] : undefined}>{children}</OneByOne>
        : <>
          <div className="card" style={{ marginTop: 12 }}>{children}</div>
          <div style={{ position: 'sticky', bottom: 'var(--bottom-bar, 0px)', padding: '12px 0', background: 'var(--bg)', display: 'flex', gap: 8, justifyContent: 'flex-end', alignItems: 'center', flexWrap: 'wrap' }}>{footer}</div>
        </>}
    </main>
  )
}

function Missing({ list, err, queues }: { list: string[]; err: string | null; queues?: boolean }) {
  // Incidents, hazards and investigations are not queued: they carry notices that must go now. The draft stays on the phone.
  // Pre-starts and Take 5s queue (queues): they send when signal returns.
  const off = !navigator.onLine
  if (queues && off) return <>
    <span className="small t-warn" role="status">⚠ No signal. Submit now and it waits on this phone, then sends by itself when signal returns. Photos need signal.</span>
    {err && <span className="small t-bad" role="alert">✕ {err}</span>}
  </>
  return <>
    {off && <span className="small t-warn" role="status">⚠ No signal. Your answers are saved on this phone; press submit once signal returns.</span>}
    {err && <span className="small t-bad" role="alert">✕ {off ? 'Not sent: no signal. Nothing is lost, it is saved on this phone.' : err}</span>}
    {!err && list.length > 0 && <span className="small muted">Still needed: {list.join(', ')}.</span>}
  </>
}

/* =============== Hazard observation (copied from the 5-step form) =============== */
const HZ_TYPES = [['Unsafe condition', 'Something on site that could hurt someone'], ['Unsafe act', 'Someone working in a way that could hurt them or others'], ['Positive observation', 'Good practice worth calling out']] as const
const CRITICAL = ['Working at height', 'Dropped objects', 'Scaffold structure', 'Mobile plant & LVs', 'Lifting & cranes', 'Isolation & energy', 'Confined space', 'Electrical', 'Hazardous substances & dust', 'Heat & fatigue', 'Manual handling', 'Slips, trips & housekeeping', 'Environment']
const CONSEQ = ['Insignificant', 'Minor', 'Moderate', 'Major', 'Catastrophic']
const LIKELY = [['A', 'Almost certain', 5], ['B', 'Likely', 4], ['C', 'Possible', 3], ['D', 'Unlikely', 2], ['E', 'Rare', 1]] as const
export const riskBand = (s: number) => (s >= 20 ? 'Extreme' : s >= 10 ? 'High' : s >= 5 ? 'Medium' : 'Low')
const BAND_TONE: Record<string, string> = { Low: 't-ok', Medium: 't-warn', High: 't-bad', Extreme: 't-bad' }
const DONE_NOW = ['Stopped the job', 'Barricaded', 'Tagged out', 'Isolated', 'Fixed it', 'Told the crew', 'Nothing yet']
const HIERARCHY = [['Eliminate', 'Remove the hazard'], ['Substitute', 'Swap for something safer'], ['Isolate', 'Separate people from it'], ['Engineering', 'Guard, redesign or add a part'], ['Administrative', 'Procedure, permit, toolbox talk'], ['PPE', 'Last line of defence']] as const

export function HazardForm({ me }: { me: Me }) {
  const projects = useProjects()
  const [step, setStep] = useState(0)
  const [f, setF] = useState({ name: me.name, project_id: startProject(), site: '', loc: '', shift: 'Day', types: [] as string[], risks: [] as string[], describe: '', stopped: null as string | null, done: [] as string[], doneDetail: '', fix: null as string | null, fixDetail: '', follow: null as string | null, told: false })
  const [eire, setEire] = useState<{ name: string; role: string }[]>([])
  const [other, setOther] = useState<{ name: string; company: string }[]>([])
  const [cell, setCell] = useState<[number, number] | null>(null)
  const [files, setFiles] = useState<File[]>([])
  const [act, setAct] = useState<Act>({ action: '', owner: '', due: '' })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const set = (p: Partial<typeof f>) => setF(x => ({ ...x, ...p }))
  const draft = useDraft('hse:hazard', me.id, { step, f, eire, other, cell, files, act }, d => { setStep(d.step); setF(d.f); setEire(d.eire); setOther(d.other); setCell(d.cell); setFiles(d.files ?? []); setAct(d.act) })
  const at = useState(() => new Date())[0]
  const score = cell ? (5 - cell[0]) * (cell[1] + 1) : 0
  const band = cell ? riskBand(score) : null
  const proj = (projects.data ?? []).find(p => p.id === f.project_id)

  const need: string[][] = [
    [!f.name.trim() && 'your name', !f.project_id && 'project', !f.site.trim() && 'site', !f.loc.trim() && 'exact location'].filter(Boolean) as string[],
    [!f.types.length && 'what you saw', !f.describe.trim() && 'a description'].filter(Boolean) as string[],
    [!cell && 'a risk rating', !f.stopped && 'did you stop the job'].filter(Boolean) as string[],
    [!f.done.length && 'what you have done now', !f.follow && 'follow-up', f.follow === 'yes' && !act.action.trim() && 'the action to raise'].filter(Boolean) as string[],
    [!f.told && 'tick that you told your supervisor'].filter(Boolean) as string[],
  ]
  const steps = ['Where', 'What', 'Risk', 'Controls', 'Review']

  const submit = async () => {
    setBusy(true); setErr(null)
    try {
      const photos = await uploadHsePhotos('hazard', files)
      const ref = await save({
        kind: 'hazard', project_id: f.project_id, title: `${f.types.join(', ')}: ${f.loc.trim()}`, detail: f.describe.trim(),
        risk: band, category: f.risks.join(', ') || null, site: f.site.trim(), occurred_at: at.toISOString(), raised_by_name: f.name.trim(),
        status: f.follow === 'yes' ? 'action' : 'new',
        data: { shift: f.shift, location: f.loc.trim(), types: f.types, critical_risks: f.risks, people_eire: eire, people_other: other, photos,
          risk: cell ? { consequence: CONSEQ[cell[1]], likelihood: LIKELY[cell[0]][1], score, band } : null, job_stopped: f.stopped,
          done_now: f.done, done_detail: f.doneDetail.trim(), best_fix: f.fix, fix_detail: f.fixDetail.trim(), follow_up: f.follow === 'yes', told_supervisor: f.told },
      }, f.follow === 'yes' ? [{ ...act, control: f.fix } as Act] : [], { tone: band === 'Low' ? 'info' : 'warn', title: 'Hazard raised', detail: `${f.loc.trim()}, ${band} risk` })
      await draft.clear()
      go(`hse/item/${ref}`)
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setBusy(false) }
  }

  return (
    <Shell draft={draft} title="Hazard observation" sub="Safety · site" step={step} steps={steps} onBack={() => (step ? setStep(step - 1) : go('hse'))} footer={<>
      <Missing list={need[step]} err={err} />
      <button className="btn" onClick={() => (step ? setStep(step - 1) : go('hse'))}>Back</button>
      {step < 4 ? <button className="btn primary" disabled={need[step].length > 0} onClick={() => setStep(step + 1)}>Next</button>
        : <button className="btn primary" disabled={busy || need[4].length > 0} onClick={submit}>{busy ? 'Submitting…' : 'Submit observation'}</button>}
    </>}>
      {step === 0 && <>
        <div className="card" style={{ borderColor: 'var(--bad)', marginBottom: 12 }}>
          <b className="t-bad">Someone in danger right now?</b>
          <p className="small">Stop the job and make the area safe first. Call site emergency on the radio, then your supervisor. Fill this in after.</p>
        </div>
        <div style={{ display: 'grid', gap: 12 }}>
          <Field label="Your name" value={f.name} onChange={v => set({ name: v })} placeholder="First and last name" />
          <ProjectPick value={f.project_id} projects={projects.data ?? []} onChange={v => { const p = (projects.data ?? []).find(x => x.id === v); set({ project_id: v, site: f.site || (p?.sites ? `${p.sites.name}, ${p.sites.town}` : '') }) }} />
          <Field label="Mine or client site" value={f.site} onChange={v => set({ site: v })} placeholder="e.g. Nelson Point, Port Hedland" />
          <Field label="Exact location on site" value={f.loc} onChange={v => set({ loc: v })} placeholder="Area, plant number, bay or level" />
          <div className="small">Shift<div style={{ marginTop: 4 }}><Choice label="Shift" options={['Day', 'Night'] as const} value={f.shift as 'Day' | 'Night'} onChange={v => set({ shift: v })} /></div></div>
          <p className="small muted">Date and time: <b>{at.toLocaleString('en-AU', { weekday: 'short', day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</b></p>
        </div>
      </>}

      {step === 1 && <>
        <Section title="What did you see? Pick all that apply">
          <div style={{ display: 'grid', gap: 8 }}>
            {HZ_TYPES.map(([t, d]) => {
              const on = f.types.includes(t)
              return <button key={t} type="button" className="card click" aria-pressed={on} style={{ textAlign: 'left', padding: 12, borderColor: on ? 'var(--acc)' : undefined }}
                onClick={() => set({ types: on ? f.types.filter(x => x !== t) : [...f.types, t] })}><b>{on ? '✓ ' : ''}{t}</b><p className="muted small">{d}</p></button>
            })}
          </div>
        </Section>
        <Section title="Reasons for raising · critical risks, pick all that apply"><Multi label="Critical risks" options={CRITICAL} value={f.risks} onChange={v => set({ risks: v })} /></Section>
        <Section title="Describe it"><Field label="" area value={f.describe} onChange={v => set({ describe: v })} placeholder="What you saw and why it could hurt someone. Describe the situation, not the person." /></Section>
        <Section title="People involved" hint="Anyone involved or who saw it. Leave blank if nobody.">
          <p className="small" style={{ fontWeight: 700 }}>Éire</p>
          <Rows cols={[['name', 'Name'], ['role', 'Role']]} rows={eire} setRows={setEire} addLabel="Add an Éire person" />
          <p className="small" style={{ fontWeight: 700, marginTop: 12 }}>Other (client, contractor, visitor)</p>
          <Rows cols={[['name', 'Name'], ['company', 'Company']]} rows={other} setRows={setOther} addLabel="Add another person" />
        </Section>
        <Section title="Photos" hint="Check the site permits photos before you take one."><PhotoPicker files={files} setFiles={setFiles} /></Section>
      </>}

      {step === 2 && <>
        <p className="small">Rate it as it is now, before any fix. Tap the box where the worst likely outcome meets how likely it is.</p>
        <div style={{ overflowX: 'auto', marginTop: 10 }}>
          <table style={{ minWidth: 520 }}>
            <thead><tr><th />{CONSEQ.map(c => <th key={c} className="small" style={{ textAlign: 'center' }}>{c}</th>)}</tr></thead>
            <tbody>{LIKELY.map(([k, l, n], r) => (
              <tr key={k}><td className="small"><b>{k}</b> {l}</td>
                {CONSEQ.map((_, c) => {
                  const s = n * (c + 1); const b = riskBand(s); const on = cell?.[0] === r && cell?.[1] === c
                  return <td key={c} style={{ padding: 3 }}><button type="button" aria-label={`${CONSEQ[c]} × ${l} = ${s}, ${b}`} aria-pressed={on} onClick={() => setCell([r, c])}
                    className={`btn ${BAND_TONE[b]}`} style={{ width: '100%', minHeight: 48, fontWeight: 700, borderColor: on ? 'currentColor' : undefined, borderWidth: on ? 3 : 1 }}>{s}</button></td>
                })}</tr>))}</tbody>
          </table>
        </div>
        <Section title="Risk rating">
          {cell ? <p><span className={`status ${BAND_TONE[band!]}`}><span aria-hidden="true">{band === 'Low' ? '✓' : '!'}</span>{band}</span> <span className="small muted">{CONSEQ[cell[1]]} × {LIKELY[cell[0]][1]} = {score}</span></p>
            : <p className="muted small">Tap a box above · Not rated</p>}
        </Section>
        <Section title="Did you stop the job?"><Choice label="Stopped the job" options={['Yes', 'No', 'Not needed'] as const} value={f.stopped as 'Yes'} onChange={v => set({ stopped: v })} /></Section>
      </>}

      {step === 3 && <>
        <Section title="What have you done now?"><Multi label="Done now" options={DONE_NOW} value={f.done} onChange={v => set({ done: v })} /></Section>
        <Section title="Details"><Field label="" area value={f.doneDetail} onChange={v => set({ doneDetail: v })} /></Section>
        <Section title="Best fix, highest first">
          <div style={{ display: 'grid', gap: 6 }}>
            {HIERARCHY.map(([h, d], i) => (
              <button key={h} type="button" className="card click" aria-pressed={f.fix === h} onClick={() => set({ fix: h })} style={{ textAlign: 'left', padding: 10, display: 'flex', gap: 12, alignItems: 'center', borderColor: f.fix === h ? 'var(--acc)' : undefined }}>
                <b className="num" style={{ width: 20 }}>{i + 1}</b><span><b>{h}</b><span className="muted small"> · {d}</span></span>
              </button>))}
          </div>
        </Section>
        <Section title="Describe the best fix"><Field label="" area value={f.fixDetail} onChange={v => set({ fixDetail: v })} /></Section>
        <Section title="Still needs follow-up?">
          <Choice label="Follow-up" options={[['yes', 'Yes, raise an action'], ['no', 'No, fixed']] as const} value={f.follow as 'yes'} onChange={v => set({ follow: v })} />
          {f.follow === 'yes' && <div style={{ display: 'grid', gap: 8, marginTop: 10, gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))' }}>
            <Field label="Action" value={act.action} onChange={v => setAct({ ...act, action: v })} placeholder="What needs doing" />
            <Field label="Who" value={act.owner} onChange={v => setAct({ ...act, owner: v })} />
            <Field label="By when" type="date" value={act.due} onChange={v => setAct({ ...act, due: v })} />
          </div>}
        </Section>
      </>}

      {step === 4 && <>
        <div className="list small">
          {([
            ['Raised by', f.name], ['Where', `${f.loc}, ${f.site}`], ['Project', proj ? `${proj.job_no} ${proj.name}` : ''], ['Shift', f.shift],
            ['Type', f.types.join(', ')], ['Reasons for raising', f.risks.join(', ') || 'None'], ['Description', f.describe],
            ['People, Éire', eire.map(p => `${p.name} (${p.role})`).join(', ') || 'None'], ['People, other', other.map(p => `${p.name} (${p.company})`).join(', ') || 'None'],
            ['Photos', files.length ? `${files.length}` : 'None'], ['Risk', cell ? `${band} (${score})` : ''], ['Job stopped', f.stopped ?? ''],
            ['Done now', f.done.join(', ')], ['Details', f.doneDetail || '-'], ['Best fix', f.fix ?? '-'], ['Fix details', f.fixDetail || '-'],
            ['Follow-up', f.follow === 'yes' ? `Yes: ${act.action}${act.owner ? `, ${act.owner}` : ''}` : 'No, fixed'],
          ] as [string, string][]).map(([k, v]) => <div key={k}><span className="muted" style={{ minWidth: 150 }}>{k}</span><span>{v}</span></div>)}
        </div>
        <Section title="Who gets told"><p className="small">Your supervisor and the HSE advisor see it on the HSE board as soon as you submit.</p>
          <label className="small" style={{ display: 'flex', gap: 10, alignItems: 'center', minHeight: 48, marginTop: 8 }}>
            <input type="checkbox" checked={f.told} onChange={e => set({ told: e.target.checked })} style={{ width: 22, height: 22 }} />
            I have told my supervisor about this in person or on the radio</label>
        </Section>
      </>}
    </Shell>
  )
}

/* =============== Weather forecast (AV, 6 Dec 2026: prefill weather) =============== */
const WMO: Record<number, string> = { 0: 'Clear', 1: 'Mostly clear', 2: 'Partly cloudy', 3: 'Overcast', 45: 'Fog', 48: 'Fog', 51: 'Light drizzle', 53: 'Drizzle', 55: 'Heavy drizzle', 61: 'Light rain', 63: 'Rain', 65: 'Heavy rain', 80: 'Showers', 81: 'Showers', 82: 'Heavy showers', 95: 'Thunderstorms', 96: 'Thunderstorms with hail', 99: 'Thunderstorms with hail' }
type Wx = { maxT: string; gusts: string; note: string; place: string }
function useForecast(site: Proj['sites'], date: string) {
  const [st, setSt] = useState<{ data: Wx | null; loading: boolean; err: string | null }>({ data: null, loading: false, err: null })
  const lat = site?.lat, lng = site?.lng, place = site ? `${site.name}, ${site.town}` : ''
  useEffect(() => {
    if (lat == null || lng == null || !date) return
    let live = true
    const run = async () => {
      setSt({ data: null, loading: true, err: null })
      try {
        if (!navigator.onLine) throw new Error('offline')
        const q = `latitude=${lat}&longitude=${lng}&daily=weather_code,temperature_2m_max,wind_speed_10m_max,wind_gusts_10m_max,precipitation_probability_max,uv_index_max&timezone=Australia%2FPerth&start_date=${date}&end_date=${date}`
        const r = await fetch(`https://api.open-meteo.com/v1/forecast?${q}`)
        if (!r.ok) throw new Error(`HTTP ${r.status}`)
        const d = (await r.json()).daily
        const v = (k: string) => (d?.[k]?.[0] ?? null) as number | null
        if (v('temperature_2m_max') == null) throw new Error('no forecast for that date')
        const parts = [WMO[v('weather_code') ?? -1] ?? null, v('wind_speed_10m_max') != null ? `wind up to ${Math.round(v('wind_speed_10m_max')!)} km/h` : null,
          v('precipitation_probability_max') != null ? `rain chance ${v('precipitation_probability_max')}%` : null, v('uv_index_max') != null ? `UV ${Math.round(v('uv_index_max')!)}` : null].filter(Boolean)
        if (live) setSt({ loading: false, err: null, data: { maxT: String(Math.round(v('temperature_2m_max')!)), gusts: v('wind_gusts_10m_max') != null ? String(Math.round(v('wind_gusts_10m_max')!)) : '', note: `${parts.join(', ')} (forecast)`, place } })
      } catch (e) { if (live) setSt({ data: null, loading: false, err: e instanceof Error ? e.message : String(e) }) }
    }
    run()
    return () => { live = false }
  }, [lat, lng, date, place])
  return st
}

/* =============== Daily pre-start =============== */
const HIGH_RISK = ['Work at height above 2m', 'Live plant / energised', 'Confined space', 'Hot works', 'Crane or EWP lift', 'Penetration / core drilling', 'Working over water', 'Public interface', 'Night shift', 'Asbestos-known area']

export function PrestartForm({ me }: { me: Me }) {
  const projects = useProjects()
  const [f, setF] = useState({ project_id: startProject(), site: '', date: new Date().toLocaleDateString('en-CA'), start: '06:30', by: me.name, maxT: '', gusts: '', weatherNote: '', toolbox: '', muster: '', firstAid: '', hospital: '', other: '' })
  const [tasks, setTasks] = useState<{ task: string; owner: string; ref: string }[]>([{ task: '', owner: '', ref: '' }])
  const [hazards, setHazards] = useState<HazardRow[]>([{ hazard: '', control: '' }, { hazard: '', control: '' }])
  const [hrw, setHrw] = useState<string[]>([])
  const [people, setPeople] = useState<{ name: string; role: string; signed_at?: string }[]>([{ name: me.name, role: 'Supervisor' }])
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const set = (p: Partial<typeof f>) => setF(x => ({ ...x, ...p }))
  const draft = useDraft('hse:prestart', me.id, { f, tasks, hazards, hrw, people, files }, d => { setF(d.f); setTasks(d.tasks); setHazards(d.hazards); setHrw(d.hrw); setPeople(d.people); setFiles(d.files ?? []) })
  const signed = people.filter(p => p.signed_at).length
  const wx = useForecast((projects.data ?? []).find(p => p.id === f.project_id)?.sites ?? null, f.date)
  useEffect(() => { if (wx.data) setF(x => ({ ...x, maxT: wx.data!.maxT, gusts: wx.data!.gusts, weatherNote: wx.data!.note })) }, [wx.data])
  const need = [!f.project_id && 'project', !tasks.some(t => t.task.trim()) && 'a task', hazards.some(h => h.hazard.trim() && !h.control.trim()) && 'a control for every hazard', byHand(hazards) < MIN_BY_HAND && `${MIN_BY_HAND} hazards and controls typed by hand`,
    !people.some(p => p.name.trim()) && 'people on site', people.some(p => p.name.trim() && !p.signed_at) && 'everyone to sign'].filter(Boolean) as string[]

  const submit = async () => {
    setBusy(true); setErr(null)
    try {
      const proj = (projects.data ?? []).find(p => p.id === f.project_id)
      const ref = await saveOrQueue(me.id, 'prestart', files, {
        kind: 'prestart', project_id: f.project_id, title: `Pre-start, ${proj?.name ?? ''}`, detail: `${tasks.filter(t => t.task.trim()).length} tasks, ${hazards.filter(h => h.hazard.trim()).length} hazards, ${signed} signed`,
        risk: 'Low', site: f.site.trim() || null, occurred_at: new Date(`${f.date}T${f.start}`).toISOString(), raised_by_name: f.by.trim(), status: 'closed',
        data: { ...f, tasks: tasks.filter(t => t.task.trim()), hazards: hazards.filter(h => h.hazard.trim()), high_risk_work: hrw, people: people.filter(p => p.name.trim()) },
      }, { tone: 'ok', title: 'Pre-start signed', detail: `${proj?.name ?? ''}, ${signed} signed` })
      await draft.clear()
      go(ref ? `hse/item/${ref}` : 'hse')
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setBusy(false) }
  }

  return (
    <Shell draft={draft} title="Daily pre-start" sub="Before work starts" footer={<>
      <Missing list={need} err={err} queues />
      <button className="btn" onClick={() => go('hse')}>Cancel</button>
      <button className="btn primary" disabled={busy || need.length > 0} onClick={submit}>{busy ? 'Submitting…' : 'Submit pre-start'}</button>
    </>}>
      <Section title="The job">
        <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))' }}>
          <ProjectPick value={f.project_id} projects={projects.data ?? []} onChange={v => { const p = (projects.data ?? []).find(x => x.id === v); set({ project_id: v, site: p?.sites ? `${p.sites.name}, ${p.sites.town}` : f.site }) }} />
          <Field label="Site" value={f.site} onChange={v => set({ site: v })} />
          <Field label="Date" type="date" value={f.date} onChange={v => set({ date: v })} />
          <Field label="Start time" type="time" value={f.start} onChange={v => set({ start: v })} />
          <Field label="Pre-start taken by" value={f.by} onChange={v => set({ by: v })} />
        </div>
      </Section>
      <Section title="Weather" hint="Prefilled from the forecast for the site. Check it against the sky and fix it if it's wrong. If it crosses your wind or heat limits, add it as a hazard below.">
        <p className="small muted" role="status" style={{ marginBottom: 8 }}>{wx.loading ? 'Getting the forecast…' : wx.err ? `✕ Forecast not available (${wx.err}). Enter it by hand.` : wx.data ? `✓ Forecast for ${wx.data.place}, ${f.date}. Source: Open-Meteo.` : 'Pick a project with a site to prefill the forecast.'}</p>
        <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))' }}>
          <Field label="Max °C" type="number" value={f.maxT} onChange={v => set({ maxT: v })} />
          <Field label="Gusts km/h" type="number" value={f.gusts} onChange={v => set({ gusts: v })} />
          <Field label="Notes" value={f.weatherNote} onChange={v => set({ weatherNote: v })} />
        </div>
      </Section>
      <Section title="Tasks for today" hint="What is being done, who owns it, and the quote or item number it is against.">
        <Rows cols={[['task', 'Task'], ['owner', 'Who'], ['ref', 'Quote / item']]} rows={tasks} setRows={setTasks} addLabel="Add task" />
      </Section>
      <Section title="Hazards and controls" hint="A hazard with no control is just a list.">
        <HazardControls rows={hazards} setRows={setHazards} />
      </Section>
      <Section title="High-risk work today" hint="Anything ticked here needs its permit or paperwork sighted before the crew starts.">
        <Multi label="High-risk work" options={HIGH_RISK} value={hrw} onChange={setHrw} />
      </Section>
      <Section title="Toolbox talk and emergency">
        <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))' }}>
          <Field label="Toolbox topic discussed" value={f.toolbox} onChange={v => set({ toolbox: v })} />
          <Field label="Muster point" value={f.muster} onChange={v => set({ muster: v })} />
          <Field label="First aider on site" value={f.firstAid} onChange={v => set({ firstAid: v })} />
          <Field label="Nearest hospital / medical" value={f.hospital} onChange={v => set({ hospital: v })} />
        </div>
        <div style={{ marginTop: 10 }}><Field label="Anything else" area value={f.other} onChange={v => set({ other: v })} /></div>
      </Section>
      <Section title="Photos (optional)"><PhotoPicker files={files} setFiles={setFiles} /></Section>
      <Section title={`Everyone on site · ${signed} of ${people.filter(p => p.name.trim()).length} signed`} hint="Each person signs their own line on this phone. The pre-start cannot be submitted until they all have.">
        <div style={{ display: 'grid', gap: 8 }}>
          {people.map((p, i) => (
            <div key={i} style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr)) 140px 48px', alignItems: 'end' }}>
              <Field label="Name" value={p.name} onChange={v => setPeople(people.map((x, j) => (j === i ? { ...x, name: v, signed_at: undefined } : x)))} />
              <Field label="Role" value={p.role} onChange={v => setPeople(people.map((x, j) => (j === i ? { ...x, role: v } : x)))} />
              {p.signed_at ? <span className="status t-ok" style={{ minHeight: 48, justifyContent: 'center' }}><span aria-hidden="true">✓</span>In {new Date(p.signed_at).toLocaleTimeString('en-AU', { hour: '2-digit', minute: '2-digit' })}</span>
                : <button type="button" className="btn primary" disabled={!p.name.trim()} onClick={() => setPeople(people.map((x, j) => (j === i ? { ...x, signed_at: new Date().toISOString() } : x)))}>{p.name.trim() ? `${p.name.split(' ')[0]} signs` : 'Sign'}</button>}
              <button type="button" className="btn" aria-label={`Remove ${p.name || 'person'}`} onClick={() => setPeople(people.filter((_, j) => j !== i))}>✕</button>
            </div>
          ))}
          <div><button type="button" className="btn" onClick={() => setPeople([...people, { name: '', role: '' }])}>＋ Add person</button></div>
        </div>
      </Section>
    </Shell>
  )
}

/* =============== Take 5 =============== */
export function Take5Form({ me }: { me: Me }) {
  const projects = useProjects()
  const [f, setF] = useState({ project_id: startProject(), loc: '', task: '', stop: null as string | null, ppe: null as string | null, permits: null as string | null, safe: null as string | null, note: '', sign: false })
  const [hazards, setHazards] = useState<HazardRow[]>([{ hazard: '', control: '' }, { hazard: '', control: '' }])
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const set = (p: Partial<typeof f>) => setF(x => ({ ...x, ...p }))
  const draft = useDraft('hse:take5', me.id, { f, hazards, files }, d => { setF(d.f); setHazards(d.hazards); setFiles(d.files ?? []) })
  const need = [!f.project_id && 'project', !f.task.trim() && 'the task', hazards.some(h => h.hazard.trim() && !h.control.trim()) && 'a control for every hazard', byHand(hazards) < MIN_BY_HAND && `${MIN_BY_HAND} hazards and controls typed by hand`,
    !f.stop && 'question 1', !f.ppe && 'question 2', !f.permits && 'question 3', !f.safe && 'question 4', f.safe === 'No' && !f.note.trim() && 'what you are doing about it', !f.sign && 'your sign-off'].filter(Boolean) as string[]
  const submit = async () => {
    setBusy(true); setErr(null)
    try {
      const ok = f.safe === 'Yes'
      const ref = await saveOrQueue(me.id, 'take5', files, {
        kind: 'take5', project_id: f.project_id, title: `Take 5, ${f.task.trim()}`, detail: ok ? 'Safe to proceed' : `Not safe to start: ${f.note.trim()}`, risk: ok ? 'Low' : 'Medium',
        site: f.loc.trim() || null, occurred_at: new Date().toISOString(), raised_by_name: me.name, status: ok ? 'closed' : 'new',
        data: { location: f.loc.trim(), task: f.task.trim(), hazards: hazards.filter(h => h.hazard.trim()), stopped_and_looked: f.stop, ppe_right: f.ppe, permits_in_place: f.permits, safe_to_start: f.safe, note: f.note.trim() },
      }, { tone: ok ? 'ok' : 'warn', title: ok ? 'Take 5 submitted' : 'Take 5: not safe to start', detail: `${me.name}, ${f.task.trim()}` })
      await draft.clear()
      go(ref ? `hse/item/${ref}` : 'hse')
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setBusy(false) }
  }
  const YN = ['Yes', 'No'] as const
  return (
    <Shell draft={draft} title="Take 5" sub="Before each task · fields to confirm against your current Take 5" footer={<>
      <Missing list={need} err={err} queues />
      <button className="btn" onClick={() => go('hse')}>Cancel</button>
      <button className="btn primary" disabled={busy || need.length > 0} onClick={submit}>{busy ? 'Submitting…' : 'Submit Take 5'}</button>
    </>}>
      <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))' }}>
        <ProjectPick value={f.project_id} projects={projects.data ?? []} onChange={v => set({ project_id: v })} />
        <Field label="Where" value={f.loc} onChange={v => set({ loc: v })} placeholder="Area, bay or level" />
      </div>
      <div style={{ marginTop: 10 }}><Field label="What's the task?" value={f.task} onChange={v => set({ task: v })} /></div>
      <Section title="What could hurt you or others, and how will you control it?"><HazardControls rows={hazards} setRows={setHazards} /></Section>
      <Section title="1. Have you stopped and looked at the whole work area?"><Choice label="Stopped and looked" options={YN} value={f.stop as 'Yes'} onChange={v => set({ stop: v })} /></Section>
      <Section title="2. Have you got the right PPE and tools for this task?"><Choice label="PPE and tools" options={YN} value={f.ppe as 'Yes'} onChange={v => set({ ppe: v })} /></Section>
      <Section title="3. Are the permits and paperwork for this task in place?"><Choice label="Permits" options={[...YN, 'Not needed'] as const} value={f.permits as 'Yes'} onChange={v => set({ permits: v })} /></Section>
      <Section title="4. Is it safe to start?">
        <Choice label="Safe to start" options={YN} value={f.safe as 'Yes'} onChange={v => set({ safe: v })} />
        {f.safe === 'No' && <div style={{ marginTop: 8 }}><p className="small t-bad">✕ Don't start. Tell your supervisor.</p><Field label="What are you doing about it?" area value={f.note} onChange={v => set({ note: v })} /></div>}
      </Section>
      <Section title="Photos (optional)"><PhotoPicker files={files} setFiles={setFiles} /></Section>
      <label className="small" style={{ display: 'flex', gap: 10, alignItems: 'center', minHeight: 48 }}>
        <input type="checkbox" checked={f.sign} onChange={e => set({ sign: e.target.checked })} style={{ width: 22, height: 22 }} /> I, <b>{me.name}</b>, did this Take 5 myself.</label>
    </Shell>
  )
}

/* =============== Incident report =============== */
const INC_TYPES = ['Injury', 'Near miss', 'Property or plant damage', 'Environmental', 'Dangerous occurrence']
const TREATMENT = ['None', 'First aid', 'Medical treatment', 'Lost time', 'Hospital']
const OUTCOME = ['No injury', 'Minor injury', 'Moderate injury', 'Severe injury'] as const

export function IncidentForm({ me }: { me: Me }) {
  const projects = useProjects()
  const [f, setF] = useState({ project_id: startProject(), site: '', loc: '', when: nowLocal(), types: [] as string[], what: '', injury: '', treatment: null as string | null, immediate: '', outcome: null as string | null, notifiable: null as string | null, sup: null as string | null, supWho: '', client: null as string | null, clientWho: '', sign: false })
  const [people, setPeople] = useState<{ name: string; role: string }[]>([])
  const [witnesses, setWitnesses] = useState<{ name: string; phone: string }[]>([])
  const [files, setFiles] = useState<File[]>([])
  const [statements, setStatements] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const set = (p: Partial<typeof f>) => setF(x => ({ ...x, ...p }))
  const draft = useDraft('hse:incident', me.id, { f, people, witnesses, files, statements }, d => { setF(d.f); setPeople(d.people); setWitnesses(d.witnesses); setFiles(d.files ?? []); setStatements(d.statements ?? []) })
  const injury = f.types.includes('Injury')
  const need = [!f.project_id && 'project', !f.loc.trim() && 'location', !f.types.length && 'type', !f.what.trim() && 'what happened', !f.outcome && 'actual outcome', injury && !f.treatment && 'treatment',
    !f.immediate.trim() && 'what was done straight away', !f.notifiable && 'WorkSafe question', !f.sup && 'supervisor told?', f.sup === 'Yes' && !f.supWho.trim() && 'which supervisor',
    !f.client && 'client told?', f.client === 'Yes' && !f.clientWho.trim() && 'who at the client', !f.sign && 'your sign-off'].filter(Boolean) as string[]
  const submit = async () => {
    setBusy(true); setErr(null)
    try {
      const photos = await uploadHsePhotos('incident', files)
      const witness_statements = await uploadHseFiles('incident/statements', statements)
      const serious = f.notifiable !== 'No' || f.outcome === 'Severe injury' || ['Medical treatment', 'Lost time', 'Hospital'].includes(f.treatment ?? '')
      const ref = await save({
        kind: 'incident', project_id: f.project_id, title: `${f.types.join(', ')}: ${f.loc.trim()}`, detail: f.what.trim(), risk: serious ? 'High' : 'Medium',
        category: f.types.join(', '), severity: f.treatment, site: f.site.trim() || null, occurred_at: new Date(f.when).toISOString(), raised_by_name: me.name, status: 'new',
        data: { location: f.loc.trim(), types: f.types, what_happened: f.what.trim(), actual_outcome: f.outcome, injury: f.injury.trim(), treatment: f.treatment, immediate_actions: f.immediate.trim(), worksafe_notifiable: f.notifiable,
          supervisor_told: f.sup, supervisor_who: f.supWho.trim(), client_told: f.client, client_who: f.clientWho.trim(), people, witnesses, witness_statements, photos },
      }, [], { tone: 'bad', title: 'Incident reported', detail: `${f.types.join(', ')}, ${f.loc.trim()}` })
      await draft.clear()
      go(ref ? `hse/item/${ref}` : 'hse')
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setBusy(false) }
  }
  const YN = ['Yes', 'No'] as const
  return (
    <Shell draft={draft} title="Incident report" sub="Incident, near miss or injury" footer={<>
      <Missing list={need} err={err} />
      <button className="btn" onClick={() => go('hse')}>Cancel</button>
      <button className="btn primary" disabled={busy || need.length > 0} onClick={submit}>{busy ? 'Submitting…' : 'Submit report'}</button>
    </>}>
      <div className="card" style={{ borderColor: 'var(--bad)', marginBottom: 12 }}><b className="t-bad">Make the area safe and get help first.</b><p className="small">First aid, site emergency, then your supervisor. Report it once everyone is safe.</p></div>
      <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))' }}>
        <ProjectPick value={f.project_id} projects={projects.data ?? []} onChange={v => { const p = (projects.data ?? []).find(x => x.id === v); set({ project_id: v, site: p?.sites ? `${p.sites.name}, ${p.sites.town}` : f.site }) }} />
        <Field label="Site" value={f.site} onChange={v => set({ site: v })} />
        <Field label="Exact location" value={f.loc} onChange={v => set({ loc: v })} />
        <Field label="When it happened" type="datetime-local" value={f.when} onChange={v => set({ when: v })} />
      </div>
      <Section title="What type?"><Multi label="Incident type" options={INC_TYPES} value={f.types} onChange={v => set({ types: v })} /></Section>
      <Section title="What happened?"><Field label="" area value={f.what} onChange={v => set({ what: v })} placeholder="In order: what was being done, what went wrong, what happened next." /></Section>
      <Section title="Actual outcome"><Choice label="Actual outcome" options={OUTCOME} value={f.outcome as typeof OUTCOME[number]} onChange={v => set({ outcome: v })} /></Section>
      {injury && <Section title="Injury">
        <Field label="Injury and body part" value={f.injury} onChange={v => set({ injury: v })} />
        <div style={{ marginTop: 8 }}><Choice label="Treatment" options={TREATMENT} value={f.treatment} onChange={v => set({ treatment: v })} /></div>
      </Section>}
      <Section title="People involved"><Rows cols={[['name', 'Name'], ['role', 'Role / company']]} rows={people} setRows={setPeople} addLabel="Add person" /></Section>
      <Section title="Witnesses"><Rows cols={[['name', 'Name'], ['phone', 'Phone']]} rows={witnesses} setRows={setWitnesses} addLabel="Add witness" /></Section>
      <Section title="Witness statements" hint="Upload signed statements from witnesses, including people outside ETA. PDF, Word or photos of the page.">
        <FilePicker files={statements} setFiles={setStatements} label="Upload statement" accept=".pdf,.doc,.docx,image/*" />
      </Section>
      <Section title="What was done straight away?"><Field label="" area value={f.immediate} onChange={v => set({ immediate: v })} /></Section>
      <Section title="Could this be notifiable to WorkSafe WA?" hint="Management confirms against ETA's procedure. If unsure, say Unsure.">
        <Choice label="Notifiable" options={['Yes', 'No', 'Unsure'] as const} value={f.notifiable as 'Yes'} onChange={v => set({ notifiable: v })} />
        {f.notifiable && f.notifiable !== 'No' && <p className="small t-bad" style={{ marginTop: 6 }}>! Call your supervisor and management now. Do not disturb the scene.</p>}
      </Section>
      <Section title="Have you told your supervisor? Who?">
        <Choice label="Supervisor told" options={YN} value={f.sup as 'Yes'} onChange={v => set({ sup: v })} />
        {f.sup === 'Yes' && <div style={{ marginTop: 8 }}><Field label="Supervisor" value={f.supWho} onChange={v => set({ supWho: v })} /></div>}
      </Section>
      <Section title="Have you told the client? Who?">
        <Choice label="Client told" options={YN} value={f.client as 'Yes'} onChange={v => set({ client: v })} />
        {f.client === 'Yes' && <div style={{ marginTop: 8 }}><Field label="Name at the client" value={f.clientWho} onChange={v => set({ clientWho: v })} /></div>}
      </Section>
      <Section title="Photos"><PhotoPicker files={files} setFiles={setFiles} /></Section>
      <label className="small" style={{ display: 'flex', gap: 10, alignItems: 'center', minHeight: 48 }}>
        <input type="checkbox" checked={f.sign} onChange={e => set({ sign: e.target.checked })} style={{ width: 22, height: 22 }} /> I, <b>{me.name}</b>, made this report and it is true to the best of my knowledge.</label>
    </Shell>
  )
}

/* =============== Incident investigation =============== */
const FACTORS = ['People', 'Procedure', 'Plant / equipment', 'Environment', 'Supervision', 'Training / competency', 'Design', 'Communication']
const CONTROL_TYPES = ['Eliminate', 'Substitute', 'Isolate', 'Engineering', 'Administrative', 'PPE']

export function InvestigationForm({ me, incidentRef }: { me: Me; incidentRef?: string }) {
  const incidents = useQuery<{ id: string; ref: string; title: string; project_id: string | null; occurred_at: string | null; raised_at: string }[]>(() => supabase.from('safety_items').select('id,ref,title,project_id,occurred_at,raised_at').eq('kind', 'incident').order('raised_at', { ascending: false }))
  const [inc, setInc] = useState('')
  const incident = (incidents.data ?? []).find(i => i.id === inc) ?? (incidentRef ? (incidents.data ?? []).find(i => i.ref === incidentRef) : undefined)
  const [timeline, setTimeline] = useState<{ time: string; what: string }[]>([{ time: '', what: '' }])
  const [f, setF] = useState({ factors: [] as string[], root: '', team: me.name, close: false, sign: false })
  const [acts, setActs] = useState<{ action: string; control: string; owner: string; due: string }[]>([{ action: '', control: '', owner: '', due: '' }])
  const [files, setFiles] = useState<File[]>([])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const set = (p: Partial<typeof f>) => setF(x => ({ ...x, ...p }))
  const draft = useDraft(`hse:investigation:${incidentRef ?? 'new'}`, me.id, { inc, timeline, f: { ...f, sign: false }, acts, files }, d => { setInc(d.inc); setTimeline(d.timeline); setF({ ...d.f, sign: false }); setActs(d.acts); setFiles(d.files ?? []) })
  const need = [!incident && 'the incident', !timeline.some(t => t.what.trim()) && 'a timeline', !f.root.trim() && 'the root cause', !acts.some(a => a.action.trim()) && 'a corrective action', !f.sign && 'your sign-off'].filter(Boolean) as string[]
  const submit = async () => {
    if (!incident) return
    setBusy(true); setErr(null)
    try {
      const photos = await uploadHsePhotos('investigation', files)
      const ref = await save({
        kind: 'investigation', parent_id: incident.id, project_id: incident.project_id, title: `Investigation, ${incident.ref}`, detail: f.root.trim(), risk: 'Medium',
        category: f.factors.join(', ') || null, occurred_at: incident.occurred_at ?? incident.raised_at, raised_by_name: me.name, status: f.close ? 'monitor' : 'action',
        data: { incident_ref: incident.ref, timeline: timeline.filter(t => t.what.trim()), contributing_factors: f.factors, root_cause: f.root.trim(), team: f.team.trim(), photos },
      }, acts.map(a => ({ action: a.action, owner: a.owner, due: a.due, control: a.control || undefined } as Act)), { tone: 'info', title: 'Investigation lodged', detail: incident.ref })
      await supabase.from('safety_items').update({ status: 'investigation' }).eq('id', incident.id).neq('status', 'closed')
      await draft.clear()
      go(`hse/item/${ref}`)
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)); setBusy(false) }
  }
  return (
    <Shell draft={draft} title="Incident investigation" sub="Timeline, root cause, corrective actions and close-out" footer={<>
      <Missing list={need} err={err} />
      <button className="btn" onClick={() => go('hse')}>Cancel</button>
      <button className="btn primary" disabled={busy || need.length > 0} onClick={submit}>{busy ? 'Submitting…' : 'Lodge investigation'}</button>
    </>}>
      <label className="small" style={{ display: 'block' }}>Incident
        <select className="field" style={{ width: '100%' }} value={incident?.id ?? ''} onChange={e => setInc(e.target.value)}>
          <option value="">Choose the incident</option>{(incidents.data ?? []).map(i => <option key={i.id} value={i.id}>{i.ref} · {i.title}</option>)}
        </select></label>
      <div style={{ marginTop: 10 }}><Field label="Investigation team" value={f.team} onChange={v => set({ team: v })} /></div>
      <Section title="Timeline" hint="What happened, in order."><Rows cols={[['time', 'Time'], ['what', 'What happened']]} rows={timeline} setRows={setTimeline} addLabel="Add step" /></Section>
      <Section title="Contributing factors"><Multi label="Contributing factors" options={FACTORS} value={f.factors} onChange={v => set({ factors: v })} /></Section>
      <Section title="Root cause"><Field label="" area value={f.root} onChange={v => set({ root: v })} placeholder="Keep asking why until you reach something ETA can fix." /></Section>
      <Section title="Corrective actions">
        <div style={{ display: 'grid', gap: 8 }}>
          {acts.map((a, i) => (
            <div key={i} style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr)) 48px', alignItems: 'end' }}>
              <Field label="Action" value={a.action} onChange={v => setActs(acts.map((x, j) => (j === i ? { ...x, action: v } : x)))} />
              <label className="small">Control type<select className="field" style={{ width: '100%' }} value={a.control} onChange={e => setActs(acts.map((x, j) => (j === i ? { ...x, control: e.target.value } : x)))}><option value="">Choose</option>{CONTROL_TYPES.map(c => <option key={c}>{c}</option>)}</select></label>
              <Field label="Who" value={a.owner} onChange={v => setActs(acts.map((x, j) => (j === i ? { ...x, owner: v } : x)))} />
              <Field label="By when" type="date" value={a.due} onChange={v => setActs(acts.map((x, j) => (j === i ? { ...x, due: v } : x)))} />
              <button type="button" className="btn" aria-label={`Remove action ${i + 1}`} onClick={() => setActs(acts.filter((_, j) => j !== i))}>✕</button>
            </div>))}
          <div><button type="button" className="btn" onClick={() => setActs([...acts, { action: '', control: '', owner: '', due: '' }])}>＋ Add action</button></div>
        </div>
      </Section>
      <Section title="Photos and evidence (optional)"><PhotoPicker files={files} setFiles={setFiles} /></Section>
      <label className="small" style={{ display: 'flex', gap: 10, alignItems: 'center', minHeight: 48 }}>
        <input type="checkbox" checked={f.close} onChange={e => set({ close: e.target.checked })} style={{ width: 22, height: 22 }} /> Actions are in place. Move to monitoring (management closes it out).</label>
      <label className="small" style={{ display: 'flex', gap: 10, alignItems: 'center', minHeight: 48 }}>
        <input type="checkbox" checked={f.sign} onChange={e => set({ sign: e.target.checked })} style={{ width: 22, height: 22 }} /> I, <b>{me.name}</b>, led this investigation.</label>
    </Shell>
  )
}
