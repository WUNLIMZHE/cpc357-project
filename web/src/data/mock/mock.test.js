import { beforeEach, expect, test } from 'vitest'
import { fullHeightCm } from '@/lib/levels'
import { createMockBackend } from './backend'
import { createSmoother, sampleHistory } from './history'
import { SCENARIO_DATA } from './scenarios'

const NOW = 1_800_000_000_000
let backend

// Read the latest value a subscribe function delivers.
function current(subscribe, ...args) {
  let value
  const unsubscribe = subscribe(...args, (v) => { value = v })
  unsubscribe()
  return value
}

beforeEach(() => {
  backend = createMockBackend({ now: () => NOW, random: () => 0.5 })
})

test('flood scenario shows backend flood outputs', () => {
  backend.setScenario('flood')
  const live = current(backend.subscribeLive)
  expect(live.public.zone1).toBe('evacuate')
  expect(live.cmd.barrier).toBe(1)
  const alerts = current(backend.subscribeActiveAlerts)
  expect(alerts).toHaveLength(1)
  expect(alerts[0].type).toBe('FLOOD')
})

test('zone2 offline scenario', () => {
  backend.setScenario('zone2_offline')
  const live = current(backend.subscribeLive)
  expect(live.zone2).toBeNull()
  expect(live.status.zone2).toBe('offline')
})

test('cancelling twice rejects the second time', async () => {
  backend.setScenario('flood')
  const [alert] = current(backend.subscribeActiveAlerts)
  await backend.cancelAlert(alert.id)
  expect(current(backend.subscribeActiveAlerts)).toHaveLength(0)
  await expect(backend.cancelAlert(alert.id)).rejects.toThrow('Alert is not active')
})

test('control override is stored with its until time', async () => {
  await backend.sendControl({ barrier: 0, hold_min: 10 })
  expect(current(backend.subscribeControl).until).toBe(NOW + 600000)

  await backend.sendControl({ test: true })
  const test5s = current(backend.subscribeControl)
  expect(test5s.until).toBe(NOW + 5000)
  expect(test5s.values).toEqual({ alarm: 1 })

  await backend.clearControl()
  expect(current(backend.subscribeControl)).toBeNull()
})

test('a forever override has no until time and stays until cleared', async () => {
  await backend.sendControl({ alarm: 0, forever: true })
  const forever = current(backend.subscribeControl)
  expect(forever.until).toBeNull()
  expect(forever.values).toEqual({ alarm: 0 })

  await backend.clearControl()
  expect(current(backend.subscribeControl)).toBeNull()
})

test('sample history for one day has 720 ascending rows', () => {
  const rows = sampleHistory(NOW, 1)
  expect(rows).toHaveLength(720)
  expect(rows.every((r, i) => i === 0 || r.ts > rows[i - 1].ts)).toBe(true)
})

test('every scenario has the backend zone1_over value', () => {
  for (const data of Object.values(SCENARIO_DATA)) {
    expect(data.eval.zone1_over).toEqual(expect.objectContaining({ count: expect.any(Number), total: 2 }))
  }
})

test('recent readings carry the backend A − B difference', () => {
  backend.setScenario('blockage')
  const readings = current(backend.subscribeRecentReadings, 5)
  expect(readings.at(-1).eval.level_diff_cm).toBe(9.0)
})

test('history rows include level percentages and A − B difference', async () => {
  const [row] = await backend.getHistory(1)
  expect(row).toHaveProperty('levelA_pct')
  expect(row).toHaveProperty('levelB_pct')
  expect(row).toHaveProperty('levelC_pct')
  expect(row.level_diff_cm).toBe(1.5)
})

test('every scenario has backend water-quality % of limit', () => {
  for (const data of Object.values(SCENARIO_DATA)) {
    expect(Object.keys(data.eval.quality_pct).sort()).toEqual(['ph', 'tds', 'turbidity'])
  }
})

test('mock history lets the charts work out the container height for the cm flood line', async () => {
  const rows = await backend.getHistory(1)
  expect(fullHeightCm(rows, 'levelA_cm', 'levelA_pct')).toBeCloseTo(15, 0)
  expect(fullHeightCm(rows, 'levelC_cm', 'levelC_pct')).toBeCloseTo(15, 0)
})

test('readings and history carry water-quality % of limit', async () => {
  const readings = current(backend.subscribeRecentReadings, 1)
  expect(readings[0].eval.quality_pct).toHaveProperty('turbidity')
  const [row] = await backend.getHistory(1)
  expect(row).toHaveProperty('turbidity_pct')
  expect(row).toHaveProperty('ph_pct')
  expect(row).toHaveProperty('tds_pct')
})

test('smoother adds EMA _s fields like smooth_readings() in the subscriber', () => {
  const smooth = createSmoother(0.2)
  expect(smooth({ levelA_cm: 10 }, { levelB_cm: 5 })).toEqual([{ levelA_cm: 10, levelA_cm_s: 10 }, { levelB_cm: 5, levelB_cm_s: 5 }])
  expect(smooth({ levelA_cm: 20 }, {})[0].levelA_cm_s).toBe(12)
  // -1 (no echo) passes through and does not move the average
  expect(smooth({ levelA_cm: -1 }, {})[0].levelA_cm_s).toBe(-1)
  expect(smooth({ levelA_cm: 20 }, {})[0].levelA_cm_s).toBe(13.6)
})

test('history rows carry the smoothed copies', () => {
  const row = sampleHistory(NOW, 1).at(-1)
  expect(row.levelA_cm_s).toEqual(expect.any(Number))
  expect(row.levelB_cm_s).toEqual(expect.any(Number))
  expect(row.turbidity_ntu_s).toEqual(expect.any(Number))
})
