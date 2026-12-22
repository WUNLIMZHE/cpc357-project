import { useEffect, useState } from 'react'
import { getThresholds } from '@/data'

// The alert thresholds, or undefined until they load or when loading fails.
// They come from FastAPI, which needs a signed-in user in live mode.
export function useThresholds(user) {
  const [thresholds, setThresholds] = useState()

  useEffect(() => {
    if (!user) return
    getThresholds().then(setThresholds).catch(() => setThresholds(undefined))
  }, [user])

  return thresholds
}
