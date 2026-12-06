import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'
import { money } from '../lib/format'
import { OPEN, PRIORITIES, SCOPES, today, short, type BdJob, type Scope } from '../lib/bd'

// Business strategy: its own BD subsection, laid out like the current BD register's Strategy view.
// One page per register (Metro, Ropes, Regional) plus Corporate, across all divisions.
type Person = { id: string; full_name: string | null }
type Item = { id: string; scope: Scope; kind: Kind; data: Record<string, unknown>; created_at: string }
type Kind = 'goal' | 'target' | 'milestone' | 'contact'
type ColType = 'text' | 'date' | 'owner' | 'status' | 'client' | 'priority' | 'check' | 'calc'
type Col = { k: string; label: string; type: ColType; wide?: boolean; calc?: (d: Record<string, unknown>) => string }

const GOAL_STATUS = ['Not started', 'On track', 'At risk', 'Done'] as const
const STATUS_TONE: Record<string, [string, string]> = { 'Not started': ['', '○'], 'On track': ['ok', '●'], 'At risk': ['warn', '!'], Done: ['ok', '✓'] }
const APPROACH_HINT: Record<Scope, string> = {
  Metro: 'How the Metro division will win work: markets, sectors, regions, what sets ETA apart, and what we will stop doing.',
  Ropes: 'How the Ropes division will win work: markets, sectors, regions, what sets ETA apart, and what we will stop doing.',
  Regional: 'How the Regional division will win work: markets, sectors, regions, what sets ETA apart, and what we will stop doing.',
  Corporate: 'How ETA wins at group and corporate level, across all divisions: markets, sectors, regions, what sets ETA apart, and what we will stop doing.',
}
const dd = (d: unknown) => typeof d === 'string' && d ? new Date(d + 'T00:00:00').toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: '2-digit' }) : ''

