// Offline data source: one shared pretend backend that refreshes every 2 seconds.
import { createMockBackend } from './backend'

export { SCENARIOS, SCENARIO_NAMES } from './scenarios'

const backend = createMockBackend()
setInterval(backend.tick, 2000)

export const {
  isMock,
  setScenario,
  getScenario,
  subscribeLive,
  subscribeCamera,
  subscribeActiveAlerts,
  subscribeRecentReadings,
  subscribeControl,
  getHistory,
  getAlertHistory,
  getThresholds,
  saveThresholds,
  cancelAlert,
  sendControl,
  clearControl,
  auth,
} = backend
