import { useEffect, useState } from 'react'

// Keeps the latest value from a data-source subscribe function, e.g. useSubscription(subscribeLive).
// Pass `arg` for subscribe functions that take one, e.g. useSubscription(subscribeRecentReadings, 60).
export function useSubscription(subscribe, arg) {
  const [value, setValue] = useState()

  useEffect(() => {
    if (!subscribe) return undefined
    return arg === undefined ? subscribe(setValue) : subscribe(arg, setValue)
  }, [subscribe, arg])

  return value
}
