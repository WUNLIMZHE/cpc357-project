import { expect, test } from 'vitest'
import { chartValue, countdown, fmt, timeAgo } from './format'

const now = 1_800_000_000_000

test('fmt shows a dash for missing or no-echo values', () => {
  expect(fmt(-1, 'cm')).toBe('–')
  expect(fmt(null)).toBe('–')
  expect(fmt(undefined)).toBe('–')
  expect(fmt(NaN)).toBe('–')
})
test('fmt formats numbers with unit and digits', () => {
  expect(fmt(12.34, 'cm')).toBe('12.3 cm')
  expect(fmt(7, '', 0)).toBe('7')
})
test('countdown shows m:ss and 0:00 when past', () => {
  expect(countdown(now + 65000, now)).toBe('1:05')
  expect(countdown(now - 1, now)).toBe('0:00')
})
test('timeAgo', () => {
  expect(timeAgo(now - 2000, now)).toBe('just now')
  expect(timeAgo(now - 30000, now)).toBe('30s ago')
  expect(timeAgo(now - 5 * 60000, now)).toBe('5m ago')
  expect(timeAgo(now - 2 * 3600000, now)).toBe('2h ago')
})

test('chartValue drops no-echo and missing values so charts skip them', () => {
  expect(chartValue(-1)).toBeNull()
  expect(chartValue(undefined)).toBeNull()
  expect(chartValue(null)).toBeNull()
  expect(chartValue(12.5)).toBe(12.5)
  expect(chartValue(0)).toBe(0)
})
