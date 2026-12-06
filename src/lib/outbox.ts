// Offline outbox for tag checks. A check done with no signal is kept on this
// device with the person and the real time they did it, then sent when signal
// returns. Tag numbers are never issued offline (Alex's rule): only work on a
// tag that already has a number can be queued.
import { useEffect, useState } from 'react'
import { idbDel, idbEntries, idbPut } from './local'
import type { TagJob } from '../components/TagActions'

// A generic queued write (AV, 6 Dec 2026: pre-starts, dockets and work records also wait for signal).
// Each step is safe to repeat: inserts carry their own id and skip if it already landed, and finished
// steps are dropped from the queue, so a retry never doubles a record.
export interface Step { table: string; insert?: Record<string, unknown>; update?: Record<string, unknown>; eq?: Record<string, string> }
export interface Op { label: string; steps: Step[] }
export interface Queued { job?: TagJob; op?: Op; queuedAt: string; tries: number; lastError?: string }

export async function enqueueOp(userId: string, op: Op) {
  const at = new Date().toISOString()
  const ok = await idbPut('outbox', `${userId}:op:${at}:${Math.random().toString(36).slice(2, 8)}`, { op, queuedAt: at, tries: 0 } satisfies Queued)
  if (!ok) throw new Error('This phone would not save it. Write it down and call your supervisor.')
  ping()
}

// Runs the steps now if there is signal; if the network fails, queues what is left. Returns true if sent now.
export async function sendOrQueue(userId: string, op: Op): Promise<boolean> {
  if (!navigator.onLine) { await enqueueOp(userId, op); return false }
  try { await runOp(op); return true }
  catch (e) {
    if (e instanceof NetErr) { await enqueueOp(userId, op); return false }
    throw e
  }
}

class NetErr extends Error {}
async function runOp(op: Op, onStep?: (left: Step[]) => Promise<void>) {
  const { supabase } = await import('./supabase')
  while (op.steps.length) {
    const st = op.steps[0]
    let r
    try {
      r = st.insert ? await supabase.from(st.table).upsert(st.insert, { onConflict: 'id', ignoreDuplicates: true })
        : await Object.entries(st.eq ?? {}).reduce((q, [k, v]) => q.eq(k, v), supabase.from(st.table).update(st.update ?? {}))
    } catch { throw new NetErr('No signal') }
    if (r.error) { if (/fetch|network/i.test(r.error.message)) throw new NetErr(r.error.message); throw new Error(r.error.message) }
    op.steps = op.steps.slice(1)
    if (onStep) await onStep(op.steps)
  }
}

const ping = () => dispatchEvent(new CustomEvent('eos-outbox'))

export async function enqueueTag(job: TagJob & { at: string }) {
  const key = `${job.me.id}:tag:${job.at}:${Math.random().toString(36).slice(2, 8)}`
  const ok = await idbPut('outbox', key, { job, queuedAt: job.at, tries: 0 } satisfies Queued)
  if (!ok) throw new Error('This phone would not save it. Write it down and call your supervisor.')
  ping()
}

export const pending = (userId: string) => idbEntries<Queued>('outbox', `${userId}:`)

let running = false
export async function syncOutbox(userId: string) {
  if (running || !navigator.onLine || !userId) return { sent: 0, held: 0, failed: 0 }
  running = true
  let sent = 0, held = 0, failed = 0
  try {
    const { runTagAction } = await import('../components/TagActions')
    // Oldest first, so checks land in the order they were done
    const items = (await pending(userId)).sort((a, b) => a[1].queuedAt.localeCompare(b[1].queuedAt))
    for (const [key, q] of items) {
      try {
        if (q.op) {
          await runOp(q.op, left => idbPut('outbox', key, { ...q, op: { ...q.op!, steps: left } }).then(() => undefined))
          await idbDel('outbox', key); sent++
        } else if (q.job) {
          const r = await runTagAction(q.job)
          await idbDel('outbox', key); sent++; if (r.held) held++
        }
      } catch (e) {
        failed++
        await idbPut('outbox', key, { ...q, tries: q.tries + 1, lastError: e instanceof Error ? e.message : String(e) })
        if (!navigator.onLine) break
      }
      ping()
    }
  } finally { running = false; ping() }
  return { sent, held, failed }
}

// Count of checks waiting on this device, for the chip in the header
export function useOutbox(userId: string | undefined) {
  const [items, setItems] = useState<Queued[]>([])
  useEffect(() => {
    if (!userId) return
    let live = true
    const load = () => pending(userId).then(e => { if (live) setItems(e.map(x => x[1])) })
    const sync = () => { syncOutbox(userId) }
    const vis = () => { if (document.visibilityState === 'visible') sync() }
    load(); sync()
    addEventListener('eos-outbox', load); addEventListener('online', sync); document.addEventListener('visibilitychange', vis)
    const t = setInterval(sync, 60000)
    return () => { live = false; removeEventListener('eos-outbox', load); removeEventListener('online', sync); document.removeEventListener('visibilitychange', vis); clearInterval(t) }
  }, [userId])
  return items
}
