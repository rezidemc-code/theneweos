import { describe, expect, it } from 'vitest'
import { blankItem, crewCalc, jobBasis, jobUnits, layeredRates, marginOnSell, priceItem, sellFrom } from './quoteCalc'

describe('sell from cost (AV: cost + 7% overhead + profit)', () => {
  it('default 18% profit is cost x 1.25', () => expect(sellFrom(100, 18)).toBeCloseTo(125))
  it('negative profit counts as none', () => expect(sellFrom(100, -5)).toBeCloseTo(107))
  it('margin on sell counts overhead as cost', () => expect(marginOnSell(18)).toBeCloseTo(0.2))
})

describe('measuring', () => {
  it('measures each job type its own way', () => {
    expect(jobBasis('Independent/Facade')).toBe('m2'); expect(jobBasis('Stretcher Stair Access')).toBe('m height')
    expect(jobBasis('Loading Bay')).toBe('lin m per level'); expect(jobBasis('Gantry')).toBe('lin m')
  })
  it('m2 = qty x length x height', () => expect(jobUnits({ qty: 2, length: 10, height: 5, job_type: 'Independent/Facade' })).toBe(100))
  it('loading bay counts levels', () => expect(jobUnits({ qty: 1, length: 6, height: 8, job_type: 'Loading Bay', levels: 3 })).toBe(18))
})

describe('layered rates (standard, agreement, client, project)', () => {
  const cards = [{ id: 's', client_id: null, project_id: null, is_standard: true, agreement: 'EA' }, { id: 'c', client_id: 'cl', project_id: null, is_standard: false }, { id: 'p', client_id: null, project_id: 'pr', is_standard: false }]
  const items = [{ card_id: 's', code: 'truck_3t', rate: 300, cost: 200 }, { card_id: 'c', code: 'truck_3t', rate: null, cost: 180 }, { card_id: 'p', code: 'truck_3t', rate: 250, cost: null }]
  it('a closer card wins', () => expect(layeredRates(cards, items, 'cl', 'pr').truck_3t).toEqual({ rate: 250, cost: null }))
  it('a blank on a closer card falls back', () => expect(layeredRates(cards, items, 'cl', null).truck_3t).toEqual({ rate: 300, cost: 180 }))
})

describe('pricing an item', () => {
  it('quick quote hire = tonnes x weeks x tonne rate', () => {
    const p = priceItem({ ...blankItem(), tonnes: 2, hire_wks: 4 }, 'quick', { hire_tonnewk: { rate: 30, cost: 18 } })
    expect(p.hire).toBe(240); expect(p.missing).toEqual([])
  })
  it('lists a missing rate instead of pricing it at zero quietly', () => {
    const p = priceItem({ ...blankItem(), tonnes: 2, hire_wks: 4 }, 'quick', {})
    expect(p.missing).toContain('Hire per tonne per week')
  })
  it('estimate: a cost line sells at cost + 7% + profit', () => {
    const p = priceItem({ ...blankItem(), trucks_3t: 2 }, 'estimate', { truck_3t: { rate: null, cost: 200 } }, { profit: 18, crewCostHr: null })
    expect(p.transport).toBeCloseTo(500); expect(p.cost).toBeCloseTo(400)
  })
})

describe('crew', () => {
  it('averages cost and sell over the people on site', () => {
    const costs = [{ agreement: 'EA', agreement_name: 'EA', classification: 'Advanced Scaffolder', cost_hr: 60, casual_cost_hr: null, period: null, flag: null },
      { agreement: 'EA', agreement_name: 'EA', classification: 'Basic Scaffolder', cost_hr: 40, casual_cost_hr: null, period: null, flag: null }]
    const c = crewCalc({ 'Advanced scaffolder': 1, 'Basic scaffolder': 1 }, costs, 'EA', 18)
    expect(c.people).toBe(2); expect(c.cost).toBe(50); expect(c.sell).toBeCloseTo(62.5); expect(c.unset).toBe(false)
  })
})
