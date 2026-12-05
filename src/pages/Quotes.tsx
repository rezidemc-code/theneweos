import { useEffect, useMemo, useState } from 'react'
import { supabase, type Role } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'
import { day, money } from '../lib/format'
import { go } from '../lib/route'

type Tab = 'quick' | 'rates' | 'estimate'
type Kind = 'quick' | 'estimate'
interface Me { id: string; name: string }
interface Card { id: string; name: string; client_id: string | null; is_standard: boolean; notes: string | null; clients?: { name: string } | null }
interface CardItem { id: string; card_id: string; category: string; description: string; unit: string; rate: number | null; sort: number }
interface QuoteRow {
  id: string; quote_no: string; kind: Kind; title: string; status: string; total: number; sent_on: string | null; created_at: string
  created_by: string | null; created_by_name: string | null; client_id: string; client_division_id: string | null; project_id: string | null
  scope: string | null; rate_card_id: string | null; clients?: { name: string } | null; projects?: { job_no: string } | null
}
interface Line { key: string; rate_card_item_id: string | null; category: string; description: string; unit: string; qty: number; rate: number; unit_cost: number | null }

const CATS = ['Scaffold', 'Labour', 'Hire', 'Transport', 'Other']
const STATUS: Record<string, { label: string; tone: string; icon: string }> = {
  quoting: { label: 'Draft', tone: 't-info', icon: '✎' },
  submitted: { label: 'Submitted', tone: 't-warn', icon: '◔' },
  won: { label: 'Won', tone: 't-ok', icon: '✓' },
  lost: { label: 'Lost', tone: 't-bad', icon: '✕' },
  on_hold: { label: 'On hold', tone: 't-info', icon: '‖' },
}
const isEditor = (r: Role | null) => r === 'admin' || r === 'management' || r === 'contract_admin'
const k = () => Math.random().toString(36).slice(2)

function StatusBadge({ s }: { s: string }) {
  const m = STATUS[s] ?? STATUS.quoting
  return <span className={`status ${m.tone}`}><span aria-hidden="true">{m.icon}</span>{m.label}</span>
}

export function QuotesPage({ tab, arg, role, me }: { tab?: string; arg?: string; role: Role | null; me: Me }) {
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
      {current === 'quick' && (arg ? <QuoteEditor kind="quick" quoteNo={arg} role={role} me={me} /> : <QuoteList kind="quick" role={role} me={me} />)}
      {current === 'estimate' && editor && (arg ? <QuoteEditor kind="estimate" quoteNo={arg} role={role} me={me} /> : <QuoteList kind="estimate" role={role} me={me} />)}
    </main>
  )
}

