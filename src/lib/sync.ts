// Tracks every save EOS sends, for the Saved / Saving / Offline chip on every screen (AV, 6 Dec 2026).
// A save that fails is never silent: the chip turns red and says why.
import { useEffect, useState } from 'react'

export interface SyncState { inflight: number; savedAt: number | null; error: { msg: string; at: number } | null }
let state: SyncState = { inflight: 0, savedAt: null, error: null }
const subs = new Set<(s: SyncState) => void>()
const set = (p: Partial<SyncState>) => { state = { ...state, ...p }; subs.forEach(f => f(state)) }

const isWrite = (url: string, method: string) => method !== 'GET' && method !== 'HEAD' && (url.includes('/rest/v1/') || url.includes('/storage/v1/'))

export const trackedFetch: typeof fetch = async (input, init) => {
  const url = typeof input === 'string' ? input : input instanceof URL ? input.href : input.url
  const method = (init?.method ?? (input instanceof Request ? input.method : 'GET')).toUpperCase()
  if (!isWrite(url, method)) return fetch(input, init)
  set({ inflight: state.inflight + 1 })
  try {
    const res = await fetch(input, init)
    if (res.ok) set({ inflight: state.inflight - 1, savedAt: Date.now(), error: null })
    else {
      let msg = `Server said ${res.status}`
      try { const j = await res.clone().json(); msg = j.message ?? j.error ?? msg } catch { /* not JSON */ }
      // A duplicate the screen handles itself (code 23505) is not a lost save
      const dup = res.status === 409
      set({ inflight: state.inflight - 1, ...(dup ? {} : { error: { msg, at: Date.now() } }) })
    }
    return res
  } catch (e) {
    set({ inflight: state.inflight - 1, error: { msg: navigator.onLine ? 'Could not reach EOS. Not saved.' : 'No signal. Not saved.', at: Date.now() } })
    throw e
  }
}

export function useSync() {
  const [s, setS] = useState(state)
  useEffect(() => { subs.add(setS); return () => { subs.delete(setS) } }, [])
  return s
}
export const clearSyncError = () => set({ error: null })
