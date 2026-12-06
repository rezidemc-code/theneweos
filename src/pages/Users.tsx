// Users and roles (AV, 6 Dec 2026: "how do i assign role"). Admin only; the database allows only admins to change a role.
import { useState } from 'react'
import { supabase, type Profile, type Role } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'

const ROLES: { v: Role; l: string; d: string }[] = [
  { v: 'admin', l: 'Admin', d: 'Everything, including roles' },
  { v: 'management', l: 'Management', d: 'Office: quotes, rates, projects, approvals' },
  { v: 'contract_admin', l: 'Contract admin', d: 'Office: quotes, rates, projects' },
  { v: 'supervisor', l: 'Supervisor', d: 'Site: tags, inspections, quick quotes to the office' },
  { v: 'yard', l: 'Yard', d: 'Orders, picking, loads, dockets' },
  { v: 'client', l: 'Client', d: 'Client portal only' },
]

export function UsersPage({ me }: { me: Profile }) {
  const [tick, setTick] = useState(0)
  const [msg, setMsg] = useState<{ ok: boolean; text: string } | null>(null)
  const users = useQuery<(Profile & { pin_login: boolean; removed_at: string | null })[]>(() => supabase.from('profiles').select('id,email,full_name,role,pin_login,removed_at').order('full_name'), [tick])
  const [add, setAdd] = useState({ full_name: '', role: '', pin: '', email: '' })
  const [pinFor, setPinFor] = useState<string | null>(null)
  const [newPin, setNewPin] = useState('')
  const [busy, setBusy] = useState(false)
  const [confirmId, setConfirmId] = useState<string | null>(null)
  const [showAdd, setShowAdd] = useState(false)
  const call = async (body: Record<string, string>) => {
    setBusy(true); setMsg(null)
    const { data, error } = await supabase.functions.invoke('pin-admin', { body })
    setBusy(false)
    let text = data?.error as string | undefined
    if (!text && error && 'context' in error) { try { text = (await (error as { context: Response }).context.json()).error } catch { /* not json */ } }
    if (error || data?.error) { setMsg({ ok: false, text: text ?? 'Could not save.' }); return false }
    return true
  }
  const rename = async (u: Profile, full_name: string) => {
    const v = full_name.trim().replace(/\s+/g, ' ')
    if (!v || v === u.full_name) return
    const r = await supabase.from('profiles').update({ full_name: v }).eq('id', u.id)
    if (r.error) setMsg({ ok: false, text: r.error.message.includes('profiles_pin_name_unique') ? `Someone else already signs in as ${v}.` : r.error.message }); else setTick(t => t + 1)
  }
  if (me.role !== 'admin') return <div className="card">Only an admin can assign roles.</div>
  const setRole = async (u: Profile, role: string) => {
    const r = await supabase.from('profiles').update({ role: role || null }).eq('id', u.id).select('id')
    if (r.error || !r.data?.length) return setMsg({ ok: false, text: r.error?.message ?? 'Could not change the role.' })
    await supabase.from('events').insert({ kind: 'user', tone: 'info', title: `Role changed: ${u.full_name ?? u.email}`, detail: `${role || 'no role'}, by ${me.full_name ?? me.email}` })
    setMsg({ ok: true, text: `${u.full_name ?? u.email} is now ${ROLES.find(x => x.v === role)?.l ?? 'without a role'}.` }); setTick(t => t + 1)
  }
  const allRows = users.data ?? []
  const rows = allRows.filter(u => !u.removed_at)
  const removed = allRows.filter(u => u.removed_at)
  const removeUser = async (u: Profile, action: 'remove' | 'restore') => {
    if (await call({ action, user_id: u.id })) { setMsg({ ok: true, text: action === 'remove' ? `${u.full_name ?? u.email} is removed and can no longer sign in. Their name stays on records they signed.` : `${u.full_name ?? u.email} is restored. Give them a role and a PIN to let them back in.` }); setConfirmId(null); setTick(t => t + 1) }
  }
  const waiting = rows.filter(u => !u.role).length
  return (
    <div>
      <div className="head"><div><h1>Users and roles</h1><p className="muted small">People appear here once they have signed up on EOS with their work email. Pick a role to let them in.</p></div>
        {!showAdd && <button className="btn primary" onClick={() => setShowAdd(true)}>＋ Add a person</button>}</div>
      {waiting > 0 && <div className="card t-warn" style={{ marginBottom: 12 }}>! {waiting} waiting for a role</div>}
      {msg && <div className={`card ${msg.ok ? 't-ok' : 't-bad'}`} role="status" style={{ marginBottom: 12 }}>{msg.ok ? '✓' : '✕'} {msg.text}</div>}
      {users.error && <div className="card t-bad">✕ Could not load users: {users.error}</div>}
      {showAdd && <div className="card" style={{ marginBottom: 16 }}>
        <div className="head" style={{ marginBottom: 0 }}><h2>Add a person</h2><button className="btn" onClick={() => setShowAdd(false)}>Close</button></div>
        <p className="muted small">They sign in with their full name and the PIN you set here. No email needed. Tell them the PIN in person.</p>
        <div style={{ display: 'grid', gap: 12, gridTemplateColumns: 'repeat(auto-fit,minmax(180px,1fr))', marginTop: 10, alignItems: 'end' }}>
          <label className="small">Full name<input className="field" value={add.full_name} onChange={e => setAdd({ ...add, full_name: e.target.value })} placeholder="First and last name" /></label>
          <label className="small">Role<select className="field" value={add.role} onChange={e => setAdd({ ...add, role: e.target.value })}><option value="">Choose…</option>{ROLES.filter(r => r.v !== 'client').map(r => <option key={r.v} value={r.v}>{r.l}</option>)}</select></label>
          <label className="small">PIN, 6 digits<input className="field num" type="password" inputMode="numeric" maxLength={6} value={add.pin} onChange={e => setAdd({ ...add, pin: e.target.value.replace(/\D/g, '') })} /></label>
          <label className="small">Work email (optional)<input className="field" type="email" value={add.email} onChange={e => setAdd({ ...add, email: e.target.value })} /></label>
          <button className="btn primary" disabled={busy || !add.full_name.trim() || !add.role || add.pin.length !== 6} onClick={async () => {
            if (await call({ action: 'create', ...add })) { setMsg({ ok: true, text: `${add.full_name.trim()} can now sign in with their name and PIN.` }); setAdd({ full_name: '', role: '', pin: '', email: '' }); setShowAdd(false); setTick(t => t + 1) }
          }}>{busy ? 'Saving…' : 'Add person'}</button>
        </div>
      </div>}
      <div className="card" style={{ padding: 0, overflowX: 'auto' }}><table className="users-tbl">
        <thead><tr><th>Full name (used to sign in)</th><th>Email</th><th>Role</th><th>PIN</th><th /></tr></thead>
        <tbody>{rows.map(u => (
          <tr key={u.id}>
            <td><input key={`${u.id}${u.full_name}`} className="field" style={{ marginTop: 0 }} defaultValue={u.full_name ?? ''} aria-label={`Full name for ${u.email}`} onBlur={e => rename(u, e.target.value)} />{u.id === me.id && <span className="muted small"> (you)</span>}</td>
            <td className="small">{u.email.endsWith('@eos-pin.local') ? <span className="muted">No email, PIN only</span> : u.email}</td>
            <td>{u.id === me.id ? <span className="small">{ROLES.find(r => r.v === u.role)?.l}</span>
              : <select className="field" style={{ marginTop: 0, maxWidth: 260, borderColor: u.role ? undefined : 'var(--warn)' }} value={u.role ?? ''} aria-label={`Role for ${u.full_name ?? u.email}`} onChange={e => setRole(u, e.target.value)}>
                <option value="">No role (cannot see anything)</option>
                {ROLES.map(r => <option key={r.v} value={r.v}>{r.l}: {r.d}</option>)}
              </select>}</td>
            <td>{pinFor === u.id
              ? <span style={{ display: 'flex', gap: 6 }}><input className="field num" style={{ marginTop: 0, width: 110 }} type="password" inputMode="numeric" maxLength={6} placeholder="6 digits" aria-label={`New PIN for ${u.full_name ?? u.email}`} value={newPin} onChange={e => setNewPin(e.target.value.replace(/\D/g, ''))} />
                <button className="btn primary" disabled={busy || newPin.length !== 6} onClick={async () => { if (await call({ action: 'set_pin', user_id: u.id, pin: newPin })) { setMsg({ ok: true, text: `PIN set for ${u.full_name}. Tell them in person, not by text.` }); setPinFor(null); setNewPin(''); setTick(t => t + 1) } }}>Save</button>
                <button className="btn" onClick={() => { setPinFor(null); setNewPin('') }}>Cancel</button></span>
              : <span>{u.pin_login ? <span className="status t-ok"><span aria-hidden="true">✓</span>PIN set</span> : <span className="muted small">None</span>}{' '}
                <button className="btn" onClick={() => { setPinFor(u.id); setNewPin('') }}>{u.pin_login ? 'Reset PIN' : 'Set PIN'}</button></span>}</td>
            <td>{u.id !== me.id && (confirmId === u.id
              ? <span style={{ display: 'flex', gap: 6, alignItems: 'center' }}><span className="small t-bad">Remove {u.full_name ?? u.email}?</span>
                <button className="btn" style={{ borderColor: 'var(--bad)' }} disabled={busy} onClick={() => removeUser(u, 'remove')}>✕ Yes, remove</button>
                <button className="btn" onClick={() => setConfirmId(null)}>Keep</button></span>
              : <button className="btn" onClick={() => setConfirmId(u.id)} aria-label={`Remove ${u.full_name ?? u.email}`}>Remove</button>)}</td>
          </tr>))}
          {rows.length === 0 && !users.error && <tr><td colSpan={5} className="muted">Loading…</td></tr>}</tbody>
      </table></div>
      {removed.length > 0 && <div className="card" style={{ marginTop: 16 }}>
        <h2>Removed</h2>
        <p className="muted small">Cannot sign in. Kept so their name stays on the records they signed.</p>
        <div className="list" style={{ marginTop: 8 }}>{removed.map(u => <div key={u.id} style={{ display: 'flex', gap: 10, alignItems: 'center', justifyContent: 'space-between' }}>
          <span><b>{u.full_name ?? u.email}</b> <span className="muted small">removed {new Date(u.removed_at!).toLocaleDateString('en-AU')}</span></span>
          <button className="btn" disabled={busy} onClick={() => removeUser(u, 'restore')}>Restore</button></div>)}</div>
      </div>}
      <WeatherKey />
    </div>
  )
}

