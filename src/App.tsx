import { Overview } from './pages/Overview'
import { useEffect, useState } from 'react'
import type { Session } from '@supabase/supabase-js'
import { supabase, type Profile } from './lib/supabase'
import { useRoute } from './lib/route'
import { TopNav } from './components/TopNav'
import { Home } from './pages/Home'
import { Projects, ProjectPage } from './pages/Projects'
import { Tags, TagPage, PublicTag } from './pages/Tags'
import { HsePage } from './pages/Hse'
import { Pending, SignIn } from './pages/Other'
import { Clients, ClientPage } from './pages/Clients'
import { QuotesPage } from './pages/Quotes'
import { PlannerPage, YardPage } from './pages/Yard'
import { HandoverPage } from './components/Handover'
import { AcceptQuote } from './pages/AcceptQuote'

export default function App() {
  const [theme, setTheme] = useState(() => { const t = localStorage.getItem('eos-theme'); return !t || t === 'green' ? 'black' : t })
  const [session, setSession] = useState<Session | null | undefined>(undefined)
  const [profile, setProfile] = useState<Profile | null>(null)
  const [profileError, setProfileError] = useState<string | null>(null)
  const [page, arg, ...rest] = useRoute()

  useEffect(() => { document.documentElement.dataset.theme = page === 'q' ? 'white' : theme; localStorage.setItem('eos-theme', theme) }, [theme, page])
  useEffect(() => {
    supabase.auth.getSession().then(({ data }) => setSession(data.session))
    const { data } = supabase.auth.onAuthStateChange((_e, s) => setSession(s))
    return () => data.subscription.unsubscribe()
  }, [])
  useEffect(() => {
    if (!session) { setProfile(null); return }
    supabase.from('profiles').select('*').eq('id', session.user.id).single().then(({ data, error }) => { setProfile(data); setProfileError(error?.message ?? null) })
  }, [session])

  // Public QR page works without sign-in
  if (page === 't' && arg) return <PublicTag tagNo={decodeURIComponent(arg)} />
  if (page === 'q' && arg) return <AcceptQuote token={arg} />
  if (session === undefined) return <div className="center muted">Loading…</div>
  if (!session) return <SignIn />
  if (profileError) return <div className="center"><div className="card auth"><h2>Could not load your account</h2><p className="muted small">{profileError}</p><button className="btn" onClick={() => supabase.auth.signOut()}>Sign out</button></div></div>
  if (!profile) return <div className="center muted">Loading your profile…</div>
  if (!profile.role) return <Pending profile={profile} />

  let body
  switch (page) {
    case 'overview': body = <Overview sub={arg} />; break
    case 'clients': body = <Clients role={profile.role} />; break
    case 'client': body = <ClientPage id={arg ?? ''} role={profile.role} me={{ id: profile.id, name: profile.full_name ?? profile.email }} />; break
    case 'projects': body = <Projects role={profile.role} />; break
    case 'project': body = <ProjectPage jobNo={decodeURIComponent(arg ?? '')} role={profile.role} me={{ id: profile.id, name: profile.full_name ?? profile.email }} />; break
    case 'tags': body = <Tags />; break
    case 'tag': body = <TagPage tagNo={decodeURIComponent(arg ?? '')} action={rest[0]} role={profile.role} me={{ id: profile.id, name: profile.full_name ?? profile.email }} />; break
    case 'hse': body = <HsePage sub={arg} arg={rest[0]} role={profile.role} me={{ id: profile.id, name: profile.full_name ?? profile.email }} />; break
    case 'quotes': body = <QuotesPage tab={arg} arg={rest[0]} projectId={rest[1]} role={profile.role} me={{ id: profile.id, name: profile.full_name ?? profile.email }} />; break
    case 'yard': body = <YardPage sub={arg} arg={rest[0]} role={profile.role} me={{ id: profile.id, name: profile.full_name ?? profile.email }} />; break
    case 'handover': body = <HandoverPage jobNo={decodeURIComponent(arg ?? '')} tagNo={rest[0] ? decodeURIComponent(rest[0]) : undefined} role={profile.role} me={{ id: profile.id, name: profile.full_name ?? profile.email }} />; break
    case 'planner': body = <PlannerPage sub={arg} role={profile.role} />; break
    default: body = <Home />
  }
  return <><TopNav page={page} theme={theme} setTheme={setTheme} profile={profile} />{body}</>
}
