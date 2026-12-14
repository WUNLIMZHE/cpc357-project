// Checks that live mode has the settings it needs (see docs/connect-firebase.md).

const LIVE_VARS = [
  'VITE_FIREBASE_API_KEY',
  'VITE_FIREBASE_AUTH_DOMAIN',
  'VITE_FIREBASE_PROJECT_ID',
  'VITE_FIREBASE_APP_ID',
  'VITE_API_URL',
]

export function getConfigError(env) {
  if (env.VITE_DATA_SOURCE !== 'live') return null
  const missing = LIVE_VARS.filter((name) => !env[name])
  return missing.length ? `Missing: ${missing.join(', ')}` : null
}
