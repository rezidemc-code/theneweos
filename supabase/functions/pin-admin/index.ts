// Admins add people who sign in with full name and PIN, and set or reset PINs (AV, 6 Dec 2026).
// The PIN becomes the account password. No email is sent. The system never picks a PIN for anyone.
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const ROLES = ['admin', 'management', 'contract_admin', 'supervisor', 'yard']
const clean = (s: string) => s.trim().replace(/\s+/g, ' ')

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const auth = req.headers.get('Authorization') ?? ''
  const eos = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } })
  const { data: u } = await eos.auth.getUser()
  if (!u?.user) return json({ error: 'Sign in first.' }, 401)
  const { data: me } = await eos.from('profiles').select('role').eq('id', u.user.id).single()
  if (me?.role !== 'admin') return json({ error: 'Only an admin can set PINs.' }, 403)
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

  const b = await req.json().catch(() => ({})) as { action?: string; full_name?: string; role?: string; pin?: string; email?: string; user_id?: string }
  // Remove: block sign-in and clear the role. The name stays on records they signed. Restore undoes it.
  if (b.action === 'remove' || b.action === 'restore') {
    if (!b.user_id) return json({ error: 'Who?' }, 400)
    if (b.user_id === u.user.id) return json({ error: 'You cannot remove yourself.' }, 400)
    const off = b.action === 'remove'
    const r = await admin.auth.admin.updateUserById(b.user_id, { ban_duration: off ? '876000h' : 'none' })
    if (r.error) return json({ error: r.error.message }, 400)
    const p = await admin.from('profiles').update(off ? { role: null, pin_login: false, removed_at: new Date().toISOString() } : { removed_at: null }).eq('id', b.user_id)
    if (p.error) return json({ error: p.error.message }, 400)
    return json({ ok: true })
  }

  const pin = (b.pin ?? '').trim()
  if (!/^\d{6}$/.test(pin)) return json({ error: 'The PIN must be 6 digits.' }, 400)
  if (/^(\d)\1{5}$/.test(pin) || '0123456789'.includes(pin) || '9876543210'.includes(pin)) return json({ error: 'Pick a PIN that is not all one digit or a straight run.' }, 400)

  const nameTaken = async (name: string, except?: string) => {
    const { data } = await admin.from('profiles').select('id,full_name').eq('pin_login', true).is('removed_at', null)
    return (data ?? []).some(p => p.id !== except && clean(p.full_name ?? '').toLowerCase() === name.toLowerCase())
  }

  if (b.action === 'create') {
    const name = clean(b.full_name ?? '')
    if (name.split(' ').length < 2) return json({ error: 'Enter their first and last name.' }, 400)
    if (b.role && !ROLES.includes(b.role)) return json({ error: 'Unknown role.' }, 400)
    if (await nameTaken(name)) return json({ error: `${name} already signs in with a PIN. Use Reset PIN instead.` }, 409)
    const email = (b.email ?? '').trim().toLowerCase() || `pin.${crypto.randomUUID().slice(0, 12)}@eos-pin.local`
    const c = await admin.auth.admin.createUser({ email, password: pin, email_confirm: true, user_metadata: { full_name: name } })
    if (c.error || !c.data.user) return json({ error: c.error?.message ?? 'Could not create the account.' }, 400)
    const p = await admin.from('profiles').upsert({ id: c.data.user.id, email, full_name: name, role: b.role || null, pin_login: true })
    if (p.error) return json({ error: p.error.message }, 400)
    return json({ ok: true, id: c.data.user.id })
  }

  if (b.action === 'set_pin') {
    if (!b.user_id) return json({ error: 'Who?' }, 400)
    const { data: p } = await admin.from('profiles').select('id,full_name').eq('id', b.user_id).single()
    if (!p) return json({ error: 'Not found.' }, 404)
    const name = clean(p.full_name ?? '')
    if (name.split(' ').length < 2) return json({ error: 'Give them a first and last name first.' }, 400)
    if (await nameTaken(name, p.id)) return json({ error: `Another person already signs in as ${name}.` }, 409)
    const r = await admin.auth.admin.updateUserById(p.id, { password: pin })
    if (r.error) return json({ error: r.error.message }, 400)
    await admin.from('profiles').update({ pin_login: true }).eq('id', p.id)
    await admin.from('pin_attempts').delete().eq('name_key', name.toLowerCase())
    return json({ ok: true })
  }
  return json({ error: 'Unknown action' }, 400)
})
