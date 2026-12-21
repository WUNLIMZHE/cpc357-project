import { describe, expect, test } from 'vitest'
import { DEFAULT_THRESHOLDS as d } from '@/config'
import { validateLogin, validateThresholds } from './validate'

describe('validateThresholds', () => {
  test('defaults are valid', () => {
    expect(validateThresholds(d)).toEqual({})
  })
  test('pH min must be lower than pH max', () => {
    expect(validateThresholds({ ...d, ph_min: 9 }).ph_min).toBe('Must be lower than pH max')
  })
  test('percentage above 100 is rejected', () => {
    expect(validateThresholds({ ...d, flood_level_pct: 120 })).toHaveProperty('flood_level_pct')
  })
  test('negative value is rejected', () => {
    expect(validateThresholds({ ...d, ec_mscm: -1 })).toHaveProperty('ec_mscm')
  })
  test('empty value is required', () => {
    expect(validateThresholds({ ...d, turbidity_ntu: '' }).turbidity_ntu).toBe('Required')
  })
  test('non-number is rejected', () => {
    expect(validateThresholds({ ...d, ph_max: 'abc' }).ph_max).toBe('Must be a number')
  })
})

describe('validateLogin', () => {
  test('valid email and password', () => {
    expect(validateLogin({ email: 'a@b.co', password: 'x' })).toEqual({})
  })
  test('bad email and empty password', () => {
    const errors = validateLogin({ email: 'bad', password: '' })
    expect(errors.email).toBe('Enter a valid email')
    expect(errors.password).toBe('Required')
  })
})

describe('validateThresholds edge input', () => {
  test('space-only value is required, not zero', () => {
    expect(validateThresholds({ ...d, turbidity_ntu: '   ' }).turbidity_ntu).toBe('Required')
  })
  test('Infinity is not a number', () => {
    expect(validateThresholds({ ...d, ec_mscm: 'Infinity' }).ec_mscm).toBe('Must be a number')
  })
})
