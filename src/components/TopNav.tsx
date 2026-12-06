import { useEffect, useState } from 'react'
import { supabase, type EventRow, type Profile } from '../lib/supabase'
import { ago } from '../lib/format'
import { wipeUser } from '../lib/local'
import { ScanButton } from './Qr'

const TABS = [['home', 'Home'], ['clients', 'Clients'], ['projects', 'Projects'], ['tags', 'Tags'], ['hse', 'HSE'], ['quotes', 'Quotes'], ['yard', 'Yard'], ['planner', 'Planner']]

export function TopNav({ page, theme, setTheme, profile }: { page: string; theme: string; setTheme: (t: string) => void; profile: Profile }) {
  const [events, setEvents] = useState<EventRow[]>([])
  const [live, setLive] = useState(false)

  useEffect(() => {
    supabase.from('events').select('*').order('at', { ascending: false }).limit(12).then(({ data }) => setEvents(data ?? []))
    const ch = supabase.channel('events-feed')
      .on('postgres_changes', { event: 'INSERT', schema: 'public', table: 'events' }, p => setEvents(e => [p.new as EventRow, ...e].slice(0, 12)))
      .subscribe(s => setLive(s === 'SUBSCRIBED'))
    return () => { supabase.removeChannel(ch) }
  }, [])

  const items = events.length ? events : []
  return (
    <header className="top">
      <div className="bar">
        <a href="#/home" className="brand"><span className="dot eos-pulse" aria-hidden="true" />EOS</a>
        <nav className="nav" aria-label="Main">
          {TABS.map(([k, l]) => <a key={k} href={`#/${k}`} className={page === k || (k === 'projects' && page === 'project') || (k === 'clients' && page === 'client') ? 'on' : ''}>{l}</a>)}
        </nav>
        <div className="spacer" />
        <ScanButton />
        <span className="pill"><span className={`dot ${live ? 'eos-pulse' : ''}`} style={live ? {} : { background: 'var(--muted)', boxShadow: 'none' }} />{live ? 'Live' : 'Connecting'}</span>
        <div className="toggle" role="group" aria-label="Colour mode">
          <button className={theme === 'black' ? 'on' : ''} onClick={() => setTheme('black')} aria-pressed={theme === 'black'}>Black</button>
          <button className={theme === 'eire' ? 'on' : ''} onClick={() => setTheme('eire')} aria-pressed={theme === 'eire'}>Green</button>
          <button className={theme === 'white' ? 'on' : ''} onClick={() => setTheme('white')} aria-pressed={theme === 'white'}>White</button>
        </div>
        <button className="btn" onClick={async () => { await wipeUser(profile.id); await supabase.auth.signOut() }} title={profile.email}>Sign out</button>
      </div>
      {items.length > 0 && (
        <div className="ticker" aria-label="Latest activity">
          <div className="ticker-track eos-tick">
            {[...items, ...items].map((e, i) => (
              <span key={i}><span className={`t-${e.tone}`}>●</span> <b>{e.title}</b> <span className="muted">{e.detail ?? ''} · {ago(e.at)}</span></span>
            ))}
          </div>
        </div>
      )}
    </header>
  )
}
