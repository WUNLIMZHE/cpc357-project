// Form input validation — the only logic the frontend owns. The backend validates again.
import { THRESHOLD_FIELDS } from '@/config'

export function validateThresholds(values) {
  const errors = {}

  for (const { key, min, max } of THRESHOLD_FIELDS) {
    const raw = values[key]
    if (raw === null || raw === undefined || String(raw).trim() === '') {
      errors[key] = 'Required'
      continue
    }
    const n = Number(raw)
    if (!Number.isFinite(n)) {
      errors[key] = 'Must be a number'
    } else if (max !== null && (n < min || n > max)) {
      errors[key] = `Must be between ${min} and ${max}`
    } else if (n < min) {
      errors[key] = `Must be at least ${min}`
    }
  }

  if (!errors.ph_min && !errors.ph_max && Number(values.ph_min) >= Number(values.ph_max)) {
    errors.ph_min = 'Must be lower than pH max'
  }
  return errors
}

export function validateLogin({ email, password }) {
  const errors = {}
  if (!/^\S+@\S+\.\S+$/.test(email || '')) errors.email = 'Enter a valid email'
  if (!password) errors.password = 'Required'
  return errors
}
