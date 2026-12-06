import { useEffect, useRef, useState } from 'react'
import { idbDel, idbGet, idbPut } from '../lib/local'
import { ago } from '../lib/format'

// Autosave for every field form. Saves to this device every 2 seconds while the
// person types, offers Resume or Start again on return, clears on submit.
// The sign-off tick is never saved: a person always signs fresh.

interface Saved<T> { v: T; at: string }
type Status = 'idle' | 'saving' | 'saved' | 'failed'

// Files are stored as Blobs; compare them by name and size only
const sig = (v: unknown) => JSON.stringify(v, (_k, x) => (x instanceof Blob ? `blob:${(x as File).name ?? ''}:${x.size}` : x))

export function useDraft<T>(form: string, userId: string, value: T, restore: (v: T) => void) {
  const key = `${userId}:${form}`
  const first = useRef(sig(value))
  const [offer, setOffer] = useState<Saved<T> | null>(null)
  const [ready, setReady] = useState(false)
  const [status, setStatus] = useState<Status>('idle')
  const [savedAt, setSavedAt] = useState<string | null>(null)
  const [online, setOnline] = useState(navigator.onLine)
  const cur = sig(value)

  useEffect(() => {
    let live = true
    setReady(false); setOffer(null); first.current = sig(value)
    idbGet<Saved<T>>('drafts', key).then(d => { if (!live) return; if (d) setOffer(d); else setReady(true) })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key])

  useEffect(() => {
    const on = () => setOnline(navigator.onLine)
    addEventListener('online', on); addEventListener('offline', on)
    return () => { removeEventListener('online', on); removeEventListener('offline', on) }
  }, [])

  useEffect(() => {
    if (!ready || cur === first.current) return
    setStatus('saving')
    const h = setTimeout(async () => {
      const at = new Date().toISOString()
      const ok = await idbPut('drafts', key, { v: value, at })
      setStatus(ok ? 'saved' : 'failed'); if (ok) setSavedAt(at)
    }, 2000)
    return () => clearTimeout(h)
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [cur, ready, key])

  return {
    offer, status, savedAt, online,
    resume() { if (offer) { restore(offer.v); first.current = '' } setOffer(null); setReady(true) },
    discard() { idbDel('drafts', key); setOffer(null); setReady(true) },
    async clear() { first.current = cur; setStatus('idle'); await idbDel('drafts', key) },
  }
}

export type Draft = ReturnType<typeof useDraft>

export function DraftBar({ d }: { d: Draft }) {
  if (d.offer) return (
    <div className="draft-offer" role="region" aria-label="Unsent draft">
      <span className="small"><b>You have an unsent draft</b> <span className="muted">saved {ago(d.offer.at)} on this device</span></span>
      <span className="chips"><button type="button" className="btn primary" onClick={d.resume}>Resume draft</button><button type="button" className="btn" onClick={d.discard}>Start again</button></span>
    </div>
  )
  return <DraftChip d={d} />
}

export function DraftChip({ d }: { d: Draft }) {
  const [label, tone] = !d.online
    ? ['Offline · saved on this device', 't-warn']
    : d.status === 'saving' ? ['Saving…', 'muted']
      : d.status === 'failed' ? ['Not saved on this device', 't-bad']
        : d.status === 'saved' ? [`Saved on this device${d.savedAt ? ` · ${new Date(d.savedAt).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })}` : ''}`, 't-ok']
          : ['Draft saves as you type', 'muted']
  const icon = !d.online ? '!' : d.status === 'failed' ? '✕' : d.status === 'saved' ? '✓' : '○'
  return <span className={`pill draft-chip ${tone}`} role="status" aria-live="polite"><span aria-hidden="true">{icon}</span> {label}</span>
}
