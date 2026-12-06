// push-send: sends Web Push for EOS staff notices.
// Called by the database (pg_net) with the hook secret. Body { id } for one notice, or { mode: 'digest' }.
// Respects each device's quiet hours (Perth time) and digest choice. Red notices always go.
import { createClient } from 'npm:@supabase/supabase-js@2'
import webpush from 'npm:web-push@3.6.7'

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
const setting = async (k: string) => (await db.rpc('private_setting', { p_key: k })).data as string | null

const perthHour = () => Number(new Intl.DateTimeFormat('en-AU', { hour: 'numeric', hour12: false, timeZone: 'Australia/Perth' }).format(new Date())) % 24
const quiet = (s: { quiet_from: number | null; quiet_to: number | null }) => {
  if (s.quiet_from == null || s.quiet_to == null) return false
  const h = perthHour()
  return s.quiet_from <= s.quiet_to ? h >= s.quiet_from && h < s.quiet_to : h >= s.quiet_from || h < s.quiet_to
}

Deno.serve(async req => {
  const secret = await setting('push_hook_secret')
  if (!secret || req.headers.get('x-eos-hook') !== secret) return new Response('no', { status: 401 })
  const pub = await setting('vapid_public'), priv = await setting('vapid_private')
  if (!pub || !priv) return new Response('VAPID keys not set', { status: 500 })
  webpush.setVapidDetails('https://theneweos.netlify.app', pub, priv)
  const body = await req.json().catch(() => ({}))

  const send = async (sub: { id: string; endpoint: string; p256dh: string; auth: string }, payload: unknown) => {
    try { await webpush.sendNotification({ endpoint: sub.endpoint, keys: { p256dh: sub.p256dh, auth: sub.auth } }, JSON.stringify(payload), { TTL: 3600 }); return true }
    catch (e) { const c = (e as { statusCode?: number }).statusCode; if (c === 404 || c === 410) await db.from('push_subscriptions').delete().eq('id', sub.id); return false }
  }

  if (body.mode === 'digest') {
    const { data: subs } = await db.from('push_subscriptions').select('*').eq('digest', true)
    let n = 0
    for (const s of subs ?? []) {
      const { data: rows } = await db.from('notifications').select('title').eq('recipient_user', s.user_id).is('read_at', null).gt('created_at', new Date(Date.now() - 86400e3).toISOString())
      if (!rows?.length) continue
      if (await send(s, { title: `EOS: ${rows.length} notice${rows.length === 1 ? '' : 's'} since yesterday`, body: rows.slice(0, 3).map(r => r.title).join(' · '), href: 'home' })) n++
    }
    return Response.json({ digest: n })
  }

  const { data: n } = await db.from('notifications').select('*').eq('id', body.id).single()
  if (!n || !n.recipient_user) return Response.json({ sent: 0 })
  const { data: subs } = await db.from('push_subscriptions').select('*').eq('user_id', n.recipient_user)
  let sent = 0
  for (const s of subs ?? []) {
    const urgent = n.tone === 'bad'
    if (!urgent && (s.digest || quiet(s))) continue
    if (await send(s, { title: n.title, body: n.body ?? '', href: n.href ?? 'home', tag: n.tag_id ?? n.id })) sent++
  }
  if (sent) await db.from('notifications').update({ pushed_at: new Date().toISOString() }).eq('id', n.id)
  return Response.json({ sent })
})
