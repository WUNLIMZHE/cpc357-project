import { expect, test } from 'vitest'
import { floodLevelCm, fullHeightCm } from './levels'

const rows = (pairs) => pairs.map(([cm, pct]) => ({ levelA_cm: cm, levelA_pct: pct }))

test('works out the full height and the flood level from cm and %', () => {
  const r = rows([[6.0, 40], [12.8, 85]])
  expect(fullHeightCm(r, 'levelA_cm', 'levelA_pct')).toBe(15)
  expect(floodLevelCm(r, 'levelA_cm', 'levelA_pct', 70)).toBe(10.5)
})

test('gives null when no reading is full enough or valid', () => {
  const r = rows([[0, 0], [-1, -1], [null, null], [1.5, 10]])
  expect(fullHeightCm(r, 'levelA_cm', 'levelA_pct')).toBeNull()
  expect(floodLevelCm(r, 'levelA_cm', 'levelA_pct', 70)).toBeNull()
})

test('the median ignores one bad reading', () => {
  const r = rows([[6.0, 40], [7.5, 50], [9.0, 60], [3.0, 60]])
  expect(fullHeightCm(r, 'levelA_cm', 'levelA_pct')).toBe(15)
})

test('no flood level without the threshold', () => {
  expect(floodLevelCm(rows([[6.0, 40]]), 'levelA_cm', 'levelA_pct', undefined)).toBeNull()
})
