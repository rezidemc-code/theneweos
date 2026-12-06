import { Children, Fragment, isValidElement, useEffect, useRef, useState, type ReactElement, type ReactNode } from 'react'
import { Section } from './HseKit'

// Phones fill in forms one question at a time (AV, 6 Dec 2026). The form keeps its own fields, state, drafts and
// submit rules: this only decides what shows. Sections, fragments, lists and field grids are opened up so each field
// is its own question. Notes and warnings ride along with the question after them. The last question shows the
// form's own footer (what is still needed, and Submit).

export function useIsPhone() {
  const q = '(max-width: 700px)'
  const [on, setOn] = useState(() => typeof matchMedia !== 'undefined' && matchMedia(q).matches)
  useEffect(() => { const m = matchMedia(q), h = () => setOn(m.matches); m.addEventListener('change', h); return () => m.removeEventListener('change', h) }, [])
  return on
}

type Step = { title?: string; hint?: string; lead: ReactNode[]; node: ReactNode }
type El = ReactElement<{ children?: ReactNode; style?: { display?: string }; className?: string; title?: string; hint?: string }>

const isHost = (e: El) => typeof e.type === 'string'
const isNote = (e: El) => isHost(e) && (e.type === 'p' || (e.type === 'div' && /\bcard\b/.test(e.props.className ?? '') && !/click/.test(e.props.className ?? '')))
const isGroup = (e: El) => {
  if (!isHost(e) || e.type !== 'div' || e.props.style?.display !== 'grid') return false
  const kids = Children.toArray(e.props.children).filter(isValidElement) as El[]
  return kids.length > 1 && kids.filter(k => !isHost(k)).length * 2 >= kids.length
}

function flatten(nodes: ReactNode, ctx: { title?: string; hint?: string }, out: Step[], lead: ReactNode[]) {
  Children.forEach(nodes, n => {
    if (n == null || n === false || n === true || n === '') return
    if (!isValidElement(n)) { lead.push(n); return }
    const e = n as El
    if (e.type === Fragment) return flatten(e.props.children, ctx, out, lead)
    if (e.type === Section) { flatten(e.props.children, { title: e.props.title, hint: e.props.hint }, out, lead); return }
    if (isGroup(e)) return flatten(e.props.children, ctx, out, lead)
    if (isNote(e)) { lead.push(e); return }
    out.push({ ...ctx, lead: lead.splice(0), node: e })
  })
}

export function OneByOne({ children, footer, onBack, backLabel = 'Back', resetKey, startAtEnd, label, scrollOnStart }: {
  children: ReactNode; footer: ReactNode; onBack?: () => void; backLabel?: string; resetKey?: unknown; startAtEnd?: boolean; label?: string; scrollOnStart?: boolean
}) {
  const steps: Step[] = []; const lead: ReactNode[] = []
  flatten(children, {}, steps, lead)
  if (lead.length) { if (steps.length) steps[steps.length - 1].lead.push(...lead); else steps.push({ lead: [], node: <>{lead}</> }) }
  const n = Math.max(steps.length, 1)
  const [i, setI] = useState(startAtEnd ? -1 : 0)
  const first = useRef(true)
  useEffect(() => { if (first.current) { first.current = false; return } setI(startAtEnd ? -1 : 0) }, [resetKey]) // eslint-disable-line react-hooks/exhaustive-deps
  const cur = i < 0 ? n - 1 : Math.min(i, n - 1)
  const head = useRef<HTMLDivElement>(null)
  // Forms opened inside a page (a tag check) start with the question at the top of the screen
  useEffect(() => { if (scrollOnStart) requestAnimationFrame(() => head.current?.scrollIntoView({ block: 'start' })) }, []) // eslint-disable-line react-hooks/exhaustive-deps
  const move = (to: number) => { setI(to); requestAnimationFrame(() => { head.current?.scrollIntoView({ block: 'start' }); head.current?.focus({ preventScroll: true }) }) }
  const s = steps[cur]
  const last = cur === n - 1
  return (
    <div className="obo">
      <div ref={head} tabIndex={-1} className="obo-head" aria-live="polite">
        <div className="obo-bar" aria-hidden="true"><i style={{ width: `${((cur + 1) / n) * 100}%` }} /></div>
        <p className="small muted">{label ? `${label} · ` : ''}Question {cur + 1} of {n}</p>
      </div>
      <div className="card obo-q" key={cur}>
        {s?.title && <p className="obo-sec">{s.title}</p>}
        {s?.hint && <p className="muted small" style={{ margin: '2px 0 8px' }}>{s.hint}</p>}
        {s?.lead.length ? <div className="obo-lead">{s.lead}</div> : null}
        {s?.node}
      </div>
      <div className="obo-foot">
        {last ? footer : <>
          <button type="button" className="btn" onClick={() => cur ? move(cur - 1) : onBack?.()} disabled={!cur && !onBack}>{cur ? 'Back' : backLabel}</button>
          <button type="button" className="btn primary" onClick={() => move(cur + 1)}>Next</button>
        </>}
        {last && cur > 0 && <button type="button" className="btn obo-prev" onClick={() => move(cur - 1)}>Back to question {cur}</button>}
      </div>
    </div>
  )
}
