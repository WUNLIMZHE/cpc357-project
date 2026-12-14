// The one place pages get data from. VITE_DATA_SOURCE=mock (default) or live.
// Only the chosen source is loaded, so mock mode never starts Firebase.
import { getConfigError } from './env'

export const configError = getConfigError(import.meta.env)

const useLive = import.meta.env.VITE_DATA_SOURCE === 'live'
const source = configError ? {} : useLive ? await import('./live') : await import('./mock')

export const {
  isMock,
  setScenario,
  getScenario,
  SCENARIOS,
  SCENARIO_NAMES,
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
} = source
