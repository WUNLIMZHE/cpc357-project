// App-wide constants. Values mirror FloodSense_Setup_Guide.md (§9.4 thresholds, §10.2 validation ranges).

export const THRESHOLD_FIELDS = [
  { key: 'flood_level_pct', label: 'Flood level', unit: '%', min: 0, max: 100 },
  { key: 'blockage_diff_cm', label: 'Blockage level difference (A − B)', unit: 'cm', min: 0, max: null },
  { key: 'turbidity_ntu', label: 'Turbidity', unit: 'NTU', min: 0, max: null },
  { key: 'ph_min', label: 'pH min', unit: '', min: 0, max: 14 },
  { key: 'ph_max', label: 'pH max', unit: '', min: 0, max: 14 },
  { key: 'tds_ppm', label: 'TDS', unit: 'ppm', min: 0, max: null },
  { key: 'mud_score_high', label: 'Mud risk score (alert at)', unit: '', min: 0, max: 100 },
]

export const DEFAULT_THRESHOLDS = {
  flood_level_pct: 70,
  blockage_diff_cm: 5,
  turbidity_ntu: 1000,
  ph_min: 6.0,
  ph_max: 8.5,
  tds_ppm: 500,
  mud_score_high: 60,
}

export const HOLD_OPTIONS = [5, 10, 30, 'forever'] // 'forever' = until Return to automatic
export const DEFAULT_HOLD_MIN = 10

export const ALERT_LABELS = {
  FLOOD: 'Flash flood',
  BLOCKAGE: 'Drain blockage',
  MUD: 'Mud flood',
}

export const PUBLIC_MESSAGES = {
  FLOOD: 'Flash flood risk in Zone 1. Avoid the area and move to higher ground.',
  MUD: 'Mud flood risk in Zone 1. Stay away from slopes and drains.',
  BLOCKAGE: 'Drain blockage reported. Expect water pooling on nearby roads.',
}

export const STATUS_LABELS = {
  safe: 'Safe',
  warning: 'Warning',
  evacuate: 'Evacuate',
}
