// Plain-language sensor lines for the console risk cards.
import { fmt } from '@/lib/format'

// A sensor reading, or null when there is none (missing or -1 = no echo).
const reading = (v) => (v === null || v === undefined || v < 0 ? null : v)
const pct = (v) => (reading(v) === null ? 'no reading' : `${Math.round(v)}% full`)
// hit: true = this sensor is past its limit, false = normal, null = unknown (no thresholds).
const judge = (known, past) => (known ? past : null)

function rainLine(z1) {
  return { text: `Rain sensor: ${z1.rain ? 'raining' : 'dry'}`, hit: !!z1.rain }
}

// One plain-language line per sensor: what it measured and whether that is past its limit.
// Uses the same rules as evaluate() in vm/subscriber.py. Without thresholds (signed-out
// visitor) the readings are shown but nothing is marked as past a limit.
export function sensorLines(type, live, t) {
  const z1 = live?.zone1 && live?.status?.zone1 !== 'offline' ? live.zone1 : null
  const z2 = live?.zone2 && live?.status?.zone2 !== 'offline' ? live.zone2 : null
  const offline1 = { text: 'Zone 1 offline — no current readings', hit: null }

  if (type === 'FLOOD') {
    if (!z1) return [offline1]
    const a = reading(z1.levelA_pct)
    const c = reading(z1.levelC_pct)
    const limit = t ? ` (flood at ${t.flood_level_pct}%)` : ''
    return [
      {
        text: `Level sensors: Container A ${pct(a)}, Container C ${pct(c)}${limit}`,
        hit: judge(t, a !== null && c !== null && a >= t?.flood_level_pct && c >= t?.flood_level_pct),
      },
      rainLine(z1),
    ]
  }

  if (type === 'BLOCKAGE') {
    const diff = live?.eval?.level_diff_cm
    const limit = t ? ` (alert at ${t.blockage_diff_cm} cm)` : ''
    let levels
    if (diff === null || diff === undefined) {
      levels = { text: 'Level sensors: no A − B reading', hit: null }
    } else {
      const over = t && diff >= t.blockage_diff_cm
      levels = {
        text: over
          ? `Level sensors: upstream A is ${diff.toFixed(1)} cm higher than downstream B${limit}`
          : `Level sensors: A − B difference ${diff.toFixed(1)} cm${limit}`,
        hit: judge(t, over),
      }
    }
    const camera = z2
      ? { text: `Camera: ${z2.image_blocked ? 'debris seen at drain outlet' : 'outlet clear'}`, hit: !!z2.image_blocked }
      : { text: 'Camera: offline', hit: null }
    const ir = z1
      ? { text: `IR sensor: ${z1.ir_blocked ? 'object detected in drain' : 'clear'}`, hit: !!z1.ir_blocked }
      : { text: 'IR sensor: offline', hit: null }
    return [levels, camera, ir]
  }

  // MUD
  if (!z1) return [offline1]
  const score = live?.eval?.mud_score
  // The backend lists readings it rejected as impossible (e.g. pH 15.4 from a loose wire).
  const rejected = live?.eval?.missing ?? []
  const quality = (key, v) => (rejected.includes(key) ? null : reading(v))
  const turb = quality('turbidity', z1.turbidity_ntu)
  const ph = quality('ph', z1.ph)
  const tds = quality('tds', z1.tds_ppm)
  const turbHi = turb !== null && turb > t?.turbidity_ntu
  const phBad = ph !== null && (ph < t?.ph_min || ph > t?.ph_max)
  const tdsHi = tds !== null && tds > t?.tds_ppm
  const phRange = t ? `${fmt(t.ph_min, '', 1)}–${fmt(t.ph_max, '', 1)}` : ''
  return [
    {
      text: `Risk score ${score ?? '–'} / 100${t ? ` (alert at ${t.mud_score_high})` : ''}`,
      hit: judge(t, score != null && score >= t?.mud_score_high),
    },
    {
      text: turb === null
        ? 'Turbidity sensor: no reading'
        : `Turbidity sensor: ${t ? (turbHi ? 'muddy water, ' : 'normal, ') : ''}${fmt(turb, 'NTU', 0)}${t ? ` (limit ${t.turbidity_ntu})` : ''}`,
      hit: judge(t && turb !== null, turbHi),
    },
    {
      text: ph === null
        ? 'pH sensor: no reading'
        : `pH sensor: ${fmt(ph, '', 1)}${t ? (phBad ? `, outside ${phRange}` : `, normal (${phRange})`) : ''}`,
      hit: judge(t && ph !== null, phBad),
    },
    {
      text: tds === null
        ? 'TDS sensor: no reading'
        : `TDS sensor: ${t ? (tdsHi ? 'high, ' : 'normal, ') : ''}${fmt(tds, 'ppm', 0)}${t ? ` (limit ${t.tds_ppm})` : ''}`,
      hit: judge(t && tds !== null, tdsHi),
    },
    rainLine(z1),
  ]
}
