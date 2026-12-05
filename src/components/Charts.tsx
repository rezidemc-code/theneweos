export function Bars({ values, labels, height = 140 }: { values: number[]; labels?: string[]; height?: number }) {
  const max = Math.max(1, ...values)
  const w = 100 / values.length
  return (
    <svg viewBox={`0 0 100 ${height}`} preserveAspectRatio="none" width="100%" height={height} role="img" aria-label="Bar chart">
      {values.map((v, i) => {
        const h = Math.max(2, (v / max) * (height - 20))
        return (
          <g key={i}>
            <rect className="eos-grow" style={{ animationDelay: `${i * 60}ms` }} x={i * w + w * 0.18} y={height - 16 - h} width={w * 0.64} height={h} rx="1.2" fill="var(--acc)" opacity={i === values.length - 1 ? 1 : 0.45} />
            {labels && <text x={i * w + w / 2} y={height - 3} fontSize="6" textAnchor="middle" fill="var(--muted)">{labels[i]}</text>}
          </g>
        )
      })}
    </svg>
  )
}

export function Spark({ values, height = 60 }: { values: number[]; height?: number }) {
  const max = Math.max(1, ...values), min = Math.min(...values)
  const pts = values.map((v, i) => `${(i / Math.max(1, values.length - 1)) * 200},${Math.max(3, height - 4 - ((v - min) / Math.max(1, max - min)) * (height - 10))}`).join(' ')
  return (
    <svg viewBox={`0 0 200 ${height}`} width="100%" height={height} preserveAspectRatio="none" aria-hidden="true">
      <polyline className="eos-draw" points={pts} fill="none" stroke="var(--acc)" strokeWidth="2" vectorEffect="non-scaling-stroke" />
    </svg>
  )
}

export function Donut({ parts, size = 150 }: { parts: { value: number; color: string; label: string }[]; size?: number }) {
  const total = parts.reduce((a, p) => a + p.value, 0) || 1
  const r = 42, c = 2 * Math.PI * r
  let off = 0
  return (
    <svg viewBox="0 0 100 100" width={size} height={size} role="img" aria-label={parts.map(p => `${p.label} ${p.value}`).join(', ')}>
      <circle cx="50" cy="50" r={r} fill="none" stroke="var(--card2)" strokeWidth="10" />
      {parts.map((p, i) => {
        const len = (p.value / total) * c
        const el = <circle key={i} cx="50" cy="50" r={r} fill="none" stroke={p.color} strokeWidth="10" strokeDasharray={`${len} ${c - len}`} strokeDashoffset={-off} transform="rotate(-90 50 50)" />
        off += len
        return el
      })}
      <text x="50" y="48" textAnchor="middle" fontSize="18" fontWeight="700" fill="var(--text)">{total}</text>
      <text x="50" y="62" textAnchor="middle" fontSize="7" fill="var(--muted)">tags</text>
    </svg>
  )
}

export function Radar() {
  return (
    <svg viewBox="0 0 100 100" width="120" height="120" aria-hidden="true">
      {[40, 28, 16].map(r => <circle key={r} cx="50" cy="50" r={r} fill="none" stroke="var(--line)" />)}
      <g className="eos-spin">
        <circle cx="50" cy="50" r="40" fill="none" stroke="none" />
        <path d="M50 50 L50 10 A40 40 0 0 1 84.6 30 Z" fill="var(--acc)" opacity=".18" />
        <line x1="50" y1="50" x2="50" y2="10" stroke="var(--acc)" strokeWidth="1.5" />
      </g>
      <circle cx="50" cy="50" r="3" fill="var(--acc)" />
    </svg>
  )
}
