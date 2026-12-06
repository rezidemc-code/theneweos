import { useState } from 'react'
import { supabase } from '../lib/supabase'
import { removeRow } from '../lib/safe'
import { useQuery } from '../lib/useQuery'
import { day } from '../lib/format'
import { Spark } from './Charts'

interface Contact { id: string; name: string; title: string | null; phone: string | null; email: string | null; is_current: boolean }
interface Feedback { id: string; rating: number; note: string | null; author_name: string | null; author_id: string | null; created_at: string }

const tone = (r: number) => (r >= 8 ? 't-ok' : r >= 5 ? 't-warn' : 't-bad')
const icon = (r: number) => (r >= 8 ? '▲' : r >= 5 ? '●' : '▼')
const word = (r: number) => (r >= 8 ? 'Strong' : r >= 5 ? 'Steady' : 'At risk')

export function DivisionCard({ div, projectCount, canEdit, canFeedback, me, onRemove }: {
  div: { id: string; name: string }; projectCount: number; canEdit: boolean; canFeedback: boolean
  me: { id: string; name: string }; onRemove: () => void
}) {
  const [tick, setTick] = useState(0)
  const refresh = () => setTick(t => t + 1)
  const [msg, setMsg] = useState<string | null>(null)
  const [adding, setAdding] = useState(false)
  const [c, setC] = useState({ name: '', title: '', phone: '', email: '' })
  const [rating, setRating] = useState<number | null>(null)
  const [note, setNote] = useState('')

  const contacts = useQuery<Contact[]>(() => supabase.from('division_contacts').select('*').is('deleted_at', null).eq('division_id', div.id).order('is_current', { ascending: false }).order('name'), [div.id, tick])
  const fb = useQuery<Feedback[]>(() => supabase.from('division_feedback').select('*').is('deleted_at', null).eq('division_id', div.id).order('created_at', { ascending: false }), [div.id, tick])

  const err = (e: { message: string } | null) => { setMsg(e ? e.message : null); if (!e) refresh(); return !e }

  const addContact = async () => {
    if (!c.name.trim()) return
    const first = (contacts.data ?? []).length === 0
    const ok = err((await supabase.from('division_contacts').insert({
      division_id: div.id, name: c.name.trim(), title: c.title.trim() || null, phone: c.phone.trim() || null, email: c.email.trim() || null, is_current: first,
    })).error)
    if (ok) { setC({ name: '', title: '', phone: '', email: '' }); setAdding(false) }
  }
  const makeCurrent = async (id: string) => {
    const a = await supabase.from('division_contacts').update({ is_current: false }).eq('division_id', div.id).eq('is_current', true)
    if (a.error) return err(a.error)
    err((await supabase.from('division_contacts').update({ is_current: true }).eq('id', id)).error)
  }
  const removeContact = async (id: string) => err((await removeRow('division_contacts', id, { is_current: false })).error)
  const addFeedback = async () => {
    if (!rating) return
    const ok = err((await supabase.from('division_feedback').insert({ division_id: div.id, rating, note: note.trim() || null, author_name: me.name })).error)
    if (ok) { setRating(null); setNote('') }
  }

  const list = fb.data ?? []
  const latest = list[0]?.rating
  const trend = [...list].reverse().map(f => f.rating)
  const avg = list.length ? (list.reduce((a, f) => a + f.rating, 0) / list.length).toFixed(1) : null

  return (
    <div className="card eos-rise" style={{ marginBottom: 16 }}>
      <div className="head" style={{ marginBottom: 12 }}>
        <div><h2>{div.name}</h2><p className="muted small num">{projectCount} project{projectCount === 1 ? '' : 's'}</p></div>
        <div style={{ display: 'flex', gap: 12, alignItems: 'center' }}>
          {latest != null
            ? <span className={`status ${tone(latest)}`} title="Latest relationship rating"><span aria-hidden="true">{icon(latest)}</span>{latest}/10 {word(latest)}</span>
            : <span className="pill">No rating yet</span>}
          {canEdit && projectCount === 0 && <button className="btn" onClick={onRemove} aria-label={`Remove ${div.name} division`}>Remove</button>}
        </div>
      </div>
      {msg && <p className="small t-bad" role="alert">✕ {msg}</p>}

      <div className="grid" style={{ gridTemplateColumns: 'repeat(auto-fit, minmax(300px, 1fr))', gap: 20 }}>
        <section>
          <h3 style={{ marginBottom: 8 }}>Contacts</h3>
          <div className="list small">
            {(contacts.data ?? []).map(p => (
              <div key={p.id} style={{ flexWrap: 'wrap', alignItems: 'center', opacity: p.is_current ? 1 : 0.85 }}>
                <div style={{ flex: 1, minWidth: 160 }}>
                  <b>{p.name}</b>{p.title && <span className="muted"> · {p.title}</span>}
                  <div className="muted num">
                    {p.phone && <a href={`tel:${p.phone.replace(/\s/g, '')}`}>{p.phone}</a>}
                    {p.phone && p.email && ' · '}
                    {p.email && <a href={`mailto:${p.email}`}>{p.email}</a>}
                  </div>
                </div>
                {p.is_current
                  ? <span className="status t-ok"><span aria-hidden="true">✓</span>Current</span>
                  : canEdit && <button className="chip" onClick={() => makeCurrent(p.id)}>Make current</button>}
                {canEdit && <button className="btn" style={{ minHeight: 40 }} onClick={() => removeContact(p.id)} aria-label={`Remove ${p.name}`}>✕</button>}
              </div>
            ))}
            {contacts.data?.length === 0 && <div className="muted">No contacts yet.</div>}
          </div>
          {canEdit && (adding ? (
            <div className="grid" style={{ gap: 8, marginTop: 10 }}>
              <input className="field" placeholder="Name" value={c.name} onChange={e => setC({ ...c, name: e.target.value })} aria-label="Contact name" maxLength={80} />
              <input className="field" placeholder="Role, for example Site manager" value={c.title} onChange={e => setC({ ...c, title: e.target.value })} aria-label="Contact role" />
              <input className="field" type="tel" placeholder="Phone" value={c.phone} onChange={e => setC({ ...c, phone: e.target.value })} aria-label="Contact phone" />
              <input className="field" type="email" placeholder="Email" value={c.email} onChange={e => setC({ ...c, email: e.target.value })} aria-label="Contact email" />
              <div style={{ display: 'flex', gap: 8 }}>
                <button className="btn primary" onClick={addContact} disabled={!c.name.trim()}>Save contact</button>
                <button className="btn" onClick={() => setAdding(false)}>Cancel</button>
              </div>
            </div>
          ) : <button className="btn" style={{ marginTop: 10 }} onClick={() => setAdding(true)}>+ Add contact</button>)}
        </section>

        <section>
          <div style={{ display: 'flex', justifyContent: 'space-between', alignItems: 'baseline' }}>
            <h3>Relationship</h3>
            {avg && <span className="muted small num">Average {avg} from {list.length}</span>}
          </div>
          {trend.length > 1 && <Spark values={trend} height={44} />}
          {canFeedback && (
            <div style={{ marginTop: 8 }}>
              <p className="muted small" style={{ marginBottom: 6 }}>Rate the relationship (1 to 10)</p>
              <div className="chips" role="radiogroup" aria-label="Relationship rating">
                {Array.from({ length: 10 }, (_, i) => i + 1).map(n => (
                  <button key={n} role="radio" aria-checked={rating === n} className={`chip num ${rating === n ? 'on' : ''}`} style={{ minWidth: 44, padding: 0 }} onClick={() => setRating(n)}>{n}</button>
                ))}
              </div>
              <input className="field" style={{ marginTop: 8 }} placeholder="Feedback, for example what went well or what to fix" value={note} onChange={e => setNote(e.target.value)} aria-label="Feedback note" />
              <button className="btn primary" style={{ marginTop: 8 }} onClick={addFeedback} disabled={!rating}>Add feedback</button>
            </div>
          )}
          <div className="list small" style={{ marginTop: 10 }}>
            {list.slice(0, 5).map(f => (
              <div key={f.id} style={{ alignItems: 'flex-start' }}>
                <span className={`status num ${tone(f.rating)}`} style={{ minWidth: 58, justifyContent: 'center' }}>{f.rating}/10</span>
                <div style={{ flex: 1 }}>{f.note ?? <span className="muted">No note</span>}<div className="muted">{f.author_name ?? 'Unknown'} · {day(f.created_at)}</div></div>
                {f.author_id === me.id && <button className="btn" style={{ minHeight: 40 }} onClick={async () => err((await removeRow('division_feedback', f.id)).error)} aria-label="Remove this feedback">✕</button>}
              </div>
            ))}
            {list.length === 0 && <div className="muted">No feedback yet.</div>}
          </div>
        </section>
      </div>
    </div>
  )
}