function QuoteList({ kind, role, me }: { kind: Kind; role: Role | null; me: Me }) {
  const [filter, setFilter] = useState('open')
  const q = useQuery<QuoteRow[]>(() => supabase.from('quotes').select('*, clients(name), projects(job_no)').eq('kind', kind).order('created_at', { ascending: false }), [kind])
  const rows = (q.data ?? []).filter(r => filter === 'all' || (filter === 'open' ? ['quoting', 'submitted', 'on_hold'].includes(r.status) : r.status === filter))
  const pipeline = (q.data ?? []).filter(r => ['quoting', 'submitted'].includes(r.status)).reduce((a, r) => a + Number(r.total), 0)
  const won = (q.data ?? []).filter(r => r.status === 'won').reduce((a, r) => a + Number(r.total), 0)
  const canCreate = isEditor(role) || (kind === 'quick' && role === 'supervisor')
  return (
    <>
      <div className="grid g3" style={{ marginBottom: 16 }}>
        <div className="card"><p className="muted small">Open {kind === 'quick' ? 'quick quotes' : 'estimates'}</p><div className="kpi num">{(q.data ?? []).filter(r => ['quoting', 'submitted'].includes(r.status)).length}</div></div>
        <div className="card"><p className="muted small">Open value</p><div className="kpi num">{money(pipeline)}</div></div>
        <div className="card"><p className="muted small">Won value</p><div className="kpi num t-ok">{money(won)}</div></div>
      </div>
      <div className="head">
        <div className="chips">{[['open', 'Open'], ['submitted', 'Submitted'], ['won', 'Won'], ['lost', 'Lost'], ['all', 'All']].map(([v, l]) =>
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

function QuoteEditor({ kind, quoteNo, role, me }: { kind: Kind; quoteNo: string; role: Role | null; me: Me }) {
  const isNew = quoteNo === 'new'
  const editor = isEditor(role)
  const [quote, setQuote] = useState<Partial<QuoteRow>>({ kind, status: 'quoting', title: '', scope: '' })
  const [lines, setLines] = useState<Line[]>([])
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState<{ tone: string; text: string } | null>(null)
  const [dirty, setDirty] = useState(false)
  const [view, setView] = useState<'edit' | 'client'>('edit')

  const clients = useQuery<{ id: string; name: string }[]>(() => supabase.from('clients').select('id,name').order('name'))
  const divisions = useQuery<{ id: string; client_id: string; name: string }[]>(() => supabase.from('client_divisions').select('id,client_id,name').order('name'))
  const projects = useQuery<{ id: string; job_no: string; name: string; client_id: string }[]>(() => supabase.from('projects').select('id,job_no,name,client_id').order('job_no'))
  const cards = useQuery<Card[]>(() => supabase.from('rate_cards').select('*').order('is_standard', { ascending: false }))
  const items = useQuery<CardItem[]>(() => supabase.from('rate_card_items').select('*').order('sort'))

  useEffect(() => {
    if (isNew) return
    supabase.from('quotes').select('*').eq('quote_no', quoteNo).single().then(async ({ data, error }) => {
      if (error || !data) { setMsg({ tone: 't-bad', text: `Quote ${quoteNo} not found.` }); return }
      setQuote(data)
      const li = await supabase.from('quote_items').select('*').eq('quote_id', data.id).order('line_no')
      setLines((li.data ?? []).map(x => ({ key: k(), rate_card_item_id: x.rate_card_item_id, category: x.category ?? 'Other', description: x.description, unit: x.unit ?? '', qty: Number(x.qty ?? 0), rate: Number(x.rate ?? 0), unit_cost: x.unit_cost == null ? null : Number(x.unit_cost) })))
    })
  }, [quoteNo, isNew])

  // Which rates card applies: the client's own card if it has one, otherwise the standard card
  const card = useMemo(() => {
    const all = cards.data ?? []
    return all.find(c => c.id === quote.rate_card_id) ?? all.find(c => c.client_id && c.client_id === quote.client_id) ?? all.find(c => c.is_standard)
  }, [cards.data, quote.rate_card_id, quote.client_id])
  const cardItems = (items.data ?? []).filter(i => i.card_id === card?.id)

  const mine = isNew || quote.created_by === me.id
  const locked = !(editor || (role === 'supervisor' && kind === 'quick' && mine && ['quoting', 'submitted'].includes(quote.status ?? 'quoting')))
  const showCost = kind === 'estimate' && editor

  const total = lines.reduce((a, l) => a + l.qty * l.rate, 0)
  const cost = lines.reduce((a, l) => a + l.qty * (l.unit_cost ?? 0), 0)
  const costed = lines.some(l => l.unit_cost != null)
  const margin = total - cost

  const set = (p: Partial<QuoteRow>) => { setQuote(q => ({ ...q, ...p })); setDirty(true) }
  const setLine = (key: string, p: Partial<Line>) => { setLines(ls => ls.map(l => (l.key === key ? { ...l, ...p } : l))); setDirty(true) }
  const addItem = (i: CardItem) => {
    const existing = lines.find(l => l.rate_card_item_id === i.id)
    if (existing) setLine(existing.key, { qty: existing.qty + 1 })
    else { setLines(ls => [...ls, { key: k(), rate_card_item_id: i.id, category: i.category, description: i.description, unit: i.unit, qty: 1, rate: Number(i.rate ?? 0), unit_cost: null }]); setDirty(true) }
  }
  const addBlank = () => { setLines(ls => [...ls, { key: k(), rate_card_item_id: null, category: 'Other', description: '', unit: 'each', qty: 1, rate: 0, unit_cost: null }]); setDirty(true) }

  const save = async (status?: string) => {
    if (!quote.client_id) { setMsg({ tone: 't-bad', text: 'Choose a client first.' }); return }
    if (!quote.title?.trim()) { setMsg({ tone: 't-bad', text: 'Give the quote a short title.' }); return }
    if (status === 'submitted' && lines.length === 0) { setMsg({ tone: 't-bad', text: 'Add at least one item before submitting.' }); return }
    setBusy(true); setMsg(null)
    const body = {
      kind, client_id: quote.client_id, client_division_id: quote.client_division_id || null, project_id: quote.project_id || null,
      title: quote.title.trim(), scope: quote.scope?.trim() || null, rate_card_id: card?.id ?? null, total,
      status: status ?? quote.status ?? 'quoting', updated_at: new Date().toISOString(),
      ...(status === 'submitted' && !quote.sent_on ? { sent_on: new Date().toISOString().slice(0, 10) } : {}),
      ...(isNew ? { created_by_name: me.name } : {}),
    }
    const res = isNew
      ? await supabase.from('quotes').insert(body).select('*').single()
      : await supabase.from('quotes').update(body).eq('id', quote.id!).select('*').single()
    if (res.error || !res.data) { setBusy(false); setMsg({ tone: 't-bad', text: res.error?.message ?? 'Could not save.' }); return }
    const id = res.data.id
    const del = await supabase.from('quote_items').delete().eq('quote_id', id)
    const ins = lines.length && !del.error ? await supabase.from('quote_items').insert(lines.map((l, i) => ({
      quote_id: id, line_no: i + 1, description: l.description || 'Item', category: l.category, unit: l.unit, qty: l.qty, rate: l.rate,
      amount: Math.round(l.qty * l.rate * 100) / 100, rate_card_item_id: l.rate_card_item_id, unit_cost: showCost ? l.unit_cost : null,
    }))) : { error: del.error }
    setBusy(false)
    if (ins.error) { setMsg({ tone: 't-bad', text: ins.error.message }); return }
    setQuote(res.data); setDirty(false)
    setMsg({ tone: 't-ok', text: status === 'submitted' ? `Submitted ${res.data.quote_no} for approval.` : `Saved ${res.data.quote_no}.` })
    if (isNew) go(`quotes/${kind}/${res.data.quote_no}`)
  }

  const clientDivs = (divisions.data ?? []).filter(d => d.client_id === quote.client_id)
  const clientProjects = (projects.data ?? []).filter(p => p.client_id === quote.client_id)
  const clientName = (clients.data ?? []).find(c => c.id === quote.client_id)?.name

  if (view === 'client') return (
    <ClientView quoteNo={quote.quote_no ?? 'Draft'} client={clientName} title={quote.title ?? ''} scope={quote.scope ?? ''} lines={lines} total={total} onBack={() => setView('edit')} />
  )

  return (
    <>
      <div className="head">
        <div>
          <a href={`#/quotes/${kind}`} className="muted small">← {kind === 'quick' ? 'Quick quotes' : 'Estimates'}</a>
          <h2 style={{ marginTop: 6 }} className="num">{isNew ? `New ${kind === 'quick' ? 'quick quote' : 'estimate'}` : quote.quote_no}</h2>
        </div>
        <div style={{ display: 'flex', gap: 8, alignItems: 'center', flexWrap: 'wrap' }}>
          {!isNew && <StatusBadge s={quote.status ?? 'quoting'} />}
          {dirty && <span className="pill">Unsaved changes</span>}
          {!isNew && <button className="btn" onClick={() => setView('client')}>Client view</button>}
        </div>
      </div>
      {msg && <div className={`card ${msg.tone}`} role="status" style={{ marginBottom: 16 }}>{msg.tone === 't-ok' ? '✓' : '✕'} {msg.text}</div>}

      <div className="grid g2">
        <div className="grid" style={{ alignContent: 'start' }}>
          <div className="card">
            <h3 style={{ marginBottom: 10 }}>1. Who is it for</h3>
            <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 10 }}>
              <label className="small">Client
                <select className="field" disabled={locked} value={quote.client_id ?? ''} onChange={e => set({ client_id: e.target.value, client_division_id: null, project_id: null, rate_card_id: null })}>
                  <option value="">Choose client</option>{(clients.data ?? []).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
                </select></label>
              <label className="small">Division
                <select className="field" disabled={locked || !quote.client_id} value={quote.client_division_id ?? ''} onChange={e => set({ client_division_id: e.target.value || null })}>
                  <option value="">No division</option>{clientDivs.map(d => <option key={d.id} value={d.id}>{d.name}</option>)}
                </select></label>
              <label className="small">Project (optional)
                <select className="field" disabled={locked || !quote.client_id} value={quote.project_id ?? ''} onChange={e => set({ project_id: e.target.value || null })}>
                  <option value="">New work, no project yet</option>{clientProjects.map(p => <option key={p.id} value={p.id}>{p.job_no} {p.name}</option>)}
                </select></label>
            </div>
          </div>
          <div className="card">
            <h3 style={{ marginBottom: 10 }}>2. What is the work</h3>
            <label className="small">Title<input className="field" disabled={locked} value={quote.title ?? ''} onChange={e => set({ title: e.target.value })} placeholder="For example: Extra lift on north face" maxLength={120} /></label>
            <label className="small" style={{ display: 'block', marginTop: 10 }}>Scope
              <textarea className="field" disabled={locked} rows={3} style={{ padding: 12, minHeight: 90, resize: 'vertical' }} value={quote.scope ?? ''} onChange={e => set({ scope: e.target.value })} placeholder="What is included, access, any exclusions" /></label>
          </div>
          <div className="card" style={{ padding: 0, overflowX: 'auto' }}>
            <div style={{ padding: '16px 18px 8px', display: 'flex', justifyContent: 'space-between', alignItems: 'center' }}>
              <h3>3. Items</h3>
              {!locked && kind === 'estimate' && <button className="btn" onClick={addBlank}>+ Blank line</button>}
            </div>
            <table>
              <thead><tr><th>Item</th><th>Qty</th><th>Unit</th><th style={{ textAlign: 'right' }}>Rate</th>{showCost && <th style={{ textAlign: 'right' }}>Unit cost</th>}<th style={{ textAlign: 'right' }}>Amount</th><th /></tr></thead>
              <tbody>
                {lines.map(l => (
                  <tr key={l.key}>
                    <td>{kind === 'estimate' && !locked
                      ? <input className="field" style={{ minHeight: 40 }} value={l.description} onChange={e => setLine(l.key, { description: e.target.value })} aria-label="Description" />
                      : <><b>{l.description}</b> <span className="muted small">{l.category}</span></>}</td>
                    <td><input className="field num" style={{ minHeight: 40, width: 90 }} type="number" min={0} step="any" disabled={locked} value={l.qty} onChange={e => setLine(l.key, { qty: Number(e.target.value) })} aria-label={`Quantity for ${l.description}`} /></td>
                    <td className="small">{kind === 'estimate' && !locked ? <input className="field" style={{ minHeight: 40, width: 80 }} value={l.unit} onChange={e => setLine(l.key, { unit: e.target.value })} aria-label="Unit" /> : l.unit}</td>
                    <td style={{ textAlign: 'right' }}>{kind === 'estimate' && !locked
                      ? <input className="field num" style={{ minHeight: 40, width: 110, textAlign: 'right' }} type="number" min={0} step="any" value={l.rate} onChange={e => setLine(l.key, { rate: Number(e.target.value) })} aria-label="Rate" />
                      : <span className="num">{l.rate ? money(l.rate) : <span className="t-warn">! Rate not set</span>}</span>}</td>
                    {showCost && <td style={{ textAlign: 'right' }}><input className="field num" style={{ minHeight: 40, width: 110, textAlign: 'right' }} type="number" min={0} step="any" disabled={locked} value={l.unit_cost ?? ''} placeholder="-" onChange={e => setLine(l.key, { unit_cost: e.target.value === '' ? null : Number(e.target.value) })} aria-label="Unit cost, internal" /></td>}
                    <td className="num" style={{ textAlign: 'right' }}><b>{money(l.qty * l.rate)}</b></td>
                    <td>{!locked && <button className="btn" style={{ minHeight: 40 }} onClick={() => { setLines(ls => ls.filter(x => x.key !== l.key)); setDirty(true) }} aria-label={`Remove ${l.description}`}>✕</button>}</td>
                  </tr>
                ))}
                {lines.length === 0 && <tr><td colSpan={showCost ? 7 : 6} className="muted small">No items yet. Tap items from the rates card to add them.</td></tr>}
              </tbody>
            </table>
          </div>
        </div>

        <div className="grid" style={{ alignContent: 'start', position: 'sticky', top: 120 }}>
          {!locked && (
            <div className="card">
              <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
                <h3>Add from rates card</h3><a className="muted small" href="#/quotes/rates">{card?.name ?? 'No card'}</a>
              </div>
              {CATS.map(cat => {
                const ci = cardItems.filter(i => i.category === cat)
                if (!ci.length) return null
                return (
                  <div key={cat} style={{ marginTop: 10 }}>
                    <p className="muted small" style={{ marginBottom: 6 }}>{cat}</p>
                    <div className="chips">{ci.map(i => (
                      <button key={i.id} className="chip" onClick={() => addItem(i)} title={i.rate == null ? 'Rate not set on the rates card' : undefined}>
                        + {i.description} <span className="num" style={{ marginLeft: 4 }}>{i.rate == null ? <span className="t-warn">! not set</span> : `${money(i.rate)}/${i.unit}`}</span>
                      </button>))}</div>
                  </div>
                )
              })}
              {cardItems.length === 0 && <p className="muted small">This rates card has no items yet.</p>}
            </div>
          )}
          <div className="card" style={{ borderColor: 'var(--acc)' }}>
            <p className="muted small">Quote total (ex GST)</p>
            <div className="kpi num">{money(total)}</div>
            {showCost && (
              <div className="list small" style={{ marginTop: 10 }}>
                <p className="muted small">Internal only, never shown to the client</p>
                <div><span className="muted">Cost</span><span className="num" style={{ marginLeft: 'auto' }}>{costed ? money(cost) : 'Not costed'}</span></div>
                <div><span className="muted">Margin</span><span className={`num ${costed ? (margin < 0 ? 't-bad' : 't-ok') : ''}`} style={{ marginLeft: 'auto' }}>
                  {costed ? `${money(margin)} · ${total ? Math.round((margin / total) * 100) : 0}%` : '-'}</span></div>
              </div>
            )}
            {!locked && (
              <div className="grid" style={{ gap: 8, marginTop: 14 }}>
                {kind === 'quick' && (isNew || quote.status === 'quoting')
                  ? <>
                    <button className="btn primary" disabled={busy} onClick={() => save('submitted')}>Submit for approval</button>
                    <button className="btn" disabled={busy} onClick={() => save('quoting')}>Save draft</button>
                  </>
                  : <button className="btn primary" disabled={busy || (!dirty && !isNew)} onClick={() => save()}>{busy ? 'Saving…' : 'Save'}</button>}
                {editor && !isNew && (
                  <div className="chips" style={{ marginTop: 6 }}>
                    {quote.status !== 'submitted' && <button className="chip" disabled={busy} onClick={() => save('submitted')}>Mark submitted</button>}
                    {quote.status !== 'won' && <button className="chip" disabled={busy} onClick={() => save('won')}>✓ Won</button>}
                    {quote.status !== 'lost' && <button className="chip" disabled={busy} onClick={() => save('lost')}>✕ Lost</button>}
                    {kind === 'quick' && <button className="chip" disabled={busy} onClick={async () => {
                      const r = await supabase.from('quotes').update({ kind: 'estimate' }).eq('id', quote.id!)
                      if (r.error) setMsg({ tone: 't-bad', text: r.error.message }); else go(`quotes/estimate/${quote.quote_no}`)
                    }}>Turn into estimate</button>}
                  </div>
                )}
              </div>
            )}
            {locked && <p className="muted small" style={{ marginTop: 10 }}>{STATUS[quote.status ?? 'quoting']?.label}. Only management can change it now.</p>}
          </div>
        </div>
      </div>
    </>
  )
}

function ClientView({ quoteNo, client, title, scope, lines, total, onBack }: { quoteNo: string; client?: string; title: string; scope: string; lines: Line[]; total: number; onBack: () => void }) {
  return (
    <>
      <div className="head no-print">
        <button className="btn" onClick={onBack}>← Back to editing</button>
        <button className="btn primary" onClick={() => print()}>Print or save PDF</button>
      </div>
      <div className="card print-sheet">
        <p className="muted small">Eire Total Access</p>
        <h1 style={{ margin: '6px 0' }}>Quotation <span className="num">{quoteNo}</span></h1>
        <p><b>{client}</b> · {title}</p>
        {scope && <p className="muted" style={{ whiteSpace: 'pre-wrap' }}>{scope}</p>}
        <table style={{ marginTop: 12 }}>
          <thead><tr><th>Item</th><th>Qty</th><th>Unit</th><th style={{ textAlign: 'right' }}>Rate</th><th style={{ textAlign: 'right' }}>Amount</th></tr></thead>
          <tbody>{lines.map(l => (
            <tr key={l.key}><td>{l.description}</td><td className="num">{l.qty}</td><td>{l.unit}</td><td className="num" style={{ textAlign: 'right' }}>{money(l.rate)}</td><td className="num" style={{ textAlign: 'right' }}>{money(l.qty * l.rate)}</td></tr>))}
          </tbody>
        </table>
        <p style={{ textAlign: 'right', marginTop: 12 }}><span className="muted">Total ex GST </span><b className="kpi num" style={{ fontSize: 26 }}>{money(total)}</b></p>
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
  const cards = useQuery<Card[]>(() => supabase.from('rate_cards').select('*, clients(name)').order('is_standard', { ascending: false }).order('name'), [tick])
  const items = useQuery<CardItem[]>(() => supabase.from('rate_card_items').select('*').order('sort'), [tick])
  const clients = useQuery<{ id: string; name: string }[]>(() => supabase.from('clients').select('id,name').order('name'))
  const card = (cards.data ?? []).find(c => c.id === sel) ?? (cards.data ?? [])[0]
  const ci = (items.data ?? []).filter(i => i.card_id === card?.id)
  const unset = ci.filter(i => i.rate == null).length
  const fail = (e: { message: string } | null) => { if (e) setMsg(e.message); else { setMsg(null); refresh() } }

  const update = async (id: string, p: Partial<CardItem>) => fail((await supabase.from('rate_card_items').update(p).eq('id', id)).error)
  const addItem = async () => card && fail((await supabase.from('rate_card_items').insert({ card_id: card.id, category: 'Other', description: 'New item', unit: 'each', rate: null, sort: ci.length + 1 })).error)
  const removeItem = async (id: string) => fail((await supabase.from('rate_card_items').delete().eq('id', id)).error)
  const newClientCard = async () => {
    const cl = (clients.data ?? []).find(c => c.id === newClient); if (!cl) return
    const std = (cards.data ?? []).find(c => c.is_standard)
    const r = await supabase.from('rate_cards').insert({ name: `${cl.name} rates`, client_id: cl.id }).select('id').single()
    if (r.error || !r.data) return fail(r.error)
    const base = (items.data ?? []).filter(i => i.card_id === std?.id)
    if (base.length) {
      const e = await supabase.from('rate_card_items').insert(base.map(({ category, description, unit, rate, sort }) => ({ card_id: r.data.id, category, description, unit, rate, sort })))
      if (e.error) return fail(e.error)
    }
    setSel(r.data.id); setNewClient(''); refresh()
  }

  return (
    <div className="grid" style={{ gridTemplateColumns: 'minmax(220px,1fr) 3fr' }}>
      <div className="grid" style={{ alignContent: 'start' }}>
        {(cards.data ?? []).map(c => (
          <button key={c.id} className="card click" style={{ textAlign: 'left', borderColor: card?.id === c.id ? 'var(--acc)' : undefined }} onClick={() => setSel(c.id)}>
            <h3>{c.name}</h3><p className="muted small">{c.is_standard ? 'Used when a client has no card of its own' : c.clients?.name}</p>
          </button>
        ))}
        {editor && (
          <div className="card">
            <p className="small" style={{ marginBottom: 6 }}>New client rates card</p>
            <select className="field" value={newClient} onChange={e => setNewClient(e.target.value)} aria-label="Client for new rates card">
              <option value="">Choose client</option>
              {(clients.data ?? []).filter(c => !(cards.data ?? []).some(x => x.client_id === c.id)).map(c => <option key={c.id} value={c.id}>{c.name}</option>)}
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
        <table>
          <thead><tr><th>Category</th><th>Item</th><th>Unit</th><th style={{ textAlign: 'right' }}>Rate (ex GST)</th>{editor && <th />}</tr></thead>
          <tbody>
            {CATS.flatMap(cat => ci.filter(i => i.category === cat)).concat(ci.filter(i => !CATS.includes(i.category))).map(i => editor ? (
              <tr key={i.id}>
                <td><select className="field" style={{ minHeight: 40 }} defaultValue={i.category} onChange={e => update(i.id, { category: e.target.value })} aria-label="Category">{CATS.map(c => <option key={c}>{c}</option>)}</select></td>
                <td><input className="field" style={{ minHeight: 40 }} defaultValue={i.description} onBlur={e => e.target.value !== i.description && update(i.id, { description: e.target.value })} aria-label="Item" /></td>
                <td><input className="field" style={{ minHeight: 40, width: 90 }} defaultValue={i.unit} onBlur={e => e.target.value !== i.unit && update(i.id, { unit: e.target.value })} aria-label="Unit" /></td>
                <td style={{ textAlign: 'right' }}><input className="field num" style={{ minHeight: 40, width: 120, textAlign: 'right', borderColor: i.rate == null ? 'var(--warn)' : undefined }} type="number" min={0} step="any" placeholder="Not set" defaultValue={i.rate ?? ''}
                  onBlur={e => { const v = e.target.value === '' ? null : Number(e.target.value); if (v !== i.rate) update(i.id, { rate: v }) }} aria-label={`Rate for ${i.description}`} /></td>
                <td><button className="btn" style={{ minHeight: 40 }} onClick={() => removeItem(i.id)} aria-label={`Remove ${i.description}`}>✕</button></td>
              </tr>
            ) : (
              <tr key={i.id}><td className="small muted">{i.category}</td><td>{i.description}</td><td>{i.unit}</td>
                <td className="num" style={{ textAlign: 'right' }}>{i.rate == null ? <span className="t-warn">! Not set</span> : money(i.rate)}</td></tr>
            ))}
            {ci.length === 0 && <tr><td colSpan={5} className="muted">No items on this card yet.</td></tr>}
          </tbody>
        </table>
      </div>
    </div>
  )
}
