// weather: forecasts for EOS from Open-Meteo's paid commercial API (AV chose the Standard plan, 6 Dec 2026).
// The free api.open-meteo.com is for non-commercial use only, so EOS never calls it.
// The API key stays server side (eos_private.settings weather_api_key, set from EOS by management).
// Signed-in staff only (verify_jwt). Body: { kind: 'current' | 'daily', lat, lng, date? }.
import { createClient } from 'npm:@supabase/supabase-js@2'

const db = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!)
const cors = { 'access-control-allow-origin': '*', 'access-control-allow-headers': 'authorization, x-client-info, apikey, content-type' }
const DAILY = 'weather_code,temperature_2m_max,wind_speed_10m_max,wind_gusts_10m_max,precipitation_probability_max,uv_index_max'
const CURRENT = 'temperature_2m,wind_speed_10m,wind_gusts_10m'
let cache: { k: string; at: number; body: unknown } | null = null

Deno.serve(async req => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: cors })
  const out = (body: unknown, status = 200) => Response.json(body, { status, headers: cors })
  const b = await req.json().catch(() => ({}))
  const lat = Number(b.lat), lng = Number(b.lng)
  if (!isFinite(lat) || !isFinite(lng) || Math.abs(lat) > 90 || Math.abs(lng) > 180) return out({ error: 'bad_place' }, 400)
  const date = typeof b.date === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(b.date) ? b.date : null
  const key = (await db.rpc('private_setting', { p_key: 'weather_api_key' })).data as string | null
  if (!key) return out({ error: 'not_set' }, 503)
  const q = new URLSearchParams({ latitude: lat.toFixed(3), longitude: lng.toFixed(3), timezone: 'Australia/Perth', apikey: key })
  if (b.kind === 'daily') { q.set('daily', DAILY); if (date) { q.set('start_date', date); q.set('end_date', date) } } else q.set('current', CURRENT)
  const ck = `${b.kind}|${q.get('latitude')}|${q.get('longitude')}|${date}`
  if (cache && cache.k === ck && Date.now() - cache.at < 10 * 60e3) return out(cache.body)
  const r = await fetch(`https://customer-api.open-meteo.com/v1/forecast?${q}`)
  if (!r.ok) return out({ error: `feed_${r.status}` }, 502)
  const body = await r.json()
  cache = { k: ck, at: Date.now(), body }
  return out(body)
})
