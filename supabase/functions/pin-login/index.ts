// Sign in with full name and PIN (AV, 6 Dec 2026). The PIN is the account password, hashed by Supabase Auth.
// 5 wrong PINs in a row for a name locks that name for 15 minutes. Answers never say whether a name exists.
import { createClient } from 'npm:@supabase/supabase-js@2'

const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })
const MAX_FAILS = 5, LOCK_MIN = 15
const WRONG = 'That name and PIN do not match.'

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  if (req.method !== 'POST') return json({ error: 'POST only' }, 405)
  let body: { name?: string; pin?: string }
  try { body = await req.json() } catch { return json({ error: 'Bad request' }, 400) }
  const name = (body.name ?? '').trim().replace(/\s+/g, ' ')
  const pin = (body.pin ?? '').trim()
  if (!name || !/^\d{6}$/.test(pin)) return json({ error: 'Enter your full name and your 6 digit PIN.' }, 400)
  const key = name.toLowerCase()
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, { auth: { persistSession: false } })

  const { data: att } = await admin.from('pin_attempts').select('failures,locked_until').eq('name_key', key).maybeSingle()
  if (att?.locked_until && new Date(att.locked_until) > new Date()) {
    const mins = Math.ceil((new Date(att.locked_until).getTime() - Date.now()) / 60000)
    return json({ error: `Too many wrong PINs. Try again in ${mins} minute${mins === 1 ? '' : 's'}, or ask an admin to reset your PIN.` }, 429)
  }
  const fail = async () => {
    const failures = (att?.locked_until && new Date(att.locked_until) <= new Date() ? 0 : att?.failures ?? 0) + 1
    const locked_until = failures >= MAX_FAILS ? new Date(Date.now() + LOCK_MIN * 60000).toISOString() : null
    await admin.from('pin_attempts').upsert({ name_key: key, failures: locked_until ? 0 : failures, locked_until, last_at: new Date().toISOString() })
    return json({ error: locked_until ? `Too many wrong PINs. Locked for ${LOCK_MIN} minutes.` : WRONG }, 401)
  }

  const { data: people } = await admin.from('profiles').select('id,email,full_name').eq('pin_login', true)
  // Full name, or the work email (browsers often autofill the email into the name box)
  const person = (people ?? []).find(p => (p.full_name ?? '').trim().replace(/\s+/g, ' ').toLowerCase() === key || (p.email ?? '').toLowerCase() === key)
  if (!person?.email) return await fail()

  const anon = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { auth: { persistSession: false } })
  const { data, error } = await anon.auth.signInWithPassword({ email: person.email, password: pin })
  if (error || !data.session) return await fail()
  await admin.from('pin_attempts').delete().eq('name_key', key)
  return json({ access_token: data.session.access_token, refresh_token: data.session.refresh_token })
})
