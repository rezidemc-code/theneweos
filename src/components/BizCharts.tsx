// Plain SVG charts shared by Commercial (MoneyBags) and HSE. Every chart has a text label for screen readers.
import { money } from '../lib/format'

export const k$ = (n: number) => (Math.abs(n) >= 1e6 ? `$${(n / 1e6).toFixed(2)}m` : Math.abs(n) >= 1e3 ? `$${Math.round(n / 1e3)}k` : `$${Math.round(n)}`)
// ---------------------------------------------------------------- charts (plain SVG, colour plus words)
export function Bars({ data, height = 180, fmt = k$, two }: { data: { label: string; a: number; b?: number }[]; height?: number; fmt?: (n: number) => string; two?: [string, string] }) {
  const max = Math.max(1, ...data.map(d => Math.max(d.a, d.b ?? 0)))
  const w = 100 / Math.max(1, data.length)
  return (
    <div>
      <svg viewBox={`0 0 100 ${height / 3}`} preserveAspectRatio="none" style={{ width: '100%', height }} role="img" aria-label={data.map(d => `${d.label} ${fmt(d.a)}${d.b != null ? ` / ${fmt(d.b)}` : ''}`).join(', ')}>
        {data.map((d, i) => { const h = height / 3 - 2, ha = (d.a / max) * h, hb = ((d.b ?? 0) / max) * h, bw = two ? w * 0.36 : w * 0.7
          return <g key={i}>
            <rect className="mb-bar" x={i * w + w * 0.12} y={h - ha} width={bw} height={ha} rx={0.6} />
            {two && <rect className="mb-bar2" x={i * w + w * 0.12 + bw + w * 0.04} y={h - hb} width={bw} height={hb} rx={0.6} />}
          </g> })}
      </svg>
      <div className="mb-axis" style={{ gridTemplateColumns: `repeat(${data.length}, 1fr)` }}>{data.map((d, i) => <span key={i}>{d.label}</span>)}</div>
      {two && <p className="small muted" style={{ marginTop: 4 }}><span className="mb-key" /> {two[0]} · <span className="mb-key b" /> {two[1]}</p>}
    </div>
  )
}
export function HBars({ data, fmt = money }: { data: { label: string; v: number; sub?: string; href?: string }[]; fmt?: (n: number) => string }) {
  const max = Math.max(1, ...data.map(d => d.v))
  return <div className="mb-hbars">{data.map((d, i) => (
    <div key={i} className="mb-hrow">
      <div className="small">{d.href ? <a href={d.href}>{d.label}</a> : d.label}{d.sub && <span className="muted"> · {d.sub}</span>}</div>
      <div className="mb-htrack"><div className="mb-hfill" style={{ width: `${(d.v / max) * 100}%` }} /></div>
      <b className="num small">{fmt(d.v)}</b>
    </div>))}
    {data.length === 0 && <p className="small muted">Nothing yet.</p>}</div>
}
export function Line({ data, height = 140 }: { data: { label: string; v: number }[]; height?: number }) {
  const max = Math.max(1, ...data.map(d => d.v)), n = Math.max(2, data.length)
  const pts = data.map((d, i) => `${(i / (n - 1)) * 100},${40 - (d.v / max) * 36}`).join(' ')
  return <div>
    <svg viewBox="0 0 100 42" preserveAspectRatio="none" style={{ width: '100%', height }} role="img" aria-label={data.map(d => `${d.label} ${d.v}`).join(', ')}>
      <polyline className="mb-area" points={`0,40 ${pts} 100,40`} /><polyline className="mb-line eos-draw" points={pts} vectorEffect="non-scaling-stroke" />
    </svg>
    <div className="mb-axis" style={{ gridTemplateColumns: `repeat(${data.length}, 1fr)` }}>{data.map((d, i) => <span key={i}>{i % 2 === 0 ? d.label : ''}</span>)}</div>
  </div>
}
export const Kpi = ({ v, l, tone, icon }: { v: string; l: string; tone?: string; icon?: string }) => <div className="card"><div className={`kpi num ${tone ?? ''}`}>{icon && <span aria-hidden="true">{icon} </span>}{v}</div><p className="muted small">{l}</p></div>

