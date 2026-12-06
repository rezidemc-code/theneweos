import { supabase } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'
import { money } from '../lib/format'
import { daysSince, type BdJob, type BdLog } from '../lib/bd'

type Contact = { id: string; name: string; title: string | null; is_current: boolean; division_id: string }
type Div = { id: string; name: string }

// S13 and S18: the BD side of a client page. Who we know there, who at ETA knows them, and the client's BD jobs.
// Only the named BD team gets data back; for anyone else the queries return nothing and the panel hides.
export function BdClient({ clientId, divs }: { clientId: string; divs: Div[] }) {
  const can = useQuery<boolean>(() => supabase.rpc('bd_can'), [clientId], 'bd-can')
  const jobs = useQuery<BdJob[]>(() => supabase.from('bd_jobs').select('*,quotes(quote_no,status,total,sent_on,title)').eq('client_id', clientId).order('value', { ascending: false }), [clientId])
  const log = useQuery<(BdLog & { bd_jobs: { client_id: string } })[]>(() => supabase.from('bd_log').select('*,bd_jobs!inner(client_id)').eq('bd_jobs.client_id', clientId).order('on_date', { ascending: false }).limit(300), [clientId])
  const contacts = useQuery<Contact[]>(() => divs.length ? supabase.from('division_contacts').select('id,name,title,is_current,division_id').is('deleted_at', null).in('division_id', divs.map(d => d.id)) : Promise.resolve({ data: [], error: null }), [divs.map(d => d.id).join()])
  if (can.data !== true) return null

  const L = log.data ?? []
  // Every person at the client: division contacts plus anyone named in a logged contact
  const people = new Map<string, { name: string; title: string | null; div: string | null; last: string | null; eta: Set<string> }>()
  const key = (n: string) => n.trim().toLowerCase()
  for (const c of contacts.data ?? []) people.set(key(c.name), { name: c.name, title: c.title, div: divs.find(d => d.id === c.division_id)?.name ?? null, last: null, eta: new Set() })
  for (const x of L) {
    if (!x.contact_name) continue
    const k = key(x.contact_name); const p = people.get(k) ?? { name: x.contact_name, title: null, div: null, last: null, eta: new Set<string>() }
    if (!p.last || x.on_date > p.last) p.last = x.on_date
    if (x.by_name) p.eta.add(x.by_name)
    people.set(k, p)
  }
  const list = [...people.values()].sort((a, b) => (b.last ?? '').localeCompare(a.last ?? ''))
  const etaAll = new Set(L.filter(x => x.kind === 'contact' && x.by_name && x.by_name !== 'Demo').map(x => x.by_name!))
  const gaps: string[] = []
  for (const d of divs) if (!(contacts.data ?? []).some(c => c.division_id === d.id) && !list.some(p => p.div === d.name)) gaps.push(`No contact recorded at ${d.name}.`)
  if (etaAll.size === 1) gaps.push(`Only ${[...etaAll][0]} has logged contact with this client.`)
  const last = L.find(x => x.kind === 'contact')?.on_date ?? null
  const ds = daysSince(last)
  if (ds == null) gaps.push('No contact logged with this client yet.'); else if (ds > 30) gaps.push(`Last contact was ${ds} days ago.`)
  const J = jobs.data ?? []
  const decided = J.filter(j => j.stage !== 'Blue Sky' && j.stage !== 'Tendered'), wonN = decided.filter(j => j.stage !== 'Lost').length

  return (
    <div className="card" style={{ marginBottom: 16 }}>
      <div className="head" style={{ marginBottom: 8 }}><h2>BD: relationships and pipeline</h2>
        <span className="pill num">{decided.length ? `${wonN} of ${decided.length} won` : 'No decided jobs'} · {money(J.filter(j => j.stage === 'Blue Sky' || j.stage === 'Tendered').reduce((a, j) => a + j.value, 0))} open</span></div>
      {gaps.length > 0 && <ul className="small" style={{ margin: '0 0 12px', paddingLeft: 18 }}>{gaps.map(g => <li key={g} className="t-warn"><span aria-hidden="true">! </span>{g}</li>)}</ul>}
      <div className="grid g2" style={{ gridTemplateColumns: '1fr 1fr' }}>
        <div>
          <h3 style={{ marginBottom: 6 }}>People we know</h3>
          <div className="list small">
            {list.map(p => { const d = daysSince(p.last); return (
              <div key={p.name}><b>{p.name}</b><span className="muted">{[p.title, p.div].filter(Boolean).join(', ')}</span>
                <span style={{ marginLeft: 'auto', textAlign: 'right' }} className="num">{p.last ? `${d} d ago` : <span className="muted">never logged</span>}<br /><span className="muted">{p.eta.size ? [...p.eta].join(', ') : 'no ETA contact yet'}</span></span></div>) })}
            {!list.length && <div className="muted">Nobody recorded yet. Add division contacts below, or name who you spoke with when you log a BD contact.</div>}
          </div>
        </div>
        <div>
          <h3 style={{ marginBottom: 6 }}>BD jobs</h3>
          <div className="list small">
            {J.map(j => <div key={j.id}><a href={`#/bd/list/${j.ref}`}><b>{j.project_name}</b></a><span className="muted">{j.stage}{j.quotes ? ` · ${j.quotes.quote_no}` : ''}</span><span className="num" style={{ marginLeft: 'auto' }}>{money(j.value)}</span></div>)}
            {!J.length && <div className="muted">No BD jobs for this client.</div>}
          </div>
        </div>
      </div>
    </div>
  )
}
