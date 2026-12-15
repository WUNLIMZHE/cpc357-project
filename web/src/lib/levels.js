// Container full height worked out from readings the Feather already sends.
// The Feather computes pct = level_cm / MAX_LEVEL_CM * 100, so MAX = level_cm / pct * 100.
// It rounds pct to a whole number and cm to 0.1, so low readings are inaccurate
// (about ±1.3 cm at 10 % full): only readings at MIN_PCT or fuller are used, and the median is taken.

export const MIN_PCT = 20

const round1 = (v) => Math.round(v * 10) / 10
const valid = (v) => typeof v === 'number' && Number.isFinite(v) && v >= 0

export function fullHeightCm(rows, cmKey, pctKey) {
  const estimates = rows
    .filter((r) => valid(r?.[cmKey]) && valid(r?.[pctKey]) && r[pctKey] >= MIN_PCT)
    .map((r) => (r[cmKey] / r[pctKey]) * 100)
    .sort((a, b) => a - b)
  if (estimates.length === 0) return null
  const mid = Math.floor(estimates.length / 2)
  const median = estimates.length % 2 ? estimates[mid] : (estimates[mid - 1] + estimates[mid]) / 2
  return round1(median)
}

// Flood level in cm for one container, or null when the height can't be worked out yet.
export function floodLevelCm(rows, cmKey, pctKey, floodPct) {
  const height = fullHeightCm(rows, cmKey, pctKey)
  return height === null || !valid(floodPct) ? null : round1((height * floodPct) / 100)
}
