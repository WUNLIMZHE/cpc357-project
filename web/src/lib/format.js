// Display formatting only.

export function fmt(value, unit = '', digits = 1) {
  if (value === null || value === undefined || Number.isNaN(value) || value < 0) return '–'
  const text = Number(value).toFixed(digits)
  return unit ? `${text} ${unit}` : text
}

export function timeAgo(ms, nowMs) {
  const s = Math.floor((nowMs - ms) / 1000)
  if (s < 5) return 'just now'
  if (s < 60) return `${s}s ago`
  if (s < 3600) return `${Math.floor(s / 60)}m ago`
  return `${Math.floor(s / 3600)}h ago`
}

export function countdown(untilMs, nowMs) {
  const s = Math.max(0, Math.ceil((untilMs - nowMs) / 1000))
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`
}

// Chart points: no-echo (-1) and missing values become null so the line skips them.
export function chartValue(value) {
  return value === null || value === undefined || value < 0 ? null : value
}
