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

export function SignIn() {
  const [email, setEmail] = useState('')
  const [pw, setPw] = useState('')
  const [msg, setMsg] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const run = async (mode: 'in' | 'up') => {
    setBusy(true); setMsg(null)
    const r = mode === 'in'
      ? await supabase.auth.signInWithPassword({ email, password: pw })
      : await supabase.auth.signUp({ email, password: pw, options: { emailRedirectTo: location.origin } })
    setBusy(false)
    if (r.error) setMsg(r.error.message)
    else if (mode === 'up' && !r.data.session) setMsg('Check your email to confirm, then sign in.')
  }
  return (
    <div className="center" style={{ background: 'radial-gradient(circle at 50% 0%, var(--deep), var(--bg) 60%)' }}>
      <form className="card auth eos-rise" onSubmit={e => { e.preventDefault(); run('in') }}>
        <p className="brand"><span className="dot eos-pulse" />EOS</p>
        <h1 style={{ margin: '12px 0 4px' }}>Sign in</h1>
        <p className="muted small" style={{ marginBottom: 16 }}>Eire Total Access operating system. Demo build.</p>
        <label className="small">Email<input className="field" type="email" autoComplete="email" required value={email} onChange={e => setEmail(e.target.value)} /></label>
        <label className="small" style={{ display: 'block', marginTop: 10 }}>Password<input className="field" type="password" autoComplete="current-password" required minLength={8} value={pw} onChange={e => setPw(e.target.value)} /></label>
        {msg && <p className="small" role="status" style={{ marginTop: 10 }}>{msg}</p>}
        <div style={{ display: 'flex', gap: 8, marginTop: 16 }}>
          <button className="btn primary" disabled={busy} type="submit" style={{ flex: 1 }}>Sign in</button>
          <button className="btn" disabled={busy} type="button" onClick={() => run('up')}>Create account</button>
        </div>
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
