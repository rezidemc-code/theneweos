import { SyncChip } from './Status'
import { useEffect, useLayoutEffect, useRef, useState, type ReactNode } from 'react'
import { supabase, type EventRow, type Profile } from '../lib/supabase'
import { ago } from '../lib/format'
import { wipeUser } from '../lib/local'
import { pending } from '../lib/outbox'
import { ScanButton } from './Qr'
import { NoticeBell } from './Loop'
import { SearchButton } from './Search'

const PHONE: [string, string, string][] = [['home', 'Home', '⌂'], ['projects', 'Projects', '▦'], ['hse', 'HSE', '✚']]
const TABS = [['home', 'Home'], ['overview', 'Overview'], ['clients', 'Clients'], ['projects', 'Projects'], ['hse', 'HSE'], ['quotes', 'Quotes'], ['yard', 'Yard'], ['planner', 'Planner'], ['commercial', 'Commercial']]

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
  const tabs = TABS.filter(([k]) => k !== 'commercial' || ['admin', 'management', 'contract_admin'].includes(profile.role ?? ''))
  return (
    <>
    <header className="top">
      <div className="bar">
        <a href="#/home" className="brand" aria-label="EOS home"><span className="dot eos-pulse" aria-hidden="true" />EOS</a>
        <DeskTabs tabs={tabs} on={on} page={page} />
        <div className="tools">
          <SearchButton />
          <span className="desk"><ScanButton /></span>
          <NoticeBell userId={profile.id} />
          <SyncChip userId={profile.id} />
          <span className="desk"><Account profile={profile} skins={skins} live={live} signOut={signOut} /></span>
        </div>
      </div>
      {items.length > 0 && (
        <div className="ticker desk" aria-label="Latest activity">
          <span className="ticker-live"><span className={`dot ${live ? 'eos-pulse' : 'off'}`} aria-hidden="true" />{live ? 'Live' : 'Connecting'}</span>
          <div className="ticker-win">
            <div className="ticker-track eos-tick">
              {[...items, ...items].map((e, i) => (
                <span key={i} aria-hidden={i >= items.length || undefined}><span className={`t-${e.tone}`}>●</span> <b>{e.title}</b> <span className="muted">{e.detail ?? ''} · {ago(e.at)}</span></span>
              ))}
            </div>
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
          <div className="sheet-links">{TABS.filter(([k]) => !PHONE.some(p => p[0] === k) && (k !== 'commercial' || ['admin', 'management', 'contract_admin'].includes(profile.role ?? ''))).map(([k, l]) => <a key={k} className="btn" href={`#/${k}`}>{l}</a>)}{profile.role === 'admin' && <a className="btn" href="#/users">Users and roles</a>}{(profile.role === 'admin' || profile.role === 'management') && <a className="btn" href="#/history">Change history</a>}</div>
          <p className="small muted" style={{ margin: '14px 0 6px' }}>Colour</p>{skins}
          {items.length > 0 && <><p className="small muted" style={{ margin: '14px 0 6px' }}>Latest activity</p>
            <div className="list small">{items.slice(0, 6).map(e => <div key={e.id}><span className={`t-${e.tone}`}>●</span><b>{e.title}</b><span className="muted">{ago(e.at)}</span></div>)}</div></>}
          <p className="small muted" style={{ margin: '14px 0 0' }}><span className={`dot ${live ? 'eos-pulse' : 'off'}`} aria-hidden="true" /> {live ? 'Live updates on' : 'Connecting for live updates'}</p>
          <button className="btn" style={{ marginTop: 14, width: '100%' }} onClick={signOut}>Sign out {profile.full_name ?? profile.email}</button>
        </div>
      </div>
    )}
    </>
  )
}

