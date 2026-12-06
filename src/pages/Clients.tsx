import { useState } from 'react'
import { supabase, type Role } from '../lib/supabase'
import { removeRow, restoreRow } from '../lib/safe'
import { useQuery } from '../lib/useQuery'
import { money } from '../lib/format'
import { go } from '../lib/route'
import { DivisionCard } from '../components/DivisionCard'
import { BdClient } from '../components/BdClient'

const PRESETS = ['Regional', 'Metro', 'Corporate', 'Offshore']
const canEdit = (r: Role | null) => r === 'admin' || r === 'management' || r === 'contract_admin'

interface Division { id: string; client_id: string; name: string }
interface ClientRow { id: string; name: string; client_divisions: Division[]; projects: { id: string; status: string; client_division_id: string | null }[] }
// Main headers on the clients page (AV, 6 Dec 2026). A client shows under every header it has a division for.
const HEADERS = ['Metro', 'Regional', 'Offshore']
interface ProjRow { id: string; job_no: string; name: string; status: string; built_pct: number; contract_value: number; approved_variations: number; client_division_id: string | null; sites: { town: string } | null }

export function Clients({ role }: { role: Role | null }) {
  const [tick, setTick] = useState(0)
  const [name, setName] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  // Metro, Regional and Offshore fold away; remembered on this device (AV, 6 Dec 2026)
  const [shut, setShut] = useState<Set<string>>(() => { try { return new Set(JSON.parse(localStorage.getItem('eos-clients-shut') ?? '[]')) } catch { return new Set() } })
  const toggle = (h: string) => setShut(x => { const n = new Set(x); if (n.has(h)) n.delete(h); else n.add(h); try { localStorage.setItem('eos-clients-shut', JSON.stringify([...n])) } catch { /* private mode */ } return n })
  const q = useQuery<ClientRow[]>(() => supabase.from('clients').select('id,name,client_divisions(id,client_id,name),projects(id,status,client_division_id)').order('name'), [tick])

  const add = async () => {
    const n = name.trim(); if (!n) return
    const { error } = await supabase.from('clients').insert({ name: n })
    if (error) setMsg(error.message); else { setName(''); setMsg(null); setTick(t => t + 1) }
  }

  return (
    <main>
      <div className="head"><h1>Clients</h1><span className="muted small num">{q.data?.length ?? 0} clients</span></div>
      {q.error && <div className="card">Could not load: {q.error}</div>}
      {(() => {
        const all = q.data ?? []
        const has = (c: ClientRow, h: string) => c.client_divisions.some(d => d.name.toLowerCase() === h.toLowerCase())
        const groups: [string, ClientRow[], string][] = [
          ...HEADERS.map(h => [h, all.filter(c => has(c, h)), h] as [string, ClientRow[], string]),
          ['Other divisions', all.filter(c => c.client_divisions.some(d => !HEADERS.some(h => h.toLowerCase() === d.name.toLowerCase()))), ''],
          ['No division yet', all.filter(c => c.client_divisions.length === 0), ''],
        ]
        return groups.filter(([h, list]) => HEADERS.includes(h) || list.length).map(([h, list, div]) => (
          <section key={h} style={{ marginBottom: 22 }}>
            <button type="button" className="head clients-fold" aria-expanded={!shut.has(h)} aria-controls={`grp-${h}`} onClick={() => toggle(h)}>
              <span role="heading" aria-level={2} style={{ fontSize: 22, fontWeight: 700 }}><span aria-hidden="true" className="fold-chev">{shut.has(h) ? '▸' : '▾'}</span> {h}</span>
              <span className="muted small num">{list.length} client{list.length === 1 ? '' : 's'} · {shut.has(h) ? 'Show' : 'Hide'}</span>
            </button>
            {!shut.has(h) && <div id={`grp-${h}`}>
            {list.length === 0 && <p className="muted small">No clients with a {h} division yet. Add the division in the client's setup.</p>}
            <div className="grid g3">
              {list.map((c, i) => {
                const d = div ? c.client_divisions.find(x => x.name.toLowerCase() === div.toLowerCase()) : undefined
                const projects = d ? c.projects.filter(p => p.client_division_id === d.id) : c.projects
                const others = d ? c.client_divisions.filter(x => x.id !== d.id) : c.client_divisions
                return (
                  <div key={c.id} className="card click eos-rise" style={{ animationDelay: `${i * 70}ms` }} tabIndex={0} role="link"
                    onClick={() => go(`client/${c.id}`)} onKeyDown={e => e.key === 'Enter' && go(`client/${c.id}`)}>
                    <h2>{c.name}</h2>
                    <p className="muted small num" style={{ margin: '6px 0 12px' }}>{projects.length} {d ? `${d.name} ` : ''}project{projects.length === 1 ? '' : 's'}</p>
                    {others.length > 0 && <div className="chips"><span className="muted small">{d ? 'Also:' : ''}</span>{others.map(x => <span key={x.id} className="pill">{x.name}</span>)}</div>}
                  </div>
                )
              })}
            </div>
            </div>}
          </section>
        ))
      })()}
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

export function ClientPage({ id, role, me }: { id: string; role: Role | null; me: { id: string; name: string } }) {
  const [tick, setTick] = useState(0)
  const [custom, setCustom] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const refresh = () => setTick(t => t + 1)
  const c = useQuery<{ id: string; name: string }>(() => supabase.from('clients').select('id,name').eq('id', id).single(), [id])
  const divs = useQuery<Division[]>(() => supabase.from('client_divisions').select('id,client_id,name').is('deleted_at', null).eq('client_id', id).order('name'), [id, tick])
  const projs = useQuery<ProjRow[]>(() => supabase.from('projects').select('id,job_no,name,status,built_pct,contract_value,approved_variations,client_division_id,sites(town)').eq('client_id', id).order('job_no'), [id, tick])
  const edit = canEdit(role)

  const addDivision = async (n: string) => {
    const name = n.trim(); if (!name) return
    let error: { message: string; code?: string } | null = (await supabase.from('client_divisions').insert({ client_id: id, name })).error
    if (error?.code === '23505') {
      // Same name was removed before: bring that one back, with its contacts and history
      const old = await supabase.from('client_divisions').select('id').eq('client_id', id).eq('name', name).not('deleted_at', 'is', null).maybeSingle()
      if (old.data) error = (await restoreRow('client_divisions', old.data.id)).error
    }
    if (error) setMsg(error.code === '23505' ? `${name} already exists for this client.` : error.message)
    else { setMsg(null); setCustom(''); refresh() }
  }
  const removeDivision = async (d: Division) => {
    const { error } = await removeRow('client_divisions', d.id)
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
        <p className="muted small">Contacts and relationship feedback for each division are below.</p>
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

      <BdClient clientId={id} divs={d} />

      {d.map(div => (
        <DivisionCard key={div.id} div={div} projectCount={p.filter(x => x.client_division_id === div.id).length}
          canEdit={edit} canFeedback={edit || role === 'supervisor'} me={me} onRemove={() => removeDivision(div)} />
      ))}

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
      {role === 'admin' && <PortalAccess clientId={id} clientName={c.data.name} />}
    </main>
  )
}

// S14: admin gives a client contact a view-only portal login. They sign up first, then appear here.
function PortalAccess({ clientId, clientName }: { clientId: string; clientName: string }) {
  const [tick, setTick] = useState(0)
  const [msg, setMsg] = useState<string | null>(null)
  const users = useQuery<{ id: string; email: string; full_name: string | null; role: string | null; client_id: string | null }[]>(
    () => supabase.from('profiles').select('id,email,full_name,role,client_id').or(`role.is.null,client_id.eq.${clientId}`).order('email'), [clientId, tick])
  const mine = (users.data ?? []).filter(u => u.role === 'client' && u.client_id === clientId)
  const waiting = (users.data ?? []).filter(u => !u.role)
  const set = async (id: string, grant: boolean) => {
    const r = await supabase.from('profiles').update(grant ? { role: 'client', client_id: clientId } : { role: null, client_id: null }).eq('id', id)
    setMsg(r.error ? `✕ ${r.error.message}` : grant ? '✓ Portal access given.' : 'Portal access removed.'); setTick(t => t + 1)
  }
  return (
    <div className="card" style={{ marginTop: 16 }}>
      <h2>Client portal logins</h2>
      <p className="muted small">View only: {clientName}'s jobs, live tags, inspections, handover certificates, quotes to accept and material on site. Never cost or margin. The person signs up at the EOS sign-in page first, then you give them access here.</p>
      <div className="list small" style={{ marginTop: 8 }}>
        {mine.map(u => <div key={u.id}><span className="t-ok">✓</span><b>{u.full_name ?? u.email}</b><span className="muted">{u.email}</span><button className="btn" style={{ marginLeft: 'auto' }} onClick={() => set(u.id, false)}>Remove access</button></div>)}
        {!mine.length && <div className="muted">No portal logins yet.</div>}
      </div>
      {waiting.length > 0 && <>
        <p className="small" style={{ marginTop: 12 }}><b>Signed up, waiting for a role</b></p>
        <div className="list small">{waiting.map(u => <div key={u.id}><b>{u.full_name ?? u.email}</b><span className="muted">{u.email}</span><button className="btn" style={{ marginLeft: 'auto' }} onClick={() => set(u.id, true)}>Give portal access</button></div>)}</div>
      </>}
      {msg && <p className="small" role="status" style={{ marginTop: 8 }}>{msg}</p>}
    </div>
  )
}
