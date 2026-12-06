// Offline outbox for tag checks. A check done with no signal is kept on this
// device with the person and the real time they did it, then sent when signal
// returns. Tag numbers are never issued offline (Alex's rule): only work on a
// tag that already has a number can be queued.
import { useEffect, useState } from 'react'
import { idbDel, idbEntries, idbPut } from './local'
import type { TagJob } from '../components/TagActions'

export interface Queued { job: TagJob; queuedAt: string; tries: number; lastError?: string }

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
        const r = await runTagAction(q.job)
        await idbDel('outbox', key); sent++; if (r.held) held++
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
