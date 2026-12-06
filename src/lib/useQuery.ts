import { useEffect, useState } from 'react'
import { idbGet, idbPut } from './local'

// Reads can be cached per person on this device, so the last known list still
// shows with no signal. Cache keys are prefixed with the user id and wiped at sign-out.
let cacheUser = ''
export const setCacheUser = (id: string) => { cacheUser = id }

export function useQuery<T>(fn: () => PromiseLike<{ data: unknown; error: { message: string } | null }>, deps: unknown[] = [], cacheKey?: string) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  const [stale, setStale] = useState<string | null>(null)
  useEffect(() => {
    let live = true
    const key = cacheKey && cacheUser ? `${cacheUser}:q:${cacheKey}` : null
    setLoading(true)
    const fromCache = async (why: string) => {
      const c = key ? await idbGet<{ at: string; data: unknown }>('cache', key) : undefined
      if (!live) return false
      if (c) { setData(c.data as T); setError(null); setStale(c.at); setLoading(false); return true }
      setError(why); setLoading(false); return false
    }
    Promise.resolve(fn()).then(({ data, error }) => {
      if (!live) return
      if (error && key) { fromCache(error.message); return }
      setData(data as T | null); setError(error?.message ?? null); setStale(null); setLoading(false)
      if (key && !error) idbPut('cache', key, { at: new Date().toISOString(), data })
    }, (e: unknown) => { if (live) fromCache(String(e)) })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return { data, error, loading, stale }
}
