import { SyncChip } from './Status'
import { useEffect, useState } from 'react'
import { supabase, type EventRow, type Profile } from '../lib/supabase'
import { ago } from '../lib/format'
import { wipeUser } from '../lib/local'
import { pending } from '../lib/outbox'
import { ScanButton } from './Qr'
import { NoticeBell } from './Loop'
import { SearchButton } from './Search'
import { useBdAccess } from '../lib/bdAccess'

const PHONE: [string, string, string][] = [['home', 'Home', '⌂'], ['projects', 'Projects', '▦'], ['hse', 'HSE', '✚']]
const TABS = [['home', 'Home'], ['overview', 'Overview'], ['clients', 'Clients'], ['projects', 'Projects'], ['hse', 'HSE'], ['quotes', 'Quotes'], ['yard', 'Yard'], ['planner', 'Planner'], ['commercial', 'Commercial']]

export function TopNav({ page, theme, setTheme, profile }: { page: string; theme: string; setTheme: (t: string) => void; profile: Profile }) {
  const [events, setEvents] = useState<EventRow[]>([])
  // BD shows only for the named BD team
  const bd = useBdAccess(profile.id)
  const tabs = bd ? [...TABS.slice(0, 6), ['bd', 'BD'], ...TABS.slice(6)] : TABS
  const [live, setLive] = useState(false)

  useEffect(() => {
    supabase.from('events').select('*').order('at', { ascending: false }).limit(12).then(({ data }) => setEvents(data ?? []))
    const ch = supabase.channel('events-feed')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'events' }, p => setEvents(e => [p.new as EventRow, ...e].slice(0, 12)))
      .subscribe(s => setLive(s === 'SUBSCRIBED'))
    return () => { supabase.removeChannel(ch) }
  }, [])

  const items = events.length ? events : []
  const [more, setMore] = useState(false)
  useEffect(() => { setMore(false) }, [page])
  const on = (k: string) => page === k || (k === 'projects' && (page === 'project' || page === 'labels')) || (k === 'clients' && page === 'client') || (k === 'hse' && (page === 'tag' || page === 'tags'))
  const tab = ([k, l, i]: [string, string, string]) => <a key={k} href={`#/${k}`} className={on(k) ? 'on' : ''} aria-current={on(k) ? 'page' : undefined}><span aria-hidden="true">{i}</span>{l}</a>
  const signOut = async () => {
    // Checks waiting to send are signed work: they stay on the phone and send next time this person signs in
    const waiting = (await pending(profile.id)).length
    if (waiting && !confirm(`${waiting} check${waiting === 1 ? ' is' : 's are'} still waiting to send. They stay on this phone and send when you sign in again with signal. Sign out anyway?`)) return
    await wipeUser(profile.id); await supabase.auth.signOut()
  }
  const skins = (
    <div className="toggle" role="group" aria-label="Colour mode">
      {[['black', 'Black'], ['eire', 'Green'], ['white', 'White']].map(([k, l]) => <button key={k} className={theme === k ? 'on' : ''} onClick={() => setTheme(k)} aria-pressed={theme === k}>{l}</button>)}
    </div>
  )
  const livePill = <span className="pill"><span className={`dot ${live ? 'eos-pulse' : ''}`} style={live ? {} : { background: 'var(--muted)', boxShadow: 'none' }} />{live ? 'Live' : 'Connecting'}</span>
  return (
    <>
    <header className="top">
      <div className="bar">
        <a href="#/home" className="brand"><span className="dot eos-pulse" aria-hidden="true" />EOS</a>
        <nav className="nav desk" aria-label="Main">
          {tabs.filter(([k]) => k !== 'commercial' || ['admin', 'management', 'contract_admin'].includes(profile.role ?? '')).map(([k, l]) => <a key={k} href={`#/${k}`} className={on(k) ? 'on' : ''} aria-current={on(k) ? 'page' : undefined}>{l}</a>)}
        </nav>
        <div className="spacer" />
        <SearchButton />
        <span className="desk"><ScanButton /></span>
        <NoticeBell userId={profile.id} />
        <SyncChip userId={profile.id} />
        <span className="desk">{livePill}</span>
        <span className="desk">{skins}</span>
        {profile.role === 'admin' && <a className="btn desk" href="#/users" style={{ display: 'inline-flex', alignItems: 'center' }}>Users</a>}
        {(profile.role === 'admin' || profile.role === 'management') && <a className="btn desk" href="#/history" style={{ display: 'inline-flex', alignItems: 'center' }}>History</a>}
        <button className="btn desk" onClick={signOut} title={profile.email}>Sign out</button>
        <span className="phone">{livePill}</span>
      </div>
      {items.length > 0 && (
        <div className="ticker desk" aria-label="Latest activity">
          <div className="ticker-track eos-tick">
            {[...items, ...items].map((e, i) => (
              <span key={i}><span className={`t-${e.tone}`}>●</span> <b>{e.title}</b> <span className="muted">{e.detail ?? ''} · {ago(e.at)}</span></span>
            ))}
          </div>
        </div>
      )}
    </header>
    {/* Phones: thumb-reach bar with the four field jobs and More */}
    <nav className="bottom-bar phone" aria-label="Main">
      {PHONE.slice(0, 2).map(tab)}
      <ScanButton className="bb-scan" />
      {PHONE.slice(2).map(tab)}
      <button className={more ? 'on' : ''} aria-expanded={more} onClick={() => setMore(m => !m)}><span aria-hidden="true">☰</span>More</button>
    </nav>
    {more && (
      <div className="modal phone" role="dialog" aria-modal="true" aria-label="More" onClick={e => e.target === e.currentTarget && setMore(false)}>
        <div className="card sheet">
          <div className="head" style={{ marginBottom: 8 }}><h2>More</h2><button className="btn" onClick={() => setMore(false)}>Close</button></div>
          <div className="sheet-links">{tabs.filter(([k]) => !PHONE.some(p => p[0] === k) && (k !== 'commercial' || ['admin', 'management', 'contract_admin'].includes(profile.role ?? ''))).map(([k, l]) => <a key={k} className="btn" href={`#/${k}`}>{l}</a>)}{profile.role === 'admin' && <a className="btn" href="#/users">Users and roles</a>}{(profile.role === 'admin' || profile.role === 'management') && <a className="btn" href="#/history">Change history</a>}</div>
          <p className="small muted" style={{ margin: '14px 0 6px' }}>Colour</p>{skins}
          {items.length > 0 && <><p className="small muted" style={{ margin: '14px 0 6px' }}>Latest activity</p>
            <div className="list small">{items.slice(0, 6).map(e => <div key={e.id}><span className={`t-${e.tone}`}>●</span><b>{e.title}</b><span className="muted">{ago(e.at)}</span></div>)}</div></>}
          <button className="btn" style={{ marginTop: 14, width: '100%' }} onClick={signOut}>Sign out {profile.full_name ?? profile.email}</button>
        </div>
      </div>
    )}
    </>
  )
}
