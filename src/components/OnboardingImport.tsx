import { useEffect, useState } from 'react'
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

type Linked = { id: string; onboarding_id?: string | null; name: string; phone: string | null; email?: string | null }
// Live link (AV, 6 Dec 2026: "I want that connection with onboarding"): the register checks onboarding each time it opens,
// keeps linked people's name, phone and email up to date, and shows who is new in onboarding.
export function OnboardingImport({ have, linked = [], onDone }: { have: Set<string>; linked?: Linked[]; onDone: () => void }) {
  const [list, setList] = useState<Worker[] | null>(null)
  const [all, setAll] = useState<Worker[] | null>(null)
  const [checked, setChecked] = useState<{ at: Date; updated: string[] } | null>(null)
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
    setAll(ws); setCls(Object.fromEntries(ws.map(w => [w.id, guessClass(w.role_title)])))
    return ws
  }
  const open = async () => { const ws = all ?? await load(); if (ws) setList(ws) }
  // Check onboarding when the register opens and refresh linked people's details
  const linkKey = linked.map(c => `${c.id}:${c.onboarding_id}`).join()
  useEffect(() => {
    let off = false
    ;(async () => {
      const ws = await load()
      if (!ws || off) return
      const byId = new Map(ws.map(w => [w.id, w]))
      const updated: string[] = []
      for (const c of linked) {
        const w = c.onboarding_id ? byId.get(c.onboarding_id) : undefined
        if (!w) continue
        const patch: Record<string, string | null> = {}
        if (name(w) !== 'No name' && name(w) !== c.name) patch.name = name(w)
        if ((w.phone ?? null) !== (c.phone ?? null) && w.phone) patch.phone = w.phone
        if (c.email !== undefined && (w.email ?? null) !== (c.email ?? null) && w.email) patch.email = w.email
        if (Object.keys(patch).length) { const e = await supabase.from('crew').update(patch).eq('id', c.id); if (!e.error) updated.push(name(w)) }
      }
      if (off) return
      setChecked({ at: new Date(), updated })
      if (updated.length) onDone()
    })()
    return () => { off = true }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [linkKey])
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

  if (!list) {
    const fresh = (all ?? []).filter(w => !have.has(w.id)).length
    return (
      <div className="card" style={{ marginBottom: 16 }}>
        <div className="head" style={{ marginBottom: 0 }}>
          <div><h2>Onboarding link</h2>
            {err ? <p className="small t-bad" role="alert" style={{ marginTop: 6 }}>✕ {err}</p>
              : !checked ? <p className="muted small" style={{ marginTop: 6 }}>{busy ? 'Checking the onboarding app…' : 'Not checked yet.'}</p>
              : <p className="small" style={{ marginTop: 6 }}><span className="status t-ok"><span aria-hidden="true">●</span>Connected</span> <span className="muted">checked {checked.at.toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })} · {(all ?? []).length} in onboarding · {(all ?? []).filter(w => have.has(w.id)).length} in the register</span>
                {fresh > 0 && <><br /><b className="t-warn">! {fresh} new in onboarding, not in the register yet</b></>}
                {checked.updated.length > 0 && <><br /><span className="t-ok">✓ Details updated from onboarding: {checked.updated.join(', ')}</span></>}</p>}
          </div>
          <div className="chips">
            <button className="btn primary" disabled={busy} onClick={open}>{fresh ? `Review ${fresh} new` : 'Show onboarding workers'}</button>
            <button className="btn" disabled={busy} onClick={async () => { setChecked(null); await load(); setChecked({ at: new Date(), updated: [] }) }}>Check again</button>
          </div>
        </div>
        <p className="muted small" style={{ marginTop: 8 }}>The register checks the ETA Onboarding app each time it opens. People already linked keep their name, phone and email in step with onboarding. New people are listed for you to import with a classification.</p>
      </div>
    )
  }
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
