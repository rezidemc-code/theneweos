// Change history and removed records (AV, 6 Dec 2026: stop records being lost or wiped by other users).
// Management and admin only. History is written by the database and cannot be edited from here or anywhere in the app.
import { useState } from 'react'
import { supabase, type Role } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'
import { REMOVABLE, restoreRow, type Removable } from '../lib/safe'

interface Audit { id: number; at: string; table_name: string; row_id: string | null; action: 'insert' | 'update' | 'delete'; actor_name: string | null; db_role: string; changed: string[] | null; old: Record<string, unknown> | null; new: Record<string, unknown> | null }
interface Gone { table: Removable; id: string; label: string; deleted_at: string; deleted_by_name: string | null }

const TABLE_LABEL: Record<string, string> = {
  ...REMOVABLE, profiles: 'User', crew: 'Crew member', clients: 'Client', sites: 'Site', projects: 'Project', project_contacts: 'Project contact', project_gates: 'Project gate',
  scaffold_tags: 'Scaffold tag', tag_checklists: 'Tag checklist', tag_tasks: 'Tag task', tag_material_lines: 'Tag material line', inspections: 'Inspection', safety_items: 'HSE record',
  corrective_actions: 'Corrective action', quotes: 'Quote', quote_items: 'Quote item', quote_links: 'Quote link', rate_cards: 'Rates card', labour_costs: 'Labour cost',
  stock_items: 'Stock item', material_requests: 'Material request', material_request_lines: 'Material line', dispatch_loads: 'Truck load', claims: 'Claim',
}
const ACTION: Record<Audit['action'], [string, string, string]> = { insert: ['Added', 't-ok', '+'], update: ['Changed', 't-info', '✎'], delete: ['Deleted', 't-bad', '✕'] }
const SKIP = new Set(['updated_at', 'updated_by', 'updated_by_name', 'doc'])
const show = (v: unknown) => v == null || v === '' ? '(empty)' : typeof v === 'object' ? JSON.stringify(v).slice(0, 120) : String(v).slice(0, 120)
const when = (s: string) => new Date(s).toLocaleString('en-AU', { day: 'numeric', month: 'short', hour: 'numeric', minute: '2-digit' })
const name = (r: Record<string, unknown> | null) => r ? String(r.ref ?? r.quote_no ?? r.job_no ?? r.tag_no ?? r.name ?? r.full_name ?? r.title ?? r.description ?? r.code ?? '').slice(0, 80) : ''

export function HistoryPage({ sub, role }: { sub?: string; role: Role | null }) {
  if (role !== 'admin' && role !== 'management') return <main><div className="card">Change history is for management.</div></main>
  const tab = sub === 'removed' ? 'removed' : 'log'
  return (
    <main>
      <div className="head"><div><h1>Change history</h1><p className="muted small">Every add, change and removal in EOS, with who did it and when. Written by the database; nobody can edit it.</p></div></div>
      <div className="chips" role="tablist" style={{ marginBottom: 16 }}>
        <a role="tab" aria-selected={tab === 'log'} className={`chip ${tab === 'log' ? 'on' : ''}`} href="#/history" style={{ display: 'inline-flex', alignItems: 'center' }}>All changes</a>
        <a role="tab" aria-selected={tab === 'removed'} className={`chip ${tab === 'removed' ? 'on' : ''}`} href="#/history/removed" style={{ display: 'inline-flex', alignItems: 'center' }}>Removed, can restore</a>
      </div>
      {tab === 'log' ? <Log /> : <RemovedList />}
    </main>
  )
}

