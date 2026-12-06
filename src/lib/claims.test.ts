import { describe, expect, it } from 'vitest'
import { addDays, buildClaimLines, claimedBefore, daysIncl, defaultPeriod, hireDays, ledger, lineAmount, nextClaimNo, overlaps, tonneWeeks, totals, weeklyHire, type Claim, type HireTag } from './claims'

const tag = (p: Partial<HireTag> = {}): HireTag => ({ id: 't1', tag_no: 'ETA-100-001', location: 'North face', status: 'in_service', handed_over_on: '2026-11-01', erected_on: null, dismantled_on: null, hire_rate_wk: null, ...p })
const claim = (p: Partial<Claim> = {}): Claim => ({
  id: 'c1', claim_no: '100-C01', project_id: 'p', client_id: null, period_from: '2026-11-01', period_to: '2026-11-30', status: 'sent', lines: [], amount: 0,
  approved_amount: null, client_ref: null, sent_on: null, invoice_no: null, invoice_date: null, due_date: null, paid_on: null, paid_amount: null, notes: null, void_reason: null,
  created_at: '', created_by_name: null, ...p,
})

describe('dates', () => {
  it('counts both ends', () => { expect(daysIncl('2026-12-01', '2026-12-01')).toBe(1); expect(daysIncl('2026-12-01', '2026-12-07')).toBe(7) })
  it('is zero when the end is first', () => expect(daysIncl('2026-12-07', '2026-12-01')).toBe(0))
  it('adds days across a month end', () => expect(addDays('2026-11-29', 3)).toBe('2026-12-02'))
})

describe('hire days', () => {
  it('charges nothing before handover', () => expect(hireDays(tag({ handed_over_on: null }), '2026-11-01', '2026-11-30', 0).chargeable).toBe(0))
  it('charges the whole period when on hire throughout', () => expect(hireDays(tag(), '2026-11-01', '2026-11-30', 0).chargeable).toBe(30))
  it('skips the hire weeks in the contract price', () => {
    const h = hireDays(tag(), '2026-11-01', '2026-11-30', 2)
    expect(h.chargeFrom).toBe('2026-11-15'); expect(h.chargeable).toBe(16)
  })
  it('stops at the dismantle date', () => expect(hireDays(tag({ dismantled_on: '2026-11-10' }), '2026-11-01', '2026-11-30', 0).chargeable).toBe(10))
  it('uses the erected date when there is no handover date', () => expect(hireDays(tag({ handed_over_on: null, erected_on: '2026-11-21' }), '2026-11-01', '2026-11-30', 0).chargeable).toBe(10))
  it('charges nothing when the contract weeks cover the period', () => expect(hireDays(tag(), '2026-11-01', '2026-11-30', 6).chargeable).toBe(0))
})

describe('weekly hire', () => {
  it('uses the tag rate first', () => expect(weeklyHire(tag({ hire_rate_wk: 250 }), 5, 30)).toBe(250))
  it('else tonnes x rate per tonne week', () => expect(weeklyHire(tag(), 2.5, 30)).toBe(75))
  it('is unknown with no material list', () => expect(weeklyHire(tag(), 0, 30)).toBeNull())
})

describe('building a claim', () => {
  const base = { from: '2026-12-01', to: '2026-12-14', builtPct: 50, variations: [], tags: [], tonnes: new Map(), perTonneWk: 30, includedWeeks: 0, previous: [] as Claim[] }
  it('claims main works progress less what was claimed before', () => {
    const prev = [claim({ lines: [{ key: 'a', kind: 'main', description: '', qty: null, unit: null, rate: null, amount: 2000 }] })]
    const l = buildClaimLines({ ...base, main: { id: 'q', quote_no: 'Q1', total: 10000 }, previous: prev })
    expect(l).toHaveLength(1); expect(l[0].amount).toBe(3000)
  })
  it('ignores void claims when working out what was claimed', () => {
    const prev = [claim({ status: 'void', lines: [{ key: 'a', kind: 'main', description: '', qty: null, unit: null, rate: null, amount: 2000 }] })]
    expect(buildClaimLines({ ...base, main: { id: 'q', quote_no: 'Q1', total: 10000 }, previous: prev })[0].amount).toBe(5000)
  })
  it('claims the rest of each won variation once', () => {
    const v = { id: 'v1', quote_no: 'V1', title: 'Extra bay', total: 1200 }
    const prev = [claim({ lines: [{ key: 'a', kind: 'variation', quote_id: 'v1', description: '', qty: null, unit: null, rate: null, amount: 1200 }] })]
    expect(buildClaimLines({ ...base, main: null, variations: [v] })[0].amount).toBe(1200)
    expect(buildClaimLines({ ...base, main: null, variations: [v], previous: prev })).toHaveLength(0)
  })
  it('charges hire per tag per day at the weekly rate', () => {
    const l = buildClaimLines({ ...base, main: null, tags: [tag()], tonnes: new Map([['t1', 2]]) })
    expect(l[0].kind).toBe('hire'); expect(l[0].qty).toBe(2); expect(l[0].rate).toBe(60); expect(l[0].amount).toBe(120)
  })
  it('flags a hire line with no rate instead of guessing', () => {
    const l = buildClaimLines({ ...base, main: null, tags: [tag()] })
    expect(l[0].rate).toBeNull(); expect(l[0].amount).toBe(0); expect(l[0].note).toMatch(/No weekly rate/)
  })
})

