import { useEffect, useState } from 'react'
import { useUploadProgress } from '../lib/photo'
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
