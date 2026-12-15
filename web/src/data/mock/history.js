// Sample readings so the history charts have something to show offline.
import { SCENARIO_DATA } from './scenarios'

// Wiggle a number by up to ±2 % so lines don't look flat. Leaves booleans, null and -1 alone.
export function jitter(value, random = Math.random) {
  if (typeof value !== 'number' || value < 0) return value
  return Math.round(value * (1 + (random() * 2 - 1) * 0.02) * 10) / 10
}

export function jitterObject(obj, random = Math.random) {
  if (!obj) return obj
  return Object.fromEntries(Object.entries(obj).map(([k, v]) => [k, jitter(v, random)]))
}

// Flat rows in the same shape as FastAPI GET /history.
// Wiggle the backend's water-quality % so the % charts move like the exact ones.
export function jitterEval(ev, random = Math.random) {
  return ev && { ...ev, quality_pct: jitterObject(ev.quality_pct, random) }
}

export function toHistoryRow(ts, zone1, zone2, ev) {
  return {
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
    tds_pct: ev?.quality_pct?.tds ?? null,
    turbidity_ntu: zone1?.turbidity_ntu ?? null,
    ph: zone1?.ph ?? null,
    tds_ppm: zone1?.tds_ppm ?? null,
    rain: zone1?.rain ?? null,
    mud_score: ev?.mud_score ?? null,
  }
}

export function sampleHistory(nowMs, days = 7, stepMin = 2, random = Math.random) {
  const { zone1, zone2, eval: ev } = SCENARIO_DATA.normal
  const count = (days * 24 * 60) / stepMin
  const rows = []
  for (let i = count; i > 0; i--) {
    const ts = nowMs - i * stepMin * 60000
    rows.push(toHistoryRow(ts, jitterObject(zone1, random), jitterObject(zone2, random), jitterEval(ev, random)))
  }
  return rows
}