describe('totals and numbers', () => {
  it('line amount is qty x rate when both are set', () => expect(lineAmount({ key: '', kind: 'other', description: '', qty: 3, rate: 10.5, unit: null, amount: 99 })).toBe(31.5))
  it('line amount is the typed amount otherwise', () => expect(lineAmount({ key: '', kind: 'other', description: '', qty: null, rate: null, unit: null, amount: 99 })).toBe(99))
  it('adds GST at 10%', () => expect(totals([{ key: '', kind: 'other', description: '', qty: null, rate: null, unit: null, amount: 1000 }])).toEqual({ ex: 1000, gst: 100, inc: 1100 }))
  it('numbers claims per job', () => { expect(nextClaimNo('2041', [])).toBe('2041-C01'); expect(nextClaimNo('2041', ['2041-C01', '2041-C09'])).toBe('2041-C10') })
  it('starts the next period the day after the last claim', () => expect(defaultPeriod([claim()], '2026-10-01', '2026-12-06')).toEqual({ from: '2026-12-01', to: '2026-12-06' }))
  it('finds overlapping claims', () => { expect(overlaps([claim()], '2026-11-30', '2026-12-05')).toHaveLength(1); expect(overlaps([claim()], '2026-12-01', '2026-12-05')).toHaveLength(0) })
  it('keeps claimed totals by quote', () => expect(claimedBefore([claim({ lines: [{ key: '', kind: 'variation', quote_id: 'v', description: '', qty: null, unit: null, rate: null, amount: 5 }] })]).byQuote.get('v')).toBe(5))
})

describe('ledger', () => {
  it('splits claimed, invoiced, paid, owed and overdue', () => {
    const l = ledger([
      claim({ id: 'a', status: 'draft', amount: 50 }),
      claim({ id: 'b', status: 'sent', amount: 100 }),
      claim({ id: 'c', status: 'invoiced', amount: 200, due_date: '2026-12-01' }),
      claim({ id: 'd', status: 'paid', amount: 300, paid_amount: 290 }),
      claim({ id: 'e', status: 'void', amount: 999 }),
    ], '2026-12-06')
    expect(l).toEqual({ claimed: 600, invoiced: 500, paid: 290, owed: 210, overdue: 200, overdueN: 1, drafts: 50 })
  })
  it('uses the approved amount when the client approved less', () => expect(ledger([claim({ amount: 100, approved_amount: 80 })], '2026-12-06').claimed).toBe(80))
})

describe('tonne weeks', () => {
  it('counts tonnes from landing to leaving', () => {
    // 7 t for 7 days, then 3.5 t for 7 days (to the 14th, counted) = 7 + 3.5 tonne weeks
    expect(tonneWeeks([{ on: '2026-12-01', kg: 7000 }, { on: '2026-12-08', kg: -3500 }], '2026-12-14')).toBe(10.5)
  })
  it('ignores moves after the date', () => expect(tonneWeeks([{ on: '2026-12-20', kg: 7000 }], '2026-12-14')).toBe(0))
  it('never goes below zero tonnes', () => expect(tonneWeeks([{ on: '2026-12-01', kg: -1000 }], '2026-12-07')).toBe(0))
})