export function BdStrategy({ scope, jobs, people }: { scope: Scope; jobs: BdJob[]; people: Person[] }) {
  const [tick, setTick] = useState(0)
  const refresh = () => setTick(t => t + 1)
  const head = useQuery<{ scope: Scope; responsible_id: string | null; approach: string; updated_at: string; updated_by: string | null } | null>(() => supabase.from('bd_strategy').select('*').eq('scope', scope).maybeSingle(), [scope, tick])
  const itemsQ = useQuery<Item[]>(() => supabase.from('bd_strategy_items').select('id,scope,kind,data,created_at').eq('scope', scope).order('created_at'), [scope, tick])
  const clients = useQuery<{ id: string; name: string }[]>(() => supabase.from('clients').select('id,name').order('name'), [])
  const [approach, setApproach] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  useEffect(() => { setApproach(head.data?.approach ?? '') }, [head.data?.approach, scope])

  const items = itemsQ.data ?? []
  const of = (k: Kind) => items.filter(x => x.kind === k)
  const scoped = scope === 'Corporate' ? jobs : jobs.filter(j => j.division === scope)
  const name = (id: unknown) => people.find(p => p.id === id)?.full_name ?? ''
  const clientName = (id: unknown) => clients.data?.find(c => c.id === id)?.name ?? ''

  const saveHead = async (p: { responsible_id?: string | null; approach?: string }) => {
    const r = await supabase.from('bd_strategy').update(p).eq('scope', scope)
    setMsg(r.error ? `✕ ${r.error.message}` : '✓ Saved'); refresh()
  }
  const add = async (kind: Kind) => {
    const blank: Record<Kind, Record<string, unknown>> = { goal: { status: 'Not started' }, target: {}, milestone: { done: false }, contact: {} }
    const r = await supabase.from('bd_strategy_items').insert({ scope, kind, data: blank[kind] })
    if (r.error) setMsg(`✕ ${r.error.message}`); refresh()
  }
  const update = async (it: Item, k: string, v: unknown) => {
    const r = await supabase.from('bd_strategy_items').update({ data: { ...it.data, [k]: v } }).eq('id', it.id)
    if (r.error) setMsg(`✕ ${r.error.message}`); refresh()
  }
  const remove = async (it: Item) => {
    const r = await supabase.from('bd_strategy_items').delete().eq('id', it.id)
    if (r.error) setMsg(`✕ ${r.error.message}`); refresh()
  }

  // Tiles
  const goals = of('goal')
  const good = goals.filter(g => g.data.status === 'On track' || g.data.status === 'Done').length
  const risk = goals.filter(g => g.data.status === 'At risk').length
  const t = today()
  const nextMs = of('milestone').filter(m => !m.data.done && typeof m.data.on_date === 'string' && m.data.on_date)
    .sort((a, b) => String(a.data.on_date).localeCompare(String(b.data.on_date)))
  const upcoming = nextMs.find(m => String(m.data.on_date) >= t) ?? nextMs[0]
  const targets = of('target')
  const targetIds = new Set(targets.map(x => x.data.client_id).filter((x): x is string => typeof x === 'string' && !!x))
  const openFor = (cid: unknown) => scoped.filter(j => j.client_id === cid && OPEN.includes(j.stage)).reduce((a, j) => a + Number(j.value), 0)
  const winRate = (cid: unknown) => {
    const dec = scoped.filter(j => j.client_id === cid && ['Active', 'Completed', 'Lost'].includes(j.stage))
    if (!dec.length) return 'No decided jobs'
    const w = dec.filter(j => j.stage !== 'Lost').length
    return `${Math.round(w / dec.length * 100)}% (${w} of ${dec.length})`
  }
  const targetPipe = [...targetIds].reduce((a: number, id) => a + openFor(id), 0)

  const cols: Record<Kind, Col[]> = {
    goal: [{ k: 'goal', label: 'Goal', type: 'text', wide: true }, { k: 'measure', label: 'Measure or target', type: 'text', wide: true }, { k: 'due', label: 'Due', type: 'date' }, { k: 'owner_id', label: 'Owner', type: 'owner' }, { k: 'status', label: 'Status', type: 'status' }],
    target: [{ k: 'client_id', label: 'Client', type: 'client' }, { k: 'how', label: 'How we win them', type: 'text', wide: true }, { k: 'priority', label: 'Priority', type: 'priority' }, { k: 'owner_id', label: 'Owner', type: 'owner' }, { k: 'next_step', label: 'Next step', type: 'text', wide: true },
      { k: 'open', label: 'Open pipeline', type: 'calc', calc: d => d.client_id ? money(openFor(d.client_id)) : '-' }, { k: 'win', label: 'Win rate', type: 'calc', calc: d => d.client_id ? winRate(d.client_id) : '-' }],
    milestone: [{ k: 'on_date', label: 'Date', type: 'date' }, { k: 'milestone', label: 'Milestone', type: 'text', wide: true }, { k: 'owner_id', label: 'Owner', type: 'owner' }, { k: 'done', label: 'Done', type: 'check' }],
    contact: [{ k: 'name', label: 'Name', type: 'text' }, { k: 'role', label: 'Their role', type: 'text' }, { k: 'company', label: 'Company', type: 'text' }, { k: 'phone', label: 'Phone', type: 'text' }, { k: 'email', label: 'Email', type: 'text' }, { k: 'owner_id', label: 'ETA relationship owner', type: 'owner' }],
  }
  const sections: [Kind, string, string][] = [['goal', 'Goals', '+ Add goal'], ['target', 'Target clients', '+ Add target client'], ['milestone', 'Timeline', '+ Add milestone'], ['contact', 'Contacts and roles', '+ Add contact']]
  const sorted = (k: Kind) => k === 'milestone' ? of(k).slice().sort((a, b) => String(a.data.on_date ?? '9999').localeCompare(String(b.data.on_date ?? '9999'))) : of(k)

  return (
    <div>
      <div className="chips" role="group" aria-label="Which strategy" style={{ marginBottom: 14 }}>
        {SCOPES.map(s => <a key={s} href={`#/bd/strategy/${s}`} className={`chip ${s === scope ? 'on' : ''}`} aria-current={s === scope ? 'page' : undefined} style={{ display: 'inline-flex', alignItems: 'center' }}>{s} strategy</a>)}
      </div>
      {(head.error || itemsQ.error) && <div className="card t-bad" role="alert">✕ Could not load the strategy: {head.error ?? itemsQ.error}. If a table does not exist, run migration 0041_bd_divisions_strategy_meeting.sql.</div>}

      <div className="bd-tiles bd-stiles">
        <div className="card bd-tile">
          <span className="muted small">Responsible person</span>
          <select className="field" style={{ marginTop: 0, minHeight: 44 }} value={head.data?.responsible_id ?? ''} aria-label={`Responsible person for ${scope} strategy`} onChange={e => saveHead({ responsible_id: e.target.value || null })}>
            <option value="">Pick a person</option>{people.map(p => <option key={p.id} value={p.id}>{p.full_name}</option>)}
          </select>
          <span className="small muted">{head.data?.updated_by ? `Updated ${new Date(head.data.updated_at).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' })}${name(head.data.updated_by) ? ` by ${name(head.data.updated_by)}` : ''}` : 'Not updated yet'}</span>
        </div>
        <div className="card bd-tile"><span className="muted small">Goals on track or done</span><span className="kpi num">{goals.length ? `${good} of ${goals.length}` : '-'}</span><span className={`small ${risk ? 't-warn' : 'muted'}`}>{risk ? <><span aria-hidden="true">! </span>{risk} at risk</> : 'None at risk'}</span></div>
        <div className="card bd-tile"><span className="muted small">Next milestone</span><span className="kpi" style={{ fontSize: 20 }}>{upcoming ? String(upcoming.data.milestone ?? 'Untitled') : 'None set'}</span><span className="small muted">{upcoming ? dd(upcoming.data.on_date) : 'Add one to the timeline'}</span></div>
        <div className="card bd-tile"><span className="muted small">Open pipeline with target clients</span><span className="kpi num">{targetIds.size ? short(targetPipe) : '-'}</span><span className="small muted">{targetIds.size} target client{targetIds.size === 1 ? '' : 's'}{scope === 'Corporate' ? ', all divisions' : ''}</span></div>
      </div>

      <section className="card" style={{ marginTop: 14 }}>
        <label htmlFor="bd-approach"><h2 style={{ margin: '0 0 8px' }}>Approach</h2></label>
        <textarea id="bd-approach" className="field" rows={5} value={approach} placeholder={APPROACH_HINT[scope]} onChange={e => setApproach(e.target.value)}
          onBlur={() => approach !== (head.data?.approach ?? '') && saveHead({ approach })} />
        <p className="small muted" style={{ margin: '6px 0 0' }}>Saves when you click away.</p>
      </section>

      {sections.map(([k, title, addLabel]) => (
        <section key={k} className="card" style={{ marginTop: 14 }}>
          <div className="head" style={{ marginBottom: 8 }}><h2>{title} <span className="num muted small">{of(k).length}</span></h2></div>
          <div style={{ overflowX: 'auto' }}>
            <table className="bd-table bd-stable">
              <thead><tr>{cols[k].map(c => <th key={c.k}>{c.label}</th>)}<th aria-label="Remove" /></tr></thead>
              <tbody>
                {sorted(k).map(it => <tr key={it.id}>{cols[k].map(c => <td key={c.k} className={c.wide ? 'bd-swide' : ''}><Cell col={c} it={it} people={people} clients={clients.data ?? []} clientName={clientName} save={v => update(it, c.k, v)} /></td>)}
                  <td><Remove label={title} onYes={() => remove(it)} /></td></tr>)}
                {!of(k).length && <tr><td colSpan={cols[k].length + 1} className="muted">Nothing yet.</td></tr>}
              </tbody>
            </table>
          </div>
          <button className="btn" style={{ marginTop: 10 }} onClick={() => add(k)}>{addLabel}</button>
        </section>
      ))}
      {msg && <p className="small" role="status" style={{ marginTop: 10 }}>{msg}</p>}
    </div>
  )
}

