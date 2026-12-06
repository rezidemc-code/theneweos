import { useState } from 'react'
import { supabase } from '../lib/supabase'

// Import workers from the ETA Onboarding app into the crew register (AV, 6 Dec 2026): one at a time, or tick many.
interface Worker { id: string; first_name: string | null; last_name: string | null; phone: string | null; email: string | null; role_title: string | null; stage: string | null; status: string | null; in_pool: boolean | null }
const CLASSES = ['Advanced scaffolder', 'Intermediate scaffolder', 'Basic scaffolder', 'Scaffolder leading hand', 'Scaffold supervisor']
export function guessClass(role: string | null) {
  const r = (role ?? '').toLowerCase()
  if (r.includes('supervisor')) return 'Scaffold supervisor'
  if (r.includes('leading hand')) return 'Scaffolder leading hand'
  if (r.includes('advanced')) return 'Advanced scaffolder'
  if (r.includes('intermediate')) return 'Intermediate scaffolder'
  if (r.includes('basic')) return 'Basic scaffolder'
  return role?.trim() || ''
}
const name = (w: Worker) => `${w.first_name ?? ''} ${w.last_name ?? ''}`.trim() || 'No name'
const nice = (s: string | null) => (s ?? '').replace(/_/g, ' ')

export function OnboardingImport({ have, onDone }: { have: Set<string>; onDone: () => void }) {
  const [list, setList] = useState<Worker[] | null>(null)
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [note, setNote] = useState<string | null>(null)
  const [sel, setSel] = useState<Set<string>>(new Set())
  const [cls, setCls] = useState<Record<string, string>>({})
  const [q, setQ] = useState('')
  const load = async () => {
    setBusy(true); setErr(null)
    const { data, error } = await supabase.functions.invoke('onboarding-workers', { body: {} })
    setBusy(false)
    if (error || data?.error) return setErr(data?.error ?? 'Could not reach the onboarding app.')
    const ws = (data.workers ?? []) as Worker[]
    setList(ws); setCls(Object.fromEntries(ws.map(w => [w.id, guessClass(w.role_title)])))
  }
  const importIds = async (ids: string[]) => {
    const rows = (list ?? []).filter(w => ids.includes(w.id) && !have.has(w.id))
    if (!rows.length) return
    const bad = rows.filter(w => !cls[w.id]?.trim())
    if (bad.length) return setErr(`Pick a classification for ${bad.map(name).join(', ')}.`)
    setBusy(true); setErr(null)
    const now = new Date().toISOString()
    const e = await supabase.from('crew').upsert(rows.map(w => ({ name: name(w), classification: cls[w.id].trim(), phone: w.phone, email: w.email, onboarding_id: w.id, imported_at: now, active: true })), { onConflict: 'onboarding_id', ignoreDuplicates: true })
    setBusy(false)
    if (e.error) return setErr(e.error.message)
    await supabase.from('events').insert({ kind: 'crew', tone: 'ok', title: `${rows.length} worker${rows.length === 1 ? '' : 's'} imported from onboarding`, detail: rows.map(name).join(', ') })
    const me = (await supabase.auth.getUser()).data.user?.id
    if (me) await supabase.from('notifications').insert({ kind: 'crew_import', tone: 'ok', title: `Crew import done: ${rows.length} worker${rows.length === 1 ? '' : 's'}`, body: rows.map(name).join(', '), href: 'planner/crew', recipient_user: me })
    setNote(`✓ Imported ${rows.map(name).join(', ')}.`); setSel(new Set()); onDone()
  }

  if (!list) return (
    <div className="card" style={{ marginBottom: 16 }}>
      <h2>Import from onboarding</h2>
      <p className="muted small">Bring workers across from the ETA Onboarding app. Pick one, or tick as many as you want. People already imported are marked.</p>
      {err && <p className="small t-bad" role="alert" style={{ marginTop: 8 }}>✕ {err}</p>}
      <button className="btn" style={{ marginTop: 10 }} disabled={busy} onClick={load}>{busy ? 'Loading…' : '⇣ Show onboarding workers'}</button>
    </div>
  )
  const shown = list.filter(w => !q || `${name(w)} ${w.role_title} ${w.phone} ${w.email}`.toLowerCase().includes(q.toLowerCase()))
  const fresh = shown.filter(w => !have.has(w.id))
  const allOn = fresh.length > 0 && fresh.every(w => sel.has(w.id))
  return (
    <div className="card" style={{ marginBottom: 16, padding: 0 }}>
      <div className="head" style={{ padding: 18, marginBottom: 0 }}>
        <div><h2>Import from onboarding</h2><p className="muted small">{list.length} in the onboarding app · {list.filter(w => have.has(w.id)).length} already in the register</p></div>
        <div className="chips">
          <input className="field" style={{ width: 200, marginTop: 0 }} placeholder="Search" aria-label="Search onboarding workers" value={q} onChange={e => setQ(e.target.value)} />
          <button className="btn primary" disabled={busy || sel.size === 0} onClick={() => importIds([...sel])}>{busy ? 'Importing…' : `Import ${sel.size || ''} selected`}</button>
          <button className="btn" onClick={() => setList(null)}>Close</button>
        </div>
      </div>
      {err && <p className="small t-bad" role="alert" style={{ padding: '0 18px' }}>✕ {err}</p>}
      {note && <p className="small t-ok" role="status" style={{ padding: '0 18px' }}>{note}</p>}
      <div style={{ overflowX: 'auto' }}><table>
        <thead><tr><th><label className="small" style={{ display: 'flex', gap: 8, alignItems: 'center', minHeight: 48 }}><input type="checkbox" style={{ width: 22, height: 22 }} checked={allOn} disabled={!fresh.length}
          onChange={() => setSel(allOn ? new Set() : new Set(fresh.map(w => w.id)))} />All</label></th><th>Name</th><th>Onboarding role</th><th>Classification in EOS</th><th>Stage</th><th>Phone</th><th></th></tr></thead>
        <tbody>{shown.map(w => { const done = have.has(w.id); return (
          <tr key={w.id}>
            <td>{done ? <span className="status t-ok"><span aria-hidden="true">✓</span>In register</span> : <input type="checkbox" aria-label={`Select ${name(w)}`} style={{ width: 22, height: 22 }} checked={sel.has(w.id)}
              onChange={() => { const n = new Set(sel); if (n.has(w.id)) n.delete(w.id); else n.add(w.id); setSel(n) }} />}</td>
            <td><b>{name(w)}</b>{w.email && <div className="muted small">{w.email}</div>}</td>
            <td className="small">{w.role_title ?? '-'}</td>
            <td>{done ? <span className="small">{cls[w.id]}</span> : <><input className="field" style={{ minHeight: 40, marginTop: 0 }} list="ob-classes" aria-label={`Classification for ${name(w)}`} value={cls[w.id] ?? ''} onChange={e => setCls({ ...cls, [w.id]: e.target.value })} />
              <datalist id="ob-classes">{CLASSES.map(c => <option key={c} value={c} />)}</datalist></>}</td>
            <td className="small">{nice(w.stage)}{w.in_pool ? ' · in labour pool' : ''}</td>
            <td className="num small">{w.phone ?? '-'}</td>
            <td>{!done && <button className="btn" disabled={busy} onClick={() => importIds([w.id])}>Import</button>}</td>
          </tr>) })}
          {shown.length === 0 && <tr><td colSpan={7} className="muted small">No workers match.</td></tr>}</tbody>
      </table></div>
      <p className="muted small" style={{ padding: '10px 18px 18px' }}>Imports name, classification, phone and email only. Licences, tickets and personal details stay in the onboarding app.</p>
    </div>
  )
}