// Weather feed key (AV chose Open-Meteo's paid Standard plan, 6 Dec 2026). The key goes to the server and is never shown again.
function WeatherKey() {
  const [tick, setTick] = useState(0)
  const ready = useQuery<boolean>(() => supabase.rpc('weather_ready'), [tick])
  const [key, setKey] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const save = async (v: string) => {
    const r = await supabase.rpc('set_weather_key', { p_key: v })
    setMsg(r.error ? `✕ ${r.error.message}` : v ? '✓ Saved. Pre-start forecasts and the Overview weather now use the paid feed.' : '✓ Key removed. Weather is typed by hand until a new key is added.')
    setKey(''); setTick(t => t + 1)
  }
  return <div className="card" style={{ marginTop: 16 }}>
    <h2>Weather feed</h2>
    <p className="muted small">Open-Meteo commercial plan. Buy the Standard plan at open-meteo.com, then paste the API key here. It is stored on the server and cannot be read back.</p>
    <p className="small" style={{ marginTop: 6 }}>{ready.data ? <span className="status t-ok"><span aria-hidden="true">✓</span>Key set</span> : ready.error ? <span className="t-bad">✕ {ready.error}</span> : <span className="status t-warn"><span aria-hidden="true">!</span>No key yet, weather is typed by hand</span>}</p>
    <div style={{ display: 'flex', gap: 8, flexWrap: 'wrap', marginTop: 8 }}>
      <input className="field" style={{ flex: 1, minWidth: 220 }} type="password" autoComplete="off" aria-label="Open-Meteo API key" placeholder="Paste the API key" value={key} onChange={e => setKey(e.target.value)} />
      <button className="btn primary" disabled={!key.trim()} onClick={() => save(key.trim())}>Save key</button>
      {ready.data && <button className="btn" onClick={() => save('')}>Remove key</button>}
    </div>
    {msg && <p className={`small ${msg.startsWith('✓') ? 't-ok' : 't-bad'}`} role="status" style={{ marginTop: 6 }}>{msg}</p>}
  </div>
}
