// Lists workers from the ETA Onboarding app for the EOS crew register import (AV, 6 Dec 2026).
// Office roles only. The link token stays on the server; the browser never sees it.
import { createClient } from 'npm:@supabase/supabase-js@2'

// ETA Onboarding project (public URL and publishable key, safe to ship)
const ONBOARDING_URL = 'https://ubnymfxzvjmjcfqoiusw.supabase.co'
const ONBOARDING_PUBLISHABLE_KEY = 'sb_publishable_DEYz_Em3MyOGLc-m5MmJHQ_mSlwQ1SV'
const cors = { 'Access-Control-Allow-Origin': '*', 'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type', 'Access-Control-Allow-Methods': 'POST, OPTIONS' }
const json = (b: unknown, status = 200) => new Response(JSON.stringify(b), { status, headers: { ...cors, 'Content-Type': 'application/json' } })

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const auth = req.headers.get('Authorization') ?? ''
  const eos = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_ANON_KEY')!, { global: { headers: { Authorization: auth } } })
  const { data: u } = await eos.auth.getUser()
  if (!u?.user) return json({ error: 'Sign in first.' }, 401)
  const { data: p } = await eos.from('profiles').select('role').eq('id', u.user.id).single()
  if (!p || !['admin', 'management', 'contract_admin'].includes(p.role)) return json({ error: 'Only office roles can import workers.' }, 403)

  // The link token lives in eos_private.settings, readable only with the service role.
  const admin = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
  const { data: token } = await admin.rpc('private_setting', { p_key: 'onboarding_link_token' })
  if (!token) return json({ error: 'The onboarding link is not set up yet.' }, 503)
  const ob = createClient(ONBOARDING_URL, ONBOARDING_PUBLISHABLE_KEY)
  const { data, error } = await ob.rpc('eos_worker_list', { p_token: token })
  if (error) return json({ error: `Onboarding app: ${error.message}` }, 502)
  return json({ workers: data ?? [] })
})
