import { TAG_STATUS } from '../lib/format'
import type { TagStatus } from '../lib/supabase'

export function TagStatusBadge({ s }: { s: TagStatus }) {
  const m = TAG_STATUS[s]
  return <span className={`status t-${m.tone}`}><span aria-hidden="true">{m.icon}</span>{m.label}</span>
}
