// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeAll, beforeEach, expect, test, vi } from 'vitest'
import { auth, getThresholds, setScenario } from '@/data'
import HistoryPage from './HistoryPage'
import PublicPage from './PublicPage'
import SettingsPage from './SettingsPage'

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
})
beforeEach(async () => {
  await act(async () => {
    await auth.signOut()
    setScenario('normal')
  })
})
afterEach(() => {
  cleanup()
  vi.useRealTimers()
})

const show = (page) => render(<MemoryRouter>{page}</MemoryRouter>)

test('public page: flood means Zone 1 evacuate and road closed, no sensor numbers', async () => {
  show(<PublicPage />)
  await act(() => setScenario('flood'))
  expect(screen.getByTestId('zone1-status')).toHaveTextContent('Evacuate')
  expect(screen.getByTestId('zone2-status')).toHaveTextContent('Safe')
  expect(screen.getByText(/Road closed/)).toBeInTheDocument()
  expect(screen.getByText(/Flash flood risk in Zone 1/)).toBeInTheDocument()
  expect(document.body.textContent).not.toMatch(/\bcm\b|NTU|ppm|mS/)
})

test('public page: blockage means both zones warning', async () => {
  show(<PublicPage />)
  await act(() => setScenario('blockage'))
  expect(screen.getByTestId('zone1-status')).toHaveTextContent('Warning')
  expect(screen.getByTestId('zone2-status')).toHaveTextContent('Warning')
})

// Move the clock on after the last sensor data, as if the devices were switched off.
function sensorsQuietFor(minutes) {
  vi.useFakeTimers({ toFake: ['Date'], now: Date.now() + minutes * 60000 })
}

test('public page: old data shows unknown, but keeps the last warning visible', async () => {
  await act(() => setScenario('flood'))
  sensorsQuietFor(10)
  show(<PublicPage />)
  expect(screen.getByRole('status')).toHaveTextContent(/Sensors offline/)
  expect(screen.getByTestId('zone1-status')).toHaveTextContent('Unknown')
  expect(screen.getByTestId('zone2-status')).toHaveTextContent('Unknown')
  expect(screen.getByText(/Last reported: Evacuate/)).toBeInTheDocument()
  expect(screen.getByText(/Last reported: road closed/)).toBeInTheDocument()
  expect(screen.getByText(/Flash flood risk in Zone 1/)).toBeInTheDocument()
  expect(screen.getByText(/may be out of date/)).toBeInTheDocument()
})

test('public page: old data never says safe, road open or no warnings', async () => {
  sensorsQuietFor(10)
  show(<PublicPage />)
  expect(screen.getByTestId('zone1-status')).toHaveTextContent('Unknown')
  expect(screen.getByText('Road status unknown')).toBeInTheDocument()
  expect(screen.queryByText('Road open')).not.toBeInTheDocument()
  expect(screen.queryByText('No warnings right now.')).not.toBeInTheDocument()
})

test('public page: a short gap in the data is not offline', async () => {
  sensorsQuietFor(2)
  show(<PublicPage />)
  expect(screen.getByTestId('zone1-status')).toHaveTextContent('Safe')
  expect(screen.queryByRole('status')).not.toBeInTheDocument()
})

test('public page: only the offline zone is unknown when the other still reports', async () => {
  show(<PublicPage />)
  await act(() => setScenario('zone2_offline'))
  expect(screen.getByTestId('zone1-status')).not.toHaveTextContent('Unknown')
  expect(screen.getByTestId('zone2-status')).toHaveTextContent('Unknown')
})

test('public page: sign in link when signed out, console link when signed in', async () => {
  show(<PublicPage />)
  expect(screen.getByRole('link', { name: /Sign in/ })).toHaveAttribute('href', '/login')
  await act(() => auth.signIn('op@floodsense.test', 'x'))
  expect(screen.getByRole('link', { name: /Operator console/ })).toHaveAttribute('href', '/console')
})

test('settings: invalid pH range blocks save', async () => {
  const user = userEvent.setup()
  await act(() => auth.signIn('op@floodsense.test', 'x'))
  show(<SettingsPage />)
  const phMin = await screen.findByLabelText(/pH min/)
  await user.clear(phMin)
  await user.type(phMin, '9')
  expect(screen.getByText('Must be lower than pH max')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /Save/ })).toBeDisabled()
})

test('settings: EC limit is edited and saved in mS/cm', async () => {
  const user = userEvent.setup()
  await act(() => auth.signIn('op@floodsense.test', 'x'))
  show(<SettingsPage />)
  const ec = await screen.findByLabelText('EC (mS/cm)')
  expect(ec).toHaveValue('1')
  await user.clear(ec)
  await user.type(ec, '1.25')
  await user.click(screen.getByRole('button', { name: /Save/ }))
  await waitFor(async () => expect((await getThresholds()).ec_mscm).toBe(1.25))
})

test('settings: signed out cannot save', async () => {
  show(<SettingsPage />)
  expect(await screen.findByText(/Sign in to edit thresholds/)).toBeInTheDocument()
})

test('history: shows alert history with resolved and cancelled alerts', async () => {
  await act(() => setScenario('flood'))
  await act(() => setScenario('normal'))
  await act(() => auth.signIn('op@floodsense.test', 'x'))
  show(<HistoryPage />)
  await waitFor(() => expect(screen.getAllByText('resolved').length).toBeGreaterThan(0))
  expect(screen.getByRole('tab', { name: '7 days' })).toBeInTheDocument()
})

test('history: signed out asks to sign in instead of calling the API', async () => {
  show(<HistoryPage />)
  expect(await screen.findByText(/Sign in to view history/)).toBeInTheDocument()
})
