import type { TagStatus } from './supabase'

export const money = (n: number | null | undefined) =>
  n == null ? '' : new Intl.NumberFormat('en-AU', { style: 'currency', currency: 'AUD', maximumFractionDigits: 0 }).format(n)

export const day = (d: string | null | undefined) =>
  d ? new Date(d).toLocaleDateString('en-AU', { day: 'numeric', month: 'short' }) : '-'

export const ago = (d: string) => {
  const m = Math.round((Date.now() - new Date(d).getTime()) / 60000)
  if (m < 1) return 'just now'
  if (m < 60) return `${m} min ago`
  const h = Math.round(m / 60)
  return h < 24 ? `${h} h ago` : `${Math.round(h / 24)} d ago`
}

export const daysUntil = (d: string | null) =>
  d ? Math.ceil((new Date(d).getTime() - Date.now()) / 86400000) : null

// Status always shows colour, icon and word together.
export const TAG_STATUS: Record<TagStatus, { label: string; tone: 'ok' | 'warn' | 'bad' | 'info'; icon: string }> = {
  planned: { label: 'Planned', tone: 'info', icon: '○' },
  design_required: { label: 'Design required', tone: 'warn', icon: '✎' },
  erecting: { label: 'Erecting', tone: 'info', icon: '▲' },
  awaiting_handover: { label: 'Awaiting handover', tone: 'warn', icon: '◔' },
  in_service: { label: 'In service', tone: 'ok', icon: '✓' },
  modified: { label: 'Modified', tone: 'warn', icon: '↻' },
  hold: { label: 'On hold, do not use', tone: 'bad', icon: '✕' },
  reinspection_required: { label: 'Re-inspection required', tone: 'warn', icon: '!' },
  dismantling: { label: 'Dismantling', tone: 'info', icon: '▼' },
  dismantled: { label: 'Dismantled', tone: 'info', icon: '■' },
}
