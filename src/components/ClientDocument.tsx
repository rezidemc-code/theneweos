import { money } from '../lib/format'
import type { Doc, priceItem } from '../lib/quoteCalc'

type P = ReturnType<typeof priceItem>
interface Props {
  kind: 'quick' | 'estimate'
  q: { quote_no: string; title: string; revision: string; valid_days: number; sent_on?: string | null; created_at?: string; doc: Doc }
  clientName: string; project?: { job_no: string; name: string }; preparer: string
  estimator?: { email: string | null; phone: string | null }
  priced: P[]; total: number; onBack: () => void
}
const d = (x: Date) => x.toLocaleDateString('en-AU', { day: 'numeric', month: 'short', year: 'numeric' })
const cell = (v: number) => (v ? money(v) : '-')

// Client-facing document. Never shows cost, margin, crew rates or man-hours.
// Company details as printed on ETA's client document templates (plugin core/brand.json, AV 19 Oct 2026)
export const ADDRESS = 'Level 5, 110 William Street, Perth WA 6000'
export const OFFICE_PHONE = '08 6465 4293'

export function ClientDocument({ kind, q, clientName, project, preparer, estimator, priced, total, onBack }: Props) {
  const issued = q.sent_on ? new Date(q.sent_on) : new Date()
  const valid = new Date(issued.getTime() + q.valid_days * 86400000)
  const doc = q.doc
  const sund = doc.sundries.filter(s => s.amount)
  const sum = (f: (p: P) => number) => priced.reduce((a, p) => a + f(p), 0)
  const summary: [string, number][] = [
    ['Install', sum(p => p.install)], ['Hire', sum(p => p.hire)], ['Dismantle', sum(p => p.dismantle)], ['Design and engineering', sum(p => p.design)],
    ['Transport', sum(p => p.transport)], ['Sundries', sum(p => p.sundries + p.other) + sund.reduce((a, s) => a + (s.amount ?? 0), 0)],
  ]
  const title = kind === 'estimate' ? 'Estimate' : 'Quotation'
  const lists: [string, keyof Doc['lists']][] = [['Inclusions', 'inclusions'], ['Exclusions', 'exclusions'], ['Clarifications', 'clarifications']]
  return (
    <div>
      <div className="head no-print">
        <button className="btn" onClick={onBack}>← Edit</button>
        <button className="btn primary" onClick={() => print()}>Print or save PDF</button>
      </div>
      <article className="cd">
        <header className="cd-cover">
          <div className="cd-from">
            <img src="/img/eta-logo.png" alt="Éire Total Access" className="cd-logo" />
            <div className="cd-co">
              <p><b>Éire Total Access (Commercial) Pty Ltd</b></p>
              <p>{ADDRESS}</p>
              <p>{preparer}, Estimator</p>
              <p>{estimator?.phone || OFFICE_PHONE}</p>
              {estimator?.email && <p>{estimator.email}</p>}
            </div>
          </div>
          <div className="cd-panel">
            <h1>{title}</h1>
            <p className="cd-sub">SUPPLY · ERECT · HIRE · DISMANTLE</p>
            <dl>
              <dt>{title.toUpperCase()} NO.</dt><dd className="cd-hum">{q.quote_no}</dd>
              <dt>REVISION</dt><dd>{q.revision}</dd>
              <dt>ISSUED</dt><dd>{d(issued)}</dd>
              <dt>VALID UNTIL</dt><dd>{d(valid)}</dd>
              <dt>GST</dt><dd>Excluded</dd>
            </dl>
            <span className="cd-valid">VALID {q.valid_days} DAYS</span>
          </div>
        </header>
        <div className="cd-rule" />
        <div className="cd-two">
          <div><p className="cd-label">PREPARED FOR</p><p className="cd-big">{clientName}</p>
            {doc.contact_name && <p>Attention: {doc.contact_name}</p>}{doc.contact_email && <p>{doc.contact_email}</p>}{doc.contact_phone && <p>{doc.contact_phone}</p>}</div>
          <div><p className="cd-label">PROJECT</p><p className="cd-big">{q.title}</p>{doc.site && <p>{doc.site}</p>}{project && <p>Job {project.job_no}</p>}</div>
        </div>

        <table className="cd-summary">
          <tbody>
            {summary.filter(([, v]) => v).map(([l, v]) => <tr key={l}><td>{l}</td><td className="num">{money(v)}</td></tr>)}
            <tr className="cd-total"><td>Total (ex GST)</td><td className="num">{money(total)}</td></tr>
          </tbody>
        </table>
        <p className="cd-gst"><b>GST EXCLUDED</b> GST at the prevailing rate (10%) is payable in addition to all prices quoted.</p>

        {doc.show_notes && doc.access_notes && <><h2 className="cd-h">Scope and access</h2><p style={{ whiteSpace: 'pre-wrap' }}>{doc.access_notes}</p></>}

        <h2 className="cd-h"><span>01</span> {title.toUpperCase()} SCHEDULE <small>Supply, erect, dismantle, hire. AUD ex GST</small></h2>
        <table className="cd-table">
          <thead><tr><th>#</th><th>Description</th><th>Install</th><th>Total hire</th><th>Dismantle</th><th>Eng. / design</th><th>Transport</th><th>Sundries</th><th>Hire after per week</th><th>Total</th></tr></thead>
          <tbody>
            {doc.items.map((it, i) => {
              const p = priced[i]
              return (
                <tr key={it.key}>
                  <td>{i + 1}</td>
                  <td><b>{it.description || it.job_type || 'Scaffold'}</b>{it.qty > 1 ? ` × ${it.qty}` : ''}{it.shift === 'Night' ? ' (night shift)' : ''}</td>
                  <td>{cell(p.install)}</td>
                  <td>{cell(p.hire)}{it.hire_wks ? <small><br />{it.hire_wks} wks</small> : null}</td>
                  <td>{cell(p.dismantle)}</td><td>{cell(p.design)}</td><td>{cell(p.transport)}</td><td>{cell(p.sundries + p.other)}</td>
                  <td>{cell(p.weekly)}</td><td><b>{money(p.total)}</b></td>
                </tr>
              )
            })}
            {sund.map((s, i) => (
              <tr key={s.key}><td>{doc.items.length + i + 1}</td><td><b>{s.label}</b></td><td>-</td><td>-</td><td>-</td><td>-</td><td>-</td><td>{money(s.amount ?? 0)}</td><td>-</td><td><b>{money(s.amount ?? 0)}</b></td></tr>
            ))}
          </tbody>
        </table>

        {lists.map(([label, k]) => {
          const on = doc.lists[k].filter(l => l.on && l.text.trim())
          return on.length ? <div key={k}><h2 className="cd-h">{label}</h2><ol>{on.map(l => <li key={l.key}>{l.text}</li>)}</ol></div> : null
        })}

        <p className="cd-note">{kind === 'estimate' ? 'ESTIMATE ONLY. The final invoice will reflect the scaffold erected and the actual hire period.' : 'This quotation is valid for the period shown. Hire continues at the weekly rate after the quoted period.'}</p>
        <p>For any questions please contact {preparer}.</p>

        <section className="cd-accept">
          <h3>{title.toUpperCase()} ACCEPTED</h3>
          <div className="cd-two">
            <div><p className="cd-label">FOR {clientName.toUpperCase()}</p>
              {['Name', 'Position', 'Purchase order no.'].map(x => <p key={x} className="cd-line">{x}</p>)}
              <div className="cd-pair"><p className="cd-line">Signature</p><p className="cd-line">Date</p></div></div>
            <div><p className="cd-label">FOR ÉIRE TOTAL ACCESS (COMMERCIAL)</p><p className="cd-big">{preparer}</p>
              <div className="cd-pair" style={{ marginTop: 48 }}><p className="cd-line">Signature</p><p className="cd-line">Date</p></div></div>
          </div>
        </section>
        <footer className="cd-foot"><span>Éire Total Access (Commercial) Pty Ltd</span><span>{title} {q.quote_no} · excludes GST</span></footer>
      </article>
    </div>
  )
}
