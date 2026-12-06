import { setCacheUser } from './lib/useQuery'
import { idbGet, idbPut } from './lib/local'
import { setActor } from './lib/safe'
import { lazy, Suspense, useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, type Profile } from './lib/supabase'
import { useRoute } from './lib/route'
import { TopNav } from './components/TopNav'
import { OfflineBar, UpdateBanner, UploadProgress } from './components/Status'
import { Home } from './pages/Home'
import { Pending, SignIn } from './pages/Other'
import { startKeyboardHints } from './lib/keyboard'

// Every page except Home loads on demand, so the first paint on a site phone stays small
const pick = <K extends string>(load: () => Promise<Record<K, React.ComponentType<any>>>, name: K) => lazy(() => load().then(m => ({ default: m[name] })))
const Projects = pick(() => import('./pages/Projects'), 'Projects')
const ProjectPage = pick(() => import('./pages/Projects'), 'ProjectPage')
const TagPage = pick(() => import('./pages/Tags'), 'TagPage')
const PublicTag = pick(() => import('./pages/Tags'), 'PublicTag')
const HsePage = pick(() => import('./pages/Hse'), 'HsePage')
const Clients = pick(() => import('./pages/Clients'), 'Clients')
const ClientPage = pick(() => import('./pages/Clients'), 'ClientPage')
const QuotesPage = pick(() => import('./pages/Quotes'), 'QuotesPage')
const PlannerPage = pick(() => import('./pages/Yard'), 'PlannerPage')
const YardPage = pick(() => import('./pages/Yard'), 'YardPage')
const HandoverPage = pick(() => import('./components/Handover'), 'HandoverPage')
const AcceptQuote = pick(() => import('./pages/AcceptQuote'), 'AcceptQuote')
const TagLabels = pick(() => import('./components/Qr'), 'TagLabels')
const ClientPortal = pick(() => import('./pages/Portal'), 'ClientPortal')
const Overview = pick(() => import('./pages/Overview'), 'Overview')
const BdPage = pick(() => import('./pages/Bd'), 'BdPage')
const UsersPage = pick(() => import('./pages/Users'), 'UsersPage')
const CommercialPage = pick(() => import('./pages/CommercialHub'), 'CommercialPage')
const HistoryPage = pick(() => import('./pages/History'), 'HistoryPage')
const WalkMode = pick(() => import('./components/Runs'), 'WalkMode')
const Wait = () => <div className="center muted">Loading…</div>

// Label every table cell with its column header, so tables can stack into cards on phones
function useCellLabels() {
  useEffect(() => {
    const run = () => {
      for (const c of document.querySelectorAll<HTMLTableCellElement>('main table td:not([data-l])')) {
        const t = c.closest('table'); const h = t?.tHead?.rows[0]; if (!h) { c.dataset.l = ''; continue }
        let i = 0, p = c.previousElementSibling as HTMLTableCellElement | null
        while (p) { i += p.colSpan; p = p.previousElementSibling as HTMLTableCellElement | null }
        let n = 0, label = ''
        for (const hc of Array.from(h.cells)) { if (n === i) { label = hc.textContent ?? ''; break } n += hc.colSpan }
        c.dataset.l = label
      }
    }
    const mo = new MutationObserver(run); mo.observe(document.body, { childList: true, subtree: true }); run()
    return () => mo.disconnect()
  }, [])
}

