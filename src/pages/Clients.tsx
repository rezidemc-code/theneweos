import { useState } from 'react'
import { supabase, type Role } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'
import { money } from '../lib/format'
import { go } from '../lib/route'

const PRESETS = ['Regional', 'Metro', 'Corporate', 'Offshore']
const canEdit = (r: Role | null) => r === 'admin' || r === 'management' || r === 'contract_admin'

interface Division { id: string; client_id: string; name: string }
interface ClientRow { id: string; name: string; client_divisions: Division[]; projects: { id: string; status: string }[] }
interface ProjRow { id: string; job_no: string; name: string; status: string; built_pct: number; contract_value: number; approved_variations: number; client_division_id: string | null; sites: { town: string } | null }

export function Clients({ role }: { role: Role | null }) {
  const [tick, setTick] = useState(0)
  const [name, setName] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const q = useQuery<ClientRow[]>(() => supabase.from('clients').select('id,name,client_divisions(id,client_id,name),projects(id,status)').order('name'), [tick])

  const add = async () => {
    const n = name.trim(); if (!n) return
    const { error } = await supabase.from('clients').insert({ name: n })
    if (error) setMsg(error.message); else { setName(''); setMsg(null); setTick(t => t + 1) }
  }

  return (
    <main>
      <div className="head"><h1>Clients</h1><span className="muted small num">{q.data?.length ?? 0} clients</span></div>
      {q.error && <div className="card">Could not load: {q.error}</div>}
      <div className="grid g3">
        {(q.data ?? []).map((c, i) => (
          <div key={c.id} className="card click eos-rise" style={{ animationDelay: `${i * 70}ms` }} tabIndex={0} role="link"
            onClick={() => go(`client/${c.id}`)} onKeyDown={e => e.key === 'Enter' && go(`client/${c.id}`)}>
            <h2>{c.name}</h2>
            <p className="muted small num" style={{ margin: '6px 0 12px' }}>{c.projects.length} project{c.projects.length === 1 ? '' : 's'} · {c.client_divisions.length} division{c.client_divisions.length === 1 ? '' : 's'}</p>
            <div className="chips">{c.client_divisions.map(d => <span key={d.id} className="pill">{d.name}</span>)}
              {c.client_divisions.length === 0 && <span className="muted small">No divisions yet</span>}</div>
          </div>
        ))}
      </div>
      {canEdit(role) && (
        <div className="card" style={{ marginTop: 16, display: 'flex', gap: 8, flexWrap: 'wrap', alignItems: 'center' }}>
          <input className="field" style={{ flex: 1, minWidth: 220 }} placeholder="New client name" value={name} onChange={e => setName(e.target.value)} onKeyDown={e => e.key === 'Enter' && add()} aria-label="New client name" />
          <button className="btn primary" onClick={add} disabled={!name.trim()}>Add client</button>
          {msg && <p className="small t-bad" role="alert" style={{ width: '100%' }}>✕ {msg}</p>}
        </div>
      )}
    </main>
  )
}

