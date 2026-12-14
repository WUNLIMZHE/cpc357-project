import { useEffect, useState } from 'react'

// Current time that refreshes every `intervalMs`, for "updated 5s ago" and countdowns.
export function useNow(intervalMs = 1000) {
  const [now, setNow] = useState(() => Date.now())

  useEffect(() => {
    const id = setInterval(() => setNow(Date.now()), intervalMs)
    return () => clearInterval(id)
  }, [intervalMs])

  return now
}
