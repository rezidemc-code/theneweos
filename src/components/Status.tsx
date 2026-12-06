import { useEffect, useState } from 'react'
import { useUploadProgress } from '../lib/photo'
import { syncOutbox, useOutbox } from '../lib/outbox'
import { clearSyncError, useSync } from '../lib/sync'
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
        {!online && 'Showing what this phone saved last. Tag checks, pre-starts, Take 5s, work records and site deliveries you finish are kept here and sent when signal returns. New tag numbers need signal: call your supervisor. '}
        {n > 0 && <b className="num">{n} waiting to send{online ? '…' : '.'}</b>}
        {online && failed.length > 0 && <span className="t-bad"> Last try failed: {failed[0].lastError}</span>}
      </span>
      {online && n > 0 && <button className="btn" onClick={() => syncOutbox(userId)}>Send now</button>}
    </div>
  )
}

// Saved / Saving / Offline chip on every screen (AV, 6 Dec 2026). A failed save turns it red and says why.
export function SyncChip({ userId }: { userId: string }) {
  const s = useSync()
  const waiting = useOutbox(userId)
  const [online, setOnline] = useState(navigator.onLine)
  const [open, setOpen] = useState(false)
  const [, setNow] = useState(0)
  useEffect(() => {
    const on = () => setOnline(true), off = () => setOnline(false), t = setInterval(() => setNow(Date.now()), 30000)
    addEventListener('online', on); addEventListener('offline', off)
    return () => { removeEventListener('online', on); removeEventListener('offline', off); clearInterval(t) }
  }, [])
  const n = waiting.length
  const stuck = waiting.find(w => w.lastError)
  const [tone, icon, word] = !online ? ['t-warn', '⚠', n ? `Offline · ${n} waiting` : 'Offline']
    : s.error ? ['t-bad', '✕', 'Not saved']
    : s.inflight > 0 ? ['t-info', '⏳', 'Saving…']
    : n > 0 ? ['t-warn', '⏳', `${n} waiting to send`]
    : ['t-ok', '✓', s.savedAt ? 'Saved' : 'Up to date']
  // S01: on a phone the chip keeps one word; the time shows on wider screens and in the pop-up
  const at = !online || s.error || s.inflight > 0 || n > 0 || !s.savedAt ? '' : ` ${new Date(s.savedAt).toLocaleTimeString('en-AU', { hour: 'numeric', minute: '2-digit' })}`
  const detail = !online ? 'No signal. What you finish is kept on this phone and sends when signal returns.'
    : s.error ? `Your last change did not save: ${s.error.msg}. Check it and try again.`
    : n > 0 ? `${n} saved on this phone, sending now.${stuck ? ` Last try: ${stuck.lastError}` : ''}`
    : `Everything you changed is saved to EOS${at ? ` (last save${at})` : ''}.`
  return (
    <span style={{ position: 'relative' }}>
      <button className={`status sync-chip ${tone}`} aria-live="polite" aria-expanded={open} onClick={() => setOpen(o => !o)} title={detail}>
        <span aria-hidden="true">{icon}</span>{word}{at && <span className="sync-long">{at.trim()}</span>}
      </button>
      {open && <span className="sync-pop card small" role="status">
        {detail}
        <span style={{ display: 'flex', gap: 8, marginTop: 8, flexWrap: 'wrap' }}>
          {online && n > 0 && <button className="btn" onClick={() => syncOutbox(userId)}>Send now</button>}
          {s.error && <button className="btn" onClick={() => { clearSyncError(); setOpen(false) }}>OK</button>}
        </span>
      </span>}
    </span>
  )
}
