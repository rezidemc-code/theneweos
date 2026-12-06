import { supabase } from './supabase'
import { useQuery } from './useQuery'

// BD is locked to named people (AV, 6 Dec 2026). The database decides; this only hides the tab.
export function useBdAccess(userId: string) {
  const q = useQuery<boolean>(() => supabase.rpc('bd_can'), [userId], 'bd-can')
  return q.data === true
}
