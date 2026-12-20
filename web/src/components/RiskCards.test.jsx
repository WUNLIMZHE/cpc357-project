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

test('flood: level sensors show A and C, rain sensor says raining', () => {
  const lines = sensorLines('FLOOD', SCENARIO_DATA.flood, t)
  expect(lines[0].text).toBe('Level sensors: Container A 85% full, Container C 85% full (flood at 70%)')
  expect(lines[0].hit).toBe(true)
  expect(lines[1]).toEqual({ text: 'Rain sensor: raining', hit: true })
})

test('blockage: level difference, camera and IR are all marked', () => {
  const lines = sensorLines('BLOCKAGE', SCENARIO_DATA.blockage, t)
  expect(hits(lines)).toEqual([
    'Level sensors: upstream A is 9.0 cm higher than downstream B (alert at 5 cm)',
    'Camera: debris seen at drain outlet',
    'IR sensor: object detected in drain',
  ])
})

test('mud: turbidity, pH, TDS and rain are marked', () => {
  const texts = hits(sensorLines('MUD', SCENARIO_DATA.mud, t))
  expect(texts).toContain('Risk score 100 / 100 (alert at 60)')
  expect(texts).toContain('Turbidity sensor: muddy water, 1500 NTU (limit 1000)')
  expect(texts).toContain('pH sensor: 5.5, outside 6.0–8.5')
  expect(texts).toContain('TDS sensor: high, 700 ppm (limit 500)')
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
