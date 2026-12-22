// The flat row shape the charts use, same as FastAPI GET /history (history_row in api/main.py).
import { chartValue } from '@/lib/format'

// Sensor fields per zone. The subscriber adds an EMA-smoothed copy of each as <field>_s.
export const ZONE_FIELDS = {
  zone1: ['levelA_cm', 'levelC_cm', 'levelA_pct', 'levelC_pct', 'turbidity_ntu', 'ph', 'ec_mscm'],
  zone2: ['levelB_cm', 'levelB_pct'],
}

const withSmoothed = (fields) => fields.flatMap((f) => [f, `${f}_s`])
const ZONE1_KEYS = withSmoothed(ZONE_FIELDS.zone1)
const ZONE2_KEYS = withSmoothed(ZONE_FIELDS.zone2)

// level_diff_cm is left out: a negative A − B is a real value, not a missing one.
const CHART_FIELDS = [...ZONE1_KEYS, ...ZONE2_KEYS, 'turbidity_pct', 'ph_pct', 'ec_pct', 'mud_score']

const pick = (source, keys, convert) => Object.fromEntries(keys.map((k) => [k, convert(source?.[k])]))
const orNull = (v) => v ?? null

// One reading as stored in Firestore -> a flat row. -1 (no echo) is passed through, as in the API.
export function toRow({ ts, zone1, zone2, eval: ev }) {
  return {
    ts,
    ...pick(zone1, ZONE1_KEYS, orNull),
    ...pick(zone2, ZONE2_KEYS, orNull),
    level_diff_cm: ev?.level_diff_cm ?? null,
    turbidity_pct: ev?.quality_pct?.turbidity ?? null,
    ph_pct: ev?.quality_pct?.ph ?? null,
    ec_pct: ev?.quality_pct?.ec ?? null,
    mud_score: ev?.mud_score ?? null,
    rain: zone1?.rain ?? null,
  }
}

// No-echo (-1) and missing values become null, so the charts show a gap.
export const cleanRow = (row) => ({ ...row, ...pick(row, CHART_FIELDS, chartValue) })
