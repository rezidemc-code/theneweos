// Estimating tools from the old EOS Estimation page, on the ETA estimating plugin's numbers (rates.json ea_2026_11, read 6 Dec 2026).
import { jobBasis, jobUnits, type Item } from './quoteCalc'

// Mass factors, kg (rates.json business_rules.cost_trap_bands.mass_factors_kg). Take mass off a design model where one exists.
export const GANTRY_TYPES = { decked: { label: 'Decked gantry', kg: 95 }, walkway: { label: 'Walk-through, walkway', kg: 270 }, beam: { label: 'Walk-through, beam', kg: 470 } } as const
export type GantryType = keyof typeof GANTRY_TYPES
export function massKg(it: Item, gantry: GantryType = 'decked'): { kg: number | null; basis: string } {
  const jt = it.job_type || 'Independent/Facade', u = jobUnits(it)
  if (jt === 'Independent/Facade') return { kg: u * 37.8, basis: `${u.toFixed(1)} m² × 37.8 kg` }
  if (/handrail/i.test(jt)) return { kg: u * 22, basis: `${u.toFixed(1)} lin m × 22 kg` }
  if (jt === 'Gantry') return { kg: u * GANTRY_TYPES[gantry].kg, basis: `${u.toFixed(1)} lin m × ${GANTRY_TYPES[gantry].kg} kg (${GANTRY_TYPES[gantry].label.toLowerCase()})` }
  if (jt === 'Stretcher Stair Access') return { kg: u * 387, basis: `${u.toFixed(1)} m rise × 387 kg` }
  return { kg: null, basis: `No mass factor recorded for ${jt}. Enter tonnes by hand or take them off the design.` }
}

// Truck transport calculator (rates.json business_rules.transport_calculator, AV 29 Sep 2026).
// Every load is a delivery trip and a return trip, each a full trip with picking. Charge = cost x 1.2.
export const TRUCKS = {
  hiab_10t: { label: '10 t Hiab', speed_kmh: 70, load_min: 45, unload_min: 45, load_size_t: 8, driver_rate: 60, pickers: 1, picker_rate: 58, picking_min_per_t: 25, diesel_per_l: 2.0, fuel_l_per_100km: 28, annual_servicing: 6000, annual_insurance: 4000, annual_rego: 1500, truck_value: 500000, truck_life_years: 10, annual_km: 40000 },
  truck_3t: { label: '3 t truck', speed_kmh: 53, load_min: 30, unload_min: 40, load_size_t: 2.5, driver_rate: 60, pickers: 2, picker_rate: 58, picking_min_per_t: 20, diesel_per_l: 2.12, fuel_l_per_100km: 15, annual_servicing: 3000, annual_insurance: 2000, annual_rego: 900, truck_value: 90000, truck_life_years: 10, annual_km: 40000 },
} as const
export type Truck = keyof typeof TRUCKS
export const TRANSPORT_MARGIN = 0.2
export const LONG_HAUL_KM = 400

export function trip(truck: Truck, km1: number, t: number) {
  const x = TRUCKS[truck], km = km1 * 2
  const driverH = km / x.speed_kmh + (x.load_min + x.unload_min) / 60
  const cost = driverH * x.driver_rate + km * x.fuel_l_per_100km / 100 * x.diesel_per_l
    + (x.annual_servicing + x.annual_insurance + x.annual_rego) / x.annual_km * km
    + x.truck_value / x.truck_life_years / x.annual_km * km
    + x.pickers * x.picker_rate * x.picking_min_per_t / 60 * t
  return { cost, charge: cost * (1 + TRANSPORT_MARGIN), driverH }
}
export function jobTransport(tonnes: number, km1: number, truck: Truck) {
  const size = TRUCKS[truck].load_size_t
  const full = Math.floor(tonnes / size), rem = Math.round((tonnes - full * size) * 1e6) / 1e6
  const loads = [...Array(full).fill(size), ...(rem > 1e-9 ? [rem] : [])] as number[]
  const trips = loads.flatMap((t, i) => (['delivery', 'return'] as const).map(leg => ({ load: i + 1, leg, t, ...trip(truck, km1, t) })))
  return { truck, loads, trips, cost: trips.reduce((a, x) => a + x.cost, 0), charge: trips.reduce((a, x) => a + x.charge, 0) }
}
/** auto = the cheapest truck for the job's total charge (rates.json default_truck). */
export function bestTransport(tonnes: number, km1: number, pick: Truck | 'auto') {
  const opts = (pick === 'auto' ? (Object.keys(TRUCKS) as Truck[]) : [pick]).map(t => jobTransport(tonnes, km1, t))
  return { chosen: opts.reduce((a, b) => (b.charge < a.charge ? b : a)), options: opts, longHaul: km1 > LONG_HAUL_KM }
}

export const basisLabel = (it: Item) => jobBasis(it.job_type || 'Independent/Facade')
