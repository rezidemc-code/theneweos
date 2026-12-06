import { createClient } from '@supabase/supabase-js'
import { trackedFetch } from './sync'

// Publishable key only. Row level security in the database decides what each role can see.
const url = import.meta.env.VITE_SUPABASE_URL ?? 'https://yegyodadhqkxvzfpxggb.supabase.co'
const key = import.meta.env.VITE_SUPABASE_PUBLISHABLE_KEY ?? 'sb_publishable_znG8y9IWuBlLiTlwP7OMEA_Xj61K6W3'

export const supabase = createClient(url, key, { global: { fetch: trackedFetch } })

export type Role = 'admin' | 'management' | 'contract_admin' | 'supervisor' | 'yard' | 'client'
export type TagStatus =
  | 'planned' | 'design_required' | 'erecting' | 'awaiting_handover' | 'in_service'
  | 'modified' | 'hold' | 'reinspection_required' | 'dismantling' | 'dismantled'

export interface Profile { id: string; email: string; full_name: string | null; role: Role | null }
export interface Project {
  id: string; job_no: string; name: string; status: string; division: string
  contract_value: number; approved_variations: number; built_pct: number; handover_due: string | null
  clients?: { id?: string; name: string } | null; client_divisions?: { name: string } | null; sites?: { name: string; town: string; region: string } | null
}
export interface Tag {
  id: string; tag_no: string; project_id: string; location: string; scaffold_type: string; duty: string
  status: TagStatus; status_note: string | null; erected_on: string | null; next_inspection_due: string | null
  projects?: { job_no: string; name: string } | null
}
export interface EventRow { id: number; kind: string; tone: 'info' | 'ok' | 'warn' | 'bad'; title: string; detail: string | null; at: string }
