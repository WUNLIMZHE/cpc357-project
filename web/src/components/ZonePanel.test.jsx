// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import ZonePanel from './ZonePanel'

afterEach(cleanup)

const online = { zone1: 'online', zone2: 'online' }

test('shows the backend share of Zone 1 containers above flood level', () => {
  const live = {
    zone1: { levelA_pct: 80, levelC_pct: 35 },
    zone2: { levelB_pct: 20 },
    status: online,
    eval: { level_diff_cm: 9, zone1_over: { count: 1, total: 2, pct: 50 } },
  }
  render(<ZonePanel live={live} />)
  expect(screen.getByText('1 of 2 (50%)')).toBeInTheDocument()
  expect(screen.getByTestId('zone1-over-fill')).toHaveStyle({ width: '50%' })
})

test('containers read A (flood zone), B (upstream), C (downstream) with their own levels', () => {
  const live = {
    zone1: { levelA_pct: 80, levelC_pct: 35 },
    zone2: { levelB_pct: 20 },
    status: online,
  }
  render(<ZonePanel live={live} />)
  const tank = (name) => screen.getByText(name).parentElement.parentElement
  expect(tank('Container A')).toHaveTextContent('35 %Container Aflood zone')
  expect(tank('Container B')).toHaveTextContent('80 %Container Bupstream drain')
  expect(tank('Container C')).toHaveTextContent('20 %Container Cdownstream drain')
})

test('zone 1 offline shows a dash instead of the share', () => {
  const live = {
    zone1: { levelA_pct: 80, levelC_pct: 35 },
    zone2: { levelB_pct: 20 },
    status: { zone1: 'offline', zone2: 'online' },
    eval: { zone1_over: { count: 1, total: 2, pct: 50 } },
  }
  render(<ZonePanel live={live} />)
  expect(screen.queryByText('1 of 2 (50%)')).not.toBeInTheDocument()
  expect(screen.getByTestId('zone1-over-text')).toHaveTextContent('–')
})

test('B − C shows the current difference and the smoothed one from the backend', () => {
  const live = {
    zone1: { levelA_cm: 13.6 },
    zone2: { levelB_cm: 10.8 },
    status: online,
    eval: { level_diff_cm: 1.2 },
  }
  render(<ZonePanel live={live} />)
  expect(screen.getByText('current: 2.8 cm')).toBeInTheDocument()
  expect(screen.getByText('smoothed: 1.2 cm')).toBeInTheDocument()
})

test.each([
  ['a level has no echo', { zone1: { levelA_cm: -1 }, status: online }],
  ['a zone is offline', { zone1: { levelA_cm: 13.6 }, status: { zone1: 'offline', zone2: 'online' } }],
])('current B − C is a dash when %s', (_, live) => {
  render(<ZonePanel live={{ zone2: { levelB_cm: 10.8 }, ...live }} />)
  expect(screen.getByText('B − C').parentElement).toHaveTextContent('current: –')
})

test('each container shows its current and smoothed level', () => {
  const live = {
    zone1: { levelA_cm: 13.6, levelA_cm_s: 12.04, levelC_cm: 5.7, levelC_cm_s: 5.5 },
    zone2: { levelB_cm: 10.8 },
    status: online,
  }
  render(<ZonePanel live={live} />)
  const tank = (name) => screen.getByText(name).parentElement
  expect(tank('Container A')).toHaveTextContent('current: 5.7 cmsmoothed: 5.5 cm')
  expect(tank('Container B')).toHaveTextContent('current: 13.6 cmsmoothed: 12.0 cm')
  // No smoothed copy in the data yet
  expect(tank('Container C')).toHaveTextContent('current: 10.8 cmsmoothed: –')
})
