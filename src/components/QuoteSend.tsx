import { useState } from 'react'
import { renderToStaticMarkup } from 'react-dom/server'
import { supabase } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'
import { ago } from '../lib/format'
import { money } from '../lib/format'
import { ClientDocument } from './ClientDocument'

// Send a quote for online acceptance (AV, 6 Dec 2026).
// Freezes the client document as sent, makes a private link, and opens an email to the client contact with the link.
type DocProps = Parameters<typeof ClientDocument>[0]
interface LinkRow { id: string; token: string; revision: string; total: number; created_at: string; sent_to: string | null; sent_by_name: string | null; status: string; view_count: number
  first_viewed_at: string | null; last_viewed_at: string | null; responded_at: string | null; resp_name: string | null; resp_position: string | null; resp_po: string | null; resp_note: string | null; resp_reason: string | null; valid_until: string }
const LABEL: Record<string, [string, string, string]> = {
  sent: ['t-info', '➤', 'Sent, waiting'], accepted: ['t-ok', '✓', 'Accepted'], changes: ['t-warn', '✎', 'Changes asked'], declined: ['t-bad', '✕', 'Declined'],
  superseded: ['t-info', '↺', 'Replaced by a newer link'], withdrawn: ['t-info', '⊘', 'Withdrawn'],
}
export const linkUrl = (token: string) => `${location.origin}/#/q/${token}`

export function QuoteSend({ quoteId, dirty, docProps, contactEmail, contactName, me, onSent }: {
  quoteId: string; dirty: boolean; docProps: Omit<DocProps, 'onBack'>; contactEmail: string; contactName: string; me: { name: string }; onSent: () => void
}) {
  const [tick, setTick] = useState(0)
  const links = useQuery<LinkRow[]>(() => supabase.from('quote_links').select('*').eq('quote_id', quoteId).order('created_at', { ascending: false }), [quoteId, tick])
  const [busy, setBusy] = useState(false)
  const [err, setErr] = useState<string | null>(null)
  const [copied, setCopied] = useState<string | null>(null)
  const live = (links.data ?? []).find(l => l.status === 'sent')
  const today = new Date().toLocaleDateString('en-CA')

  const send = async () => {
    setBusy(true); setErr(null)
    try {
      const holder = document.createElement('div')
      holder.innerHTML = renderToStaticMarkup(<ClientDocument {...docProps} q={{ ...docProps.q, sent_on: today }} onBack={() => {}} />)
      holder.querySelectorAll('.no-print').forEach(n => n.remove())
      const valid = new Date(Date.now() + docProps.q.valid_days * 864e5).toLocaleDateString('en-CA')
      if (live) await supabase.from('quote_links').update({ status: 'superseded' }).eq('id', live.id)
      const ins = await supabase.from('quote_links').insert({ quote_id: quoteId, revision: docProps.q.revision, total: Math.round(docProps.total * 100) / 100, quote_no: docProps.q.quote_no,
        title: docProps.q.title, client_name: docProps.clientName, snapshot_html: holder.innerHTML, valid_until: valid, sent_to: contactEmail || null, sent_by_name: me.name }).select('token').single()
      if (ins.error || !ins.data) throw new Error(ins.error?.message ?? 'Could not make the link')
      await supabase.from('quotes').update({ status: 'submitted', sent_on: today }).eq('id', quoteId)
      const url = linkUrl(ins.data.token)
      const first = contactName.split(' ')[0] || 'there'
      const body = `Hi ${first},\n\nThanks for the opportunity. Our quote ${docProps.q.quote_no} Rev ${docProps.q.revision} for ${docProps.q.title} is ready: ${money(docProps.total)} ex GST.\n\nYou can read it and accept it online here, no account needed:\n${url}\n\nThe quote is valid until ${new Date(valid).toLocaleDateString('en-AU', { day: 'numeric', month: 'long', year: 'numeric' })}. Any questions, just reply to this email.\n\nRegards,\n${me.name}\nÉire Total Access`
      location.href = `mailto:${encodeURIComponent(contactEmail)}?subject=${encodeURIComponent(`Quote ${docProps.q.quote_no} Rev ${docProps.q.revision}: ${docProps.q.title}`)}&body=${encodeURIComponent(body)}`
      setTick(t => t + 1); onSent()
    } catch (e) { setErr(e instanceof Error ? e.message : String(e)) }
    setBusy(false)
  }
  const copy = async (t: string) => { await navigator.clipboard.writeText(linkUrl(t)); setCopied(t); setTimeout(() => setCopied(null), 2000) }
  const withdraw = async (id: string) => { await supabase.from('quote_links').update({ status: 'withdrawn' }).eq('id', id); setTick(t => t + 1) }

  return (
    <div>
      <p className="muted small" style={{ marginBottom: 8 }}>Sends the client a private link to read and accept this quote online. The link shows the quote exactly as sent. Sending again replaces the old link. Accepting marks the quote won and the project awarded.</p>
      <div className="chips">
        <button className="btn primary" disabled={busy || dirty} onClick={send}>{busy ? 'Making link…' : live ? '➤ Send updated link' : '➤ Send for acceptance'}</button>
        {live && <button className="btn" onClick={() => copy(live.token)}>{copied === live.token ? '✓ Copied' : 'Copy link'}</button>}
        {live && <a className="btn" href={linkUrl(live.token)} target="_blank" rel="noopener" style={{ display: 'inline-flex', alignItems: 'center' }}>Preview as client</a>}
      </div>
      {dirty && <p className="small t-warn" style={{ marginTop: 6 }}>! Save first, so the client sees the latest version.</p>}
      {!contactEmail && <p className="small muted" style={{ marginTop: 6 }}>No contact email on this quote. The email opens with no address, or copy the link.</p>}
      {err && <p className="small t-bad" role="alert">✕ {err}</p>}
      {(links.data ?? []).length > 0 && <div className="list small" style={{ marginTop: 10 }}>
        {(links.data ?? []).map(l => { const s = LABEL[l.status] ?? LABEL.sent; const expired = l.status === 'sent' && l.valid_until < today
          return <div key={l.id} style={{ flexWrap: 'wrap' }}>
            <span className={`status ${expired ? 't-warn' : s[0]}`}><span aria-hidden="true">{expired ? '!' : s[1]}</span>{expired ? 'Expired' : s[2]}</span>
            <span>Rev {l.revision} · {money(Number(l.total))} · sent {ago(l.created_at)}{l.sent_by_name ? ` by ${l.sent_by_name}` : ''}</span>
            <span className="muted">{l.view_count ? `opened ${l.view_count}× · last ${ago(l.last_viewed_at!)}` : 'not opened yet'}</span>
            {l.responded_at && <span style={{ flexBasis: '100%' }}><b>{l.resp_name}</b>{l.resp_position ? `, ${l.resp_position}` : ''}{l.resp_po ? ` · PO ${l.resp_po}` : ''}{l.resp_reason ? ` · ${l.resp_reason}` : ''} · {ago(l.responded_at)}{l.resp_note ? <><br /><span className="muted">“{l.resp_note}”</span></> : null}</span>}
            {l.status === 'sent' && <button className="linkbtn" onClick={() => withdraw(l.id)}>Withdraw</button>}
          </div> })}
      </div>}
    </div>
  )
}