export default function App() {
  useCellLabels()
  useEffect(() => startKeyboardHints(), [])
  const [theme, setTheme] = useState(() => { const t = localStorage.getItem('eos-theme'); return !t || t === 'green' ? 'black' : t })
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [profileError, setProfileError] = useState<string | null>(null)
  const [page, arg, ...rest] = useRoute()
  useEffect(() => { setActor(profile ? { id: profile.id, name: profile.full_name ?? profile.email } : null) }, [profile])

  useEffect(() => { document.documentElement.dataset.theme = page === 'q' ? 'white' : theme; localStorage.setItem('eos-theme', theme) }, [theme, page])
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])
  useEffect(() => {
    if (!session) { setProfile(null); return }
    const uid = session.user.id
    setCacheUser(uid)
    // The profile is cached so a signed-in phone still opens with no signal
    supabase.from('profiles').select('*').eq('id', uid).single().then(async ({ data, error }) => {
      if (data) { setProfile(data); setProfileError(null); idbPut('cache', `${uid}:profile`, data); return }
      const c = await idbGet<Profile>('cache', `${uid}:profile`)
      if (c) setProfile(c); else setProfileError(error?.message ?? 'No signal')
    }, async () => {
      const c = await idbGet<Profile>('cache', `${uid}:profile`)
      if (c) setProfile(c); else setProfileError('No signal, and this phone has no saved copy of your account yet.')
    })
  }, [session])

  // Public QR page works without sign-in
  if (page === 't' && arg) return <Suspense fallback={<Wait />}><PublicTag tagNo={decodeURIComponent(arg)} /></Suspense>
  if (page === 'q' && arg) return <Suspense fallback={<Wait />}><AcceptQuote token={arg} /></Suspense>
  if (session === undefined) return <div className="center muted">Loading…</div>
  if (!session) return <SignIn />
  if (profileError) return <div className="center"><div className="card auth"><h2>Could not load your account</h2><p className="muted small">{profileError}</p><button className="btn" onClick={() => supabase.auth.signOut()}>Sign out</button></div></div>
  if (!profile) return <div className="center muted">Loading your profile…</div>
  if (!profile.role) return <Pending profile={profile} />
  if (profile.role === 'client') return <Suspense fallback={<Wait />}><ClientPortal profile={profile} cert={page === 'cert' && arg ? decodeURIComponent(arg) : undefined} /></Suspense>

  let body
  switch (page) {
    case 'overview': body = <Overview sub={arg} />; break
    case 'users': body = <UsersPage me={profile} />; break
    case 'commercial': body = <CommercialPage sub={arg} role={profile.role} />; break
    case 'history': body = <HistoryPage sub={arg} role={profile.role} />; break
    case 'clients': body = <Clients role={profile.role} />; break
    case 'client': body = <ClientPage id={arg ?? ''} role={profile.role} me={{ id: profile.id, name: profile.full_name ?? profile.email }} />; break
    case 'projects': body = <Projects role={profile.role} />; break
    case 'project': body = <ProjectPage jobNo={decodeURIComponent(arg ?? '')} role={profile.role} me={{ id: profile.id, name: profile.full_name ?? profile.email }} />; break
    case 'tags': body = <HsePage sub="scaffold" arg={rest[0]} role={profile.role} me={{ id: profile.id, name: profile.full_name ?? profile.email }} />; break // tags live within HSE (AV, 6 Dec 2026)
    case 'tag': body = <TagPage tagNo={decodeURIComponent(arg ?? '')} action={rest[0]} role={profile.role} me={{ id: profile.id, name: profile.full_name ?? profile.email }} />; break
    case 'hse': body = <HsePage sub={arg} arg={rest[0]} role={profile.role} me={{ id: profile.id, name: profile.full_name ?? profile.email }} />; break
    case 'quotes': body = <QuotesPage tab={arg} arg={rest[0]} projectId={rest[1]} role={profile.role} me={{ id: profile.id, name: profile.full_name ?? profile.email }} />; break
    case 'yard': body = <YardPage sub={arg} arg={rest[0]} role={profile.role} me={{ id: profile.id, name: profile.full_name ?? profile.email }} />; break
    case 'handover': body = <HandoverPage jobNo={decodeURIComponent(arg ?? '')} tagNo={rest[0] ? decodeURIComponent(rest[0]) : undefined} role={profile.role} me={{ id: profile.id, name: profile.full_name ?? profile.email }} />; break
    case 'labels': body = <TagLabels jobNo={decodeURIComponent(arg ?? '')} />; break
    case 'walk': body = <WalkMode jobNo={decodeURIComponent(arg ?? '')} week={Number(rest[0] ?? 0)} role={profile.role} me={{ id: profile.id, name: profile.full_name ?? profile.email }} />; break
    case 'bd': body = <BdPage sub={arg} arg={rest[0]} role={profile.role} me={{ id: profile.id, name: profile.full_name ?? profile.email }} />; break
    case 'planner': body = <PlannerPage sub={arg} role={profile.role} />; break
    default: body = <Home userId={profile.id} />
  }
  return <><TopNav page={page} theme={theme} setTheme={setTheme} profile={profile} /><OfflineBar userId={profile.id} /><Suspense fallback={<Wait />}>{body}</Suspense><UploadProgress /><UpdateBanner /></>
}
