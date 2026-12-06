import { useEffect, useState } from 'react'
import { useUploadProgress } from '../lib/photo'
import { syncOutbox, useOutbox } from '../lib/outbox'
import { TAG_STATUS } from '../lib/format'
import type { TagStatus } from '../lib/supabase'

export function TagStatusBadge({ s }: { s: TagStatus }) {
  const m = TAG_STATUS[s]
  return <span className={`status t-${m.tone}`}><span aria-hidden="true">{m.icon}</span>{m.label}</span>
}

// Shows while photos or files upload, on any page
export function UploadProgress() {
  const p = useUploadProgress()
  if (!p) return null
  const pct = Math.round((p.done / Math.max(1, p.total)) * 100)
  return (
    <div className="upload-prog" role="status" aria-live="polite">
      <span className="small"><b>{p.retrying ? 'Weak signal, retrying…' : p.done === p.total ? '✓ Uploaded' : 'Uploading'}</b> {p.done} of {p.total}</span>
      <span className="upload-bar" aria-hidden="true"><i style={{ width: `${pct}%` }} /></span>
    </div>
  )
}

// S17: a new version is ready; reload when it suits
export function UpdateBanner() {
  const [ready, setReady] = useState(false)
  useEffect(() => { const on = () => setReady(true); addEventListener('eos-update-ready', on); return () => removeEventListener('eos-update-ready', on) }, [])
  if (!ready) return null
  return (
    <div className="upload-prog" role="status" style={{ display: 'flex', gap: 10, alignItems: 'center' }}>
      <span className="small"><b>New version of EOS ready.</b> Your drafts are saved.</span>
      <button className="btn primary" onClick={async () => { const { updateSW } = await import('../main'); updateSW(true) }}>Reload</button>
    </div>
  )
}

// No signal banner, plus a count of checks waiting on this phone
export function OfflineBar({ userId }: { userId: string }) {
  const [online, setOnline] = useState(navigator.onLine)
  const waiting = useOutbox(userId)
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false)
    addEventListener('online', on); addEventListener('offline', off)
    return () => { removeEventListener('online', on); removeEventListener('offline', off) }
  }, [])
  const n = waiting.length
  const failed = waiting.filter(w => w.tries > 0 && w.lastError)
  if (online && n === 0) return null
  return (
    <div className={`offline-bar ${online ? '' : 'off'}`} role="status" aria-live="polite">
      <span aria-hidden="true">{online ? '⏳' : '⚠'}</span>
      <span>
        {!online && <b>No signal. </b>}
        {!online && 'Showing what this phone saved last. Checks you finish are kept here and sent when signal returns. New tag numbers need signal: call your supervisor. '}
        {n > 0 && <b className="num">{n} check{n === 1 ? '' : 's'} waiting to send{online ? '…' : '.'}</b>}
        {online && failed.length > 0 && <span className="t-bad"> Last try failed: {failed[0].lastError}</span>}
      </span>
      {online && n > 0 && <button className="btn" onClick={() => syncOutbox(userId)}>Send now</button>}
    </div>
  )
}
