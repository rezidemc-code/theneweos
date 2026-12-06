// Estimating tools (AV, 6 Dec 2026: bring across the old eireprojecttools estimating tools).
// SqM worksheet, tonnage, truck transport and handrail take-off. Numbers come from the ETA estimating plugin; see lib/estTools.ts.
import { useState } from 'react'
import { money } from '../lib/format'
import { blankItem, key, type Item, type Money, type Priced } from '../lib/quoteCalc'
import { bestTransport, GANTRY_TYPES, type GantryType, LONG_HAUL_KM, massKg, TRUCKS, type Truck } from '../lib/estTools'

type Tool = 'sqm' | 'tonnage' | 'truck' | 'handrail'
const TOOLS: { id: Tool; label: string }[] = [{ id: 'sqm', label: 'SqM worksheet' }, { id: 'tonnage', label: 'Tonnage' }, { id: 'truck', label: 'Truck transport' }, { id: 'handrail', label: 'Handrail take-off' }]
const num = (s: string) => (s === '' || isNaN(Number(s)) ? null : Number(s))

export function EstTools({ items, priced, locked, setItem, addItem, addSundry }: {
  items: Item[]; priced: Priced[]; locked: boolean
  setItem: (k: string, p: Partial<Item>) => void; addItem: (it: Item) => void; addSundry: (s: Money) => void
}) {
  const [tool, setTool] = useState<Tool>('sqm')
  const [gantry, setGantry] = useState<GantryType>('decked')
  const mass = items.map(it => massKg(it, gantry))
  const knownT = items.reduce((a, it, i) => a + (it.tonnes ?? (mass[i].kg ?? 0) / 1000), 0)
  const [km, setKm] = useState<number | null>(null)
  const [tonnes, setTonnes] = useState<number | null>(null)
  const [truck, setTruck] = useState<Truck | 'auto'>('auto')
  const [runs, setRuns] = useState<{ k: string; name: string; m: number | null }[]>([{ k: key(), name: 'Run 1', m: null }])
  const [gaps, setGaps] = useState<number | null>(null)
  const [hrType, setHrType] = useState('Handrail 1m - bolted')
  const t = tonnes ?? Math.round(knownT * 1000) / 1000
  const tr = km && t > 0 ? bestTransport(t, km, truck) : null
  const hrTotal = Math.max(0, runs.reduce((a, r) => a + (r.m ?? 0), 0) - (gaps ?? 0))

  return (
    <div>
      <div className="qb-seg" role="tablist" aria-label="Estimating tools" style={{ marginBottom: 12, flexWrap: 'wrap' }}>
        {TOOLS.map(x => <button key={x.id} type="button" role="tab" aria-selected={tool === x.id} className={tool === x.id ? 'on' : ''} onClick={() => setTool(x.id)}>{x.label}</button>)}
      </div>

      {tool === 'sqm' && (
        <div className="table-wrap"><table>
          <thead><tr><th>#</th><th>Job type</th><th style={{ textAlign: 'right' }}>Measure</th><th style={{ textAlign: 'right' }}>Labour</th><th style={{ textAlign: 'right' }}>Hire</th><th style={{ textAlign: 'right' }}>Item total</th></tr></thead>
          <tbody>
            {items.map((it, i) => <tr key={it.key}><td>{i + 1}</td><td>{it.job_type || <span className="muted">Not set</span>}{it.description ? <div className="small muted">{it.description}</div> : null}</td>
              <td className="num" style={{ textAlign: 'right' }}>{+priced[i].units.toFixed(2)} {priced[i].unit}</td><td className="num" style={{ textAlign: 'right' }}>{money(priced[i].labour)}</td>
              <td className="num" style={{ textAlign: 'right' }}>{money(priced[i].hire)}</td><td className="num" style={{ textAlign: 'right' }}>{money(priced[i].total)}</td></tr>)}
            <tr><td /><td><b>Total</b></td><td className="num" style={{ textAlign: 'right' }}><b>{priced.reduce((a, p) => a + p.area, 0).toFixed(1)} m²</b></td>
              <td className="num" style={{ textAlign: 'right' }}><b>{money(priced.reduce((a, p) => a + p.labour, 0))}</b></td><td className="num" style={{ textAlign: 'right' }}><b>{money(priced.reduce((a, p) => a + p.hire, 0))}</b></td>
              <td className="num" style={{ textAlign: 'right' }}><b>{money(priced.reduce((a, p) => a + p.total, 0))}</b></td></tr>
          </tbody></table></div>
      )}

      {tool === 'tonnage' && (<>
        <label className="small">Gantry type
          <select className="field" style={{ maxWidth: 280 }} value={gantry} onChange={e => setGantry(e.target.value as GantryType)}>{(Object.keys(GANTRY_TYPES) as GantryType[]).map(g => <option key={g} value={g}>{GANTRY_TYPES[g].label}, {GANTRY_TYPES[g].kg} kg/lin m</option>)}</select></label>
        <div className="table-wrap" style={{ marginTop: 10 }}><table>
          <thead><tr><th>#</th><th>Job type</th><th>Mass factor</th><th style={{ textAlign: 'right' }}>Tonnes</th><th /></tr></thead>
          <tbody>{items.map((it, i) => <tr key={it.key}><td>{i + 1}</td><td>{it.job_type || 'Not set'}</td><td className="small">{mass[i].kg == null ? <span className="t-warn">! {mass[i].basis}</span> : mass[i].basis}</td>
            <td className="num" style={{ textAlign: 'right' }}>{mass[i].kg == null ? '-' : (mass[i].kg! / 1000).toFixed(2)}{it.tonnes != null && <div className="small muted">on item: {it.tonnes}</div>}</td>
            <td>{!locked && mass[i].kg != null && <button type="button" className="btn" onClick={() => setItem(it.key, { tonnes: Math.round(mass[i].kg!) / 1000 })}>Use for tonnage hire</button>}</td></tr>)}</tbody></table></div>
        <p className="small muted" style={{ marginTop: 8 }}>Job total {knownT.toFixed(2)} t (item tonnes where set, otherwise the factor). Factors from the plugin's mass checks. Take mass off the design where there is one: a walk-through gantry weighs about three times a decked one.</p>
      </>)}

      {tool === 'truck' && (<>
        <div className="qb-grid">
          <label className="small">Tonnes<input className="field num" type="number" min={0} step="any" value={tonnes ?? ''} placeholder={knownT ? knownT.toFixed(2) : '0'} onChange={e => setTonnes(num(e.target.value))} /></label>
          <label className="small">Km from the yard, one way<input className="field num" type="number" min={0} step="any" value={km ?? ''} onChange={e => setKm(num(e.target.value))} /></label>
          <label className="small">Truck<select className="field" value={truck} onChange={e => setTruck(e.target.value as Truck | 'auto')}><option value="auto">Cheapest</option>{(Object.keys(TRUCKS) as Truck[]).map(k => <option key={k} value={k}>{TRUCKS[k].label}</option>)}</select></label>
        </div>
        {!tr ? <p className="muted small" style={{ marginTop: 8 }}>Enter the tonnes and the distance one way.</p> : <>
          <div className="grid g4" style={{ marginTop: 12 }}>
            <div><div className="kpi num">{tr.chosen.loads.length}</div><p className="muted small">Loads on the {TRUCKS[tr.chosen.truck].label}</p></div>
            <div><div className="kpi num">{tr.chosen.trips.length}</div><p className="muted small">Trips (delivery and return)</p></div>
            <div><div className="kpi num">{money(tr.chosen.cost)}</div><p className="muted small">Cost</p></div>
            <div><div className="kpi num">{money(tr.chosen.charge)}</div><p className="muted small">Calculator charge, cost + 20%</p></div>
          </div>
          {tr.options.length > 1 && <p className="small muted" style={{ marginTop: 6 }}>Compared: {tr.options.map(o => `${TRUCKS[o.truck].label} ${money(o.charge)}`).join(' · ')}</p>}
          {tr.longHaul && <p className="small t-warn" style={{ marginTop: 6 }}>! Over {LONG_HAUL_KM} km one way. This prices ETA's own truck both ways, which is not how a long haul moves. Get a linehaul freight quote or carry a named allowance.</p>}
          {!locked && <button type="button" className="btn" style={{ marginTop: 10 }} onClick={() => addSundry({ key: key(), label: 'Transport', amount: Math.round(tr.chosen.cost * 100) / 100 })}>Add {money(tr.chosen.cost)} cost as a Transport sundry</button>}
          <p className="small muted" style={{ marginTop: 6 }}>Sundries are entered at cost, so the quote adds the 7% overhead and profit to it, not the calculator's 20%.</p>
        </>}
      </>)}

      {tool === 'handrail' && (<>
        {runs.map((r, i) => <div key={r.k} className="qb-row">
          <input className="field" value={r.name} aria-label="Run name" onChange={e => setRuns(runs.map(x => (x.k === r.k ? { ...x, name: e.target.value } : x)))} />
          <input className="field num" type="number" min={0} step="any" value={r.m ?? ''} placeholder="Length m" aria-label={`Length of ${r.name}`} onChange={e => setRuns(runs.map(x => (x.k === r.k ? { ...x, m: num(e.target.value) } : x)))} />
          {runs.length > 1 && <button type="button" className="btn" aria-label={`Remove run ${i + 1}`} onClick={() => setRuns(runs.filter(x => x.k !== r.k))}>✕</button>}
        </div>)}
        <button type="button" className="btn" onClick={() => setRuns([...runs, { k: key(), name: `Run ${runs.length + 1}`, m: null }])}>+ Add run</button>
        <div className="qb-grid" style={{ marginTop: 10 }}>
          <label className="small">Less openings and gaps, m<input className="field num" type="number" min={0} step="any" value={gaps ?? ''} onChange={e => setGaps(num(e.target.value))} /></label>
          <label className="small">Handrail type<select className="field" value={hrType} onChange={e => setHrType(e.target.value)}>{['Handrail 1m - bolted', 'Handrail 2m - bolted', 'Parapet Handrail', 'Handrails (other)'].map(x => <option key={x}>{x}</option>)}</select></label>
        </div>
        <p style={{ marginTop: 10 }}><b className="num">{hrTotal.toFixed(2)} lin m</b> <span className="muted small">· about {(hrTotal * 22 / 1000).toFixed(2)} t at 22 kg/lin m</span></p>
        {!locked && hrTotal > 0 && <button type="button" className="btn" style={{ marginTop: 8 }} onClick={() => addItem({ ...blankItem(), job_type: hrType, description: runs.filter(r => r.m).map(r => `${r.name} ${r.m} m`).join(', '), length: Math.round(hrTotal * 100) / 100 })}>Add as a {hrType} item</button>}
      </>)}
    </div>
  )
}
