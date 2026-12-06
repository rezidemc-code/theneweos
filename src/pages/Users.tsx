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
  const users = useQuery<Profile[]>(() => supabase.from('profiles').select('id,email,full_name,role').order('email'), [tick])
  if (me.role !== 'admin') return <div className="card">Only an admin can assign roles.</div>
  const setRole = async (u: Profile, role: string) => {
    const r = await supabase.from('profiles').update({ role: role || null }).eq('id', u.id).select('id')
    if (r.error || !r.data?.length) return setMsg({ ok: false, text: r.error?.message ?? 'Could not change the role.' })
    await supabase.from('events').insert({ kind: 'user', tone: 'info', title: `Role changed: ${u.full_name ?? u.email}`, detail: `${role || 'no role'}, by ${me.full_name ?? me.email}` })
    setMsg({ ok: true, text: `${u.full_name ?? u.email} is now ${ROLES.find(x => x.v === role)?.l ?? 'without a role'}.` }); setTick(t => t + 1)
  }
  const rows = users.data ?? []
  const waiting = rows.filter(u => !u.role).length
  return (
    <div>
      <div className="head"><div><h1>Users and roles</h1><p className="muted small">People appear here once they have signed up on EOS with their work email. Pick a role to let them in.</p></div></div>
      {waiting > 0 && <div className="card t-warn" style={{ marginBottom: 12 }}>! {waiting} waiting for a role</div>}
      {msg && <div className={`card ${msg.ok ? 't-ok' : 't-bad'}`} role="status" style={{ marginBottom: 12 }}>{msg.ok ? '✓' : '✕'} {msg.text}</div>}
      {users.error && <div className="card t-bad">✕ Could not load users: {users.error}</div>}
      <div className="card" style={{ padding: 0, overflowX: 'auto' }}><table>
        <thead><tr><th>Name</th><th>Email</th><th>Role</th></tr></thead>
        <tbody>{rows.map(u => (
          <tr key={u.id}>
            <td><b>{u.full_name ?? '-'}</b>{u.id === me.id && <span className="muted small"> (you)</span>}</td>
            <td className="small">{u.email}</td>
            <td>{u.id === me.id ? <span className="small">{ROLES.find(r => r.v === u.role)?.l}</span>
              : <select className="field" style={{ minHeight: 48, marginTop: 0, maxWidth: 260, borderColor: u.role ? undefined : 'var(--warn)' }} value={u.role ?? ''} aria-label={`Role for ${u.full_name ?? u.email}`} onChange={e => setRole(u, e.target.value)}>
                <option value="">No role (cannot see anything)</option>
                {ROLES.map(r => <option key={r.v} value={r.v}>{r.l}: {r.d}</option>)}
              </select>}</td>
          </tr>))}
          {rows.length === 0 && !users.error && <tr><td colSpan={3} className="muted">Loading…</td></tr>}</tbody>
      </table></div>
    </div>
  )
}
