import { useEffect, useState } from 'react'

export function useRoute() {
  const read = () => (location.hash.replace(/^#\/?/, '') || 'home').split('/')
  const [parts, setParts] = useState(read)
  useEffect(() => {
    const on = () => { setParts(read()); window.scrollTo(0, 0) }
    addEventListener('hashchange', on)
    return () => removeEventListener('hashchange', on)
  }, [])
  return parts
}
export const go = (path: string) => { location.hash = '/' + path }
