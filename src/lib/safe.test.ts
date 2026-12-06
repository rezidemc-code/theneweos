import { beforeEach, describe, expect, it, vi } from 'vitest'

// A stand-in for the database client: records each call and answers with what the test sets.
const calls: { table: string; op: string; patch?: Record<string, unknown>; filters: [string, unknown][] }[] = []
let answers: { data: unknown; error: { message: string; code?: string } | null }[] = []
vi.mock('./supabase', () => {
  const chain = (table: string, op: string, patch?: Record<string, unknown>) => {
    const c = { table, op, patch, filters: [] as [string, unknown][] }
    calls.push(c)
    const q: Record<string, unknown> = {
      eq: (k: string, v: unknown) => { c.filters.push([k, v]); return q },
      select: () => q, maybeSingle: () => q,
      then: (ok: (v: unknown) => unknown) => Promise.resolve(answers.shift() ?? { data: [], error: null }).then(ok),
    }
    return q
  }
  return { supabase: { from: (t: string) => ({ update: (p: Record<string, unknown>) => chain(t, 'update', p), select: () => chain(t, 'select') }) } }
})
const { removeRow, restoreRow, guardedUpdate, ClashError, setActor } = await import('./safe')

beforeEach(() => { calls.length = 0; answers = []; setActor({ id: 'u1', name: 'Alex Vaughan' }) })

describe('Remove', () => {
  it('marks the row removed, with who and when, and never deletes', async () => {
    answers = [{ data: [{ id: 'r1' }], error: null }]
    const r = await removeRow('work_records', 'r1')
    expect(r.error).toBeNull()
    expect(calls[0].op).toBe('update')
    expect(calls[0].patch).toMatchObject({ deleted_by: 'u1', deleted_by_name: 'Alex Vaughan' })
    expect(typeof calls[0].patch?.deleted_at).toBe('string')
    expect(calls[0].filters).toEqual([['id', 'r1']])
  })
  it('says so when the database rules stop it (no row changed)', async () => {
    answers = [{ data: [], error: null }]
    const r = await removeRow('division_feedback', 'f1')
    expect(r.error?.code).toBe('not_changed')
  })
  it('passes a database error through', async () => {
    answers = [{ data: null, error: { message: 'boom' } }]
    expect((await removeRow('project_documents', 'd1')).error?.message).toBe('boom')
  })
})

describe('Restore', () => {
  it('clears the removed marks', async () => {
    answers = [{ data: [{ id: 'r1' }], error: null }]
    expect((await restoreRow('work_records', 'r1')).error).toBeNull()
    expect(calls[0].patch).toEqual({ deleted_at: null, deleted_by: null, deleted_by_name: null })
  })
  it('does not report success when nothing was restored', async () => {
    answers = [{ data: [], error: null }]
    expect((await restoreRow('division_feedback', 'f1')).error?.code).toBe('not_changed')
  })
})

describe('Saving over someone else', () => {
  it('saves when the record has not changed since it was opened', async () => {
    answers = [{ data: [{ id: 'q1', title: 'x' }], error: null }]
    await expect(guardedUpdate('quotes', 'q1', '2026-12-06T01:00:00Z', { title: 'x' })).resolves.toMatchObject({ id: 'q1' })
    expect(calls[0].filters).toEqual([['id', 'q1'], ['updated_at', '2026-12-06T01:00:00Z']])
  })
  it('warns with the name of who changed it, and saves nothing', async () => {
    answers = [{ data: [], error: null }, { data: { updated_at: '2026-12-06T02:00:00Z', updated_by: 'u2', updated_by_name: 'Joel Luxford' }, error: null }]
    const e = await guardedUpdate('quotes', 'q1', '2026-12-06T01:00:00Z', { title: 'x' }).catch(x => x)
    expect(e).toBeInstanceOf(ClashError); expect(e.message).toMatch(/^Joel Luxford changed this/)
    expect(calls.filter(c => c.op === 'update')).toHaveLength(1)
  })
  it('saves on when the newer change was your own', async () => {
    answers = [{ data: [], error: null }, { data: { updated_at: '2026-12-06T02:00:00Z', updated_by: 'u1', updated_by_name: 'Alex Vaughan' }, error: null }, { data: [{ id: 'q1' }], error: null }]
    await expect(guardedUpdate('quotes', 'q1', '2026-12-06T01:00:00Z', { title: 'x' })).resolves.toMatchObject({ id: 'q1' })
  })
  it('force saves without the check', async () => {
    answers = [{ data: [{ id: 'q1' }], error: null }]
    await guardedUpdate('quotes', 'q1', '2026-12-06T01:00:00Z', { title: 'x' }, { force: true })
    expect(calls[0].filters).toEqual([['id', 'q1']])
  })
})
