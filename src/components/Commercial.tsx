import { useMemo, useState } from 'react'
import { supabase, type Role } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'
import { money } from '../lib/format'
import { blankDoc, blankItem, crewCalc, DEFAULT_AGREEMENT, DEFAULT_PROFIT, marginOnSell, OVERHEAD_PCT, type Doc, type Item, type LabourCost, layeredRates, priceItem, sellFrom } from '../lib/quoteCalc'
import { massMoves, onSite, type Request, type Load } from '../lib/yard'
import { ledger, tonneWeeks, type Claim } from '../lib/claims'
import { removeRow } from '../lib/safe'
import { Claims } from './Claims'

// Commercial control per project (AV, 6 Dec 2026), baselined on the project's main works quote.
// Budget = the main works quote's own cost build-up. Actuals = hours booked, material on site, trucks sent. Office only.
interface Quote { id: string; quote_no: string; title: string; status: string; total: number; kind: 'quick' | 'estimate'; revision: string; is_variation: boolean; doc: Doc }
interface Proj { id: string; job_no: string; name: string; client_id?: string; clients?: { id?: string; name?: string } | null; sites?: { name: string; town: string } | null; built_pct: number; main_quote_id?: string | null; contract_value: number | null; approved_variations: number | null }
const isEditor = (r: Role | null) => r === 'admin' || r === 'management' || r === 'contract_admin'
const TRUCK_CODE: Record<string, string> = { hiab_10t: 'truck_10t', truck_3t: 'truck_3t' }
const pct = (v: number | null) => (v == null || !isFinite(v) ? '-' : `${(v * 100).toFixed(1)}%`)

