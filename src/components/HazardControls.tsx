import { Field } from './HseKit'

// Hazards with prefilled controls (AV, 6 Dec 2026). Suggested controls come from ETA's scaffold golden rules (GR refs).
// At least two hazards and controls must still be typed by hand, so the form is never just ticked through.
export type HazardRow = { hazard: string; control: string; src?: string }
export const MIN_BY_HAND = 2
export const LIBRARY: HazardRow[] = [
  { hazard: 'Fall from height while erecting or working', control: 'Work from a fully decked platform with guardrail, midrail and toeboard. Fit guardrails, bracing and ties as the scaffold goes up.', src: 'GR-33, GR-44' },
  { hazard: 'Dropped objects', control: 'Exclusion zone below. Nothing dropped from the scaffold. Containment where material is stacked above the toeboard.', src: 'GR-58, GR-36' },
  { hazard: 'Handballing material up the scaffold', control: 'Handball only to levels with guardrails fitted. Pass material inside the scaffold or keep an exclusion zone below.', src: 'GR-49' },
  { hazard: 'Incomplete scaffold left unattended', control: 'Barricade and fit Incomplete Scaffold tags. No access until handed over.', src: 'GR-53' },
  { hazard: 'Fall arrest harness in use', control: 'Written rescue procedure and a rescuer on site. Tie off at or above head height to rosette trapezoid holes only, 100% hooked on.', src: 'GR-45, GR-46' },
  { hazard: 'Overhead power lines', control: 'Keep people, scaffold and material out of the danger zone (3.0 m for lines over 1 kV up to 33 kV, 6.0 m above 33 kV). Plan metal scaffold at a 4 m approach.', src: 'GR-56' },
  { hazard: 'Drilling tie anchors near hidden services', control: 'Check for concealed cables and services before drilling. Hang leads on insulated hooks, not the scaffold.', src: 'GR-57' },
  { hazard: 'Mobile plant and traffic beside the scaffold', control: 'Barricades or buffer rails, no protruding tubes, traffic management in place.', src: 'GR-59' },
  { hazard: 'Soft or sloping ground under base plates', control: 'Soleplates fully bedded on soil. Divert water away from the bases. Slopes over 1 in 10 assessed by a competent person.', src: 'GR-29' },
  { hazard: 'Damaged or worn components', control: 'Inspect each component before it goes in. Tag and quarantine rejected gear.', src: 'GR-55' },
  { hazard: 'Ladder access', control: 'Industrial ladder secured top and bottom, 900 mm above the landing, gate at the step-off.', src: 'GR-41, GR-35' },
  { hazard: 'Hot work near sheeting', control: 'Flame retardant sheeting, shields and a spotter.', src: 'GR-68' },
]
export const byHand = (rows: HazardRow[]) => rows.filter(r => !r.src && r.hazard.trim() && r.control.trim()).length

export function HazardControls({ rows, setRows }: { rows: HazardRow[]; setRows: (r: HazardRow[]) => void }) {
  const n = byHand(rows)
  const upd = (i: number, p: Partial<HazardRow>) => setRows(rows.map((x, j) => (j === i ? { ...x, ...p } : x)))
  return (
    <div style={{ display: 'grid', gap: 10 }}>
      <div>
        <p className="small muted">Common hazards. Tap to add with a suggested control, then check it fits today's task.</p>
        <div className="chips" role="group" aria-label="Common hazards" style={{ marginTop: 6 }}>
          {LIBRARY.map(l => {
            const on = rows.some(r => r.src && r.hazard === l.hazard)
            return <button key={l.hazard} type="button" className={`chip ${on ? 'on' : ''}`} aria-pressed={on} style={{ minHeight: 48 }}
              onClick={() => setRows(on ? rows.filter(r => !(r.src && r.hazard === l.hazard)) : [...rows.filter(r => r.hazard.trim() || r.control.trim()), { ...l }, ...rows.filter(r => !r.hazard.trim() && !r.control.trim())])}>{on ? '✓ ' : ''}{l.hazard}</button>
          })}
        </div>
      </div>
      {rows.map((r, i) => (
        <div key={i} style={{ display: 'grid', gap: 8, gridTemplateColumns: 'repeat(auto-fit,minmax(160px,1fr)) 48px', alignItems: 'end' }}>
          <Field label={r.src ? 'Hazard (suggested)' : 'Hazard (typed by hand)'} value={r.hazard} onChange={v => upd(i, { hazard: v })} />
          <div><Field label="Control" area={!!r.src} value={r.control} onChange={v => upd(i, { control: v })} />
            {r.src && <p className="muted small">Suggested from ETA golden rules {r.src}. Edit it to suit.</p>}</div>
          <button type="button" className="btn" aria-label={`Remove ${r.hazard || `row ${i + 1}`}`} onClick={() => setRows(rows.filter((_, j) => j !== i))}>✕</button>
        </div>
      ))}
      <div style={{ display: 'flex', gap: 10, alignItems: 'center', flexWrap: 'wrap' }}>
        <button type="button" className="btn" onClick={() => setRows([...rows, { hazard: '', control: '' }])}>＋ Add a hazard by hand</button>
        <span className={`status ${n >= MIN_BY_HAND ? 't-ok' : 't-warn'}`}><span aria-hidden="true">{n >= MIN_BY_HAND ? '✓' : '!'}</span>{Math.min(n, MIN_BY_HAND)} of {MIN_BY_HAND} typed by hand</span>
      </div>
    </div>
  )
}