function Log() {
  const [table, setTable] = useState(''), [person, setPerson] = useState(''), [action, setAction] = useState('')
  const [from, setFrom] = useState(() => new Date(Date.now() - 7 * 864e5).toLocaleDateString('en-CA'))
  const [open, setOpen] = useState<number | null>(null)
  const rows = useQuery<Audit[]>(() => {
    let q = supabase.from('audit_log').select('*').gte('at', from + 'T00:00:00').order('at', { ascending: false }).limit(300)
    if (table) q = q.eq('table_name', table)
    if (action) q = q.eq('action', action)
    if (person) q = q.eq('actor_name', person)
    return q
  }, [table, person, action, from])
  const list = rows.data ?? []
  const people = [...new Set(list.map(r => r.actor_name).filter(Boolean) as string[])].sort()
  return <>
    <div className="card" style={{ marginBottom: 12, display: 'grid', gap: 10, gridTemplateColumns: 'repeat(auto-fit,minmax(170px,1fr))', alignItems: 'end' }}>
      <label className="small">Since<input className="field" type="date" value={from} onChange={e => setFrom(e.target.value)} /></label>
      <label className="small">What<select className="field" value={table} onChange={e => setTable(e.target.value)}><option value="">Everything</option>{Object.entries(TABLE_LABEL).sort((a, b) => a[1].localeCompare(b[1])).map(([k, l]) => <option key={k} value={k}>{l}</option>)}</select></label>
      <label className="small">Done<select className="field" value={action} onChange={e => setAction(e.target.value)}><option value="">Any</option><option value="insert">Added</option><option value="update">Changed</option><option value="delete">Deleted</option></select></label>
      <label className="small">By<select className="field" value={person} onChange={e => setPerson(e.target.value)}><option value="">Anyone</option>{people.map(p => <option key={p}>{p}</option>)}</select></label>
    </div>
    {rows.error && <div className="card t-bad">✕ Could not load: {rows.error}</div>}
    <div className="card" style={{ padding: 0 }}>
      <div className="list small">
        {list.map(r => { const a = ACTION[r.action]; const removed = r.action === 'update' && r.changed?.includes('deleted_at'); const restored = removed && r.new?.deleted_at == null
          const tag = removed ? (restored ? ['Restored', 't-ok', '↺'] : ['Removed', 't-warn', '⌫']) : a
          return <div key={r.id} style={{ display: 'block', padding: '10px 14px' }}>
            <button className="btn" style={{ all: 'unset', cursor: 'pointer', display: 'flex', gap: 10, alignItems: 'center', minHeight: 48, width: '100%', flexWrap: 'wrap' }} aria-expanded={open === r.id} onClick={() => setOpen(open === r.id ? null : r.id)}>
              <span className={`status ${tag[1]}`}><span aria-hidden="true">{tag[2]}</span>{tag[0]}</span>
              <b>{TABLE_LABEL[r.table_name] ?? r.table_name}</b><span>{name(r.new ?? r.old)}</span>
              <span className="muted" style={{ marginLeft: 'auto' }}>{r.actor_name ?? (r.db_role === 'service_role' ? 'EOS system' : r.db_role === 'postgres' ? 'Database admin' : 'Unknown')} · {when(r.at)}</span>
            </button>
            {open === r.id && <div style={{ marginTop: 6 }}>
              {r.action === 'update' && <table className="small"><thead><tr><th>Field</th><th>Before</th><th>After</th></tr></thead><tbody>
                {(r.changed ?? []).filter(k => !SKIP.has(k)).map(k => <tr key={k}><td>{k.replace(/_/g, ' ')}</td><td className="muted">{show(r.old?.[k])}</td><td>{show(r.new?.[k])}</td></tr>)}
                {(r.changed ?? []).includes('doc') && <tr><td>quote lines</td><td colSpan={2} className="muted">Quote content changed (full before and after kept in the history).</td></tr>}
              </tbody></table>}
              {r.action !== 'update' && <p className="muted small">{Object.entries(r.new ?? r.old ?? {}).filter(([k, v]) => v != null && !SKIP.has(k) && !k.endsWith('_id') && k !== 'id').slice(0, 10).map(([k, v]) => `${k.replace(/_/g, ' ')}: ${show(v)}`).join(' · ')}</p>}
            </div>}
          </div> })}
        {rows.data && list.length === 0 && <div style={{ padding: 14 }} className="muted">No changes match.</div>}
        {!rows.data && !rows.error && <div style={{ padding: 14 }} className="muted">Loading…</div>}
      </div>
    </div>
    {list.length === 300 && <p className="small muted" style={{ marginTop: 8 }}>Showing the latest 300. Narrow the filters to see older ones.</p>}
  </>
}

function RemovedList() {
  const [tick, setTick] = useState(0)
  const [msg, setMsg] = useState<string | null>(null)
  const q = useQuery<Gone[]>(async () => {
    const out: Gone[] = []
    for (const t of Object.keys(REMOVABLE) as Removable[]) {
      const r = await supabase.from(t).select('*').not('deleted_at', 'is', null).order('deleted_at', { ascending: false }).limit(100)
      if (r.error) return { data: null, error: r.error }
      for (const x of (r.data ?? []) as Record<string, unknown>[]) out.push({ table: t, id: String(x.id), label: name(x) || String(x.note ?? x.kind ?? ''), deleted_at: String(x.deleted_at), deleted_by_name: (x.deleted_by_name as string | null) ?? null })
    }
    return { data: out.sort((a, b) => b.deleted_at.localeCompare(a.deleted_at)), error: null }
  }, [tick])
  const restore = async (g: Gone) => {
    const r = await restoreRow(g.table, g.id)
    setMsg(r.error ? `✕ ${r.error.code === '23505' ? 'Another one with the same name is already in use. Rename or remove that one first.' : r.error.message}` : `✓ Restored ${REMOVABLE[g.table].toLowerCase()} ${g.label}`); setTick(t => t + 1)
  }
  return <>
    {msg && <p className={`small ${msg.startsWith('✓') ? 't-ok' : 't-bad'}`} role="status" style={{ marginBottom: 8 }}>{msg}</p>}
    {q.error && <div className="card t-bad">✕ Could not load: {q.error}</div>}
    <div className="card" style={{ padding: 0 }}>
      <div className="list small">
        {(q.data ?? []).map(g => <div key={g.table + g.id} style={{ padding: '8px 14px', alignItems: 'center' }}>
          <span className="status t-warn"><span aria-hidden="true">⌫</span>Removed</span>
          <span style={{ flex: 1 }}><b>{REMOVABLE[g.table]}</b> {g.label}<div className="muted">by {g.deleted_by_name ?? 'unknown'} · {when(g.deleted_at)}</div></span>
          <button className="btn" onClick={() => restore(g)}>↺ Restore</button>
        </div>)}
        {q.data && q.data.length === 0 && <div style={{ padding: 14 }} className="muted">Nothing removed.</div>}
        {!q.data && !q.error && <div style={{ padding: 14 }} className="muted">Loading…</div>}
      </div>
    </div>
  </>
}