function Cell({ col, it, people, clients, clientName, save }: { col: Col; it: Item; people: Person[]; clients: { id: string; name: string }[]; clientName: (id: unknown) => string; save: (v: unknown) => void }) {
  const raw = it.data[col.k]
  const [v, setV] = useState(raw == null ? '' : String(raw))
  useEffect(() => { setV(raw == null ? '' : String(raw)) }, [raw])
  const label = `${col.label}`
  switch (col.type) {
    case 'calc': return <span className="num small">{col.calc?.(it.data)}</span>
    case 'check': return <input type="checkbox" className="bd-check" checked={!!raw} aria-label={label} onChange={e => save(e.target.checked)} />
    case 'owner': return <select className="field bd-in" value={String(raw ?? '')} aria-label={label} onChange={e => save(e.target.value || null)}><option value="">No owner</option>{people.map(p => <option key={p.id} value={p.id}>{p.full_name}</option>)}</select>
    case 'client': return <select className="field bd-in" value={String(raw ?? '')} aria-label={label} onChange={e => save(e.target.value || null)}><option value="">Pick a client</option>{clients.map(c => <option key={c.id} value={c.id}>{c.name}</option>)}{raw && !clients.some(c => c.id === raw) ? <option value={String(raw)}>{clientName(raw) || 'Unknown client'}</option> : null}</select>
    case 'priority': return <select className="field bd-in" value={String(raw ?? '')} aria-label={label} onChange={e => save(e.target.value || null)}><option value="">Not set</option>{PRIORITIES.map(([n, w]) => <option key={n} value={n}>{n} {w}</option>)}</select>
    case 'status': {
      const tone = STATUS_TONE[String(raw ?? 'Not started')] ?? ['', '○']
      return <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}><span className={`t-${tone[0]}`} aria-hidden="true">{tone[1]}</span>
        <select className="field bd-in" value={String(raw ?? 'Not started')} aria-label={label} onChange={e => save(e.target.value)}>{GOAL_STATUS.map(s => <option key={s}>{s}</option>)}</select></span>
    }
    case 'date': return <input className="field bd-in" type="date" value={v} aria-label={label} onChange={e => setV(e.target.value)} onBlur={() => v !== String(raw ?? '') && save(v || null)} />
    default: return <input className="field bd-in" value={v} aria-label={label} onChange={e => setV(e.target.value)} onBlur={() => v.trim() !== String(raw ?? '') && save(v.trim() || null)} onKeyDown={e => { if (e.key === 'Enter') (e.target as HTMLInputElement).blur() }} />
  }
}

function Remove({ label, onYes }: { label: string; onYes: () => void }) {
  const [ask, setAsk] = useState(false)
  if (!ask) return <button className="btn" aria-label={`Remove this row from ${label}`} onClick={() => setAsk(true)}>✕</button>
  return <span style={{ display: 'flex', gap: 4 }}><button className="btn" onClick={onYes}>Remove</button><button className="btn" onClick={() => setAsk(false)}>Keep</button></span>
}
