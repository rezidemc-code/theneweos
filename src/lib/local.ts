// Device storage for EOS: form drafts, the offline outbox and a read cache.
// One IndexedDB database, three stores. Every call fails soft: if the browser
// refuses storage (private mode, iOS eviction) the app still works online.

const DB = 'eos-device'
const VERSION = 1
export type Store = 'drafts' | 'outbox' | 'cache'

let dbp: Promise<IDBDatabase> | null = null
function db() {
  if (!dbp) dbp = new Promise((res, rej) => {
    const r = indexedDB.open(DB, VERSION)
    r.onupgradeneeded = () => {
      const d = r.result
      for (const s of ['drafts', 'outbox', 'cache']) if (!d.objectStoreNames.contains(s)) d.createObjectStore(s)
    }
    r.onsuccess = () => res(r.result)
    r.onerror = () => { dbp = null; rej(r.error) }
  })
  return dbp
}

function tx<T>(store: Store, mode: IDBTransactionMode, fn: (s: IDBObjectStore) => IDBRequest<T>): Promise<T> {
  return db().then(d => new Promise<T>((res, rej) => {
    const t = d.transaction(store, mode)
    const q = fn(t.objectStore(store))
    q.onsuccess = () => res(q.result)
    q.onerror = () => rej(q.error)
  }))
}

export const idbGet = <T>(store: Store, key: string) => tx<T | undefined>(store, 'readonly', s => s.get(key) as IDBRequest<T | undefined>).catch(() => undefined)
export const idbPut = (store: Store, key: string, value: unknown) => tx(store, 'readwrite', s => s.put(value, key)).then(() => true, () => false)
export const idbDel = (store: Store, key: string) => tx(store, 'readwrite', s => s.delete(key)).then(() => true, () => false)
export async function idbEntries<T>(store: Store, prefix = ''): Promise<[string, T][]> {
  try {
    const keys = (await tx<IDBValidKey[]>(store, 'readonly', s => s.getAllKeys())) as string[]
    const vals = (await tx<T[]>(store, 'readonly', s => s.getAll())) as T[]
    return keys.map((k, i) => [k, vals[i]] as [string, T]).filter(([k]) => k.startsWith(prefix))
  } catch { return [] }
}

// Wipe everything one person left on this device (sign-out on a shared site phone)
export async function wipeUser(userId: string) {
  for (const s of ['drafts', 'cache'] as Store[]) for (const [k] of await idbEntries(s, `${userId}:`)) await idbDel(s, k)
}
