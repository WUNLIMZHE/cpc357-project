// @vitest-environment jsdom
import '@testing-library/jest-dom/vitest'
import { cleanup, fireEvent, render, screen } from '@testing-library/react'
import { afterEach, beforeAll, expect, test, vi } from 'vitest'
import { sendControl } from '@/data'
import ControlPanel from './ControlPanel'

vi.mock('@/data', () => ({ sendControl: vi.fn(() => Promise.resolve()), clearControl: vi.fn() }))

beforeAll(() => {
  globalThis.ResizeObserver ??= class { observe() {} unobserve() {} disconnect() {} }
})
afterEach(() => {
  cleanup()
  vi.clearAllMocks()
})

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

test('a forever override has no countdown and offers Return to automatic', () => {
  render(<ControlPanel cmd={cmd} override={{ values: { alarm: 0 }, until: null }} canAct />)
  expect(screen.getByText(/until you return to automatic/)).toBeInTheDocument()
  expect(screen.queryByText(/auto resumes in/)).not.toBeInTheDocument()
  expect(screen.getByRole('button', { name: /Return to automatic/ })).toBeInTheDocument()
})

// Mute/Unmute overlapped with Stop/Sound alarm, so they were removed.
test('there are no Mute / Unmute buttons', () => {
  render(<ControlPanel cmd={cmd} canAct />)
  expect(screen.queryByRole('button', { name: /^Mute$/ })).not.toBeInTheDocument()
  expect(screen.queryByRole('button', { name: /Unmute/ })).not.toBeInTheDocument()
})

test('Stop alarm during a mud alert asks for confirmation first', () => {
  render(<ControlPanel cmd={{ ...cmd, alarm: 1 }} alerts={[{ type: 'MUD' }]} canAct />)
  fireEvent.click(screen.getByRole('button', { name: /Stop alarm/ }))
  expect(sendControl).not.toHaveBeenCalled()
  expect(screen.getByText(/Stopping the alarm now overrides/)).toBeInTheDocument()
  fireEvent.click(screen.getByRole('button', { name: /Override anyway/ }))
  expect(sendControl).toHaveBeenCalledWith(expect.objectContaining({ alarm: 0 }))
})

test('Stop alarm with no flood/mud alert is sent straight away', () => {
  render(<ControlPanel cmd={cmd} alerts={[{ type: 'BLOCKAGE' }]} canAct />)
  fireEvent.click(screen.getByRole('button', { name: /Stop alarm/ }))
  expect(sendControl).toHaveBeenCalledWith(expect.objectContaining({ alarm: 0 }))
  expect(screen.queryByText(/overrides the automatic safety/)).not.toBeInTheDocument()
})
