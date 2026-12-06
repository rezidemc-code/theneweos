import { useState } from 'react'
import { supabase, type Profile } from '../lib/supabase'

export function Placeholder({ title, blurb }: { title: string; blurb: string }) {
  return (
    <main>
      <div className="head"><h1>{title}</h1><span className="pill">Coming next</span></div>
      <div className="card"><p>{blurb}</p><p className="muted small">The screens are in the screen map. The data for this area is already in the database.</p></div>
    </main>
  )
}

// Sign in with full name and PIN by default (AV, 6 Dec 2026). Email and password stays for the office and clients.
export function SignIn() {
  const [mode, setMode] = useState<'pin' | 'email'>(() => (localStorage.getItem('eos-signin') === 'email' ? 'email' : 'pin'))
  const [name, setName] = useState(() => localStorage.getItem('eos-signin-name') ?? '')
  const [pin, setPin] = useState('')
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const pick = (m: 'pin' | 'email') => { setMode(m); setMsg(null); try { localStorage.setItem('eos-signin', m) } catch { /* private mode */ } }
  const run = async (how: 'in' | 'up') => {
    setBusy(true); setMsg(null)
    const r = how === 'in'
      ? await supabase.auth.signInWithPassword({ email, password: pw })
      : await supabase.auth.signUp({ email, password: pw, options: { emailRedirectTo: location.origin } })
    setBusy(false)
    if (r.error) setMsg(r.error.message)
    else if (how === 'up' && !r.data.session) setMsg('Check your email to confirm, then sign in.')
  }
  const pinIn = async () => {
    setBusy(true); setMsg(null)
    const { data, error } = await supabase.functions.invoke('pin-login', { body: { name, pin } })
    if (error || !data?.access_token) {
      setBusy(false); setPin('')
      let text = data?.error as string | undefined
      if (!text && error && 'context' in error) { try { text = (await (error as { context: Response }).context.json()).error } catch { /* not json */ } }
      return setMsg(text ?? 'Could not sign in. Check your connection.')
    }
    try { localStorage.setItem('eos-signin-name', name.trim()) } catch { /* private mode */ }
    const s = await supabase.auth.setSession({ access_token: data.access_token, refresh_token: data.refresh_token })
    setBusy(false)
    if (s.error) setMsg(s.error.message)
  }
  return (
    <div className="center" style={{ background: 'radial-gradient(circle at 50% 0%, var(--deep), var(--bg) 60%)' }}>
      <form className="card auth eos-rise" onSubmit={e => { e.preventDefault(); if (mode === 'pin') pinIn(); else run('in') }}>
        <p className="brand"><span className="dot eos-pulse" />EOS</p>
        <h1 style={{ margin: '12px 0 4px' }}>Sign in</h1>
        <p className="muted small" style={{ marginBottom: 12 }}>Eire Total Access operating system. Demo build.</p>
        <div className="qb-seg" role="radiogroup" aria-label="Sign in with" style={{ marginBottom: 12 }}>
          <button type="button" role="radio" aria-checked={mode === 'pin'} className={mode === 'pin' ? 'on' : ''} onClick={() => pick('pin')}>Name and PIN</button>
          <button type="button" role="radio" aria-checked={mode === 'email'} className={mode === 'email' ? 'on' : ''} onClick={() => pick('email')}>Email</button>
        </div>
        {mode === 'pin' ? <>
          <label className="small">Full name<input className="field" autoComplete="name" autoCapitalize="words" required value={name} onChange={e => setName(e.target.value)} placeholder="First and last name, or work email" /></label>
          <label className="small" style={{ display: 'block', marginTop: 10 }}>PIN<input className="field num" type="password" inputMode="numeric" autoComplete="current-password" pattern="[0-9]{6}" maxLength={6} required value={pin} onChange={e => setPin(e.target.value.replace(/\D/g, ''))} placeholder="6 digits" /></label>
        </> : <>
          <label className="small">Email<input className="field" type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} /></label>
          <label className="small" style={{ display: 'block', marginTop: 10 }}>Password<input className="field" type="password" autoComplete="current-password" required minLength={6} value={pw} onChange={e => setPw(e.target.value)} /></label>
        </>}
        {msg && <p className="small t-bad" role="alert" style={{ marginTop: 10 }}>✕ {msg}</p>}
        <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
          <button className="btn primary" disabled={busy} type="submit" style={{ flex: 1 }}>{busy ? 'Signing in…' : 'Sign in'}</button>
          {mode === 'email' && <button className="btn" disabled={busy} type="button" onClick={() => run('up')}>Create account</button>}
        </div>
        {mode === 'pin' && <p className="muted small" style={{ marginTop: 12 }}>No PIN yet, or forgotten it? Ask an admin to set one for you.</p>}
      </form>
    </div>
  )
}

export function Pending({ profile }: { profile: Profile }) {
  return (
    <div className="center">
      <div className="card auth">
        <p className="brand"><span className="dot" />EOS</p>
        <h1 style={{ margin: '12px 0' }}>Waiting for approval</h1>
        <p>Your account <b>{profile.email}</b> is set up. An admin needs to give you a role before you can see job data.</p>
        <button className="btn" style={{ marginTop: 12 }} onClick={() => supabase.auth.signOut()}>Sign out</button>
      </div>
    </div>
  )
}
