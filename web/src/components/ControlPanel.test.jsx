// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, expect, test } from 'vitest'
import ControlPanel from './ControlPanel'

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
})
afterEach(cleanup)

const cmd = { alarm: 0, barrier: 0, mute: 0, reason: 'NONE' }

// In live mode the override document can outlive its `until` time, so the panel must check it.
test('an expired override shows Automatic', () => {
  render(<ControlPanel cmd={cmd} override={{ values: { barrier: 0 }, until: Date.now() - 1000 }} canAct />)
  expect(screen.getByText('Automatic')).toBeInTheDocument()
  expect(screen.queryByText(/auto resumes in/)).not.toBeInTheDocument()
})

test('a running override shows the countdown', () => {
  render(<ControlPanel cmd={cmd} override={{ values: { barrier: 0 }, until: Date.now() + 65000 }} canAct />)
  expect(screen.getByText(/auto resumes in 1:0[45]/)).toBeInTheDocument()
})
