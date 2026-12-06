import { useEffect, useState } from 'react'
import { supabase } from '../lib/supabase'
import { money } from '../lib/format'

// Public quote page (AV, 6 Dec 2026). No sign-in. Shows the quote exactly as sent and lets the client accept, ask for changes or decline.
// The client signs for themselves (typed name, position, authority tick). ETA never signs for the client.
interface Link { quote_no: string; revision: string; title: string; client_name: string; total: number; valid_until: string; status: string; html: string; responded_at: string | null; resp_name: string | null }
type Action = 'accepted' | 'changes' | 'declined'
const REASONS = ['Price', 'Timing', 'Scope changed', 'Went with another contractor', 'Project cancelled', 'Other']
const dmy = (s: string) => new Date(s).toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric' })

export function AcceptQuote({ token }: { token: string }) {
  const [l, setL] = useState<Link | null | undefined>(undefined)
  const [act, setAct] = useState<Action | null>(null)
  const [f, setF] = useState({ name: '', position: '', email: '', po: '', note: '', reason: '', authority: false, terms: false })
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [done, setDone] = useState<Action | null>(null)
  useEffect(() => { supabase.rpc('quote_link_open', { p_token: token }).then(({ data, error }) => setL(error ? null : (data as Link | null))) }, [token])

  const need = !act ? [] : [!f.name.trim() && 'your name', act === 'accepted' && !f.position.trim() && 'your position', act === 'accepted' && !f.authority && 'the authority tick',
    act === 'accepted' && !f.terms && 'the terms tick', act === 'changes' && !f.note.trim() && 'what you would like changed', act === 'declined' && !f.reason && 'a reason'].filter(Boolean) as string[]
  const send = async () => {
    if (!act) return
    setBusy(true); setErr(null)
    const { data, error } = await supabase.rpc('quote_link_respond', { p_token: token, p_action: act, p_name: f.name, p_position: f.position, p_email: f.email, p_po: f.po, p_note: f.note, p_reason: f.reason, p_agent: navigator.userAgent })
    setBusy(false)
    if (error) return setErr('That did not go through. Check your connection and try again.')
    if (data === act) { setDone(act); return }
    setErr(data === 'expired' ? 'This quote has expired. Please contact us for an updated quote.' : data === 'superseded' ? 'A newer revision of this quote has been sent. Please use the latest link.' : `This quote can no longer be answered here (${data}).`)
  }

  if (l === undefined) return <div className="center muted">Loading your quote…</div>
  if (l === null) return <div className="center"><div className="card auth"><h2>Quote not found</h2><p className="muted">This link is not valid. Please check you have the full link from our email, or contact Éire Total Access.</p></div></div>

  const status = done ?? l.status
  const open = status === 'sent'
  const banner: Record<string, [string, string, string]> = {
    accepted: ['t-ok', '✓', `Accepted${l.resp_name && !done ? ` by ${l.resp_name}` : ''}${l.responded_at && !done ? ` on ${dmy(l.responded_at)}` : ''}. Thank you, our team will be in touch to book the work.`],
    changes: ['t-warn', '✎', 'Thanks. We have your change request and will send a revised quote.'],
    declined: ['t-bad', '✕', 'Declined. Thanks for letting us know.'],
    expired: ['t-warn', '!', `This quote expired on ${dmy(l.valid_until)}. Please contact us for an updated quote.`],
    superseded: ['t-warn', '!', 'A newer revision of this quote has been sent. Please use the latest link in your email.'],
    withdrawn: ['t-warn', '!', 'This quote has been withdrawn. Please contact us.'],
  }
  const b = banner[status]
  return (
    <div className="aq">
      <div className="aq-top">
        <div><p className="muted small">Quote {l.quote_no} · Rev {l.revision} · for {l.client_name}</p><h1>{l.title}</h1></div>
        <div style={{ textAlign: 'right' }}><p className="muted small">Total ex GST</p><div className="num" style={{ font: '700 26px Jost, sans-serif' }}>{money(Number(l.total))}</div>
          {open && <p className="muted small">Valid until {dmy(l.valid_until)}</p>}</div>
      </div>
      {b && <div className={`card ${b[0]}`} role="status" style={{ margin: '12px 0', fontWeight: 600 }}>{b[1]} {b[2]}</div>}
      {open && !act && <div className="aq-actions card">
        <p style={{ fontWeight: 700 }}>Ready to go ahead?</p>
        <p className="muted small">Read the quote below, then choose one. It takes about a minute and you will not need an account.</p>
        <div className="chips" style={{ marginTop: 10 }}>
          <button className="btn primary" onClick={() => setAct('accepted')}>✓ Accept quote</button>
          <button className="btn" onClick={() => setAct('changes')}>✎ Ask for changes</button>
          <button className="btn" onClick={() => setAct('declined')}>✕ Decline</button>
          <button className="btn" onClick={() => print()}>Print or save PDF</button>
        </div>
      </div>}
      {open && act && <div className="aq-actions card">
        <p style={{ fontWeight: 700 }}>{act === 'accepted' ? `Accept quote ${l.quote_no} Rev ${l.revision}, ${money(Number(l.total))} ex GST` : act === 'changes' ? 'Ask for changes' : 'Decline this quote'}</p>
        <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit,minmax(200px,1fr))', gap: 10, marginTop: 10 }}>
          <label className="small">Your full name<input className="field" autoComplete="name" value={f.name} onChange={e => setF({ ...f, name: e.target.value })} /></label>
          {act !== 'declined' && <label className="small">Position{act === 'changes' ? ' (optional)' : ''}<input className="field" autoComplete="organization-title" value={f.position} onChange={e => setF({ ...f, position: e.target.value })} /></label>}
          <label className="small">Email (optional, for your copy)<input className="field" type="email" autoComplete="email" value={f.email} onChange={e => setF({ ...f, email: e.target.value })} /></label>
          {act === 'accepted' && <label className="small">Purchase order no. (optional)<input className="field" value={f.po} onChange={e => setF({ ...f, po: e.target.value })} /></label>}
        </div>
        {act === 'declined' && <><p className="small" style={{ marginTop: 10 }}>Main reason</p><div className="chips" role="radiogroup" aria-label="Reason">{REASONS.map(r => <button key={r} type="button" role="radio" aria-checked={f.reason === r} className={`chip ${f.reason === r ? 'on' : ''}`} style={{ minHeight: 48 }} onClick={() => setF({ ...f, reason: r })}>{f.reason === r ? '✓ ' : ''}{r}</button>)}</div></>}
        <label className="small" style={{ display: 'block', marginTop: 10 }}>{act === 'changes' ? 'What would you like changed?' : 'Anything else we should know? (optional)'}
          <textarea className="field" rows={3} style={{ width: '100%' }} value={f.note} onChange={e => setF({ ...f, note: e.target.value })} placeholder={act === 'accepted' ? 'Start date, site contact, access times' : ''} /></label>
        {act === 'accepted' && <>
          <label className="small aq-tick"><input type="checkbox" checked={f.authority} onChange={e => setF({ ...f, authority: e.target.checked })} /> I am authorised to accept this quote for {l.client_name}.</label>
          <label className="small aq-tick"><input type="checkbox" checked={f.terms} onChange={e => setF({ ...f, terms: e.target.checked })} /> I accept the price, inclusions, exclusions and clarifications in this quote.</label>
        </>}
        {err && <p className="small t-bad" role="alert" style={{ marginTop: 8 }}>✕ {err}</p>}
        {need.length > 0 && <p className="small muted" style={{ marginTop: 8 }}>Still needed: {need.join(', ')}.</p>}
        <div className="chips" style={{ marginTop: 10 }}>
          <button className="btn" onClick={() => { setAct(null); setErr(null) }}>Back</button>
          <button className="btn primary" disabled={busy || need.length > 0} onClick={send}>{busy ? 'Sending…' : act === 'accepted' ? 'Accept quote' : act === 'changes' ? 'Send change request' : 'Decline quote'}</button>
        </div>
      </div>}
      <div className="aq-doc" dangerouslySetInnerHTML={{ __html: l.html }} />
    </div>
  )
}
