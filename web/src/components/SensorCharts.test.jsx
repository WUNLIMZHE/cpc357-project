// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, expect, test } from 'vitest'
import SensorCharts from './SensorCharts'

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
})

afterEach(cleanup)

test('water levels start in exact values and switch to %', async () => {
  const user = userEvent.setup()
  render(<SensorCharts rows={[]} />)
  expect(screen.getByText('Water level (cm)')).toBeInTheDocument()
  await user.click(screen.getByRole('tab', { name: '% view' }))
  expect(screen.getByText('Water level (% full)')).toBeInTheDocument()
  expect(screen.queryByText('Water level (cm)')).not.toBeInTheDocument()
})

test('mud risk tab shows the score and rain charts', async () => {
  const user = userEvent.setup()
  render(<SensorCharts rows={[{ ts: 0, mud_score: 25, rain: true }]} />)
  await user.click(screen.getByRole('tab', { name: 'Mud risk' }))
  expect(screen.getByText('Mud risk score')).toBeInTheDocument()
  expect(screen.getByText('Rain (1 = raining, 0 = dry)')).toBeInTheDocument()
})

test('water quality switches to % of limit', async () => {
  const user = userEvent.setup()
  render(<SensorCharts rows={[]} />)
  await user.click(screen.getByRole('tab', { name: 'Water quality' }))
  expect(screen.getByText('Turbidity (NTU)')).toBeInTheDocument()
  expect(screen.getByText('EC (mS/cm)')).toBeInTheDocument()
  await user.click(screen.getByRole('tab', { name: '% view' }))
  expect(screen.getByText('Water quality (% of limit)')).toBeInTheDocument()
  expect(screen.queryByText('Turbidity (NTU)')).not.toBeInTheDocument()
})
