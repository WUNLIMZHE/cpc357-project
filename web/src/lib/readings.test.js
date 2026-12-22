import { describe, expect, it } from 'vitest'
import { cleanRow, toRow } from './readings'

const reading = {
  ts: 1000,
  zone1: { levelA_cm: 6, levelA_cm_s: 6.12, levelC_cm: -1, levelC_cm_s: -1, ph: 7.1, rain: false },
  zone2: { levelB_cm: 8, levelB_cm_s: 7.9 },
  eval: { level_diff_cm: -2, mud_score: 0, quality_pct: { turbidity: 30, ph: 12, ec: 44 } },
}

describe('toRow', () => {
  it('flattens both zones, the smoothed copies and the computed values', () => {
    expect(toRow(reading)).toMatchObject({
      ts: 1000, levelA_cm: 6, levelA_cm_s: 6.12, levelB_cm: 8, levelB_cm_s: 7.9, ph: 7.1,
      level_diff_cm: -2, mud_score: 0, turbidity_pct: 30, ph_pct: 12, ec_pct: 44, rain: false,
    })
  })

  it('passes -1 through, like the API', () => {
    expect(toRow(reading)).toMatchObject({ levelC_cm: -1, levelC_cm_s: -1 })
  })

  it('uses null for missing zones and values', () => {
    const { ts, ...values } = toRow({ ts: 1, zone1: null, zone2: undefined })
    expect(ts).toBe(1)
    expect(Object.values(values).every((v) => v === null)).toBe(true)
  })
})

describe('cleanRow', () => {
  it('turns -1 and missing chart values into null', () => {
    expect(cleanRow({ levelA_cm: -1, ph_s: -1 })).toMatchObject({ levelA_cm: null, ph_s: null, mud_score: null })
  })

  it('keeps a negative level difference and everything that is not a sensor value', () => {
    expect(cleanRow(toRow(reading))).toMatchObject({ ts: 1000, level_diff_cm: -2, rain: false, mud_score: 0 })
  })
})