interface Cost { id: string; spent_on: string; category: string; supplier: string | null; ref: string | null; description: string; amount: number; created_by_name: string | null }
const COST_CAT: Record<string, string> = { design: 'Design and engineering', hire_in: 'Hire-in', subcontract: 'Subcontract', materials: 'Materials and consumables', transport: 'Transport (outside trucks)', labour: 'Labour hire', other: 'Other' }
export function Commercial({ project, role, me, onChanged }: { project: Proj; role: Role | null; me: { id: string; name: string }; onChanged: () => void }) {
  const [tick, setTick] = useState(0)
  const ok = isEditor(role)
  const none = () => Promise.resolve({ data: [], error: null })
  const quotes = useQuery<Quote[]>(() => ok ? supabase.from('quotes').select('id,quote_no,title,status,total,kind,revision,is_variation,doc').eq('project_id', project.id).order('created_at') : none(), [project.id, tick])
  const costs = useQuery<LabourCost[]>(() => ok ? supabase.from('labour_costs').select('agreement,agreement_name,classification,cost_hr,casual_cost_hr,period,flag') : none())
  const cards = useQuery<{ id: string; client_id: string | null; project_id: string | null; is_standard: boolean; agreement: string | null }[]>(() => ok ? supabase.from('rate_cards').select('id,client_id,project_id,is_standard,agreement') : none())
  const items = useQuery<{ card_id: string; code: string | null; rate: number | null; cost: number | null }[]>(() => ok ? supabase.from('rate_card_items').select('card_id,code,rate,cost').is('deleted_at', null) : none())
  const work = useQuery<{ kind: string; hours: number | null; value: number | null; priced: boolean }[]>(() => ok ? supabase.from('work_records').select('kind,hours,value,priced').is('deleted_at', null).eq('project_id', project.id) : none(), [project.id])
  const reqs = useQuery<Request[]>(() => ok ? supabase.from('material_requests').select('*, material_request_lines(*)').or(`project_id.eq.${project.id},to_project_id.eq.${project.id}`) : none(), [project.id])
  const stock = useQuery<{ code: string; unit_mass_kg: number | null }[]>(() => ok ? supabase.from('stock_items').select('code,unit_mass_kg') : none())
  const reqIds = (reqs.data ?? []).filter(r => r.kind === 'order' && r.project_id === project.id).map(r => r.id)
  const loads = useQuery<Load[]>(() => ok && reqIds.length ? supabase.from('dispatch_loads').select('*').in('request_id', reqIds) : none(), [reqIds.join()])
  const extra = useQuery<Cost[]>(() => ok ? supabase.from('project_costs').select('id,spent_on,category,supplier,ref,description,amount,created_by_name').eq('project_id', project.id).is('deleted_at', null).order('spent_on') : none(), [project.id, tick])
  const claims = useQuery<Claim[]>(() => ok ? supabase.from('claims').select('id,status,amount,approved_amount,paid_amount,due_date,deleted_at,lines,period_from,period_to').eq('project_id', project.id).is('deleted_at', null) : none(), [project.id, tick])
  const [busy, setBusy] = useState(false)

  const clientId = project.clients?.id ?? project.client_id ?? null
  const mainAgr: string = (quotes.data ?? []).find(q => q.id === project.main_quote_id)?.doc?.agreement ?? DEFAULT_AGREEMENT
  const rates = useMemo(() => layeredRates(cards.data ?? [], items.data ?? [], clientId, project.id, mainAgr), [cards.data, items.data, clientId, project.id, mainAgr])
  const all = quotes.data ?? []
  const main = all.find(q => q.id === project.main_quote_id) ?? null
  const variations = all.filter(q => q.is_variation)
  const approvedVar = variations.filter(q => q.status === 'won').reduce((a, q) => a + Number(q.total), 0)
  const pendingVar = variations.filter(q => q.status === 'submitted' || q.status === 'quoting')

  if (!ok) return null

  // Budget from the main works quote's own build-up
  const doc = main ? { ...blankDoc(), ...main.doc, items: (main.doc?.items ?? []).map((i: Item) => ({ ...blankItem(), ...i })) } : null
  const profit = doc?.profit ?? DEFAULT_PROFIT
  const margin = marginOnSell(profit) * 100 // quoted margin on sell, overhead counted as cost
  const crew = doc ? crewCalc(doc.crew, costs.data ?? [], doc.agreement ?? DEFAULT_AGREEMENT, profit) : null
  const priced = doc && main ? doc.items.map(i => priceItem(i, main.kind, rates, { profit, crewCostHr: crew?.cost ?? null })) : []
  const f = main?.kind === 'estimate' ? 1 / sellFrom(1, profit) : null // sell back to cost
  const sum = (k: 'labour' | 'hire' | 'transport' | 'design' | 'sundries' | 'other') => priced.reduce((a, p) => a + p[k], 0)
  const built = priced.reduce((a, p) => a + p.total, 0) > 0
  const budget = f == null || !built ? null : { labour: sum('labour') * f, hire: sum('hire') * f, transport: sum('transport') * f, other: (sum('design') + sum('sundries') + sum('other')) * f + doc!.sundries.reduce((a, s) => a + (s.amount ?? 0), 0) }
  const budgetMh = priced.reduce((a, p) => a + p.mh, 0)
  const hireWks = Math.max(0, ...(doc?.items ?? []).map(i => i.hire_wks ?? 0))
  const budgetTotal = budget ? budget.labour + budget.hire + budget.transport + budget.other : null

  // Actuals
  const hours = (work.data ?? []).reduce((a, w) => a + Number(w.hours ?? 0), 0)
  const crewCost = crew?.cost ?? null
  const labourActual = crewCost != null ? hours * crewCost : null
  const sMass = new Map((stock.data ?? []).map(s => [s.code, Number(s.unit_mass_kg ?? 0)]))
  const site = onSite(project.id, reqs.data ?? [], clientId ?? '')
  const kgOnSite = [...site.values()].reduce((a, m) => a + [...m].reduce((b, [c, n]) => b + n * (sMass.get(c) ?? 0), 0), 0)
  const hireCostT = rates.hire_tonnewk?.cost ?? null
  const hireNowWk = hireCostT != null ? (kgOnSite / 1000) * hireCostT : null
  const hireBudgetWk = budget && hireWks ? budget.hire / hireWks : null
  const todayIso = new Date().toLocaleDateString('en-CA')
  const tw = tonneWeeks(massMoves(project.id, reqs.data ?? [], sMass), todayIso)
  const hireActual = hireCostT != null ? tw * hireCostT : null
  const otherCosts = extra.data ?? []
  const otherActual = otherCosts.reduce((a, c) => a + Number(c.amount), 0)
  const hireBudget = budget?.hire ?? null
  const sentLoads = (loads.data ?? []).filter(l => l.dispatched_at)
  const missingTruck = sentLoads.some(l => rates[TRUCK_CODE[l.truck]]?.cost == null)
  const transportActual = sentLoads.reduce((a, l) => a + (rates[TRUCK_CODE[l.truck]]?.cost ?? 0), 0)

  // Position
  const contract = main ? Number(main.total) : 0
  const revised = contract + approvedVar
  const earned = revised * (project.built_pct / 100)
  const actualTotal = (labourActual ?? 0) + transportActual + (hireActual ?? 0) + otherActual
  const forecastCost = budgetTotal != null ? Math.max(budgetTotal, actualTotal + budgetTotal * (1 - project.built_pct / 100)) : null
  const led = ledger(claims.data ?? [], todayIso)
  const marginToDate = led.claimed ? (led.claimed - actualTotal * (1 + OVERHEAD_PCT / 100)) / led.claimed : null
  const forecastMargin = forecastCost != null && revised ? (revised - forecastCost * (1 + OVERHEAD_PCT / 100)) / revised : null
  const tone = forecastMargin == null ? 't-info' : forecastMargin >= margin / 100 - 0.0005 ? 't-ok' : forecastMargin >= 0 ? 't-warn' : 't-bad'
  const toneWord = forecastMargin == null ? 'No cost baseline' : tone === 't-ok' ? 'On quoted margin' : tone === 't-warn' ? 'Below quoted margin' : 'Forecast loss'
  const unpriced = (work.data ?? []).filter(w => w.kind !== 'contract' && !w.priced)
  const unpricedHrs = unpriced.reduce((a, w) => a + Number(w.hours ?? 0), 0)
  const unpricedSell = crewCost != null ? sellFrom(unpricedHrs * crewCost, profit) : null

  const setMain = async (id: string) => {
    setBusy(true)
    const q = all.find(x => x.id === id)
    await supabase.from('projects').update({ main_quote_id: id || null, contract_value: q ? Number(q.total) : project.contract_value, approved_variations: approvedVar }).eq('id', project.id)
    setBusy(false); setTick(t => t + 1); onChanged()
  }
  const sync = async () => { setBusy(true); await supabase.from('projects').update({ contract_value: contract, approved_variations: approvedVar }).eq('id', project.id); setBusy(false); onChanged() }
  const outOfSync = main && (Number(project.contract_value ?? 0) !== contract || Number(project.approved_variations ?? 0) !== approvedVar)

  const Row = ({ l, b, a, note }: { l: string; b: number | null; a: number | null; note?: string }) => (
    <tr><td>{l}{note && <div className="muted small">{note}</div>}</td><td className="num" style={{ textAlign: 'right' }}>{b == null ? '-' : money(b)}</td><td className="num" style={{ textAlign: 'right' }}>{a == null ? '-' : money(a)}</td>
      <td className="num" style={{ textAlign: 'right' }}>{b != null && a != null && b ? <span className={a > b ? 't-bad' : 't-ok'}>{a > b ? '▲' : '▼'} {pct(a / b)}</span> : '-'}</td></tr>)

  return (
    <div className="card">
      <div className="head" style={{ marginBottom: 8 }}>
        <div><h2>Commercial control</h2><p className="muted small">Office only. Budget is the main works quote's cost build-up. Actuals are hours booked, material on site and trucks sent.</p></div>
        <span className={`status ${tone}`}><span aria-hidden="true">{tone === 't-ok' ? '✓' : tone === 't-bad' ? '✕' : '!'}</span>{toneWord}</span>
      </div>
      <div style={{ display: 'flex', gap: 10, flexWrap: 'wrap', alignItems: 'end' }}>
        <label className="small" style={{ minWidth: 260 }}>Main works quote
          <select className="field" disabled={busy} value={project.main_quote_id ?? ''} onChange={e => setMain(e.target.value)}>
            <option value="">Choose the main works quote</option>
            {all.filter(q => !q.is_variation).map(q => <option key={q.id} value={q.id}>{q.quote_no} Rev {q.revision} · {q.title} · {money(Number(q.total))} · {q.status === 'won' ? 'won' : q.status}</option>)}
          </select></label>
        {main && <a className="btn" href={`#/quotes/${main.kind}/${main.quote_no}`} style={{ display: 'inline-flex', alignItems: 'center' }}>Open quote</a>}
        <a className="btn" href={`#/quotes/estimate/new/${project.id}`} style={{ display: 'inline-flex', alignItems: 'center' }}>+ Variation quote</a>
        {outOfSync && <button className="btn" disabled={busy} onClick={sync}>Update project contract value</button>}
      </div>
      {!main && <p className="muted small" style={{ marginTop: 10 }}>{all.length ? 'Pick the main works quote to set the budget.' : 'No quotes on this project yet. Price the main works first.'} A quote accepted online becomes the main works automatically.</p>}
      {main && <>
        {main.status !== 'won' && <p className="small t-warn" style={{ marginTop: 8 }}>! {main.quote_no} is not marked won yet. Figures are a forecast on the quote as priced.</p>}
        {main.kind === 'estimate' && !built && <p className="small t-warn" style={{ marginTop: 8 }}>! {main.quote_no} has a total but no priced items, so there is no cost budget yet. Open the quote and price its items.</p>}
        {main.kind === 'quick' && <p className="small t-warn" style={{ marginTop: 8 }}>! {main.quote_no} is a quick quote: it has prices but no cost build-up. Turn it into an estimate to get a budget.</p>}
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(150px,1fr))', gap: 10, marginTop: 12 }}>
          {([['Main works', money(contract)], ['Variations approved', money(approvedVar)], ['Variations pending', `${pendingVar.length} · ${money(pendingVar.reduce((a, q) => a + Number(q.total), 0))}`],
            ['Revised contract', money(revised)], [`Earned (${project.built_pct}% built)`, money(earned)], ['Claimed to date', money(led.claimed)], ['Actual cost to date', money(actualTotal)],
            ['Quoted margin on sell', `${margin.toFixed(1)}%`], ['Margin on claims to date', pct(marginToDate)], ['Forecast margin', pct(forecastMargin)]] as [string, string][]).map(([l, v]) =>
            <div key={l} style={{ background: 'var(--card2)', borderRadius: 12, padding: 12 }}><p className="muted small">{l}</p><div className="num" style={{ font: '700 20px Jost, sans-serif' }}>{v}</div></div>)}
        </div>
        {budget && <div style={{ overflowX: 'auto', marginTop: 12 }}><table className="small keep-table">
          <thead><tr><th>Cost</th><th style={{ textAlign: 'right' }}>Budget</th><th style={{ textAlign: 'right' }}>Actual to date</th><th style={{ textAlign: 'right' }}>Used</th></tr></thead>
          <tbody>
            <Row l="Labour" b={budget.labour} a={labourActual} note={`${hours.toFixed(1)} h booked${budgetMh ? ` of ${budgetMh.toFixed(1)} MH quoted` : ''}${crewCost != null ? ` at ${money(crewCost)}/h crew cost` : ', crew cost not set'}`} />
            <Row l="Transport" b={budget.transport} a={transportActual} note={`${sentLoads.length} truck${sentLoads.length === 1 ? '' : 's'} sent${missingTruck ? ', some truck costs not set on the rates card' : ''}`} />
            <Row l="Hire, to date" b={hireBudget} a={hireActual} note={`${tw.toFixed(2)} tonne weeks on site since the first delivery${hireCostT != null ? ` × ${money(hireCostT)} cost per tonne week` : ', hire cost not set on the rates card'}`} />
            <Row l="Design, sundries, other" b={budget.other} a={otherActual} note={`${otherCosts.length} cost${otherCosts.length === 1 ? '' : 's'} entered below`} />
            <tr><td>Hire, per week now</td><td className="num" style={{ textAlign: 'right' }}>{hireBudgetWk == null ? '-' : `${money(hireBudgetWk)}/wk`}</td>
              <td className="num" style={{ textAlign: 'right' }}>{hireNowWk == null ? '-' : `${money(hireNowWk)}/wk`}</td>
              <td className="muted" style={{ textAlign: 'right' }}>{(kgOnSite / 1000).toFixed(2)} t on site{hireCostT != null ? ` × ${money(hireCostT)}/t/wk` : ', hire cost not set'}</td></tr>
            <tr><td><b>Total</b></td><td className="num" style={{ textAlign: 'right' }}><b>{money(budgetTotal!)}</b></td><td className="num" style={{ textAlign: 'right' }}><b>{money(actualTotal)}</b></td><td /></tr>
            <tr><td colSpan={2} className="muted">Forecast final cost</td><td className="num" style={{ textAlign: 'right' }}><b>{forecastCost == null ? '-' : money(forecastCost)}</b></td><td /></tr>
          </tbody></table></div>}
        {unpriced.length > 0 && <div className="card t-warn" style={{ marginTop: 12 }}>
          ! {unpriced.length} variation or unsure work record{unpriced.length === 1 ? '' : 's'} not priced yet: {unpricedHrs.toFixed(1)} h{unpricedSell != null ? `, about ${money(unpricedSell)} at the quoted overhead and profit` : ''}. Price them as a variation quote so the work gets paid.
        </div>}
        <p className="muted small" style={{ marginTop: 8 }}>Margins are after the fixed 7% overhead. Forecast final cost is the greater of the budget, or cost to date plus the budget still to spend at {project.built_pct}% built. Labour and transport actuals use the main works quote's crew, agreement and rates card costs. Hire to date counts tonnes from the day material lands on site to the day it leaves.</p>
      </>}
      <OtherCosts projectId={project.id} costs={otherCosts} me={me} onChanged={() => setTick(t => t + 1)} />
      <Claims project={{ id: project.id, job_no: project.job_no, name: project.name, built_pct: project.built_pct, client_id: clientId, client_name: project.clients?.name ?? 'Client', site: project.sites ? `${project.sites.name}, ${project.sites.town}` : null, main_quote_id: project.main_quote_id }}
        quotes={all} perTonneWk={rates.hire_tonnewk?.rate ?? null} me={me} />
    </div>
  )
}

