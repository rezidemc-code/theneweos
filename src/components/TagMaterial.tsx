import { useMemo, useState } from 'react'
import { supabase, type Role } from '../lib/supabase'
import { useQuery } from '../lib/useQuery'
import { GROUPS, csv, erectionGroup, kg, pickingSlip, save, tonnes, xlsx, type Stock } from '../lib/yard'

// Material list on a tag (AV, 6 Dec 2026). Unit kg from the ETA Ringlock stock list gives the tag its weight.
interface Line { id: string; tag_id: string; item_code: string; qty: number; note: string | null; updated_by_name: string | null; updated_at: string }
interface Me { id: string; name: string }
const canEdit = (r: Role | null) => r === 'admin' || r === 'management' || r === 'contract_admin' || r === 'supervisor' || r === 'yard'

export function tagWeight(lines: { item_code: string; qty: number }[], stock: Map<string, Stock>) {
  return lines.reduce((a, l) => a + l.qty * (stock.get(l.item_code)?.unit_mass_kg ?? 0), 0)
}

export function TagMaterial({ tag, role, me }: { tag: { id: string; tag_no: string; project_id: string; projects?: { job_no: string; name: string } | null }; role: Role | null; me: Me }) {
  const [tick, setTick] = useState(0)
  const lines = useQuery<Line[]>(() => supabase.from('tag_material_lines').select('*').eq('tag_id', tag.id), [tag.id, tick])
  const stock = useQuery<Stock[]>(() => supabase.from('stock_items').select('*').order('sort', { nullsFirst: false }))
  const sMap = useMemo(() => new Map((stock.data ?? []).map(s => [s.code, s])), [stock.data])
  const [adding, setAdding] = useState(false)
  const [q, setQ] = useState('')
  const [qty, setQty] = useState<Record<string, string>>({})
  const [edit, setEdit] = useState<Record<string, string>>({})
  const [msg, setMsg] = useState<{ tone: string; text: string } | null>(null)
  const editor = canEdit(role)
  const rows = (lines.data ?? []).filter(l => l.qty > 0)
    .sort((a, b) => erectionGroup(sMap.get(a.item_code)) - erectionGroup(sMap.get(b.item_code)) || (sMap.get(a.item_code)?.sort ?? 999) - (sMap.get(b.item_code)?.sort ?? 999))
  const weight = tagWeight(rows, sMap)
  const pieces = rows.reduce((a, l) => a + l.qty, 0)
  const live = (stock.data ?? []).filter(s => s.active && s.category)
  const matches = q.trim() ? live.filter(s => `${s.code} ${s.description}`.toLowerCase().includes(q.toLowerCase())).slice(0, 30) : []

  const upsert = async (code: string, n: number) => {
    const r = await supabase.from('tag_material_lines').upsert({ tag_id: tag.id, item_code: code, qty: n, updated_by_name: me.name, updated_at: new Date().toISOString() }, { onConflict: 'tag_id,item_code' })
    return r.error?.message ?? null
  }
  const addPicked = async () => {
    const picks = Object.entries(qty).map(([c, v]) => [c, parseInt(v, 10)] as const).filter(([, n]) => n > 0)
    if (!picks.length) return
    for (const [c, n] of picks) {
      const cur = rows.find(l => l.item_code === c)?.qty ?? 0
      const e = await upsert(c, cur + n)
      if (e) return setMsg({ tone: 't-bad', text: e })
    }
    await supabase.from('events').insert({ project_id: tag.project_id, kind: 'tag', tone: 'info', title: `Tag ${tag.tag_no} material list updated`, detail: `${picks.length} line${picks.length === 1 ? '' : 's'} added by ${me.name}` })
    setQty({}); setQ(''); setMsg({ tone: 't-ok', text: `${picks.length} line${picks.length === 1 ? '' : 's'} added.` }); setTick(t => t + 1)
  }
  const saveEdits = async () => {
    for (const [id, v] of Object.entries(edit)) {
      const l = rows.find(x => x.id === id); if (!l) continue
      const e = await upsert(l.item_code, Math.max(0, parseInt(v, 10) || 0))
      if (e) return setMsg({ tone: 't-bad', text: e })
    }
    setEdit({}); setMsg({ tone: 't-ok', text: 'Quantities saved.' }); setTick(t => t + 1)
  }
  const listRows = () => [['Code', 'Description', 'Group', 'Qty', 'Unit kg', 'Total kg'],
    ...rows.map(l => { const s = sMap.get(l.item_code); return [l.item_code, s?.description ?? '', GROUPS[erectionGroup(s) - 1], l.qty, s?.unit_mass_kg ?? null, s?.unit_mass_kg ? Math.round(l.qty * s.unit_mass_kg * 100) / 100 : null] }),
    ['Total', '', '', pieces, null, Math.round(weight * 100) / 100]]
  const name = `${tag.tag_no} material list`
  const slip = async () => {
    try {
      const { blob, notOnTicket } = await pickingSlip(rows.map(l => ({ code: l.item_code, qty: l.qty })), sMap, { job_no: tag.projects?.job_no ?? '', customer: '', site: tag.tag_no, date: new Date().toLocaleDateString('en-CA') })
      save(blob, `${tag.projects?.job_no ?? ''} ${tag.tag_no} - Picking Slip.xlsm`)
      setMsg({ tone: 't-ok', text: notOnTicket.length ? `Picking slip downloaded. Not on the ticket, add by hand: ${notOnTicket.map(x => `${x.qty} x ${x.code}`).join(', ')}.` : 'Picking slip downloaded.' })
    } catch (e) { setMsg({ tone: 't-bad', text: String((e as Error).message ?? e) }) }
  }

  return (
    <div className="card" style={{ marginTop: 16, padding: 0 }}>
      <div className="head" style={{ padding: 18, marginBottom: 0 }}>
        <div><h2>Material list</h2><p className="muted small">The gear on this scaffold. Weights from the ETA Ringlock stock list.</p></div>
        <div style={{ textAlign: 'right' }}><div className="kpi num" style={{ fontSize: 28 }}>{tonnes(weight)}</div><p className="muted small num">{pieces} pieces · {rows.length} lines</p></div>
      </div>
      <div className="chips" style={{ padding: '0 18px 12px' }}>
        {editor && <button className="btn primary" onClick={() => setAdding(a => !a)}>{adding ? 'Done adding' : '+ Add material'}</button>}
        {rows.length > 0 && <>
          {editor && tag.projects?.job_no && <a className="btn" style={{ display: 'inline-flex', alignItems: 'center' }} href={`#/yard/new/order/${tag.projects.job_no}/${tag.tag_no}`}>Order this list from the yard</a>}
          <button className="btn" onClick={slip}>⇩ Picking slip (.xlsm)</button>
          <button className="btn" onClick={async () => save(await xlsx('Material list', listRows()), `${name}.xlsx`)}>⇩ Excel</button>
          <button className="btn" onClick={() => save(csv(listRows()), `${name}.csv`)}>⇩ CSV</button>
        </>}
      </div>
      {msg && <p className={`small ${msg.tone}`} role="status" style={{ padding: '0 18px 10px' }}>{msg.tone === 't-ok' ? '✓' : '✕'} {msg.text}</p>}
      {adding && <div style={{ padding: '0 18px 14px' }}>
        <input className="field" placeholder="Search code or description, for example 2.43 ledger" aria-label="Search stock" value={q} onChange={e => setQ(e.target.value)} />
        {matches.length > 0 && <div style={{ maxHeight: 320, overflowY: 'auto', marginTop: 8, border: '1px solid var(--line)', borderRadius: 10 }}>
          <table><tbody>{matches.map(s => <tr key={s.code}><td className="num small">{s.code}</td><td className="small">{s.description}</td><td className="num small">{s.unit_mass_kg} kg</td>
            <td style={{ width: 110 }}><input className="field num" style={{ marginTop: 0 }} type="number" min={0} inputMode="numeric" aria-label={`Quantity ${s.code}`} value={qty[s.code] ?? ''} onChange={e => setQty(x => ({ ...x, [s.code]: e.target.value }))} /></td></tr>)}</tbody></table>
        </div>}
        <button className="btn primary" style={{ marginTop: 8 }} disabled={!Object.values(qty).some(v => parseInt(v, 10) > 0)} onClick={addPicked}>Add to list</button>
      </div>}
      {rows.length === 0 ? <p className="muted small" style={{ padding: '0 18px 18px' }}>No material on this tag yet.</p> : <div style={{ overflowX: 'auto' }}>
        <table>
          <thead><tr><th>Code</th><th>Description</th><th>Sequence</th><th>Qty</th><th>Unit kg</th><th>Total</th></tr></thead>
          <tbody>{rows.map(l => { const s = sMap.get(l.item_code); return <tr key={l.id}>
            <td className="num small">{l.item_code}</td><td className="small">{s?.description ?? l.item_code}</td><td className="small">{GROUPS[erectionGroup(s) - 1]}</td>
            <td style={{ width: 110 }}>{editor ? <input className="field num" style={{ marginTop: 0 }} type="number" min={0} aria-label={`Quantity ${l.item_code}`} value={edit[l.id] ?? String(l.qty)} onChange={e => setEdit(x => ({ ...x, [l.id]: e.target.value }))} /> : <span className="num">{l.qty}</span>}</td>
            <td className="num small">{s?.unit_mass_kg ?? '-'}</td><td className="num small">{s?.unit_mass_kg ? kg(l.qty * s.unit_mass_kg) : '-'}</td></tr> })}</tbody>
          <tfoot><tr><td colSpan={3}><b>Total</b></td><td className="num"><b>{pieces}</b></td><td></td><td className="num"><b>{kg(weight)}</b></td></tr></tfoot>
        </table>
      </div>}
      {editor && Object.keys(edit).length > 0 && <div style={{ padding: '10px 18px 18px' }}><button className="btn primary" onClick={saveEdits}>Save quantities</button> <span className="muted small">Set a line to 0 to take it off the list.</span></div>}
    </div>
  )
}