// Desktop tabs: as many as fit on one line, the rest go under More (keeps the bar one row at any width)
function DeskTabs({ tabs, on, page }: { tabs: string[][]; on: (k: string) => boolean; page: string }) {
  const box = useRef<HTMLElement>(null), ruler = useRef<HTMLDivElement>(null)
  const [fit, setFit] = useState(tabs.length)
  const [open, setOpen] = useState(false)
  useLayoutEffect(() => {
    const el = box.current, r = ruler.current
    if (!el || !r) return
    const measure = () => {
      const w = [...r.children].map(c => (c as HTMLElement).offsetWidth + 2)
      const more = w.pop() ?? 90, room = el.clientWidth
      if (w.reduce((a, b) => a + b, 0) <= room) return setFit(w.length)
      let used = 0, n = 0
      while (n < w.length && used + w[n] <= room - more) used += w[n++]
      setFit(n)
    }
    measure()
    const ro = new ResizeObserver(measure); ro.observe(el)
    document.fonts?.ready.then(measure)
    return () => ro.disconnect()
  }, [tabs.length])
  useEffect(() => { setOpen(false) }, [page])
  useEffect(() => {
    if (!open) return
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    addEventListener('keydown', esc); return () => removeEventListener('keydown', esc)
  }, [open])
  const shown = tabs.slice(0, fit), rest = tabs.slice(fit)
  const restOn = rest.find(([k]) => on(k))
  const link = ([k, l]: string[]) => <a key={k} href={`#/${k}`} className={on(k) ? 'on' : ''} aria-current={on(k) ? 'page' : undefined}>{l}</a>
  return (
    <nav className="nav desk" aria-label="Main" ref={box}>
      <div className="nav-ruler" ref={ruler} aria-hidden="true">{tabs.map(([k, l]) => <a key={k}>{l}</a>)}<button className="nav-more">More ▾</button></div>
      {shown.map(link)}
      {rest.length > 0 && <span className="nav-more-wrap">
        <button className={`nav-more ${restOn ? 'on' : ''}`} aria-expanded={open} aria-haspopup="true" onClick={() => setOpen(o => !o)}>{restOn ? restOn[1] : 'More'} <span aria-hidden="true">▾</span></button>
        {open && <>
          <span className="pop-scrim" onClick={() => setOpen(false)} />
          <span className="card pop nav-pop">{rest.map(link)}</span>
        </>}
      </span>}
    </nav>
  )
}

// Account menu: the person, colour mode and the admin links, out of the bar
function Account({ profile, skins, live, signOut }: { profile: Profile; skins: ReactNode; live: boolean; signOut: () => void }) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    if (!open) return
    const esc = (e: KeyboardEvent) => e.key === 'Escape' && setOpen(false)
    const nav = () => setOpen(false)
    addEventListener('keydown', esc); addEventListener('hashchange', nav)
    return () => { removeEventListener('keydown', esc); removeEventListener('hashchange', nav) }
  }, [open])
  const name = profile.full_name ?? profile.email
  const initials = (profile.full_name ?? profile.email ?? '?').split(/[\s@.]+/).filter(Boolean).slice(0, 2).map(w => w[0].toUpperCase()).join('')
  const role = (profile.role ?? '').replace(/_/g, ' ')
  return (
    <span className="acct">
      <button className="acct-btn" aria-expanded={open} aria-haspopup="true" aria-label={`Account, ${name}`} onClick={() => setOpen(o => !o)}>
        <span className="avatar" aria-hidden="true">{initials}</span><span aria-hidden="true" className="muted">▾</span>
      </button>
      {open && <>
        <span className="pop-scrim" onClick={() => setOpen(false)} />
        <span className="card pop acct-pop">
          <span className="acct-who"><span className="avatar lg" aria-hidden="true">{initials}</span><span><b>{name}</b><br /><span className="muted small">{profile.email}{role && ` · ${role}`}</span></span></span>
          <span className="small muted acct-h">Colour</span>{skins}
          {(profile.role === 'admin' || profile.role === 'management') && <span className="acct-links">
            {profile.role === 'admin' && <a href="#/users">Users and roles</a>}
            <a href="#/history">Change history</a>
          </span>}
          <span className="small muted acct-live"><span className={`dot ${live ? 'eos-pulse' : 'off'}`} aria-hidden="true" />{live ? 'Live updates on' : 'Connecting for live updates'}</span>
          <button className="btn acct-out" onClick={signOut}>Sign out</button>
        </span>
      </>}
    </span>
  )
}
