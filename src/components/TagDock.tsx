import { useState } from 'react'
import type { Tag } from '../lib/supabase'
import { Sheet } from './Sheet'
import { Ico } from './Icons'
import { shareLink, shareWord } from '../lib/share'
import { go } from '../lib/route'

// S05: on a phone, the tag's next step sits in thumb reach just above the bottom bar.
// Routine actions sit beside it. Out of service lives in More actions and asks for the reason before the form opens.
type Link = { label: string; href: string }
export function TagDock({ tag, next, secondary, canAct, publicUrl }: { tag: Tag; next: Link | null; secondary: Link[]; canAct: boolean; publicUrl: string }) {
  const [more, setMore] = useState(false)
  const [oos, setOos] = useState(false)
  const [why, setWhy] = useState('')
  const [msg, setMsg] = useState('')
  const share = async () => {
    const r = await shareLink({ title: `Scaffold tag ${tag.tag_no}`, text: `Scaffold tag ${tag.tag_no}, ${tag.location}. Scan or open to check if it is safe to use.`, url: publicUrl, what: `tag link ${tag.tag_no}`, projectId: tag.project_id })
    setMsg(shareWord[r])
  }
  const goOos = () => {
    if (!why.trim()) return
    sessionStorage.setItem(`eos-oos-why:${tag.tag_no}`, why.trim()); setMore(false); go(`tag/${tag.tag_no}/out-of-service`)
  }
  return <>
    <div className="dock phone" role="group" aria-label="Tag actions">
      {next && <a className="btn primary dock-main" href={next.href}>{next.label}</a>}
      <div className="dock-row">
        {secondary.slice(0, 2).map(s => <a key={s.href} className="btn" href={s.href}>{s.label}</a>)}
        <button className="btn dock-more" onClick={() => { setOos(false); setMsg(''); setMore(true) }} aria-haspopup="dialog"><Ico.dots />More</button>
      </div>
    </div>
    {more && (
      <Sheet label="More actions" title={`${tag.tag_no}`} onClose={() => setMore(false)}>
        {!oos ? <div className="sheet-list">
          <button className="btn" onClick={share}><Ico.share />Share tag link</button>
          {msg && <p className="small muted" role="status">{msg}</p>}
          <a className="btn" href={`#/t/${tag.tag_no}`}>Open public QR page</a>
          {tag.projects?.job_no && <a className="btn" href={`#/handover/${tag.projects.job_no}/${tag.tag_no}`}>Handover certificate</a>}
          {secondary.slice(2).map(s => <a key={s.href} className="btn" href={s.href}>{s.label}</a>)}
          {canAct && tag.status !== 'hold' && <button className="btn t-bad dock-danger" onClick={() => setOos(true)}>✕ Put out of service…</button>}
        </div> : <div>
          <p className="t-bad"><b>Out of service closes this scaffold. Nobody may use it until it is fixed and re-inspected.</b></p>
          <label className="small">Why is it coming out of service?
            <textarea className="field" rows={3} value={why} onChange={e => setWhy(e.target.value)} data-autofocus placeholder="For example: tie missing at level 3, ledger bent at bay 4" style={{ paddingTop: 10 }} /></label>
          <div className="dock-row" style={{ marginTop: 12 }}>
            <button className="btn" onClick={() => setOos(false)}>Back</button>
            <button className="btn t-bad dock-danger" disabled={!why.trim()} onClick={goOos}>Continue to the form</button>
          </div>
          <p className="small muted">The form still asks for photos and who was told. Your name signs it, not the system.</p>
        </div>}
      </Sheet>
    )}
  </>
}
