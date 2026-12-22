// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { MemoryRouter } from 'react-router'
import { afterEach, beforeAll, beforeEach, expect, test } from 'vitest'
import { auth, clearControl, setScenario } from '@/data'
import ConsolePage from './ConsolePage'

beforeAll(() => {
  // jsdom lacks these browser APIs used by charts and dialogs.
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
  Element.prototype.scrollIntoView ??= () => {}
  Element.prototype.hasPointerCapture ??= () => false
})

beforeEach(async () => {
  await act(async () => {
    await auth.signOut()
    await clearControl()
    setScenario('normal')
  })
})

afterEach(cleanup)

function renderConsole() {
  return render(
    <MemoryRouter>
      <ConsolePage />
    </MemoryRouter>,
  )
}

const scenario = (name) => act(() => setScenario(name))
const signIn = () => act(() => auth.signIn('op@floodsense.test', 'x'))

test('normal scenario shows no alerts', () => {
  renderConsole()
  expect(screen.getByText('No active alerts')).toBeInTheDocument()
  expect(screen.getAllByText('Normal')).toHaveLength(3)
})

test('flood scenario shows the backend flood state', async () => {
  renderConsole()
  await scenario('flood')
  expect(screen.getByText('HIGH RISK')).toBeInTheDocument()
  expect(screen.getByText(/Alarm ON/)).toBeInTheDocument()
  expect(screen.getByText(/Road closed/)).toBeInTheDocument()
})

test('signed-out view is read-only', async () => {
  renderConsole()
  await scenario('flood')
  expect(screen.queryByRole('button', { name: /Cancel/ })).not.toBeInTheDocument()
  expect(screen.getByText('Sign in to control devices.')).toBeInTheDocument()
  expect(screen.getByRole('button', { name: /Close road/ })).toBeDisabled()
})

test('operator can cancel an alert', async () => {
  const user = userEvent.setup()
  renderConsole()
  await scenario('flood')
  await signIn()
  await user.click(screen.getByRole('button', { name: /Cancel/ }))
  await waitFor(() => expect(screen.getByText('No active alerts')).toBeInTheDocument())
})

test('zone 2 offline shows dashes, not numbers', async () => {
  renderConsole()
  await scenario('zone2_offline')
  expect(screen.getAllByText('Offline').length).toBeGreaterThan(0)
  expect(screen.getByText('current: –')).toBeInTheDocument()
  expect(screen.getByText('smoothed: –')).toBeInTheDocument()
  expect(document.body.textContent).not.toContain('NaN')
})

test('opening the road during a flood asks for confirmation', async () => {
  const user = userEvent.setup()
  renderConsole()
  await scenario('flood')
  await signIn()
  await user.click(screen.getByRole('button', { name: /Open road/ }))
  expect(await screen.findByText('A flood or mud alert is active')).toBeInTheDocument()
})

test('test alarm shows override countdown, then returns to automatic', async () => {
  const user = userEvent.setup()
  renderConsole()
  await signIn()
  await user.click(screen.getByRole('button', { name: /Test alarm/ }))
  expect(await screen.findByText(/auto resumes in/)).toBeInTheDocument()
  await waitFor(() => expect(screen.getByText('Automatic')).toBeInTheDocument(), { timeout: 8000 })
}, 10000)

test('water levels tab shows the B − C difference chart', () => {
  renderConsole()
  expect(screen.getByText('Water level (cm)')).toBeInTheDocument()
  expect(screen.getByText('B − C difference (cm)')).toBeInTheDocument()
})
