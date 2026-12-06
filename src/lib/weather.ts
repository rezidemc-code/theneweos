// Weather through EOS's own server function, on Open-Meteo's paid commercial feed (AV, 6 Dec 2026).
// The free Open-Meteo API is non-commercial only, so the app never calls it directly.
import { supabase } from './supabase'

export type WeatherResult<T> = { data: T; error: null } | { data: null; error: string }

export async function weather<T = Record<string, unknown>>(kind: 'current' | 'daily', lat: number, lng: number, date?: string): Promise<WeatherResult<T>> {
  const r = await supabase.functions.invoke('weather', { body: { kind, lat, lng, date } })
  if (r.error) {
    let code = ''
    try { code = (await (r.error as { context?: Response }).context?.json())?.error ?? '' } catch { /* not JSON */ }
    return { data: null, error: code === 'not_set' ? 'The weather feed is not set up yet. Management adds the key in Settings.' : code || r.error.message }
  }
  return { data: r.data as T, error: null }
}