// Costs that no other screen records: design, hire-in, subcontract, materials, outside trucks, labour hire
function OtherCosts({ projectId, costs, me, onChanged }: { projectId: string; costs: Cost[]; me: { name: string }; onChanged: () => void }) {
  const blank = { spent_on: new Date().toLocaleDateString('en-CA'), category: 'design', supplier: '', ref: '', description: '', amount: '' }
  const [f, setF] = useState(blank)
  const [adding, setAdding] = useState(false)
  const [msg, setMsg] = useState<string | null>(null)
  const add = async () => {
    const r = await supabase.from('project_costs').insert({ project_id: projectId, spent_on: f.spent_on, category: f.category, supplier: f.supplier.trim() || null, ref: f.ref.trim() || null, description: f.description.trim(), amount: Number(f.amount), created_by_name: me.name })
    if (r.error) { setMsg(`✕ ${r.error.message}`); return }
    setF(blank); setAdding(false); setMsg(null); onChanged()
  }
  const remove = async (c: Cost) => { const r = await removeRow('project_costs', c.id); setMsg(r.error ? `✕ ${r.error.message}` : `✓ Removed ${c.description}. A manager can restore it from Change history.`); onChanged() }
  return <div style={{ marginTop: 16 }}>
    <div className="head"><div><h3>Other costs</h3><p className="muted small">Design, hire-in, subcontract, materials, outside trucks and labour hire, ex GST. Labour, yard hire and ETA trucks are worked out above.</p></div>
      {!adding && <button className="btn" onClick={() => setAdding(true)}>+ Add a cost</button>}</div>
    {adding && <div style={{ display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr))', alignItems: 'end', marginTop: 8 }}>
      <label className="small">Date<input className="field" type="date" value={f.spent_on} onChange={e => setF({ ...f, spent_on: e.target.value })} /></label>
      <label className="small">Type<select className="field" value={f.category} onChange={e => setF({ ...f, category: e.target.value })}>{Object.entries(COST_CAT).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <label className="small">What<input className="field" value={f.description} onChange={e => setF({ ...f, description: e.target.value })} /></label>
      <label className="small">Supplier<input className="field" value={f.supplier} onChange={e => setF({ ...f, supplier: e.target.value })} /></label>
      <label className="small">Their invoice or ref<input className="field" value={f.ref} onChange={e => setF({ ...f, ref: e.target.value })} /></label>
      <label className="small">Amount ex GST<input className="field num" type="number" min={0} step="0.01" value={f.amount} onChange={e => setF({ ...f, amount: e.target.value })} /></label>
      <div style={{ display: 'flex', gap: 8 }}><button className="btn primary" disabled={!f.description.trim() || !(Number(f.amount) >= 0) || f.amount === ''} onClick={add}>Save cost</button><button className="btn" onClick={() => { setAdding(false); setF(blank) }}>Cancel</button></div>
    </div>}
    {msg && <p className={`small ${msg.startsWith('✓') ? 't-ok' : 't-bad'}`} role="status" style={{ marginTop: 6 }}>{msg}</p>}
    {costs.length > 0 && <div className="list small" style={{ marginTop: 8 }}>
      {costs.map(c => <div key={c.id} style={{ alignItems: 'center' }}>
        <span className="num muted">{c.spent_on}</span><span><b>{c.description}</b> <span className="muted">{COST_CAT[c.category] ?? c.category}{c.supplier ? ` · ${c.supplier}` : ''}{c.ref ? ` · ${c.ref}` : ''}</span></span>
        <span className="num" style={{ marginLeft: 'auto' }}>{money(Number(c.amount))}</span>
        <button className="btn" aria-label={`Remove ${c.description}`} onClick={() => remove(c)}>✕</button>
      </div>)}
    </div>}
  </div>
}
