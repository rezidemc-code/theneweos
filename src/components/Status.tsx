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
