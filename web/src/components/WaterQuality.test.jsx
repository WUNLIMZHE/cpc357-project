// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, expect, test } from 'vitest'
import WaterQuality from './WaterQuality'

afterEach(cleanup)

// The backend keeps Zone 1's last telemetry after the device drops; only status changes.
test('zone 1 offline hides stale water quality values', () => {
  const live = {
    zone1: { turbidity_ntu: 812, ph: 6.84, ec_mscm: 0.43 },
    status: { zone1: 'offline', zone2: 'online' },
    eval: { mud_score: 0 },
  }
  render(<WaterQuality live={live} />)
  expect(screen.queryByText('812 NTU')).not.toBeInTheDocument()
  expect(screen.getByText(/Zone 1 offline/)).toBeInTheDocument()
})

test('a reading the backend rejected (eval.missing) shows a dash, not the raw value', () => {
  const live = {
    zone1: { turbidity_ntu: 50, ph: 15.45, ec_mscm: 0.43 },
    status: { zone1: 'online' },
    eval: { mud_score: 0, missing: ['ph'] },
  }
  render(<WaterQuality live={live} />)
  expect(screen.queryByText('15.45')).not.toBeInTheDocument()
  expect(screen.getByText('no valid reading')).toBeInTheDocument()
  expect(screen.getByText('50 NTU')).toBeInTheDocument()
  expect(screen.getByText('0.43 mS/cm')).toBeInTheDocument()
})
