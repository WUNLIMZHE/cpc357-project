// Sample readings so the history charts have something to show offline.
import { SCENARIO_DATA } from './scenarios'

// Decimals kept for fields that need more than the default; EC in mS/cm is a small number.
const DIGITS = { ec_mscm: 3 }
const round = (v, digits) => Math.round(v * 10 ** digits) / 10 ** digits

// Wiggle a number by up to ±2 % so lines don't look flat. Leaves booleans, null and -1 alone.
export function jitter(value, random = Math.random, digits = 1) {
  if (typeof value !== 'number' || value < 0) return value
  return round(value * (1 + (random() * 2 - 1) * 0.02), digits)
}

export function jitterObject(obj, random = Math.random) {
  if (!obj) return obj
  return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, jitter(v, random, DIGITS[k])]))
}

// Flat rows in the same shape as FastAPI GET /history.
// Wiggle the backend's water-quality % so the % charts move like the exact ones.
export function jitterEval(ev, random = Math.random) {
  return ev && { ...ev, quality_pct: jitterObject(ev.quality_pct, random) }
}

const SMOOTHED = {
  zone1: ['levelA_cm', 'levelC_cm', 'levelA_pct', 'levelC_pct', 'turbidity_ntu', 'ph', 'ec_mscm'],
  zone2: ['levelB_cm', 'levelB_pct'],
}

// Stand-in for smooth_readings() in vm/subscriber.py: EMA, adds <field>_s next to each raw
// field. -1 / missing values are passed through and do not move the average.
function smoothZone(prev, zone, fields, alpha) {
  if (!zone) return zone
  const out = { ...zone }
  for (const f of fields) {
    if (!(f in zone)) continue
    const v = zone[f]
    if (typeof v !== 'number' || v < 0) {
      out[`${f}_s`] = v
      continue
    }
    prev[f] = prev[f] === undefined ? v : alpha * v + (1 - alpha) * prev[f]
    out[`${f}_s`] = round(prev[f], DIGITS[f] ?? 2)
  }
  return out
}

// Returns smooth(zone1, zone2) -> [zone1, zone2] with _s fields; keeps its own running EMA.
export function createSmoother(alpha = 0.2) {
  const prev1 = {}
  const prev2 = {}
  return (zone1, zone2) => [smoothZone(prev1, zone1, SMOOTHED.zone1, alpha), smoothZone(prev2, zone2, SMOOTHED.zone2, alpha)]
}

export function toHistoryRow(ts, zone1, zone2, ev) {
  const smoothedKeys = [...SMOOTHED.zone1.map((k) => [k, zone1]), ...SMOOTHED.zone2.map((k) => [k, zone2])]
  return {
    ...Object.fromEntries(smoothedKeys.map(([k, zone]) => [`${k}_s`, zone?.[`${k}_s`] ?? null])),
    ts: new Date(ts).toISOString(),
    levelA_cm: zone1?.levelA_cm ?? null,
    levelB_cm: zone2?.levelB_cm ?? null,
    levelC_cm: zone1?.levelC_cm ?? null,
    levelA_pct: zone1?.levelA_pct ?? null,
    levelB_pct: zone2?.levelB_pct ?? null,
    levelC_pct: zone1?.levelC_pct ?? null,
    level_diff_cm: ev?.level_diff_cm ?? null,
    turbidity_pct: ev?.quality_pct?.turbidity ?? null,
    ph_pct: ev?.quality_pct?.ph ?? null,
    ec_pct: ev?.quality_pct?.ec ?? null,
    turbidity_ntu: zone1?.turbidity_ntu ?? null,
    ph: zone1?.ph ?? null,
    ec_mscm: zone1?.ec_mscm ?? null,
    rain: zone1?.rain ?? null,
    mud_score: ev?.mud_score ?? null,
  }
}

export function sampleHistory(nowMs, days = 7, stepMin = 2, random = Math.random) {
  const { zone1, zone2, eval: ev } = SCENARIO_DATA.normal
  const count = (days * 24 * 60) / stepMin
  const rows = []
  const smooth = createSmoother()
  for (let i = count; i > 0; i--) {
    const ts = nowMs - i * stepMin * 60000
    const [z1, z2] = smooth(jitterObject(zone1, random), jitterObject(zone2, random))
    rows.push(toHistoryRow(ts, z1, z2, jitterEval(ev, random)))
  }
  return rows
}
