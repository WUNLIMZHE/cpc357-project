// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import AlertList from './AlertList'

afterEach(cleanup)

test('alert details show EC with its unit and hide the IR sensor', () => {
  const details = { score: 90, ec_mscm: 1.4, ir_blocked: true }
  render(<AlertList alerts={[{ id: '1', type: 'MUD', severity: 'high', details }]} />)
  expect(screen.getByText('score: 90 · EC: 1.40 mS/cm')).toBeInTheDocument()
})

test('alert details use the dashboard container letters', () => {
  const details = { levelA_pct: 85, levelC_pct: 72, level_diff_cm: 9 }
  render(<AlertList alerts={[{ id: '1', type: 'FLOOD', severity: 'high', details }]} />)
  expect(screen.getByText('levelB pct: 85 · levelA pct: 72 · level diff cm: 9')).toBeInTheDocument()
})

test('a missing EC reading shows a dash', () => {
  render(<AlertList alerts={[{ id: '1', type: 'MUD', severity: 'high', details: { ec_mscm: null } }]} />)
  expect(screen.getByText('EC: –')).toBeInTheDocument()
})
