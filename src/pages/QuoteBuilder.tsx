import { useEffect, useMemo, useState, type ReactNode } from 'react'
import { ClashError, guardedUpdate } from '../lib/safe'
import { supabase, type Role } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'
import { money } from '../lib/format'
import { go } from '../lib/route'
import {
  blankDoc, blankItem, CONTAINMENT, crewCalc, CREW_ROLES, DEFAULT_AGREEMENT, DEFAULT_PROFIT, OVERHEAD_PCT, marginOnSell, type Doc, type Item, JOB_TYPES, key, type LabourCost, jobBasis, layeredRates, type ListLine, priceItem, type Rates, sellFrom, SUNDRY_TYPES,
} from '../lib/quoteCalc'
import { ClientDocument } from '../components/ClientDocument'
import { QuoteSend } from '../components/QuoteSend'
import { EstTools } from '../components/EstTools'

type Kind = 'quick' | 'estimate'
const jobBasisNote = (jt: string) => ({ 'm2': 'qty × length × height', 'lin m': 'qty × length', 'm height': 'qty × height', 'lin m per level': 'qty × length × levels' } as Record<string, string>)[jobBasis(jt || 'Independent/Facade')]
interface Me { id: string; name: string }
interface Q {
  id?: string; quote_no?: string; kind: Kind; status: string; title: string; scope: string | null; client_id: string | null; client_division_id: string | null
  project_id: string | null; revision: string; discipline: 'Scaffolding' | 'Ropes'; rate_profile: 'Metro' | 'Regional'; valid_days: number
  created_by?: string | null; created_by_name?: string | null; sent_on?: string | null; created_at?: string; updated_at?: string; is_variation?: boolean; doc: Doc
}
const isEditor = (r: Role | null) => r === 'admin' || r === 'management' || r === 'contract_admin'
const STATUS: Record<string, string> = { quoting: 'Draft', office_review: 'With the office', submitted: 'Submitted', won: 'Won', lost: 'Lost', on_hold: 'On hold' }

/* ---------- small form helpers ---------- */
function Section({ badge, title, internal, children, right }: { badge?: string; title: string; internal?: boolean; children: ReactNode; right?: ReactNode }) {
  return (
    <section className="card qb-section">
      <div style={{ display: 'flex', alignItems: 'center', gap: 10, marginBottom: 12, justifyContent: 'space-between' }}>
        <h3 className="qb-title">{badge && <span className="qb-badge">{badge}</span>}{internal && <span className="qb-badge qb-internal">INTERNAL</span>}{title}</h3>{right}
      </div>
      {children}
    </section>
  )
}
function Seg<T extends string>({ value, options, onChange, disabled, label }: { value: T; options: readonly T[]; onChange: (v: T) => void; disabled?: boolean; label: string }) {
  return (
    <div className="qb-seg" role="radiogroup" aria-label={label}>
      {options.map(o => <button key={o} type="button" role="radio" aria-checked={value === o} disabled={disabled} className={value === o ? 'on' : ''} onClick={() => onChange(o)}>{o}</button>)}
    </div>
  )
}
function Num({ label, value, onChange, disabled, prefix, hint, placeholder }: { label: string; value: number | null; onChange: (v: number | null) => void; disabled?: boolean; prefix?: string; hint?: string; placeholder?: string }) {
  return (
    <label className="small qb-num">{label}
      <span className="qb-affix">{prefix && <i>{prefix}</i>}
        <input className="field num" type="number" inputMode="decimal" step="any" min={0} disabled={disabled} value={value ?? ''} placeholder={placeholder}
          onChange={e => onChange(e.target.value === '' ? null : Number(e.target.value))} /></span>
      {hint && <span className="muted" style={{ fontSize: 12 }}>{hint}</span>}
    </label>
  )
}
function Txt({ label, value, onChange, disabled, type = 'text', placeholder }: { label: string; value: string; onChange: (v: string) => void; disabled?: boolean; type?: string; placeholder?: string }) {
  return <label className="small">{label}<input className="field" type={type} disabled={disabled} value={value} placeholder={placeholder} onChange={e => onChange(e.target.value)} /></label>
}

export function MarginSlider({ value, onChange, disabled, compact }: { value: number; onChange: (v: number) => void; disabled?: boolean; compact?: boolean }) {
  return (
    <label className="small" style={{ display: 'block' }}>{compact ? `Overhead ${OVERHEAD_PCT}% + profit` : `Profit on cost, after the fixed ${OVERHEAD_PCT}% overhead`} <b className="num">{value}%</b>
      <span style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
        <button type="button" className="btn" disabled={disabled || value <= 0} onClick={() => onChange(Math.max(0, value - 1))} aria-label="Lower profit by 1%">−</button>
        <input type="range" min={0} max={50} step={1} value={value} disabled={disabled} onChange={e => onChange(Number(e.target.value))} aria-label="Profit percent" style={{ flex: 1, minHeight: 48, accentColor: 'var(--acc)' }} />
        <button type="button" className="btn" disabled={disabled || value >= 50} onClick={() => onChange(Math.min(50, value + 1))} aria-label="Raise profit by 1%">+</button>
      </span>
    </label>
  )
}

const METRO_AGREEMENTS = ['EA', 'EBA']

// The estimator's own phone, printed with their email on client documents (AV, 6 Dec 2026)
function MyPhone({ current, onSaved }: { current: string; onSaved: () => void }) {
  const [v, setV] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const val = v ?? current
  return (
    <div style={{ display: 'flex', gap: 8, alignItems: 'end', flexWrap: 'wrap', marginBottom: 12 }}>
      <label className="small" style={{ flex: '1 1 220px' }}>Your phone on client documents
        <input className="field" type="tel" autoComplete="tel" value={val} placeholder="Not set, the office number prints instead" onChange={e => setV(e.target.value)} /></label>
      <button className="btn" disabled={v == null || v === current} onClick={async () => {
        const r = await supabase.rpc('set_my_phone', { p_phone: val })
        if (r.error) setMsg(`✕ ${r.error.message}`); else { setMsg('✓ Saved'); setV(null); onSaved() }
      }}>Save phone</button>
      {msg && <span className="small" role="status">{msg}</span>}
    </div>
  )
}

