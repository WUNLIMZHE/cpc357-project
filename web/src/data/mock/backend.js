// A pretend backend for offline development. It serves the hand-written scenario data
// and simply stores whatever the operator sends — no flood/blockage/mud rules run here.
import { DEFAULT_THRESHOLDS } from '@/config'
import { jitterEval, jitterObject, sampleHistory, toHistoryRow } from './history'
import { SCENARIO_DATA } from './scenarios'

export function createMockBackend({ now = Date.now, random = Math.random } = {}) {
  let scenario = 'normal'
  let alerts = []
  let override = null
  let thresholds = { ...DEFAULT_THRESHOLDS }
  let user = null
  let live = null
  let history = sampleHistory(now(), 7, 2, random)
  const readings = []
  const listeners = new Set()
  const authListeners = new Set()

  function notify() {
    listeners.forEach((fn) => fn())
  }

  // Register a listener that sends `read()` to cb now and on every change.
  function subscribe(read, cb) {
    const fn = () => cb(read())
    fn()
    listeners.add(fn)
    return () => listeners.delete(fn)
  }

  function activeOverride() {
    // until === null means a 'forever' override that lasts until cleared
    return override && (override.until === null || now() < override.until) ? override : null
  }

  function tick() {
    const data = SCENARIO_DATA[scenario]
    const zone1 = jitterObject(data.zone1, random)
    const zone2 = jitterObject(data.zone2, random)
    const ev = jitterEval(data.eval, random)
    const manual = activeOverride()
    // Stand-in for the subscriber: while an override is active it is sent as the command.
    const cmd = manual ? { ...data.cmd, ...manual.values, reason: 'MANUAL' } : data.cmd

    live = {
      zone1, zone2,
      eval: data.eval,
      cmd,
      public: data.public,
      status: data.status,
      active_alerts: alerts.filter((a) => a.status === 'active').map((a) => a.type),
      updated_at: now(),
    }
    readings.push({ ts: now(), zone1, zone2, eval: ev })
    if (readings.length > 200) readings.shift()
    history.push(toHistoryRow(now(), zone1, zone2, ev))
    notify()
  }

  function setScenario(name) {
    scenario = name
    // Previous scenario's alerts end; the new scenario's alerts start.
    alerts = alerts.map((a) =>
      a.status === 'active' ? { ...a, status: 'resolved', resolved_at: now() } : a,
    )
    SCENARIO_DATA[name].alerts.forEach((a) => {
      alerts.push({ ...a, id: `${name}-${a.type}-${now()}`, status: 'active', created_at: now() })
    })
    tick()
  }

  tick()

  return {
    isMock: true,
    tick,
    setScenario,
    getScenario: () => scenario,

    subscribeLive: (cb) => subscribe(() => live, cb),
    subscribeCamera: (cb) => subscribe(() => ({ ...SCENARIO_DATA[scenario].camera, ts: live.updated_at }), cb),
    subscribeActiveAlerts: (cb) =>
      subscribe(() => alerts.filter((a) => a.status === 'active').reverse(), cb),
    subscribeRecentReadings: (n, cb) => subscribe(() => readings.slice(-n), cb),
    subscribeControl: (cb) => subscribe(activeOverride, cb),

    async getHistory(hours) {
      const since = now() - hours * 3600000
      return history.filter((r) => Date.parse(r.ts) >= since)
    },
    async getAlertHistory() {
      return [...alerts].reverse()
    },
    async getThresholds() {
      // flood_cm: the flood level in cm for containers A and C, sent by the backend (typed in for 70 %).
      return { ...thresholds, flood_cm: { A: 10.5, C: 10.5 } }
    },
    async saveThresholds(t) {
      thresholds = { ...t }
    },

    async cancelAlert(id) {
      const alert = alerts.find((a) => a.id === id)
      if (!alert || alert.status !== 'active') throw new Error('Alert is not active')
      alerts = alerts.map((a) =>
        a.id === id ? { ...a, status: 'cancelled', cancelled_by: user?.email ?? null, cancelled_at: now() } : a,
      )
      tick()
    },
    async sendControl({ test, forever = false, hold_min = 10, ...values }) {
      override = test
        ? { values: { alarm: 1 }, until: now() + 5000, by: user?.email ?? null }
        : { values, until: forever ? null : now() + hold_min * 60000, by: user?.email ?? null }
      tick()
    },
    async clearControl() {
      override = null
      tick()
    },

    auth: {
      async signIn(email) {
        user = { email }
        authListeners.forEach((cb) => cb(user))
      },
      async signOut() {
        user = null
        authListeners.forEach((cb) => cb(user))
      },
      onChange(cb) {
        cb(user)
        authListeners.add(cb)
        return () => authListeners.delete(cb)
      },
    },
  }
}
