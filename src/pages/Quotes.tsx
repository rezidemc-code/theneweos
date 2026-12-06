import { useState } from 'react'
import { supabase, type Role } from '../lib/supabase'
import { removeRow } from '../lib/safe'
import { useQuery } from '../lib/useQuery'
import { day, money } from '../lib/format'
import { go } from '../lib/route'
import { QuoteBuilder, MarginSlider } from './QuoteBuilder'
import { FIXED_SELL, sellFrom, OVERHEAD_PCT } from '../lib/quoteCalc'

type Tab = 'quick' | 'rates' | 'estimate'
type Kind = 'quick' | 'estimate'
interface Me { id: string; name: string }
interface Card { id: string; name: string; client_id: string | null; project_id: string | null; is_standard: boolean; notes: string | null; profit_pct: number; clients?: { name: string } | null; projects?: { job_no: string; name: string } | null }
interface CardItem { id: string; card_id: string; category: string; code: string | null; description: string; unit: string; rate: number | null; cost: number | null; sort: number }
interface QuoteRow {
  id: string; quote_no: string; kind: Kind; title: string; status: string; total: number; sent_on: string | null; created_at: string
  created_by: string | null; created_by_name: string | null; client_id: string; client_division_id: string | null; project_id: string | null
  scope: string | null; rate_card_id: string | null; clients?: { name: string } | null; projects?: { job_no: string } | null
}

const CATS = ['Crew', 'Estimating', 'Scaffold', 'Labour', 'Hire', 'Transport', 'Other']
const STATUS: Record<string, { label: string; tone: string; icon: string }> = {
  quoting: { label: 'Draft', tone: 't-info', icon: '✎' },
  office_review: { label: 'With the office', tone: 't-warn', icon: '!' },
  submitted: { label: 'Submitted', tone: 't-warn', icon: '◔' },
  won: { label: 'Won', tone: 't-ok', icon: '✓' },
  lost: { label: 'Lost', tone: 't-bad', icon: '✕' },
  on_hold: { label: 'On hold', tone: 't-info', icon: '‖' },
}
const isEditor = (r: Role | null) => r === 'admin' || r === 'management' || r === 'contract_admin'

function StatusBadge({ s }: { s: string }) {
  const m = STATUS[s] ?? STATUS.quoting
  return <span className={`status ${m.tone}`}><span aria-hidden="true">{m.icon}</span>{m.label}</span>
}

export function QuotesPage({ tab, arg, projectId, role, me }: { tab?: string; arg?: string; projectId?: string; role: Role | null; me: Me }) {
  const editor = isEditor(role)
  const tabs: [Tab, string, string][] = [
    ['quick', 'Quick Quote', 'Fast price on site, for supervisors'],
    ['rates', 'Rates Card', 'The rates every quote is built from'],
    ...(editor ? [['estimate', 'Estimate', 'Full estimate with costs and margin'] as [Tab, string, string]] : []),
  ]
  const current: Tab = (tabs.find(t => t[0] === tab)?.[0]) ?? (editor ? 'estimate' : 'quick')
  return (
    <main>
      <div className="head"><h1>Quotes</h1></div>
      <div className="grid g3" role="tablist" aria-label="Quotes" style={{ marginBottom: 20 }}>
        {tabs.map(([key, label, sub]) => (
          <a key={key} role="tab" aria-selected={current === key} href={`#/quotes/${key}`}
            className="card click" style={{ padding: 16, borderColor: current === key ? 'var(--acc)' : undefined, boxShadow: current === key ? 'var(--glow)' : undefined }}>
            <h2>{label}</h2><p className="muted small">{sub}</p>
          </a>
        ))}
      </div>
      {current === 'rates' && <RatesCard editor={editor} />}
      {current === 'quick' && (arg ? <QuoteBuilder kind="quick" quoteNo={arg} projectId={projectId} role={role} me={me} /> : <QuoteList kind="quick" role={role} me={me} />)}
      {current === 'estimate' && editor && (arg ? <QuoteBuilder kind="estimate" quoteNo={arg} projectId={projectId} role={role} me={me} /> : <QuoteList kind="estimate" role={role} me={me} />)}
    </main>
  )
}

