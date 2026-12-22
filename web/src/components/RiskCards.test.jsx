// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen, within } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import { DEFAULT_THRESHOLDS } from '@/config'
import { SCENARIO_DATA } from '@/data/mock/scenarios'
import { sensorLines } from '@/lib/sensorLines'
import RiskCards from './RiskCards'

afterEach(cleanup)

const t = DEFAULT_THRESHOLDS
const hits = (lines) => lines.filter((l) => l.hit).map((l) => l.text)

test('flood: level sensors show A and B, rain sensor says raining', () => {
  const lines = sensorLines('FLOOD', SCENARIO_DATA.flood, t)
  expect(lines[0].text).toBe('Level sensors: Container A 85% full, Container B 85% full (flood at 70%)')
  expect(lines[0].hit).toBe(true)
  expect(lines[1]).toEqual({ text: 'Rain sensor: raining', hit: true })
})

test('flood: data C is labelled Container A and data A is labelled Container B', () => {
  const live = { ...SCENARIO_DATA.normal, zone1: { ...SCENARIO_DATA.normal.zone1, levelA_pct: 40, levelC_pct: 35 } }
  expect(sensorLines('FLOOD', live, t)[0].text).toContain('Container A 35% full, Container B 40% full')
})

test('blockage: level difference and camera are marked, IR is not shown', () => {
  const lines = sensorLines('BLOCKAGE', SCENARIO_DATA.blockage, t)
  expect(hits(lines)).toEqual([
    'Level sensors: upstream B is 9.0 cm higher than downstream C (alert at 1.5 cm)',
    'Camera: debris seen at drain outlet',
  ])
  expect(lines.some((l) => l.text.includes('IR'))).toBe(false)
})

test('mud: turbidity, pH, EC and rain are marked', () => {
  const texts = hits(sensorLines('MUD', SCENARIO_DATA.mud, t))
  expect(texts).toContain('Risk score 100 / 100 (alert at 60)')
  expect(texts).toContain('Turbidity sensor: muddy water, 1500 NTU (limit 1000)')
  expect(texts).toContain('pH sensor: 5.5, outside 6.0–8.5')
  expect(texts).toContain('EC sensor: high, 1.40 mS/cm (limit 1.00)')
  expect(texts).toContain('Rain sensor: raining')
})

test('normal: nothing is marked', () => {
  for (const type of ['FLOOD', 'BLOCKAGE', 'MUD']) {
    expect(hits(sensorLines(type, SCENARIO_DATA.normal, t))).toEqual([])
  }
})

test('without thresholds the readings show but no limits', () => {
  const texts = sensorLines('MUD', SCENARIO_DATA.mud, undefined).map((l) => l.text).join(' ')
  expect(texts).toContain('1500 NTU')
  expect(texts).not.toContain('limit')
})

test('zone 1 offline replaces its readings with one line', () => {
  const live = { ...SCENARIO_DATA.normal, status: { zone1: 'offline', zone2: 'online' } }
  expect(sensorLines('FLOOD', live, t)).toEqual([{ text: 'Zone 1 offline — no current readings', hit: null }])
})

test('cards render the sensor lines', () => {
  render(<RiskCards live={SCENARIO_DATA.blockage} alerts={SCENARIO_DATA.blockage.alerts} thresholds={t} />)
  const list = screen.getByTestId('blockage-sensors')
  expect(within(list).getByText('Camera: debris seen at drain outlet')).toBeInTheDocument()
  expect(screen.getByText('HIGH RISK')).toBeInTheDocument()
})

test('mud: a reading the backend rejected shows as no reading, not out of range', () => {
  const live = {
    ...SCENARIO_DATA.normal,
    zone1: { ...SCENARIO_DATA.normal.zone1, ph: 15.45 },
    eval: { ...SCENARIO_DATA.normal.eval, missing: ['ph'] },
  }
  const lines = sensorLines('MUD', live, t)
  expect(lines.find((l) => l.text.startsWith('pH'))).toEqual({ text: 'pH sensor: no reading', hit: null })
})
