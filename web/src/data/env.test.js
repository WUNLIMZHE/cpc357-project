import { expect, test } from 'vitest'
import { getConfigError } from './env'

const full = {
  VITE_DATA_SOURCE: 'live',
  VITE_FIREBASE_API_KEY: 'k',
  VITE_FIREBASE_AUTH_DOMAIN: 'd',
  VITE_FIREBASE_PROJECT_ID: 'p',
  VITE_FIREBASE_APP_ID: 'a',
  VITE_API_URL: 'https://api',
}

test('mock mode needs no config', () => {
  expect(getConfigError({ VITE_DATA_SOURCE: 'mock' })).toBeNull()
  expect(getConfigError({})).toBeNull()
})
test('live mode with everything set is fine', () => {
  expect(getConfigError(full)).toBeNull()
})
test('live mode reports missing variables', () => {
  expect(getConfigError({ ...full, VITE_API_URL: '' })).toContain('VITE_API_URL')
})
