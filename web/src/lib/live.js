// How to read the backend's live/state document.

// A zone's current readings, or null when there are none or the device is offline.
// The backend keeps the last telemetry after a device drops, so check this before showing it.
export const onlineZone = (live, zone) =>
  live?.[zone] && live.status?.[zone] !== 'offline' ? live[zone] : null

// True when the backend rejected a reading as missing or impossible (e.g. pH 15.4 from a
// loose wire). key: 'turbidity', 'ph' or 'ec'. Firestore keeps the raw value.
export const isRejected = (live, key) => (live?.eval?.missing ?? []).includes(key)
