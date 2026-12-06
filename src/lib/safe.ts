// Safeguards against lost or overwritten records (AV, 6 Dec 2026).
// Remove never deletes: it marks the row, and a manager can restore it (#/history).
// guardedUpdate saves only if nobody else changed the record since it was opened.
import { supabase } from './supabase'

let actor: { id: string; name: string } | null = null
export const setActor = (a: { id: string; name: string } | null) => { actor = a }

export type Removable = 'work_records' | 'project_documents' | 'planner_assignments' | 'rate_card_items' | 'division_contacts' | 'client_divisions' | 'division_feedback' | 'project_costs'
export const REMOVABLE: Record<Removable, string> = {
  work_records: 'Work record', project_documents: 'Project document', planner_assignments: 'Planner entry', rate_card_items: 'Rates card line',
  division_contacts: 'Division contact', client_divisions: 'Client division', division_feedback: 'Division feedback', project_costs: 'Project cost',
}

type Result = { error: { message: string; code?: string } | null }
// An update the database rules block changes no rows and reports no error, so the app would say "done" when nothing happened.
// Found while testing Remove and Restore (6 Dec 2026). These check a row really changed.
const NOT_DONE = { message: 'Nothing changed. You may not have permission for this, or the record no longer exists. Reload and check.', code: 'not_changed' }
async function changed(q: PromiseLike<{ data: unknown; error: { message: string; code?: string } | null }>): Promise<Result> {
  const r = await q
  if (r.error) return { error: r.error }
  return { error: Array.isArray(r.data) && r.data.length ? null : NOT_DONE }
}

export async function removeRow(table: Removable, id: string, extra: Record<string, unknown> = {}): Promise<Result> {
  return changed(supabase.from(table).update({ deleted_at: new Date().toISOString(), deleted_by: actor?.id ?? null, deleted_by_name: actor?.name ?? null, ...extra }).eq('id', id).select('id'))
}
export async function restoreRow(table: Removable, id: string): Promise<Result> {
  return changed(supabase.from(table).update({ deleted_at: null, deleted_by: null, deleted_by_name: null }).eq('id', id).select('id'))
}

export class ClashError extends Error {
  by: string | null; at: string
  constructor(by: string | null, at: string) {
    super(`${by ?? 'Someone else'} changed this at ${new Date(at).toLocaleString('en-AU', { hour: 'numeric', minute: '2-digit', day: 'numeric', month: 'short' })}, after you opened it. Your save would overwrite their change.`)
    this.by = by; this.at = at
  }
}

// Saves patch only if updated_at still matches what this screen loaded. Returns the saved row.
// With force, saves over the newer change (the person chose to after the warning).
export async function guardedUpdate<T = Record<string, unknown>>(table: string, id: string, seen: string | null | undefined, patch: Record<string, unknown>, opts: { select?: string; force?: boolean } = {}): Promise<T> {
  let q = supabase.from(table).update(patch).eq('id', id)
  if (seen && !opts.force) q = q.eq('updated_at', seen)
  const r = await q.select(opts.select ?? '*')
  if (r.error) throw new Error(r.error.message)
  const row = (r.data as unknown as T[] | null)?.[0]
  if (row) return row
  const now = await supabase.from(table).select('updated_at,updated_by,updated_by_name').eq('id', id).maybeSingle()
  const cur = now.data as { updated_at: string; updated_by: string | null; updated_by_name: string | null } | null
  if (!cur) throw new Error('This record was not found. It may have been removed. Reload to check.')
  // The newer change was your own (another button on this screen, or your other tab): save on
  if (actor && cur.updated_by === actor.id && !opts.force) return guardedUpdate<T>(table, id, cur.updated_at, patch, opts)
  throw new ClashError(cur.updated_by_name, cur.updated_at)
}

// Explains a clash and offers the two ways out. Nothing is overwritten unless the person chooses to.
export const clashText = (e: ClashError) => e.message