export function ClientPage({ id, role }: { id: string; role: Role | null }) {
  const [tick, setTick] = useState(0)
  const [custom, setCustom] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const refresh = () => setTick(t => t + 1)
  const c = useQuery<{ id: string; name: string }>(() => supabase.from('clients').select('id,name').eq('id', id).single(), [id])
  const divs = useQuery<Division[]>(() => supabase.from('client_divisions').select('id,client_id,name').eq('client_id', id).order('name'), [id, tick])
  const projs = useQuery<ProjRow[]>(() => supabase.from('projects').select('id,job_no,name,status,built_pct,contract_value,approved_variations,client_division_id,sites(town)').eq('client_id', id).order('job_no'), [id, tick])
  const edit = canEdit(role)

  const addDivision = async (n: string) => {
    const name = n.trim(); if (!name) return
    const { error } = await supabase.from('client_divisions').insert({ client_id: id, name })
    if (error) setMsg(error.code === '23505' ? `${name} already exists for this client.` : error.message)
    else { setMsg(null); setCustom(''); refresh() }
  }
  const removeDivision = async (d: Division) => {
    const { error } = await supabase.from('client_divisions').delete().eq('id', d.id)
    if (error) setMsg(error.message); else refresh()
  }
  const moveProject = async (pid: string, did: string) => {
    const { error } = await supabase.from('projects').update({ client_division_id: did || null }).eq('id', pid)
    if (error) setMsg(error.message); else refresh()
  }

  if (c.loading) return <main><p className="muted">Loading…</p></main>
  if (!c.data) return <main><div className="card">Client not found. <a href="#/clients">Back to clients</a></div></main>

  const d = divs.data ?? [], p = projs.data ?? []
  const existing = new Set(d.map(x => x.name.toLowerCase()))
  const groups: { div: Division | null; items: ProjRow[] }[] = [
    ...d.map(div => ({ div, items: p.filter(x => x.client_division_id === div.id) })),
    { div: null, items: p.filter(x => !x.client_division_id || !d.some(div => div.id === x.client_division_id)) },
  ]

  return (
    <main>
      <a href="#/clients" className="muted small">← Clients</a>
      <div className="head" style={{ marginTop: 8 }}>
        <div><p className="muted small">Client</p><h1>{c.data.name}</h1></div>
        <span className="pill num">{p.length} projects · {d.length} divisions</span>
      </div>
      {msg && <div className="card t-bad" role="alert" style={{ marginBottom: 16 }}>✕ {msg}</div>}

      <div className="card" style={{ marginBottom: 16 }}>
        <h2>Divisions</h2>
        <div className="chips" style={{ marginTop: 12 }}>
          {d.map(div => {
            const n = p.filter(x => x.client_division_id === div.id).length
            return (
              <span key={div.id} className="chip on" style={{ display: 'inline-flex', alignItems: 'center', gap: 8, cursor: 'default' }}>
                {div.name} <span className="muted num">{n}</span>
                {edit && n === 0 && <button className="btn" style={{ minHeight: 32, padding: '0 10px' }} aria-label={`Remove ${div.name}`} onClick={() => removeDivision(div)}>✕</button>}
              </span>
            )
          })}
          {d.length === 0 && <span className="muted small">No divisions yet.</span>}
        </div>
        {edit && (
          <>
            <p className="muted small" style={{ margin: '16px 0 8px' }}>Add a division</p>
            <div className="chips">
              {PRESETS.filter(x => !existing.has(x.toLowerCase())).map(x => <button key={x} className="chip" onClick={() => addDivision(x)}>+ {x}</button>)}
              <input className="field" style={{ width: 220, minHeight: 40 }} placeholder="Enter your own" value={custom} onChange={e => setCustom(e.target.value)} onKeyDown={e => e.key === 'Enter' && addDivision(custom)} aria-label="Custom division name" maxLength={60} />
              <button className="chip" onClick={() => addDivision(custom)} disabled={!custom.trim()}>Add</button>
            </div>
          </>
        )}
      </div>

      <h2 style={{ margin: '8px 0 12px' }}>Projects</h2>
      {groups.filter(g => g.div || g.items.length).map(g => (
        <div key={g.div?.id ?? 'none'} className="card" style={{ padding: 0, marginBottom: 16, overflowX: 'auto' }}>
          <div style={{ padding: '14px 18px', display: 'flex', justifyContent: 'space-between' }}>
            <h3>{g.div?.name ?? 'No division'}</h3><span className="muted small num">{g.items.length}</span>
          </div>
          {g.items.length === 0 ? <p className="muted small" style={{ padding: '0 18px 16px' }}>No projects in this division.</p> : (
            <table>
              <thead><tr><th>Job</th><th>Project</th><th>Town</th><th>Built</th><th>Contract</th><th>Status</th>{edit && <th>Division</th>}</tr></thead>
              <tbody>{g.items.map(x => (
                <tr key={x.id} className="row" onClick={() => go(`project/${x.job_no}`)}>
                  <td className="num"><a href={`#/project/${x.job_no}`}>{x.job_no}</a></td>
                  <td><b>{x.name}</b></td><td>{x.sites?.town}</td>
                  <td style={{ minWidth: 110 }}><div className="meter"><i className="eos-growx" style={{ width: `${x.built_pct}%` }} /></div><span className="small num">{x.built_pct}%</span></td>
                  <td className="num">{x.contract_value ? money(x.contract_value + x.approved_variations) : '-'}</td>
                  <td><span className="pill">{x.status.replace('_', ' ')}</span></td>
                  {edit && <td onClick={e => e.stopPropagation()}>
                    <select className="field" style={{ minHeight: 40, width: 150 }} value={x.client_division_id ?? ''} onChange={e => moveProject(x.id, e.target.value)} aria-label={`Division for ${x.name}`}>
                      <option value="">No division</option>{d.map(div => <option key={div.id} value={div.id}>{div.name}</option>)}
                    </select></td>}
                </tr>))}</tbody>
            </table>
          )}
        </div>
      ))}
    </main>
  )
}
