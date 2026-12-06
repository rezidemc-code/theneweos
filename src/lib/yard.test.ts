import { describe, expect, it } from 'vitest'
import { massMoves, onSite, planLoads, type Request, type Stock } from './yard'

const req = (p: Partial<Request>): Request => ({ id: 'r', ref: 'R1', kind: 'order', project_id: 'p1', to_project_id: null, client_id: null, status: 'delivered', stage: 0, needed_on: null, site: null, notes: null, quote_no: null, truck: null,
  raised_by_name: null, approved_by_name: null, picked_by_name: null, created_at: '', picked_at: null, dispatched_at: null, delivered_at: '2026-12-01T02:00:00Z',
  material_request_lines: [{ item_code: 'STD3', qty_requested: 10, qty_picked: null, qty_returned: null, note: null }], ...p })
const mass = new Map([['STD3', 15]])

describe('material on site and its weight over time', () => {
  it('orders in, returns and transfers out', () => {
    const rs = [req({}), req({ kind: 'return', material_request_lines: [{ item_code: 'STD3', qty_requested: 4, qty_picked: 4, qty_returned: 3, note: null }], delivered_at: '2026-12-05T02:00:00Z' })]
    expect(onSite('p1', rs, 'c').get('c')?.get('STD3')).toBe(7)
    expect(massMoves('p1', rs, mass)).toEqual([{ on: '2026-12-01', kg: 150 }, { on: '2026-12-05', kg: -45 }])
  })
  it('a transfer counts out of one job and into the other', () => {
    const t = req({ kind: 'transfer', to_project_id: 'p2' })
    expect(massMoves('p1', [t], mass)[0].kg).toBe(-150); expect(massMoves('p2', [t], mass)[0].kg).toBe(150)
  })
  it('ignores anything not delivered', () => expect(massMoves('p1', [req({ status: 'picked' })], mass)).toEqual([]))
  it('uses the Perth date', () => expect(massMoves('p1', [req({ delivered_at: '2026-12-01T17:00:00Z' })], mass)[0].on).toBe('2026-12-02'))
})

describe('truck loads', () => {
  it('never puts more than the load size on a truck', () => {
    const stock = new Map<string, Stock>([['STD3', { code: 'STD3', description: 'Standard 3m', unit_mass_kg: 15, category: 'Ringlock steel', size: null, rack_qty: null, ticket_cell: null, ticket_col: null, sort: 1, active: true, counted: false, counted_at: null, yard_qty: 0 }]])
    const { loads } = planLoads([{ item_code: 'STD3', qty_requested: 200, qty_picked: null, qty_returned: null, note: null }], stock, 'truck_3t', 'r')
    expect(loads.every(l => l.mass_kg <= 2500)).toBe(true)
    expect(loads.reduce((a, l) => a + l.lines.reduce((b, x) => b + x.qty, 0), 0)).toBe(200)
  })
})
