import { Fragment, useState } from 'react'
import { supabase, type Profile, type TagStatus } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'
import { day, daysUntil, money } from '../lib/format'
import { TagStatusBadge } from '../components/Status'
import { Certificate } from '../components/Handover'
import { wipeUser } from '../lib/local'

// S14: the client portal. View only. Everything comes from client_portal() and client_certificate(),
// which return client-safe fields only: never cost, margin, rates or labour.

interface PTag { tag_no: string; project_id: string; location: string; scaffold_type: string; duty: string; status: TagStatus; status_note: string | null; erected_on: string | null; next_inspection_due: string | null; handed_over_on: string | null; last_inspected: string | null; inspections: { at: string; type: string; result: string; by: string | null }[] }
interface Portal {
  client: { id: string; name: string }
  projects: { id: string; job_no: string; name: string; status: string; site: string | null; town: string | null; built_pct: number; handover_due: string | null }[]
  tags: PTag[]
  quotes: { quote_no: string; title: string; total: number; status: string; valid_until: string | null; token: string; sent_at: string }[]
  material: { project_id: string; code: string; description: string | null; qty: number; kg: number }[]
}

export function ClientPortal({ profile, cert }: { profile: Profile; cert?: string }) {
  const q = useQuery<Portal>(() => supabase.rpc('client_portal'))
  const [open, setOpen] = useState<string | null>(null)
  const signOut = async () => { await wipeUser(profile.id); await supabase.auth.signOut() }
  const head = (
    <header className="top"><div className="bar">
      <a href="#/home" className="brand"><span className="dot" aria-hidden="true" />EOS <span className="muted small" style={{ fontFamily: 'Mulish' }}>for {q.data?.client.name ?? 'clients'}</span></a>
      <div className="spacer" /><button className="btn" onClick={signOut} title={profile.email}>Sign out</button>
    </div></header>
  )
  if (cert) return <>{head}<PortalCertificate tagNo={cert} /></>
  if (q.error) return <>{head}<main><div className="card">Could not load your portal: {q.error}. Ask your ETA contact to check your access.</div></main></>
  if (!q.data) return <>{head}<main><p className="muted">Loading…</p></main></>
  const d = q.data
  const red = d.tags.filter(t => t.status === 'hold').length
  const due = d.tags.filter(t => { const x = daysUntil(t.next_inspection_due); return t.status === 'in_service' && x != null && x <= 7 }).length
  const toAccept = d.quotes.filter(x => x.status === 'sent')
  return (
    <>{head}
      <main>
        <div className="head"><div><p className="muted small">Client portal · view only</p><h1>{d.client.name}</h1></div></div>
        <div className="grid g4" style={{ marginBottom: 16 }}>
          {[['Projects', d.projects.length, ''], ['Scaffolds in service', d.tags.filter(t => t.status === 'in_service').length, 't-ok'], ['Do not use', red, red ? 't-bad' : ''], ['Inspection due in 7 days', due, due ? 't-warn' : '']].map(([l, v, c]) => (
            <div key={l as string} className="card"><p className="muted small">{l}</p><div className={`kpi ${c}`}>{v}</div></div>))}
        </div>
        {toAccept.length > 0 && <div className="card" style={{ marginBottom: 16, borderColor: 'var(--acc)' }}>
          <h2>Quotes waiting for you</h2>
          <div className="list small" style={{ marginTop: 8 }}>{toAccept.map(x => (
            <div key={x.token}><b className="num">{x.quote_no}</b><span>{x.title}</span><span className="num">{money(x.total)} ex GST</span><span className="muted">valid to {day(x.valid_until)}</span>
              <a className="btn primary" style={{ marginLeft: 'auto', display: 'inline-flex', alignItems: 'center' }} href={`#/q/${x.token}`}>Open and respond</a></div>))}</div>
        </div>}
        {d.projects.map(p => {
          const tags = d.tags.filter(t => t.project_id === p.id)
          const mat = d.material.filter(m => m.project_id === p.id)
          return (
            <section key={p.id} className="card" style={{ marginBottom: 16, padding: 0 }}>
              <div style={{ padding: 18 }}><p className="muted small num">Job {p.job_no}{p.site ? ` · ${p.site}, ${p.town}` : ''}</p><h2>{p.name}</h2></div>
              <div style={{ overflowX: 'auto' }}><table>
                <thead><tr><th>Tag</th><th>Location</th><th>Type</th><th>Status</th><th>Last inspected</th><th>Next inspection</th><th></th></tr></thead>
                <tbody>{tags.map(t => {
                  const x = daysUntil(t.next_inspection_due)
                  return <Fragment key={t.tag_no}>
                    <tr>
                      <td className="num"><b>{t.tag_no}</b></td><td>{t.location}</td><td className="small">{t.scaffold_type} · {t.duty}</td>
                      <td><TagStatusBadge s={t.status} />{t.status === 'hold' && t.status_note ? <div className="small t-bad">{t.status_note}</div> : null}</td>
                      <td className="num">{day(t.last_inspected)}</td><td className={`num ${x != null && x <= 7 && t.status === 'in_service' ? 't-warn' : ''}`}>{day(t.next_inspection_due)}</td>
                      <td><span className="chips">{t.inspections.length > 0 && <button className="btn" onClick={() => setOpen(open === t.tag_no ? null : t.tag_no)} aria-expanded={open === t.tag_no}>History</button>}
                        {t.handed_over_on && <a className="btn" style={{ display: 'inline-flex', alignItems: 'center' }} href={`#/cert/${encodeURIComponent(t.tag_no)}`}>Certificate</a>}</span></td>
                    </tr>
                    {open === t.tag_no && <tr><td colSpan={7}><div className="list small">{t.inspections.map((i, n) => <div key={n}><span className={i.result === 'pass' ? 't-ok' : 't-bad'}>{i.result === 'pass' ? '✓ Pass' : '✕ Defect found'}</span><span className="num">{day(i.at)}</span><span>{i.type}</span><span className="muted">{i.by}</span></div>)}</div></td></tr>}
                  </Fragment>
                })}
                  {!tags.length && <tr><td colSpan={7} className="muted">No scaffolds on this job yet.</td></tr>}</tbody>
              </table></div>
              {mat.length > 0 && <div style={{ padding: 18 }}>
                <h3>Material on site · {(mat.reduce((a, m) => a + Number(m.kg), 0) / 1000).toFixed(1)} t</h3>
                <div style={{ overflowX: 'auto' }}><table className="small" style={{ marginTop: 6 }}><thead><tr><th>Code</th><th>Description</th><th style={{ textAlign: 'right' }}>Qty</th></tr></thead>
                  <tbody>{mat.map(m => <tr key={m.code}><td className="num">{m.code}</td><td>{m.description}</td><td className="num" style={{ textAlign: 'right' }}>{m.qty}</td></tr>)}</tbody></table></div>
              </div>}
            </section>
          )
        })}
        <p className="muted small">Questions about a scaffold? Call your ETA supervisor. To check one on site, scan the QR on its tag.</p>
      </main>
    </>
  )
}

function PortalCertificate({ tagNo }: { tagNo: string }) {
  const q = useQuery<{ pr: Parameters<typeof Certificate>[0]['pr']; t: Parameters<typeof Certificate>[0]['t']; insps: Parameters<typeof Certificate>[0]['insps'] }>(() => supabase.rpc('client_certificate', { p_tag_no: tagNo }), [tagNo])
  return (
    <main>
      <div className="no-print head"><a href="#/home" className="muted small">← Portal</a><button className="btn primary" onClick={() => print()}>Print or save PDF</button></div>
      {q.error && <div className="card">Could not load: {q.error}</div>}
      {q.data && <Certificate pr={q.data.pr} t={q.data.t} insps={q.data.insps} />}
    </main>
  )
}
