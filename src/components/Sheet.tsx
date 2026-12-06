import { useEffect, useRef, type ReactNode } from 'react'
import { createPortal } from 'react-dom'

// S06: one dialog for the whole app. On a desktop it is a centred card. On a phone it is a bottom sheet with a grab handle:
// swipe down on the handle or title, tap outside, press Escape, or use the full-width Close at the bottom (WCAG 2.2 2.5.7:
// a tap always does what the swipe does). The page behind goes inert, and focus goes back to the button that opened it.
let openCount = 0

export function Sheet({ label, title, onClose, actions, children, className = '', footer }: {
  label: string; title?: ReactNode; onClose: () => void; actions?: ReactNode; children: ReactNode; className?: string; footer?: ReactNode
}) {
  const card = useRef<HTMLDivElement>(null)
  const close = useRef(onClose); close.current = onClose

  useEffect(() => {
    const back = document.activeElement as HTMLElement | null
    const root = document.getElementById('root')
    openCount++; if (root) root.inert = true
    const t = setTimeout(() => { if (!card.current?.contains(document.activeElement)) (card.current?.querySelector<HTMLElement>('[data-autofocus]') ?? card.current)?.focus({ preventScroll: true }) }, 30)
    const esc = (e: KeyboardEvent) => { if (e.key === 'Escape') { e.stopPropagation(); close.current() } }
    addEventListener('keydown', esc)
    return () => {
      clearTimeout(t); removeEventListener('keydown', esc)
      if (--openCount === 0 && root) root.inert = false
      if (back?.isConnected) back.focus({ preventScroll: true })
    }
  }, [])

  // Swipe down to close, only from the handle and title row so lists inside still scroll
  const drag = useRef<{ y: number; dy: number } | null>(null)
  const down = (e: React.PointerEvent) => { if (e.pointerType === 'mouse') return; drag.current = { y: e.clientY, dy: 0 }; (e.currentTarget as HTMLElement).setPointerCapture(e.pointerId) }
  const move = (e: React.PointerEvent) => {
    const d = drag.current; if (!d || !card.current) return
    d.dy = Math.max(0, e.clientY - d.y); card.current.style.transform = `translateY(${d.dy}px)`
  }
  const up = () => {
    const d = drag.current; drag.current = null; if (!d || !card.current) return
    card.current.style.transform = ''
    if (d.dy > 90) close.current()
  }

  return createPortal(
    <div className="modal sheet-wrap" role="dialog" aria-modal="true" aria-label={label} onClick={e => e.target === e.currentTarget && onClose()}>
      <div ref={card} tabIndex={-1} className={`card modal-card sheet-card ${className}`}>
        <div className="sheet-grip" onPointerDown={down} onPointerMove={move} onPointerUp={up} onPointerCancel={up}>
          <span className="sheet-handle" aria-hidden="true" />
          {(title || actions) && <div className="head sheet-head">{typeof title === 'string' ? <h2>{title}</h2> : title}<span className="chips">{actions}<button className="btn desk-only" onClick={onClose}>Close</button></span></div>}
        </div>
        {children}
        {footer}
        <button className="btn sheet-close" onClick={onClose}>Close</button>
      </div>
    </div>,
    document.body,
  )
}
