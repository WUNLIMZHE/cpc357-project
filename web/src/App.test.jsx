// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { act, cleanup, render, screen, waitFor } from '@testing-library/react'
import userEvent from '@testing-library/user-event'
import { afterEach, beforeAll, beforeEach, expect, test } from 'vitest'
import { auth, setScenario } from '@/data'
import App from './App'

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
  globalThis.matchMedia ??= () => ({ matches: false, addEventListener() {}, removeEventListener() {}, addListener() {}, removeListener() {} })
})
beforeEach(async () => {
  await act(async () => {
    await auth.signOut()
    setScenario('normal')
  })
})
afterEach(cleanup)

function open(path) {
  window.history.pushState(null, '', path)
  render(<App />)
}
const signIn = () => act(() => auth.signIn('op@floodsense.test', 'x'))

async function fillLogin() {
  const user = userEvent.setup()
  await user.type(await screen.findByLabelText('Email'), 'op@floodsense.test')
  await user.type(screen.getByLabelText('Password'), 'x')
  await user.click(screen.getByRole('button', { name: 'Sign in' }))
}

test('the site opens on the public page', () => {
  open('/')
  expect(screen.getByTestId('zone1-status')).toBeInTheDocument()
  expect(screen.queryByText('Drainage zones')).not.toBeInTheDocument()
})

test.each(['/console', '/history', '/settings'])('signed out: %s asks for sign-in and shows no operator content', async (path) => {
  open(path)
  expect(await screen.findByText('Operator sign in')).toBeInTheDocument()
  expect(window.location.pathname).toBe('/login')
  expect(screen.queryByText('Drainage zones')).not.toBeInTheDocument()
  expect(screen.queryByRole('link', { name: 'History' })).not.toBeInTheDocument()
})

test('public page -> sign in -> console', async () => {
  open('/')
  await userEvent.setup().click(screen.getByRole('link', { name: /Sign in/ }))
  await fillLogin()
  expect(await screen.findByText('Drainage zones')).toBeInTheDocument()
  expect(window.location.pathname).toBe('/console')
})

test('signing in returns to the page that was asked for', async () => {
  open('/settings')
  await fillLogin()
  expect(await screen.findByText('Alert thresholds')).toBeInTheDocument()
  expect(window.location.pathname).toBe('/settings')
})

test('signing out goes back to the public page', async () => {
  await signIn()
  open('/console')
  await userEvent.setup().click(await screen.findByRole('button', { name: /Sign out/ }))
  await waitFor(() => expect(window.location.pathname).toBe('/'))
  expect(await screen.findByTestId('zone1-status')).toBeInTheDocument()
  expect(await screen.findByRole('link', { name: /Sign in/ })).toBeInTheDocument()
})

test('the old /public address still opens the public page', async () => {
  open('/public')
  expect(await screen.findByTestId('zone1-status')).toBeInTheDocument()
  expect(window.location.pathname).toBe('/')
})
