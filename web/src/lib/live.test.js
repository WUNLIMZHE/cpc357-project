import { describe, expect, it } from 'vitest'
import { isRejected, onlineZone } from './live'

describe('onlineZone', () => {
  const zone1 = { ph: 7 }

  it('returns the readings when the zone is online or its status is unknown', () => {
    expect(onlineZone({ zone1, status: { zone1: 'online' } }, 'zone1')).toBe(zone1)
    expect(onlineZone({ zone1 }, 'zone1')).toBe(zone1)
  })

  it('returns null when the zone is offline or has no data', () => {
    expect(onlineZone({ zone1, status: { zone1: 'offline' } }, 'zone1')).toBeNull()
    expect(onlineZone({ zone1: null }, 'zone1')).toBeNull()
    expect(onlineZone(undefined, 'zone1')).toBeNull()
  })
})

describe('isRejected', () => {
  it('checks the list of readings the backend rejected', () => {
    expect(isRejected({ eval: { missing: ['ph'] } }, 'ph')).toBe(true)
    expect(isRejected({ eval: { missing: ['ph'] } }, 'ec')).toBe(false)
    expect(isRejected({}, 'ph')).toBe(false)
    expect(isRejected(null, 'ph')).toBe(false)
  })
})
