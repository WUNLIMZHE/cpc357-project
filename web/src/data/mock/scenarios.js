// Hard-coded examples of what the backend (subscriber.py) writes for each scenario.
// Nothing here is calculated — values are typed in by hand to match FloodSense_Setup_Guide.md §5 / §9.

export const SCENARIOS = ['normal', 'flood', 'blockage', 'mud', 'zone2_offline']

export const SCENARIO_NAMES = {
  normal: 'Normal',
  flood: 'Flood',
  blockage: 'Blockage',
  mud: 'Mud flood',
  zone2_offline: 'Zone 2 offline',
}

const normalZone1 = {
  levelA_cm: 6.0, levelA_pct: 40, levelC_cm: 5.3, levelC_pct: 35,
  rain: false, ir_blocked: false,
  turbidity_ntu: 300, ph: 7.1, tds_ppm: 220,
  local_alarm: false, uptime_s: 3600,
}

const normalZone2 = { levelB_cm: 4.5, levelB_pct: 30, image_blocked: false, image_score: 0.02 }

// % of limit for turbidity 1000 NTU, pH 6.0–8.5 and TDS 500 ppm (100 = at the limit).
const normalQuality = { turbidity: 30, ph: 12, tds: 44 }

const allOff = { alarm: 0, barrier: 0, mute: 0, reason: 'NONE' }
const online = { zone1: 'online', zone2: 'online' }
const clearCamera = { src: '/mock/camera-clear.svg', blocked: false, score: 0.02 }

export const SCENARIO_DATA = {
  normal: {
    zone1: normalZone1,
    zone2: normalZone2,
    eval: {
      flood: false, blockage: false, level_diff_cm: 1.5, mud_score: 0,
      zone1_over: { count: 0, total: 2, pct: 0 },
      quality_pct: normalQuality,
    },
    cmd: allOff,
    public: { zone1: 'safe', zone2: 'safe', road_closed: false },
    status: online,
    alerts: [],
    camera: clearCamera,
  },

  flood: {
    zone1: { ...normalZone1, levelA_cm: 12.8, levelA_pct: 85, levelC_cm: 12.8, levelC_pct: 85, rain: true, local_alarm: true },
    zone2: { ...normalZone2, levelB_cm: 11.5, levelB_pct: 77 },
    eval: {
      flood: true, blockage: false, level_diff_cm: 1.3, mud_score: 25,
      zone1_over: { count: 2, total: 2, pct: 100 },
      quality_pct: normalQuality,
    },
    cmd: { alarm: 1, barrier: 1, mute: 0, reason: 'FLOOD' },
    public: { zone1: 'evacuate', zone2: 'safe', road_closed: true },
    status: online,
    alerts: [{ type: 'FLOOD', severity: 'high', details: { levelA_pct: 85, levelC_pct: 85, rain: true } }],
    camera: clearCamera,
  },

  blockage: {
    zone1: { ...normalZone1, levelA_cm: 12.0, levelA_pct: 80, rain: true, ir_blocked: true },
    zone2: { levelB_cm: 3.0, levelB_pct: 20, image_blocked: true, image_score: 0.31 },
    eval: {
      flood: false, blockage: true, level_diff_cm: 9.0, mud_score: 25,
      zone1_over: { count: 1, total: 2, pct: 50 },
      quality_pct: normalQuality,
    },
    cmd: allOff,
    public: { zone1: 'warning', zone2: 'warning', road_closed: false },
    status: online,
    alerts: [{
      type: 'BLOCKAGE', severity: 'high',
      details: { level_diff_cm: 9.0, image_blocked: true, ir_blocked: true, rain: true },
    }],
    camera: { src: '/mock/camera-blocked.svg', blocked: true, score: 0.31 },
  },

  mud: {
    zone1: { ...normalZone1, rain: true, turbidity_ntu: 1500, ph: 5.5, tds_ppm: 700 },
    zone2: normalZone2,
    eval: {
      flood: false, blockage: false, level_diff_cm: 1.5, mud_score: 100,
      zone1_over: { count: 0, total: 2, pct: 0 },
      quality_pct: { turbidity: 150, ph: 140, tds: 140 },
    },
    cmd: { alarm: 1, barrier: 1, mute: 0, reason: 'MUD' },
    public: { zone1: 'evacuate', zone2: 'safe', road_closed: true },
    status: online,
    alerts: [{
      type: 'MUD', severity: 'high',
      details: { score: 100, turbidity_ntu: 1500, ph: 5.5, tds_ppm: 700, rain: true },
    }],
    camera: clearCamera,
  },

  zone2_offline: {
    zone1: normalZone1,
    zone2: null,
    eval: {
      flood: false, blockage: false, level_diff_cm: null, mud_score: 0,
      zone1_over: { count: 0, total: 2, pct: 0 },
      quality_pct: normalQuality,
    },
    cmd: allOff,
    public: { zone1: 'safe', zone2: 'safe', road_closed: false },
    status: { zone1: 'online', zone2: 'offline' },
    alerts: [],
    camera: clearCamera,
  },
}
