import { useState } from 'react'
import { Ico } from './Icons'
import { shareFile, shareWord } from '../lib/share'

// S10: build the PDF from what is on screen and hand it to the phone's share sheet
export function SharePdf({ pick, name, title, text, what, projectId, className = '' }: { pick: string; name: string; title: string; text?: string; what: string; projectId?: string | null; className?: string }) {
  const [busy, setBusy] = useState(false)
  const [msg, setMsg] = useState('')
  const go = async () => {
    setBusy(true); setMsg('')
    try {
      const els = [...document.querySelectorAll<HTMLElement>(pick)]
      if (!els.length) throw new Error('Nothing to put in the PDF yet.')
      const { sectionsToPdf } = await import('../lib/pdf')
      setMsg(shareWord[await shareFile({ blob: await sectionsToPdf(els), name, title, text, what, projectId })])
    } catch (e) { setMsg(String((e as Error).message ?? e)) }
    setBusy(false)
  }
  return <span className={className}>
    <button className="btn" disabled={busy} onClick={go} style={{ display: 'inline-flex', alignItems: 'center', gap: 6 }}><Ico.share />{busy ? 'Making the PDF…' : 'Share PDF'}</button>
    {msg && <span className="small muted" role="status" style={{ display: 'block', marginTop: 4 }}>{msg}</span>}
  </span>
}
