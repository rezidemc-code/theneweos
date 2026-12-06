import { useEffect, useRef, useState } from 'react'
import { supabase } from '../lib/supabase'
import { go } from '../lib/route'

// S12: one search for every tag, job, client, quote, material request, load and HSE record.
// Ctrl K (or /) on desktop, the search button on phones. Also takes actions:
// "re-inspect ETA-109-003", "out of service ETA-104-002", "labels 104".

interface Hit { kind: string; key: string; label: string; sub: string; href: string }

const ACTIONS: [RegExp, (m: RegExpMatchArray) => Hit][] = [
  [/^(re-?inspect|inspect)\s+(eta-[\w-]+)$/i, m => ({ kind: 'Action', key: `Re-inspect ${m[2].toUpperCase()}`, label: 'Open the re-inspection', sub: '', href: `tag/${m[2].toUpperCase()}/reinspect` })],
  [/^(out of service|red tag|oos)\s+(eta-[\w-]+)$/i, m => ({ kind: 'Action', key: `Out of service ${m[2].toUpperCase()}`, label: 'Put the tag out of service', sub: '', href: `tag/${m[2].toUpperCase()}/out-of-service` })],
  [/^(dismantle)\s+(eta-[\w-]+)$/i, m => ({ kind: 'Action', key: `Dismantle ${m[2].toUpperCase()}`, label: 'Open the dismantle check', sub: '', href: `tag/${m[2].toUpperCase()}/dismantle` })],
  [/^(labels|qr labels)\s+(\w+)$/i, m => ({ kind: 'Action', key: `QR labels for job ${m[2]}`, label: 'Print the tag label sheet', sub: '', href: `labels/${m[2]}` })],
  [/^(hazard|take ?5|pre-?start|incident)$/i, m => { const k = m[1].toLowerCase().replace(/\s|-/g, ''); const r = k === 'take5' ? 'take5' : k === 'prestart' ? 'prestart' : k; return { kind: 'Action', key: `New ${m[1]}`, label: 'Start the form', sub: '', href: `hse/new/${r}` } }],
]

export function SearchButton({ className = 'btn' }: { className?: string }) {
  const [open, setOpen] = useState(false)
  useEffect(() => {
    const on = (e: KeyboardEvent) => {
      const typing = /input|textarea|select/i.test((e.target as HTMLElement)?.tagName ?? '') || (e.target as HTMLElement)?.isContentEditable
      if ((e.key === 'k' && (e.ctrlKey || e.metaKey)) || (e.key === '/' && !typing)) { e.preventDefault(); setOpen(true) }
    }
    addEventListener('keydown', on); return () => removeEventListener('keydown', on)
  }, [])
  return <>
    <button className={className} onClick={() => setOpen(true)} aria-label="Search everything" title="Search (Ctrl K)"><span aria-hidden="true">⌕</span><span className="desk-inline"> Search</span><kbd className="desk-inline">Ctrl K</kbd></button>
    {open && <Palette onClose={() => setOpen(false)} />}
  </>
}

function Palette({ onClose }: { onClose: () => void }) {
  const [q, setQ] = useState('')
  const [hits, setHits] = useState<Hit[]>([])
  const [sel, setSel] = useState(0)
  const [busy, setBusy] = useState(false)
  const input = useRef<HTMLInputElement>(null)
  useEffect(() => { input.current?.focus() }, [])

  useEffect(() => {
    const term = q.trim()
    const acts = ACTIONS.flatMap(([re, f]) => { const m = term.match(re); return m ? [f(m)] : [] })
    if (term.length < 2) { setHits(acts); setSel(0); return }
    setBusy(true)
    const h = setTimeout(async () => {
      const like = `%${term.replace(/[%_,()]/g, ' ')}%`
      let rows: Hit[] = []
      const r = await supabase.from('search_index').select('*').or(`key.ilike.${like},label.ilike.${like},sub.ilike.${like}`).limit(25)
      if (!r.error) rows = r.data as Hit[]
      else {
        // Until the search view is in the database, search tags and projects directly
        const [t, p] = await Promise.all([
          supabase.from('scaffold_tags').select('tag_no,location').or(`tag_no.ilike.${like},location.ilike.${like}`).limit(15),
          supabase.from('projects').select('job_no,name').or(`job_no.ilike.${like},name.ilike.${like}`).limit(10)])
        rows = [...(t.data ?? []).map(x => ({ kind: 'Tag', key: x.tag_no, label: x.location, sub: '', href: `tag/${x.tag_no}` })),
          ...(p.data ?? []).map(x => ({ kind: 'Project', key: x.job_no, label: x.name, sub: '', href: `project/${x.job_no}` }))]
      }
      // Exact number matches first
      const lc = term.toLowerCase()
      rows.sort((a, b) => Number(b.key.toLowerCase() === lc) - Number(a.key.toLowerCase() === lc) || Number(b.key.toLowerCase().startsWith(lc)) - Number(a.key.toLowerCase().startsWith(lc)))
      setHits([...acts, ...rows]); setSel(0); setBusy(false)
    }, 180)
    return () => clearTimeout(h)
  }, [q])

  const pick = (h: Hit) => { onClose(); go(h.href) }
  return (
    <div className="modal" role="dialog" aria-modal="true" aria-label="Search everything" onClick={e => e.target === e.currentTarget && onClose()}
      onKeyDown={e => {
        if (e.key === 'Escape') onClose()
        if (e.key === 'ArrowDown') { e.preventDefault(); setSel(s => Math.min(s + 1, hits.length - 1)) }
        if (e.key === 'ArrowUp') { e.preventDefault(); setSel(s => Math.max(s - 1, 0)) }
        if (e.key === 'Enter' && hits[sel]) pick(hits[sel])
      }}>
      <div className="card modal-card palette">
        <input ref={input} className="field" value={q} onChange={e => setQ(e.target.value)} placeholder="Tag, job, client, quote, MR or load number. Or: re-inspect ETA-109-003"
          aria-label="Search" role="combobox" aria-expanded={hits.length > 0} aria-controls="search-hits" aria-activedescendant={hits[sel] ? `hit-${sel}` : undefined} style={{ width: '100%' }} />
        <div id="search-hits" role="listbox" className="hits">
          {hits.map((h, i) => (
            <button key={`${h.kind}-${h.href}-${i}`} id={`hit-${i}`} role="option" aria-selected={i === sel} className={`hit ${i === sel ? 'on' : ''}`} onMouseEnter={() => setSel(i)} onClick={() => pick(h)}>
              <span className="pill">{h.kind}</span><b className="num">{h.key}</b><span className="muted" style={{ flex: 1, textAlign: 'left' }}>{h.label}{h.sub ? ` · ${h.sub}` : ''}</span>
            </button>
          ))}
          {q.trim().length >= 2 && !busy && hits.length === 0 && <p className="muted small" style={{ padding: 10 }}>Nothing found for “{q.trim()}”.</p>}
        </div>
        <p className="muted small">↑ ↓ to move · Enter to open · Esc to close</p>
      </div>
    </div>
  )
}