function QuoteList({ kind, role, me }: { kind: Kind; role: Role | null; me: Me }) {
  const [filter, setFilter] = useState('open')
  const q = useQuery<QuoteRow[]>(() => supabase.from('quotes').select('*, clients(name), projects(job_no)').eq('kind', kind).order('created_at', { ascending: false }), [kind])
  const rows = (q.data ?? []).filter(r => filter === 'all' || (filter === 'open' ? ['quoting', 'office_review', 'submitted', 'on_hold'].includes(r.status) : r.status === filter))
  const pipeline = (q.data ?? []).filter(r => ['quoting', 'office_review', 'submitted'].includes(r.status)).reduce((a, r) => a + Number(r.total), 0)
  const won = (q.data ?? []).filter(r => r.status === 'won').reduce((a, r) => a + Number(r.total), 0)
  const canCreate = isEditor(role) || (kind === 'quick' && role === 'supervisor')
  return (
    <>
      <div className="grid g3" style={{ marginBottom: 16 }}>
        <div className="card"><p className="muted small">Open {kind === 'quick' ? 'quick quotes' : 'estimates'}</p><div className="kpi num">{(q.data ?? []).filter(r => ['quoting', 'office_review', 'submitted'].includes(r.status)).length}</div></div>
        <div className="card"><p className="muted small">Open value</p><div className="kpi num">{money(pipeline)}</div></div>
        <div className="card"><p className="muted small">Won value</p><div className="kpi num t-ok">{money(won)}</div></div>
      </div>
      <div className="head">
        <div className="chips">{[['open', 'Open'], ['office_review', 'With the office'], ['submitted', 'Submitted'], ['won', 'Won'], ['lost', 'Lost'], ['all', 'All']].map(([v, l]) =>
          <button key={v} className={`chip ${filter === v ? 'on' : ''}`} aria-pressed={filter === v} onClick={() => setFilter(v)}>{l}</button>)}</div>
        {canCreate && <a className="btn primary" style={{ display: 'inline-flex', alignItems: 'center' }} href={`#/quotes/${kind}/new`}>+ New {kind === 'quick' ? 'quick quote' : 'estimate'}</a>}
      </div>
      {q.error && <div className="card">Could not load: {q.error}</div>}
      <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
        <table>
          <thead><tr><th>Quote</th><th>Client</th><th>Title</th><th>By</th><th>Date</th><th style={{ textAlign: 'right' }}>Total</th><th>Status</th></tr></thead>
          <tbody>
            {rows.map(r => (
              <tr key={r.id} className="row" onClick={() => go(`quotes/${kind}/${r.quote_no}`)}>
                <td className="num"><a href={`#/quotes/${kind}/${r.quote_no}`}><b>{r.quote_no}</b></a></td>
                <td>{r.clients?.name}</td><td>{r.title}{r.projects && <span className="muted small num"> · Job {r.projects.job_no}</span>}</td>
                <td className="small">{r.created_by === me.id ? 'You' : r.created_by_name ?? '-'}</td>
                <td className="num small">{day(r.sent_on ?? r.created_at)}</td>
                <td className="num" style={{ textAlign: 'right' }}>{money(r.total)}</td>
                <td><StatusBadge s={r.status} /></td>
              </tr>
            ))}
            {!q.loading && rows.length === 0 && <tr><td colSpan={7} className="muted">Nothing here yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </>
  )
}

function RatesCard({ editor }: { editor: boolean }) {
  const [tick, setTick] = useState(0)
  const refresh = () => setTick(t => t + 1)
  const [sel, setSel] = useState<string | null>(null)
  const [msg, setMsg] = useState<string | null>(null)
  const [newClient, setNewClient] = useState('')
  const cards = useQuery<Card[]>(() => supabase.from('rate_cards').select('*, clients(name), projects(job_no,name)').order('is_standard', { ascending: false }).order('name'), [tick])
  const items = useQuery<CardItem[]>(() => supabase.from('rate_card_items').select('*').is('deleted_at', null).order('sort'), [tick])
  const clients = useQuery<{ id: string; name: string }[]>(() => supabase.from('clients').select('id,name').order('name'))
  const card = (cards.data ?? []).find(c => c.id === sel) ?? (cards.data ?? [])[0]
  const ci = (items.data ?? []).filter(i => i.card_id === card?.id)
  const unset = ci.filter(i => i.rate == null).length
  const [profitDraft, setProfitDraft] = useState<number | null>(null)
  const cardProfit = Number(card?.profit_pct ?? 18)
  const profit = profitDraft ?? cardProfit
  const rateOf = (cost: number, p = cardProfit) => Math.round(sellFrom(cost, p) * 100) / 100
  const drift = ci.filter(i => i.cost != null && !FIXED_SELL.has(i.code ?? '') && i.rate !== rateOf(Number(i.cost))).length
  const noCost = ci.filter(i => i.cost == null).length
  // Every rate with a cost becomes cost + 7% overhead + profit (AV, 6 Dec 2026)
  const setFromCost = async () => {
    if (!card) return
    const e = await supabase.from('rate_cards').update({ profit_pct: profit }).eq('id', card.id)
    if (e.error) return fail(e.error)
    for (const i of ci.filter(x => x.cost != null && !FIXED_SELL.has(x.code ?? ''))) {
      const r = await supabase.from('rate_card_items').update({ rate: rateOf(Number(i.cost), profit) }).eq('id', i.id)
      if (r.error) return fail(r.error)
    }
    setProfitDraft(null); refresh()
  }
  const fail = (e: { message: string } | null) => { if (e) setMsg(e.message); else { setMsg(null); refresh() } }

  const update = async (id: string, p: Partial<CardItem>) => fail((await supabase.from('rate_card_items').update(p).eq('id', id)).error)
  const addItem = async () => card && fail((await supabase.from('rate_card_items').insert({ card_id: card.id, category: 'Other', description: 'New item', unit: 'each', rate: null, sort: ci.length + 1 })).error)
  const removeItem = async (id: string) => fail((await removeRow('rate_card_items', id)).error)
  const newClientCard = async () => {
    const cl = (clients.data ?? []).find(c => c.id === newClient); if (!cl) return
    const std = (cards.data ?? []).find(c => c.is_standard)
    const r = await supabase.from('rate_cards').insert({ name: `${cl.name} rates`, client_id: cl.id }).select('id').single()
    if (r.error || !r.data) return fail(r.error)
    const base = (items.data ?? []).filter(i => i.card_id === std?.id)
    if (base.length) {
      const e = await supabase.from('rate_card_items').insert(base.map(({ category, code, description, unit, rate, cost, sort }) => ({ card_id: r.data.id, category, code, description, unit, rate, cost, sort })))
      if (e.error) return fail(e.error)
    }
    setSel(r.data.id); setNewClient(''); refresh()
  }

  return (
    <div className="grid" style={{ gridTemplateColumns: 'minmax(220px,1fr) 3fr' }}>
      <div className="grid" style={{ alignContent: 'start' }}>
        {(cards.data ?? []).map(c => (
          <button key={c.id} className="card click" style={{ textAlign: 'left', borderColor: card?.id === c.id ? 'var(--acc)' : undefined }} onClick={() => { setSel(c.id); setProfitDraft(null) }}>
            <h3>{c.name}</h3><p className="muted small">{c.is_standard ? 'Used when a client has no card of its own' : c.projects ? `Project rates · Job ${c.projects.job_no}` : c.clients?.name}</p>
          </button>
        ))}
        {editor && (
          <div className="card">
            <p className="small" style={{ marginBottom: 6 }}>New client rates card</p>
            <select className="field" value={newClient} onChange={e => setNewClient(e.target.value)} aria-label="Client for new rates card">
              <option value="">Choose client</option>
              {(clients.data ?? []).filter(c => !(cards.data ?? []).some(x => x.client_id === c.id && !x.project_id)).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
            </select>
            <button className="btn" style={{ marginTop: 8, width: '100%' }} disabled={!newClient} onClick={newClientCard}>Create from standard rates</button>
          </div>
        )}
      </div>
      <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
        <div style={{ padding: '16px 18px', display: 'flex', justifyContent: 'space-between', alignItems: 'center', gap: 12, flexWrap: 'wrap' }}>
          <div><h2>{card?.name ?? 'Rates card'}</h2>{card?.notes && <p className="muted small">{card.notes}</p>}</div>
          <div style={{ display: 'flex', gap: 8, alignItems: 'center' }}>
            {unset > 0 && <span className="status t-warn"><span aria-hidden="true">!</span>{unset} rate{unset === 1 ? '' : 's'} not set</span>}
            {editor && <button className="btn" onClick={addItem}>+ Add item</button>}
          </div>
        </div>
        {msg && <p className="small t-bad" role="alert" style={{ padding: '0 18px' }}>✕ {msg}</p>}
        {editor && card && <div style={{ padding: '0 18px 14px', display: 'flex', gap: 14, alignItems: 'end', flexWrap: 'wrap' }}>
          <div style={{ flex: '1 1 320px' }}><MarginSlider value={profit} onChange={setProfitDraft} /></div>
          <button className="btn primary" onClick={setFromCost} disabled={profit === cardProfit && drift === 0}>Set rates from cost at {OVERHEAD_PCT}% + {profit}%</button>
          <p className="muted small" style={{ flexBasis: '100%' }}>Rate = cost + {OVERHEAD_PCT}% overhead + {cardProfit}% profit, all on cost. A rate with a cost is worked out, not typed; change the cost or the profit.
            {drift > 0 && <span className="t-warn"> ! {drift} rate{drift === 1 ? '' : 's'} not yet at this setting.</span>}
            {noCost > 0 && <span className="t-warn"> ! {noCost} item{noCost === 1 ? ' has' : 's have'} no cost, so the rate is typed by hand.</span>}</p>
        </div>}
        <table>
          <thead><tr><th>Category</th><th>Item</th><th>Unit</th><th style={{ textAlign: 'right' }}>{editor ? 'Charge-out rate (ex GST)' : 'Rate (ex GST)'}</th>{editor && <th style={{ textAlign: 'right' }}>Cost, internal</th>}{editor && <th />}</tr></thead>
          <tbody>
            {CATS.flatMap(cat => ci.filter(i => i.category === cat)).concat(ci.filter(i => !CATS.includes(i.category))).map(i => editor ? (
              <tr key={i.id}>
                <td><select className="field" style={{ minHeight: 40 }} defaultValue={i.category} onChange={e => update(i.id, { category: e.target.value })} aria-label="Category">{CATS.map(c => <option key={c}>{c}</option>)}</select></td>
                <td><input className="field" style={{ minHeight: 40 }} defaultValue={i.description} onBlur={e => e.target.value !== i.description && update(i.id, { description: e.target.value })} aria-label="Item" /></td>
                <td><input className="field" style={{ minHeight: 40, width: 90 }} defaultValue={i.unit} onBlur={e => e.target.value !== i.unit && update(i.id, { unit: e.target.value })} aria-label="Unit" /></td>
                <td style={{ textAlign: 'right' }}>
                  <input key={`r${i.id}${i.rate}`} className="field num" style={{ minHeight: 40, width: 120, textAlign: 'right', borderColor: i.rate == null ? 'var(--warn)' : undefined }} type="number" min={0} step="any" placeholder="Not set" defaultValue={i.rate ?? ''}
                    onBlur={e => { const v = e.target.value === '' ? null : Number(e.target.value); if (v !== i.rate) update(i.id, { rate: v }) }} aria-label={`Charge-out rate for ${i.description}`} />
                  {i.cost != null && FIXED_SELL.has(i.code ?? '') && <div className="small muted">Fixed sell, estimates use it as is</div>}
                  {i.cost != null && !FIXED_SELL.has(i.code ?? '') && i.rate !== rateOf(Number(i.cost)) && <div className="small t-warn">! Estimates use cost: {money(rateOf(Number(i.cost)))} at {cardProfit}% <button className="btn" style={{ minHeight: 48 }} onClick={() => update(i.id, { rate: rateOf(Number(i.cost)) })}>Use</button></div>}
                  {i.cost == null && i.rate != null && <div className="small muted">No cost: estimates use this sell</div>}</td>
                <td style={{ textAlign: 'right' }}><input key={`c${i.id}${i.cost}`} className="field num" style={{ minHeight: 40, width: 110, textAlign: 'right' }} type="number" min={0} step="any" placeholder="-" defaultValue={i.cost ?? ''}
                  onBlur={e => { const v = e.target.value === '' ? null : Number(e.target.value); if (v !== i.cost) update(i.id, v == null ? { cost: null } : FIXED_SELL.has(i.code ?? '') ? { cost: v } : { cost: v, rate: rateOf(v) }) }} aria-label={`Internal cost for ${i.description}`} /></td>
                <td><button className="btn" style={{ minHeight: 40 }} onClick={() => removeItem(i.id)} aria-label={`Remove ${i.description}`}>✕</button></td>
              </tr>
            ) : (
              <tr key={i.id}><td className="small muted">{i.category}</td><td>{i.description}</td><td>{i.unit}</td>
                <td className="num" style={{ textAlign: 'right' }}>{i.rate == null ? <span className="t-warn">! Not set</span> : money(i.rate)}</td></tr>
            ))}
            {ci.length === 0 && <tr><td colSpan={5} className="muted">No items on this card yet.</td></tr>}
          </tbody>
        </table>
        {editor && <LabourCosts profit={cardProfit} />}
      </div>
    </div>
  )
}

// Labour cost per hour by agreement (AV, 6 Dec 2026), read-only, from the scaffolder rates workbook.
function LabourCosts({ profit }: { profit: number }) {
  const rows = useQuery<{ agreement: string; agreement_name: string; classification: string; cost_hr: number; casual_cost_hr: number | null; period: string | null; flag: string | null }[]>(
    () => supabase.from('labour_costs').select('agreement,agreement_name,classification,cost_hr,casual_cost_hr,period,flag').order('agreement'))
  const CL = ['Basic Scaffolder', 'Intermediate Scaffolder', 'Advanced Scaffolder', 'Leading Hand', 'Supervisor']
  const ags = [...new Map((rows.data ?? []).map(r => [r.agreement, r])).values()]
  const cell = (a: string, c: string) => (rows.data ?? []).find(r => r.agreement === a && r.classification === c)
  return (
    <div style={{ padding: 18, borderTop: '1px solid var(--line)' }}>
      <h3>Labour cost and charge-out per hour</h3>
      <p className="muted small">From the scaffolder rates workbook. Permanent roster-blend cost, with the charge-out at cost + {OVERHEAD_PCT}% overhead + {profit}% profit underneath. Metro quotes use EA or EBA. Same for every project.</p>
      <div style={{ overflowX: 'auto', marginTop: 8 }}><table className="small">
        <thead><tr><th>Agreement</th>{CL.map(c => <th key={c} style={{ textAlign: 'right' }}>{c}</th>)}</tr></thead>
        <tbody>{ags.map(a => <tr key={a.agreement}>
          <td><b>{a.agreement_name}</b>{['EA', 'EBA'].includes(a.agreement) && <div className="t-ok">✓ Metro</div>}<div className="muted">{a.period}</div>{a.flag && <div className="t-warn">! {a.flag}</div>}</td>
          {CL.map(c => { const x = cell(a.agreement, c); return <td key={c} className="num" style={{ textAlign: 'right' }}>{x ? <>{money(Number(x.cost_hr))}<div className="muted">sells {money(sellFrom(Number(x.cost_hr), profit))}</div></> : <span className="muted">-</span>}</td> })}
        </tr>)}</tbody>
      </table></div>
    </div>
  )
}
