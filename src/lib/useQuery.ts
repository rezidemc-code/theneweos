import { useEffect, useState } from 'react'

export function useQuery<T>(fn: () => PromiseLike<{ data: unknown; error: { message: string } | null }>, deps: unknown[] = []) {
  const [data, setData] = useState<T | null>(null)
  const [error, setError] = useState<string | null>(null)
  const [loading, setLoading] = useState(true)
  useEffect(() => {
    let live = true
    setLoading(true)
    Promise.resolve(fn()).then(({ data, error }) => {
      if (!live) return
      setData(data as T | null); setError(error?.message ?? null); setLoading(false)
    }, (e: unknown) => { if (live) { setError(String(e)); setLoading(false) } })
    return () => { live = false }
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, deps)
  return { data, error, loading }
}
