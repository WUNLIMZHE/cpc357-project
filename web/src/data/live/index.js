// Live data source: Firestore for real-time data, FastAPI (Cloud Run) for operator actions.
// Same function names as src/data/mock — pages don't know which one they use.
import { onAuthStateChanged, signInWithEmailAndPassword, signOut } from 'firebase/auth'
import { collection, doc, limit, onSnapshot, orderBy, query, where } from 'firebase/firestore'
import { API_URL, db, firebaseAuth } from './firebase'

export const isMock = false

// Firestore Timestamp -> milliseconds (leaves other values alone).
const toMs = (v) => (v?.toMillis ? v.toMillis() : v)

function withTimes(data) {
  return {
    ...data,
    created_at: toMs(data.created_at),
    resolved_at: toMs(data.resolved_at),
    cancelled_at: toMs(data.cancelled_at),
  }
}

// ---- Real-time data (Firestore listeners) ----

export function subscribeLive(cb) {
  return onSnapshot(doc(db, 'live', 'state'), (snap) => {
    const data = snap.data()
    cb(data ? { ...data, updated_at: toMs(data.updated_at) } : null)
  })
}

export function subscribeCamera(cb) {
  return onSnapshot(doc(db, 'live', 'camera'), (snap) => {
    const data = snap.data()
    if (!data) return cb(null)
    cb({
      src: data.image_b64 ? `data:image/jpeg;base64,${data.image_b64}` : null,
      blocked: data.blocked,
      score: data.score,
      ts: toMs(data.ts),
    })
  })
}

export function subscribeActiveAlerts(cb) {
  const q = query(collection(db, 'alerts'), where('status', '==', 'active'))
  return onSnapshot(q, (snap) => {
    const alerts = snap.docs.map((d) => withTimes({ id: d.id, ...d.data() }))
    alerts.sort((a, b) => (b.created_at ?? 0) - (a.created_at ?? 0))
    cb(alerts)
  })
}

export function subscribeRecentReadings(n, cb) {
  const q = query(collection(db, 'readings'), orderBy('ts', 'desc'), limit(n))
  return onSnapshot(q, (snap) => {
    const rows = snap.docs.map((d) => {
      const r = d.data()
      // eval carries the subscriber's computed values (A − B difference, quality %)
      return { ts: toMs(r.ts), zone1: r.zone1, zone2: r.zone2, eval: r.eval }
    })
    cb(rows.reverse())
  })
}

export function subscribeControl(cb) {
  return onSnapshot(
    doc(db, 'control', 'override'),
    (snap) => {
      const data = snap.data()
      cb(data ? { ...data, until: toMs(data.until) ?? null } : null)
    },
    // Signed-out visitors may not read this document (firestore.rules) — show "Automatic".
    () => cb(null),
  )
}

// ---- Operator actions (FastAPI with Firebase ID token) ----

async function api(path, options = {}) {
  await firebaseAuth.authStateReady() // after a reload, sign-in is restored asynchronously
  const user = firebaseAuth.currentUser
  const token = user ? await user.getIdToken() : null
  const res = await fetch(`${API_URL}${path}`, {
    ...options,
    headers: {
      'Content-Type': 'application/json',
      ...(token ? { Authorization: `Bearer ${token}` } : {}),
    },
  })
  if (res.status === 409) throw new Error('Alert is not active')
  if (!res.ok) {
    const body = await res.json().catch(() => ({}))
    const detail = typeof body.detail === 'string' ? body.detail : `Request failed (${res.status})`
    throw new Error(detail)
  }
  return res.status === 204 ? null : res.json()
}

export const getHistory = (hours) => api(`/history?hours=${hours}&limit=2000`)
export const getAlertHistory = () => api('/alerts/history')
export const getThresholds = () => api('/thresholds')
export const saveThresholds = (t) => api('/thresholds', { method: 'PUT', body: JSON.stringify(t) })
export const cancelAlert = (id) => api(`/alerts/${id}/cancel`, { method: 'POST' })
export const sendControl = (cmd) => api('/control', { method: 'POST', body: JSON.stringify(cmd) })
export const clearControl = () => api('/control', { method: 'DELETE' })

// ---- Login ----

export const auth = {
  signIn: (email, password) => signInWithEmailAndPassword(firebaseAuth, email, password),
  signOut: () => signOut(firebaseAuth),
  onChange: (cb) => onAuthStateChanged(firebaseAuth, (u) => cb(u ? { email: u.email } : null)),
}