/* ---------- builder ---------- */
export function QuoteBuilder({ kind, quoteNo, projectId, role, me }: { kind: Kind; quoteNo: string; projectId?: string; role: Role | null; me: Me }) {
  const isNew = quoteNo === 'new'
  const editor = isEditor(role)
  const [q, setQ] = useState<Q>({ kind, status: 'quoting', title: '', scope: null, client_id: null, client_division_id: null, project_id: null, revision: '0', discipline: 'Scaffolding', rate_profile: 'Metro', valid_days: 30, doc: blankDoc() })
  const [loaded, setLoaded] = useState(isNew)
  const [dirty, setDirty] = useState(false)
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const [view, setView] = useState<'edit' | 'client'>('edit')
  const [tick, setTick] = useState(0)

  const clients = useQuery<{ id: string; name: string }[]>(() => supabase.from('clients').select('id,name').order('name'))
  const divisions = useQuery<{ id: string; client_id: string; name: string }[]>(() => supabase.from('client_divisions').select('id,client_id,name').is('deleted_at', null).order('name'), [tick])
  const projects = useQuery<{ id: string; job_no: string; name: string; client_id: string; client_division_id: string | null; sites: { name: string; town: string } | null }[]>(
    () => supabase.from('projects').select('id,job_no,name,client_id,client_division_id,sites(name,town)').order('job_no'), [tick])
  const crew = useQuery<{ id: string; name: string; classification: string }[]>(() => supabase.from('crew').select('id,name,classification').eq('active', true).order('name'))
  const cards = useQuery<{ id: string; client_id: string | null; project_id: string | null; is_standard: boolean; name: string; agreement: string | null }[]>(() => supabase.from('rate_cards').select('id,client_id,project_id,is_standard,name,agreement'))
  const [phoneTick, setPhoneTick] = useState(0)
  const estimatorId = q.created_by ?? me.id
  const estimator = useQuery<{ email: string; phone: string | null }>(() => supabase.from('profiles').select('email,phone').eq('id', estimatorId).single(), [estimatorId, phoneTick])
  const labourCosts = useQuery<LabourCost[]>(() => supabase.from('labour_costs').select('agreement,agreement_name,classification,cost_hr,casual_cost_hr,period,flag').order('agreement'))
  const cardItems = useQuery<{ card_id: string; code: string | null; rate: number | null; cost: number | null }[]>(() => supabase.from('rate_card_items').select('card_id,code,rate,cost').is('deleted_at', null))

  useEffect(() => {
    if (isNew) return
    supabase.from('quotes').select('*').eq('quote_no', quoteNo).single().then(({ data, error }) => {
      if (error || !data) { setMsg({ ok: false, text: `Quote ${quoteNo} not found.` }); return }
      const base = blankDoc()
      const doc = { ...base, ...(data.doc ?? {}), lists: { ...base.lists, ...(data.doc?.lists ?? {}) } }
      if (!doc.items?.length) doc.items = [blankItem()]
      doc.items = doc.items.map((i: Item) => ({ ...blankItem(), ...i }))
      setQ({ ...data, doc }); setLoaded(true)
    })
  }, [quoteNo, isNew])

  // Started from a project page: fill client, division and project
  useEffect(() => {
    if (!isNew || !projectId || !projects.data) return
    const p = projects.data.find(x => x.id === projectId)
    if (p) setQ(x => (x.project_id ? x : { ...x, client_id: p.client_id, client_division_id: p.client_division_id, project_id: p.id, title: x.title || p.name }))
  }, [isNew, projectId, projects.data])

  const agreement = q.rate_profile === 'Metro' && q.doc.agreement && !METRO_AGREEMENTS.includes(q.doc.agreement) ? DEFAULT_AGREEMENT : q.doc.agreement ?? DEFAULT_AGREEMENT
  const card = useMemo(() => {
    const all = cards.data ?? []
    return (q.project_id ? all.find(c => c.project_id === q.project_id) : undefined)
      ?? all.find(c => !c.project_id && c.client_id && c.client_id === q.client_id)
      ?? all.find(c => !c.is_standard && !c.client_id && !c.project_id && c.agreement === agreement) ?? all.find(c => c.is_standard)
  }, [cards.data, q.client_id, q.project_id, agreement])
  const rates: Rates = useMemo(() => {
    return layeredRates(cards.data ?? [], cardItems.data ?? [], q.client_id, q.project_id, agreement)
  }, [cardItems.data, cards.data, q.client_id, q.project_id, agreement])

  const mine = isNew || q.created_by === me.id
  const locked = !(editor || (role === 'supervisor' && kind === 'quick' && mine && q.status === 'quoting'))
  const project = (projects.data ?? []).find(p => p.id === q.project_id)
  const needProject = !q.project_id

  const set = (p: Partial<Q>) => { setQ(x => ({ ...x, ...p })); setDirty(true) }
  const setDoc = (p: Partial<Doc>) => { setQ(x => ({ ...x, doc: { ...x.doc, ...p } })); setDirty(true) }
  const setItem = (k: string, p: Partial<Item>) => setDoc({ items: q.doc.items.map(i => (i.key === k ? { ...i, ...p } : i)) })

  const margin = q.doc.profit ?? DEFAULT_PROFIT // profit % on cost
  const costs = labourCosts.data ?? []
  // Metro quotes are EA or EBA only (AV, 6 Dec 2026)
  const agreements = [...new Map(costs.map(c => [c.agreement, c])).values()].filter(a => q.rate_profile !== 'Metro' || METRO_AGREEMENTS.includes(a.agreement))
  const agreementRow = agreements.find(a => a.agreement === agreement)
  const crewInfo = crewCalc(q.doc.crew, costs, agreement, margin)
  // Quick quote crew rate: every person on the crew at the rates card sell for their role (AV, 6 Dec 2026: 8 hours = 8 x the men at rate)
  const gangRows = CREW_ROLES.filter(r => (q.doc.crew[r] ?? 0) > 0).map(r => ({ role: r, n: q.doc.crew[r], sell: rates[`crew:${r}`]?.rate ?? null }))
  const gangSellHr = gangRows.length && gangRows.every(r => r.sell != null) ? gangRows.reduce((a, r) => a + r.n * Number(r.sell), 0) : null
  const priced = q.doc.items.map(i => priceItem(i, kind, rates, { profit: margin, crewCostHr: crewInfo.cost, crewSellHr: gangSellHr }))
  const sundriesCost = q.doc.sundries.reduce((a, s) => a + (s.amount ?? 0), 0)
  const sundriesTotal = kind === 'estimate' ? sellFrom(sundriesCost, margin) : sundriesCost
  const uncosted = priced.reduce((a, p) => a + p.uncosted, 0)
  const costTotal = priced.reduce((a, p) => a + p.cost, 0) + (kind === 'estimate' ? sundriesCost : 0)
  const sum = (f: (p: typeof priced[number]) => number) => priced.reduce((a, p) => a + f(p), 0)
  const totals = {
    labour: sum(p => p.labour), hire: sum(p => p.hire), ply: sum(p => p.ply), containment: sum(p => p.containment), transport: sum(p => p.transport),
    design: sum(p => p.design), sundries: sum(p => (kind === 'quick' ? p.sundries : 0)) + sum(p => p.other) + sundriesTotal,
    area: sum(p => p.area), weekly: sum(p => p.weekly), mh: sum(p => p.mh),
  }
  const total = sum(p => p.total) + sundriesTotal
  const missing = [...new Set(priced.flatMap(p => p.missing))]

  const [clash, setClash] = useState<{ e: ClashError; status?: string } | null>(null)
  const save = async (status?: string, force = false) => {
    if (!q.client_id) return setMsg({ ok: false, text: 'Choose the client first.' })
    if (!q.project_id) return setMsg({ ok: false, text: 'This quote needs a project. Pick one or create it first.' })
    if (!q.title.trim()) return setMsg({ ok: false, text: 'Give the quote a short title (main works).' })
    setBusy(true); setMsg(null)
    const body = {
      kind, client_id: q.client_id, client_division_id: q.client_division_id, project_id: q.project_id, title: q.title.trim(), scope: q.scope,
      revision: q.revision, is_variation: !!q.is_variation, discipline: q.discipline, rate_profile: q.rate_profile, valid_days: q.valid_days, doc: q.doc, rate_card_id: card?.id ?? null,
      total: Math.round(total * 100) / 100, status: status ?? q.status, updated_at: new Date().toISOString(),
      ...(status === 'submitted' && !q.sent_on ? { sent_on: new Date().toLocaleDateString('en-CA') } : {}),
      ...(isNew ? { created_by_name: me.name } : {}),
    }
    let res: { data: (Q & { quote_no: string }) | null; error: { message: string } | null }
    if (isNew) res = await supabase.from('quotes').insert(body).select('*').single()
    else {
      // Saves only if nobody changed this quote since it was opened (AV, 6 Dec 2026)
      try { res = { data: await guardedUpdate<Q & { quote_no: string }>('quotes', q.id!, q.updated_at, body, { force }), error: null } }
      catch (e) {
        setBusy(false)
        if (e instanceof ClashError) { setClash({ e, status }); return }
        res = { data: null, error: { message: e instanceof Error ? e.message : String(e) } }
      }
    }
    setClash(null)
    setBusy(false)
    if (res.error || !res.data) return setMsg({ ok: false, text: res.error?.message ?? 'Could not save.' })
    setQ(x => ({ ...x, ...res.data, doc: x.doc })); setDirty(false)
    setMsg({ ok: true, text: status === 'office_review' ? `Sent ${res.data.quote_no} to the office. The office approves it and sends it to the client, or edits it.` : status === 'submitted' ? `Marked ${res.data.quote_no} submitted.` : `Saved ${res.data.quote_no}.` })
    if (isNew) go(`quotes/${kind}/${res.data.quote_no}`)
  }

  if (!loaded) return <p className="muted">{msg?.text ?? 'Loading…'}</p>
  const clientName = (clients.data ?? []).find(c => c.id === q.client_id)?.name ?? ''
  // The client sees sell prices only: estimate sundries are entered at cost, so add overhead and profit here.
  const clientDoc = kind === 'estimate' ? { ...q.doc, sundries: q.doc.sundries.map(s => ({ ...s, amount: s.amount == null ? null : sellFrom(s.amount, margin) })) } : q.doc
  const docProps = { kind, q: { ...q, quote_no: q.quote_no ?? 'Draft', doc: clientDoc }, clientName, project, preparer: q.created_by_name ?? me.name, estimator: { email: estimator.data?.email ?? null, phone: estimator.data?.phone ?? null }, priced, total }
  if (view === 'client') return <ClientDocument {...docProps} onBack={() => setView('edit')} />

  const clientDivs = (divisions.data ?? []).filter(d => d.client_id === q.client_id)
  const clientProjects = (projects.data ?? []).filter(p => p.client_id === q.client_id)

  return (
    <div className="qb">
      <div className="head">
        <div>
          <a href={`#/quotes/${kind}`} className="muted small">← {kind === 'quick' ? 'Quick quotes' : 'Estimates'}</a>
          <h2 style={{ marginTop: 6 }}>{kind === 'quick' ? 'Quick Quote' : 'Estimation, quote builder'} <span className="muted num">{q.quote_no ?? 'New'}</span></h2>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
          {!isNew && <span className="pill">{STATUS[q.status] ?? q.status} · Rev {q.revision}</span>}
          {dirty && <span className="pill">Unsaved changes</span>}
        </div>
      </div>
      {q.status === 'office_review' && <div className="card t-warn" role="status" style={{ marginBottom: 12 }}>! {editor ? `Sent in by ${q.created_by_name ?? 'a supervisor'} for office approval. Check it, edit if needed, then send it to the client below.` : 'With the office for approval. The office sends it to the client or edits it.'}</div>}
      {clash && <div className="card t-warn" role="alert" style={{ marginBottom: 12 }}>
        <p><b>! Not saved yet.</b> {clash.e.message}</p>
        <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
          <button className="btn primary" onClick={() => location.reload()}>Load their version (your edits here are dropped)</button>
          <button className="btn" onClick={() => save(clash.status, true)}>Save mine over theirs</button>
        </div>
        <p className="small muted" style={{ marginTop: 6 }}>Their version is kept in the change history either way.</p>
      </div>}
      {msg && <div className={`card ${msg.ok ? 't-ok' : 't-bad'}`} role="status" style={{ marginBottom: 12 }}>{msg.ok ? '✓' : '✕'} {msg.text}</div>}
      {missing.length > 0 && <div className="card t-warn" style={{ marginBottom: 12 }}>! {missing.length} rate{missing.length === 1 ? '' : 's'} not set on the {card?.name ?? 'rates card'}: {missing.join(', ')}. Those parts price at $0. <a href="#/quotes/rates"><u>Open the rates card</u></a>. Office only, not on the client document.</div>}

      {/* COVER: JOB DETAILS */}
      <Section badge="COVER" title="JOB DETAILS">
        <div className="qb-grid">
          <div><p className="small">Discipline</p><Seg label="Discipline" value={q.discipline} options={['Scaffolding', 'Ropes'] as const} disabled={locked} onChange={v => set({ discipline: v })} /></div>
          <label className="small">Supervisor
            <select className="field" disabled={locked} value={q.doc.supervisor} onChange={e => setDoc({ supervisor: e.target.value })}>
              <option value="">Select…</option>{(crew.data ?? []).filter(c => /supervisor|leading/i.test(c.classification)).concat((crew.data ?? []).filter(c => !/supervisor|leading/i.test(c.classification))).map(c => <option key={c.id} value={c.name}>{c.name} · {c.classification}</option>)}
            </select></label>
          <div><p className="small">Rate profile, drives labour rates</p><Seg label="Rate profile" value={q.rate_profile} options={['Metro', 'Regional'] as const} disabled={locked} onChange={v => set({ rate_profile: v })} />
            <p className="muted" style={{ fontSize: 12, marginTop: 4 }}>Pricing from {card?.name ?? 'the rates card'}{card?.project_id ? ' (project rates)' : ''}. Edit it under Rates Card.</p></div>
          <div className="small">Quote no.<div className="field num" style={{ display: 'flex', alignItems: 'center', opacity: .8 }}>{q.quote_no ?? 'Auto-numbered when saved'}</div></div>
        </div>

        <div className="qb-grid" style={{ marginTop: 12 }}>
          <label className="small">Client / company
            <select className="field" disabled={locked} value={q.client_id ?? ''} onChange={e => set({ client_id: e.target.value || null, client_division_id: null, project_id: null })}>
              <option value="">Choose client</option>{(clients.data ?? []).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select></label>
          <label className="small">Division
            <select className="field" disabled={locked || !q.client_id} value={q.client_division_id ?? ''} onChange={e => set({ client_division_id: e.target.value || null })}>
              <option value="">No division</option>{clientDivs.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
            </select></label>
          <label className="small">Project
            <select className="field" disabled={locked || !q.client_id} value={q.project_id ?? ''} onChange={e => {
              const p = clientProjects.find(x => x.id === e.target.value)
              set({ project_id: e.target.value || null, client_division_id: p?.client_division_id ?? q.client_division_id, title: q.title || p?.name || '' })
              if (p?.sites) setDoc({ site: q.doc.site || `${p.sites.name}, ${p.sites.town}` })
            }}>
              <option value="">{clientProjects.length ? 'Choose project' : 'No projects yet'}</option>{clientProjects.map(p => <option key={p.id} value={p.id}>{p.job_no} {p.name}</option>)}
            </select></label>
        </div>

        {q.client_id && needProject && !locked && (
          <NewProject clientId={q.client_id} hasProjects={clientProjects.length > 0} divisions={clientDivs} existingJobNos={(projects.data ?? []).map(p => p.job_no)}
            onCreated={p => { setTick(t => t + 1); set({ project_id: p.id, client_division_id: p.client_division_id, title: q.title || p.name }) }} />
        )}

        {!needProject && (
          <>
            <div className="qb-grid" style={{ marginTop: 12 }}>
              <Txt label="Main works (quote title)" value={q.title} disabled={locked} onChange={v => set({ title: v })} placeholder="For example: Royal Perth facade" />
              <Txt label="Site" value={q.doc.site} disabled={locked} onChange={v => setDoc({ site: v })} />
              <Txt label="Contact name" value={q.doc.contact_name} disabled={locked} onChange={v => setDoc({ contact_name: v })} />
              <Txt label="Contact phone" type="tel" value={q.doc.contact_phone} disabled={locked} onChange={v => setDoc({ contact_phone: v })} />
              <Txt label="Contact email" type="email" value={q.doc.contact_email} disabled={locked} onChange={v => setDoc({ contact_email: v })} />
              <Num label="Valid for (days)" value={q.valid_days} disabled={locked} onChange={v => set({ valid_days: v ?? 30 })} />
            </div>
            <label className="small" style={{ display: 'block', marginTop: 12 }}>Access notes / description
              <textarea className="field" rows={3} disabled={locked} value={q.doc.access_notes} onChange={e => setDoc({ access_notes: e.target.value })} /></label>
            <label className="qb-check"><input type="checkbox" disabled={locked} checked={q.doc.show_notes} onChange={e => setDoc({ show_notes: e.target.checked })} /> Show these notes on the client quote</label>
          </>
        )}
      </Section>

      {needProject ? (
        <div className="card muted" style={{ textAlign: 'center', padding: 28 }}>{q.client_id ? 'Pick or create the project above to start pricing.' : 'Choose the client to start.'}</div>
      ) : (
        <>
          {/* INTERNAL: CREW ON SITE */}
          <Section internal title={`CREW ON SITE · ${crewInfo.people} TOTAL`}>
            <p className="muted small" style={{ marginBottom: 10 }}>{kind === 'quick' ? 'Pick the crew make-up. Build and dismantle hours are charged for every person on the crew at their rate.' : 'Sets how the labour splits across roles. Labour hours are shared equally per crew member.'}</p>
            <div className="qb-crew">
              {CREW_ROLES.map(r => (
                <div key={r} className="qb-stepper"><span>{r}</span>
                  <span><button type="button" disabled={locked || !q.doc.crew[r]} onClick={() => setDoc({ crew: { ...q.doc.crew, [r]: Math.max(0, (q.doc.crew[r] ?? 0) - 1) } })} aria-label={`Fewer ${r}`}>−</button>
                    <b className="num">{q.doc.crew[r] ?? 0}</b>
                    <button type="button" disabled={locked} onClick={() => setDoc({ crew: { ...q.doc.crew, [r]: (q.doc.crew[r] ?? 0) + 1 } })} aria-label={`More ${r}`}>+</button></span>
                </div>
              ))}
            </div>
            {kind === 'quick' && <p className="num" style={{ marginTop: 10 }}>{gangSellHr != null ? <><b>{money(gangSellHr)}/hr</b> <span className="muted small">for the crew of {crewInfo.people}: {gangRows.map(r => `${r.n} × ${r.role.toLowerCase()} ${money(Number(r.sell))}`).join(', ')}</span></> : <span className="small t-warn">{crewInfo.people ? '! A role on this crew has no rate on the rates card' : 'Add the crew to price the hours'}</span>}</p>}
            {editor && (
              <div className="qb-grid" style={{ marginTop: 14, alignItems: 'end' }}>
                <label className="small">{q.rate_profile === 'Metro' ? 'Agreement (Metro: EA or EBA), sets labour cost' : 'Agreement, sets labour cost'}
                  <select className="field" disabled={locked} value={agreement} onChange={e => setDoc({ agreement: e.target.value })}>
                    {agreements.map(a => <option key={a.agreement} value={a.agreement}>{a.agreement_name}</option>)}
                  </select></label>
                <MarginSlider value={margin} disabled={locked} onChange={v => setDoc({ profit: v })} />
              </div>
            )}
            {editor && agreementRow && <p className="muted" style={{ fontSize: 12, marginTop: 6 }}>Labour cost from the rates workbook, {agreementRow.agreement_name}, {agreementRow.period}. Permanent roster-blend cost per hour.</p>}
            {editor && agreementRow?.flag && <p className="small t-warn" style={{ marginTop: 4 }}>! {agreementRow.flag}</p>}
            {editor && (
              <div style={{ marginTop: 14, overflowX: 'auto' }}>
                <div style={{ display: 'flex', justifyContent: 'space-between' }}><h3>Rate calculator</h3>
                  <span className="pill num">avg charge-out {crewInfo.sell != null ? `${money(crewInfo.sell)}/hr` : '-'}</span></div>
                <table className="small" style={{ marginTop: 6 }}>
                  <thead><tr><th>Role</th><th>Crew</th><th>Cost/hr</th><th>Sell/hr</th><th>Margin on sell</th></tr></thead>
                  <tbody>{crewInfo.rows.map(r => (
                    <tr key={r.role}><td>{r.role}</td><td className="num">{r.n}</td><td className="num">{r.cost == null ? <span className={r.n ? 't-warn' : 'muted'}>{r.n ? '! ' : ''}not in this agreement</span> : money(r.cost)}</td>
                      <td className="num">{r.sell == null ? '-' : money(r.sell)}</td><td className="num">{r.margin == null ? '-' : `${Math.round(r.margin * 100)}%`}</td></tr>))}</tbody>
                </table>
                <p className="small" style={{ marginTop: 6 }}>Blended cost {crewInfo.cost != null ? `${money(crewInfo.cost)}/hr` : '-'} · Margin {crewInfo.margin != null ? `${Math.round(crewInfo.margin * 100)}%` : '-'} · Markup {crewInfo.markup ? `${crewInfo.markup.toFixed(2)}×` : '-'}</p>
              </div>
            )}
          </Section>

          {kind === 'estimate' && (
            <Section internal title="ESTIMATING TOOLS">
              <div className="grid g3" style={{ marginBottom: 12 }}>
                <div><div className="kpi num">{totals.area.toFixed(1)} m²</div><p className="muted small">SqM worksheet</p></div>
                <div><div className="kpi num">{money(total)}</div><p className="muted small">Worksheet value</p></div>
                <div><div className="kpi num">{money(totals.weekly)}/wk</div><p className="muted small">Weekly hire</p></div>
              </div>
              <EstTools items={q.doc.items} priced={priced} locked={locked} setItem={setItem} addItem={it => setDoc({ items: [...q.doc.items, it] })} addSundry={s => setDoc({ sundries: [...q.doc.sundries, s] })} />
            </Section>
          )}

          {/* 01 SCAFFOLD ITEMS */}
          <Section badge="01" title={`SCAFFOLD ITEMS${kind === 'estimate' ? ` · ${totals.area.toFixed(1)} m² total` : ''}`}>
            {q.doc.items.map((it, i) => (
              <ItemCard key={it.key} n={i + 1} it={it} kind={kind} p={priced[i]} locked={locked} editor={editor}
                onChange={p => setItem(it.key, p)} onRemove={q.doc.items.length > 1 ? () => setDoc({ items: q.doc.items.filter(x => x.key !== it.key) }) : undefined}
                onCopy={() => setDoc({ items: [...q.doc.items.slice(0, i + 1), { ...it, key: key(), other: it.other.map(o => ({ ...o, key: key() })) }, ...q.doc.items.slice(i + 1)] })} />
            ))}
            {!locked && <button type="button" className="btn" onClick={() => setDoc({ items: [...q.doc.items, blankItem()] })}>+ Add scaffold item</button>}
          </Section>

          {/* OTHER SUNDRIES */}
          <Section title="OTHER SUNDRIES">
            <p className="muted small" style={{ marginBottom: 8 }}>Optional extras: permits, cleaning, standby. Pick a type, enter the amount. Each adds to the quote total.</p>
            {q.doc.sundries.map(s => (
              <div key={s.key} className="qb-row">
                <select className="field" disabled={locked} value={s.label} onChange={e => setDoc({ sundries: q.doc.sundries.map(x => (x.key === s.key ? { ...x, label: e.target.value } : x)) })} aria-label="Sundry type">
                  {SUNDRY_TYPES.concat(SUNDRY_TYPES.includes(s.label) ? [] : [s.label]).map(t => <option key={t}>{t}</option>)}</select>
                <Num label="" prefix="$" value={s.amount} disabled={locked} onChange={v => setDoc({ sundries: q.doc.sundries.map(x => (x.key === s.key ? { ...x, amount: v } : x)) })} />
                {!locked && <button type="button" className="btn" onClick={() => setDoc({ sundries: q.doc.sundries.filter(x => x.key !== s.key) })} aria-label="Remove sundry">✕</button>}
              </div>
            ))}
            {!locked && <button type="button" className="btn" onClick={() => setDoc({ sundries: [...q.doc.sundries, { key: key(), label: 'Permits', amount: null }] })}>+ Add sundry</button>}
          </Section>

          {/* 02 · 03 INCLUSIONS, EXCLUSIONS & CLARIFICATIONS */}
          <ListsSection doc={q.doc} profile={q.rate_profile} locked={locked} editor={editor} onChange={lists => setDoc({ lists })} />

          {/* INTERNAL: ESTIMATE BREAKDOWN */}
          {editor && (
            <Section internal title="ESTIMATE BREAKDOWN">
              <div className="list small">
                <div><span>Labour (erect and dismantle){totals.mh ? <span className="muted"> · {totals.mh.toFixed(1)} MH</span> : null}</span><b className="num" style={{ marginLeft: 'auto' }}>{money(totals.labour)}</b></div>
                <div><span>Hire (weekly rate × duration)</span><b className="num" style={{ marginLeft: 'auto' }}>{money(totals.hire)}</b></div>
                <div><span>Ply</span><b className="num" style={{ marginLeft: 'auto' }}>{money(totals.ply)}</b></div>
                <div><span>Containment</span><b className="num" style={{ marginLeft: 'auto' }}>{money(totals.containment)}</b></div>
                <div><span>Transport</span><b className="num" style={{ marginLeft: 'auto' }}>{money(totals.transport)}</b></div>
                <div><span>Design and engineering</span><b className="num" style={{ marginLeft: 'auto' }}>{money(totals.design)}</b></div>
                <div><span>Sundries and other</span><b className="num" style={{ marginLeft: 'auto' }}>{money(totals.sundries)}</b></div>
                <div><b>Total (ex GST)</b><b className="num" style={{ marginLeft: 'auto' }}>{money(total)}</b></div>
              </div>
              {kind === 'estimate' && <>
                <div className="grid g4" style={{ marginTop: 14 }}>
                  <div><div className="kpi num">{money(costTotal)}</div><p className="muted small">Cost</p></div>
                  <div><div className="kpi num">{money(costTotal * OVERHEAD_PCT / 100)}</div><p className="muted small">Overhead, fixed {OVERHEAD_PCT}%</p></div>
                  <div><div className="kpi num">{money(costTotal * margin / 100)}</div><p className="muted small">Profit, {margin}% on cost</p></div>
                  <div><div className="kpi num">{(marginOnSell(margin) * 100).toFixed(1)}%</div><p className="muted small">Margin on sell · cost × {(1 + OVERHEAD_PCT / 100 + margin / 100).toFixed(2)}</p></div>
                </div>
                {uncosted > 0 && <p className="small muted" style={{ marginTop: 8 }}>{money(uncosted)} of the total is priced at set sell rates (plugin sells with no cost, and tonnage hire at its fixed sell), so it sits outside cost, overhead and profit above.</p>}
                <div style={{ marginTop: 10, maxWidth: 420 }}><MarginSlider value={margin} disabled={locked} onChange={v => setDoc({ profit: v })} /></div>
                <p className="muted" style={{ fontSize: 12, marginTop: 6 }}>Every line above is cost, plus the fixed 7% overhead, plus this profit, all on cost. Costs come from the rates card cost column and the agreement's labour cost. Office only, never on the client document.</p>
              </>}
            </Section>
          )}

          {!isNew && q.id && editor && (
            <Section title="SEND TO CLIENT">
              {estimatorId === me.id && <MyPhone current={estimator.data?.phone ?? ''} onSaved={() => setPhoneTick(t => t + 1)} />}
              <QuoteSend quoteId={q.id} dirty={dirty} docProps={docProps} contactEmail={q.doc.contact_email} contactName={q.doc.contact_name} me={me} onSent={() => setQ(x => ({ ...x, status: 'submitted' }))} />
            </Section>
          )}

          {editor && !isNew && (
            <Section title="STATUS">
              <label className="qb-check" style={{ marginBottom: 8 }}><input type="checkbox" checked={!!q.is_variation} onChange={e => set({ is_variation: e.target.checked })} /> This quote is a variation to the project's main works (counts in commercial control as a variation)</label>
              <div className="chips">
                {q.status !== 'submitted' && <button type="button" className="chip" disabled={busy} onClick={() => save('submitted')}>Mark submitted</button>}
                {q.status !== 'won' && <button type="button" className="chip" disabled={busy} onClick={() => save('won')}>✓ Won</button>}
                {q.status !== 'lost' && <button type="button" className="chip" disabled={busy} onClick={() => save('lost')}>✕ Lost</button>}
                <button type="button" className="chip" disabled={busy} onClick={() => set({ revision: String((parseFloat(q.revision) || 0) + 1) })}>New revision</button>
                {kind === 'quick' && <button type="button" className="chip" disabled={busy} onClick={async () => {
                  const r = await supabase.from('quotes').update({ kind: 'estimate' }).eq('id', q.id!)
                  if (r.error) setMsg({ ok: false, text: r.error.message }); else go(`quotes/estimate/${q.quote_no}`)
                }}>Turn into estimate</button>}
              </div>
            </Section>
          )}
        </>
      )}

      {/* sticky total bar */}
      <div className="qb-bar">
        <div><p className="muted" style={{ fontSize: 12 }}>TOTAL EX GST</p><div className="num" style={{ font: '700 24px Jost, sans-serif' }}>{money(total)}</div></div>
        {kind === 'estimate' && editor && <div className="qb-barmargin"><MarginSlider compact value={margin} disabled={locked} onChange={v => setDoc({ profit: v })} />
          <p className="muted num" style={{ fontSize: 12 }}>Cost {money(costTotal)} · overhead {money(costTotal * OVERHEAD_PCT / 100)} · profit {money(costTotal * margin / 100)}</p></div>}
        <div style={{ display: 'flex', gap: 8 }}>
          <button type="button" className="btn" disabled={needProject} onClick={() => setView('client')}>Client view</button>
          {!locked && (kind === 'quick' && (isNew || q.status === 'quoting')
            ? <><button type="button" className="btn" disabled={busy || needProject} onClick={() => save('quoting')}>Save</button>
              {editor
                ? <button type="button" className="btn primary" disabled={busy || needProject} onClick={() => save('submitted')}>Submit</button>
                : <button type="button" className="btn primary" disabled={busy || needProject} onClick={() => save('office_review')}>Send to office</button>}</>
            : <button type="button" className="btn primary" disabled={busy || needProject || (!dirty && !isNew)} onClick={() => save()}>{busy ? 'Saving…' : 'Save'}</button>)}
        </div>
      </div>
    </div>
  )
}

/* ---------- create project prompt ---------- */
function NewProject({ clientId, hasProjects, divisions, existingJobNos, onCreated }: {
  clientId: string; hasProjects: boolean; divisions: { id: string; name: string }[]; existingJobNos: string[]
  onCreated: (p: { id: string; name: string; client_division_id: string | null }) => void
}) {
  const next = String(Math.max(0, ...existingJobNos.map(j => parseInt(j, 10)).filter(n => !isNaN(n))) + 1)
  const [name, setName] = useState('')
  const [jobNo, setJobNo] = useState(next)
  const [div, setDiv] = useState(divisions[0]?.id ?? '')
  const [err, setErr] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  useEffect(() => setJobNo(next), [next])
  const create = async () => {
    setBusy(true); setErr(null)
    const r = await supabase.from('projects').insert({ job_no: jobNo.trim(), name: name.trim(), client_id: clientId, client_division_id: div || null, status: 'lead' })
      .select('id,name,client_division_id').single()
    setBusy(false)
    if (r.error || !r.data) setErr(r.error?.code === '23505' ? `Job ${jobNo} already exists. Use another number.` : r.error?.message ?? 'Could not create the project.')
    else onCreated(r.data)
  }
  return (
    <div className="card" style={{ marginTop: 14, borderColor: 'var(--warn)' }}>
      <h3 className="t-warn">! {hasProjects ? 'Pick the project above, or create a new one first' : 'No project yet. Create the project first'}</h3>
      <p className="muted small" style={{ margin: '4px 0 10px' }}>Every quote hangs off a project. It is created as a lead and moves on when the quote is won.</p>
      <div className="qb-grid">
        <Txt label="Project name" value={name} onChange={setName} placeholder="For example: Piazza refurbishment" />
        <Txt label="Job no." value={jobNo} onChange={setJobNo} />
        <label className="small">Division
          <select className="field" value={div} onChange={e => setDiv(e.target.value)}><option value="">No division</option>{divisions.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}</select></label>
      </div>
      {err && <p className="small t-bad" role="alert" style={{ marginTop: 8 }}>✕ {err}</p>}
      <button type="button" className="btn primary" style={{ marginTop: 10 }} disabled={busy || !name.trim() || !jobNo.trim()} onClick={create}>Create project and continue</button>
    </div>
  )
}

/* ---------- scaffold item ---------- */
function ItemCard({ n, it, kind, p, locked, editor, onChange, onRemove, onCopy }: {
  n: number; it: Item; kind: Kind; p: ReturnType<typeof priceItem>; locked: boolean; editor: boolean
  onChange: (p: Partial<Item>) => void; onRemove?: () => void; onCopy: () => void
}) {
  const [open, setOpen] = useState(true)
  return (
    <div className="qb-item">
      <div className="qb-item-head">
        <span className="qb-n num">{n}</span>
        {kind === 'quick' && <span className="qb-badge">FIXED PRICE</span>}
        <b style={{ flex: 1 }}>{it.description || it.job_type || 'New item'}</b>
        <b className="num">{money(p.total)}</b>
        <button type="button" className="btn" style={{ minHeight: 40 }} onClick={() => setOpen(o => !o)} aria-expanded={open}>{open ? 'Hide' : 'Edit'}</button>
      </div>
      {open && (
        <>
          {kind === 'quick' && <p className="muted small" style={{ marginBottom: 8 }}>Exact figures for this item. Edit any amount and the item total updates.</p>}
          <div className="qb-grid">
            <Num label="How many?" value={it.qty} disabled={locked} onChange={v => onChange({ qty: v ?? 1 })} />
            <label className="small">Job type
              <select className="field" disabled={locked} value={it.job_type} onChange={e => onChange({ job_type: e.target.value })}>
                <option value="">Select job type…</option>{JOB_TYPES.map(j => <option key={j}>{j}</option>)}</select></label>
            <Txt label="Description (prints on the quote)" value={it.description} disabled={locked} onChange={v => onChange({ description: v })} placeholder="For example: North facade, L1 to L4" />
            <div><p className="small">Shift</p><Seg label="Shift" value={it.shift} options={['Day', 'Night'] as const} disabled={locked} onChange={v => onChange({ shift: v })} /></div>
          </div>

          {kind === 'quick' ? (
            <>
              <div className="qb-grid" style={{ marginTop: 10 }}>
                <Num label="Hours to build" value={it.build_hrs ?? null} disabled={locked} onChange={v => onChange({ build_hrs: v })} hint={it.build_hrs ? `${money(p.install)}` : undefined} />
                <Num label="Hours to dismantle" value={it.dismantle_hrs ?? null} disabled={locked} onChange={v => onChange({ dismantle_hrs: v })} hint={it.dismantle_hrs ? `${money(p.dismantle)}` : undefined} />
                <div><p className="small">Overtime</p><Seg label="Overtime" value={it.ot ? 'Yes' : 'No'} options={['No', 'Yes'] as const} disabled={locked} onChange={v => onChange({ ot: v === 'Yes' })} /></div>
                {it.ot && <>
                  <Num label="OT hours to build" value={it.ot_build_hrs ?? null} disabled={locked} onChange={v => onChange({ ot_build_hrs: v })} />
                  <Num label="OT hours to dismantle" value={it.ot_dismantle_hrs ?? null} disabled={locked} onChange={v => onChange({ ot_dismantle_hrs: v })} />
                  <div><p className="small">OT rate</p><Seg label="OT rate" value={(it.ot_mult ?? 1.5) === 2 ? 'Double time' : 'Time and a half'} options={['Time and a half', 'Double time'] as const} disabled={locked} onChange={v => onChange({ ot_mult: v === 'Double time' ? 2 : 1.5 })} /></div>
                </>}
                <Num label="3t trucks" value={it.trucks_3t} disabled={locked} onChange={v => onChange({ trucks_3t: v })} />
                <Num label="10t trucks" value={it.trucks_10t} disabled={locked} onChange={v => onChange({ trucks_10t: v })} />
                <Num label="Ply sheets" value={it.ply_sheets} disabled={locked} onChange={v => onChange({ ply_sheets: v })} />
                <label className="small">LytaMesh
                  <select className="field" disabled={locked} value={it.containment === 'None' ? 'LytaMesh 2m' : it.containment} onChange={e => onChange({ containment: e.target.value })}>{CONTAINMENT.filter(c => c !== 'None').map(c => <option key={c}>{c}</option>)}</select></label>
                <Num label="LytaMesh m²" value={it.cont_m2} disabled={locked} onChange={v => onChange({ cont_m2: v })} />
                <Num label="Design $" prefix="$" value={it.design} disabled={locked} onChange={v => onChange({ design: v })} />
                <Num label="Engineering cert $" prefix="$" value={it.eng_cert} disabled={locked} onChange={v => onChange({ eng_cert: v })} />
                <Num label="Tonnes" value={it.tonnes} disabled={locked} onChange={v => onChange({ tonnes: v })} />
                <Num label="Hire weeks" value={it.hire_wks} disabled={locked} onChange={v => onChange({ hire_wks: v })} />
              </div>
              <p className="muted num" style={{ fontSize: 12, marginTop: 6 }}>
                Labour {money(p.labour)} · Hire {money(p.hire)}{it.tonnes ? ` (${it.tonnes} t × ${it.hire_wks ?? 0} wks)` : ''} · Trucks {money(p.transport)} · Ply {money(p.ply)} · LytaMesh {money(p.containment)} · Design and cert {money(p.design)}
              </p>
              {(it.install != null || it.total_hire != null || it.transport != null) && !it.build_hrs && !it.tonnes && <p className="small muted" style={{ marginTop: 4 }}>This item still carries typed dollar amounts from before. Enter hours and tonnes to price it from the crew and rates.</p>}
            </>
          ) : (
            <>
              <div className="qb-grid" style={{ marginTop: 10 }}>
                <Num label="Length m" value={it.length} disabled={locked} onChange={v => onChange({ length: v })} />
                <Num label="Height m" value={it.height} disabled={locked} onChange={v => onChange({ height: v })} />
                <Num label="Width m" value={it.width} disabled={locked} onChange={v => onChange({ width: v })} />
                {it.job_type === 'Loading Bay' && <Num label="Levels" value={it.levels ?? null} disabled={locked} onChange={v => onChange({ levels: v })} placeholder="1" />}
                <Num label="Hire wks" value={it.hire_wks} disabled={locked} onChange={v => onChange({ hire_wks: v })} />
              </div>
              {p.units > 0 && <p className="muted num" style={{ fontSize: 12, marginTop: 6 }}>Priced on {+p.units.toFixed(2)} {p.unit} ({jobBasisNote(it.job_type)}){it.job_type === 'Loading Bay' && (it.height ?? 0) > 4 ? `. Hire adds $2 per lin m per week for each 4 m band above the first 4 m` : ''}.</p>}
              <div className="qb-grid" style={{ marginTop: 10 }}>
                <div><p className="small">Hire priced by</p><Seg label="Hire priced by" value={it.hire_by} options={['Area', 'Tonnage'] as const} disabled={locked} onChange={v => onChange({ hire_by: v })} /></div>
                {it.hire_by === 'Tonnage' && <>
                  <Num label="Tonnes on hire" value={it.tonnes} disabled={locked} onChange={v => onChange({ tonnes: v })} />
                  <Num label="Rate $/tonne/wk" prefix="$" value={it.tonne_rate} disabled={locked} onChange={v => onChange({ tonne_rate: v })} placeholder={kind === 'estimate' ? 'Cost, rates card' : 'Rates card'} />
                </>}
              </div>
              <div className="qb-grid" style={{ marginTop: 10 }}>
                <label className="small">Containment
                  <select className="field" disabled={locked} value={it.containment} onChange={e => onChange({ containment: e.target.value })}>{CONTAINMENT.map(c => <option key={c}>{c}</option>)}</select></label>
                {it.containment !== 'None' && <Num label="Cont. m²" value={it.cont_m2} disabled={locked} onChange={v => onChange({ cont_m2: v })} />}
                <Num label="Ply sheets" value={it.ply_sheets} disabled={locked} onChange={v => onChange({ ply_sheets: v })} />
                <Num label="3t trucks" value={it.trucks_3t} disabled={locked} onChange={v => onChange({ trucks_3t: v })} />
                <Num label="10t trucks" value={it.trucks_10t} disabled={locked} onChange={v => onChange({ trucks_10t: v })} />
              </div>
              <label className="qb-check"><input type="checkbox" disabled={locked} checked={it.design_eng} onChange={e => onChange({ design_eng: e.target.checked })} /> Design and engineering</label>
              {it.design_eng && (
                <div className="qb-grid">
                  <Num label="Scaffold design $" prefix="$" value={it.design} disabled={locked} onChange={v => onChange({ design: v })} placeholder={kind === 'estimate' ? 'Cost, rates card' : 'Rates card'} />
                  <Num label="Engineering cert $" prefix="$" value={it.eng_cert} disabled={locked} onChange={v => onChange({ eng_cert: v })} placeholder={kind === 'estimate' ? 'Cost, rates card' : 'Rates card'} />
                </div>
              )}
              <details className="qb-details" open={!!(it.erect_mh || it.dismantle_mh)}>
                <summary>Man-hours (optional)</summary>
                <div className="qb-grid">
                  <Num label="Erect MH" value={it.erect_mh} disabled={locked} onChange={v => onChange({ erect_mh: v })} />
                  <Num label="Dismantle MH" value={it.dismantle_mh} disabled={locked} onChange={v => onChange({ dismantle_mh: v })} />
                  <Num label="Cost $/hr" prefix="$" value={it.mh_rate} disabled={locked} onChange={v => onChange({ mh_rate: v })} placeholder="Crew blended cost" />
                </div>
                <div style={{ marginTop: 8 }}><Seg label="Man-hours labour" value={it.mh_mode} options={['Greater of', 'Add to m²', 'Replace m²'] as const} disabled={locked} onChange={v => onChange({ mh_mode: v })} /></div>
                <p className="muted" style={{ fontSize: 12, marginTop: 6 }}>{it.mh_mode === 'Greater of' ? 'Uses the greater of the man-hour labour (hours × crew cost) and the m² labour.' : it.mh_mode === 'Add to m²' ? 'Adds man-hour labour on top of the m² labour.' : 'Man-hour labour replaces the m² labour for this item.'}</p>
                {!(it.erect_mh || it.dismantle_mh) && <Num label="Erect share of labour %" value={it.erect_share} disabled={locked} onChange={v => onChange({ erect_share: v ?? 50 })} hint="Splits labour into install and dismantle on the client schedule when no man-hours are entered." />}
              </details>
              {editor && (
                <details className="qb-details">
                  <summary>Adjust rates (optional) · {[it.adj_labour_m2, it.adj_3t, it.adj_10t, it.adj_ply].some(v => v != null) ? 'modified' : 'standard'}</summary>
                  <p className="muted" style={{ fontSize: 12, marginBottom: 6 }}>Costs, before overhead and profit. Leave blank to use the rates card cost. A value here overrides it for this item only.</p>
                  <div className="qb-grid">
                    <Num label="Labour cost $ per m²" prefix="$" value={it.adj_labour_m2} onChange={v => onChange({ adj_labour_m2: v })} />
                    <Num label="3t truck $" prefix="$" value={it.adj_3t} onChange={v => onChange({ adj_3t: v })} />
                    <Num label="10t truck $" prefix="$" value={it.adj_10t} onChange={v => onChange({ adj_10t: v })} />
                    <Num label="Ply $/sheet" prefix="$" value={it.adj_ply} onChange={v => onChange({ adj_ply: v })} />
                  </div>
                </details>
              )}
            </>
          )}

          <div style={{ marginTop: 10 }}>
            <p className="small">Other costs</p>
            {it.other.map(o => (
              <div key={o.key} className="qb-row">
                <input className="field" disabled={locked} value={o.label} placeholder="For example: EWP" onChange={e => onChange({ other: it.other.map(x => (x.key === o.key ? { ...x, label: e.target.value } : x)) })} aria-label="Other cost" />
                <Num label="" prefix="$" value={o.amount} disabled={locked} onChange={v => onChange({ other: it.other.map(x => (x.key === o.key ? { ...x, amount: v } : x)) })} />
                {!locked && <button type="button" className="btn" onClick={() => onChange({ other: it.other.filter(x => x.key !== o.key) })} aria-label="Remove cost">✕</button>}
              </div>
            ))}
            {!locked && <button type="button" className="chip" onClick={() => onChange({ other: [...it.other, { key: key(), label: '', amount: null }] })}>+ Add</button>}
          </div>

          {kind === 'quick' && <div className="qb-grid" style={{ marginTop: 10 }}>
            <Num label="Weekly hire thereafter $/wk" prefix="$" value={it.weekly_after} disabled={locked} onChange={v => onChange({ weekly_after: v })}
              hint={`Ongoing weekly rate once the ${it.hire_wks ?? 0}-week hire ends. Blank = ${money(p.weekly)}/wk (total hire ÷ weeks).`} /></div>}

          <div className="qb-item-foot small">
            {kind === 'estimate' && <span className="muted">Labour {money(p.labour)}{p.mh ? ` · ${p.mh.toFixed(1)} MH` : ''} · {p.area.toFixed(1)} m² face area</span>}
            <span style={{ marginLeft: 'auto', display: 'flex', gap: 8 }}>
              {!locked && <button type="button" className="chip" onClick={onCopy}>Copy item</button>}
              {!locked && onRemove && <button type="button" className="chip" onClick={onRemove}>Remove</button>}
            </span>
          </div>
        </>
      )}
    </div>
  )
}

/* ---------- inclusions / exclusions / clarifications ---------- */
function ListsSection({ doc, profile, locked, editor, onChange }: { doc: Doc; profile: string; locked: boolean; editor: boolean; onChange: (l: Doc['lists']) => void }) {
  const [open, setOpen] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const lists = doc.lists
  const names: [keyof Doc['lists'], string, string][] = [['inclusions', 'Inclusions', 'var(--ok)'], ['exclusions', 'Exclusions', 'var(--bad)'], ['clarifications', 'Clarifications', 'var(--muted)']]
  const upd = (k: keyof Doc['lists'], l: ListLine[]) => onChange({ ...lists, [k]: l })
  const load = async () => {
    const r = await supabase.from('quote_defaults').select('value').eq('key', `lists:${profile}`).maybeSingle()
    if (r.data?.value) { onChange(r.data.value as Doc['lists']); setNote(`Loaded the ${profile} default.`) } else setNote(`No ${profile} default saved yet.`)
  }
  const saveDefault = async () => {
    const r = await supabase.from('quote_defaults').upsert({ key: `lists:${profile}`, value: lists, updated_at: new Date().toISOString() })
    setNote(r.error ? r.error.message : `Saved as the ${profile} default.`)
  }
  return (
    <Section badge="02 · 03" title="INCLUSIONS, EXCLUSIONS & CLARIFICATIONS">
      <div className="qb-preset">
        <span><b>{profile}</b> scope preset</span>
        <span style={{ display: 'flex', gap: 8 }}>
          {!locked && <button type="button" className="btn" onClick={load}>Load {profile} default</button>}
          {editor && <button type="button" className="btn primary" onClick={saveDefault}>Save as {profile} default</button>}
        </span>
      </div>
      {note && <p className="small muted" role="status" style={{ marginTop: 6 }}>{note}</p>}
      <p className="muted small" style={{ margin: '8px 0' }}>Open each list to tick what applies, edit the wording, or add your own lines. Only ticked lines show on the quote.</p>
      {names.map(([k, label, color]) => (
        <div key={k} className="qb-list">
          <button type="button" className="qb-list-head" onClick={() => setOpen(open === k ? null : k)} aria-expanded={open === k}>
            <span style={{ color }} aria-hidden="true">●</span><b style={{ flex: 1, textAlign: 'left' }}>{label}</b>
            <span className="pill num">{lists[k].filter(l => l.on).length} OF {lists[k].length}</span><span aria-hidden="true">{open === k ? '▾' : '›'}</span>
          </button>
          {open === k && (
            <div style={{ padding: '6px 12px 12px' }}>
              {lists[k].map(l => (
                <div key={l.key} className="qb-row">
                  <input type="checkbox" disabled={locked} checked={l.on} onChange={e => upd(k, lists[k].map(x => (x.key === l.key ? { ...x, on: e.target.checked } : x)))} aria-label="Show on quote" style={{ width: 22, height: 22 }} />
                  <input className="field" disabled={locked} value={l.text} onChange={e => upd(k, lists[k].map(x => (x.key === l.key ? { ...x, text: e.target.value } : x)))} aria-label={`${label} line`} />
                  {!locked && <button type="button" className="btn" onClick={() => upd(k, lists[k].filter(x => x.key !== l.key))} aria-label="Remove line">✕</button>}
                </div>
              ))}
              {lists[k].length === 0 && <p className="muted small">No lines yet.</p>}
              {!locked && <button type="button" className="chip" onClick={() => upd(k, [...lists[k], { key: key(), text: '', on: true }])}>+ Add line</button>}
            </div>
          )}
        </div>
      ))}
    </Section>
  )
}
