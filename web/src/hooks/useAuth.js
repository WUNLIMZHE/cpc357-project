import { useEffect, useState } from 'react'
import { auth } from '@/data'

// user: undefined while loading, null when signed out, { email } when signed in.
export function useAuth() {
  const [user, setUser] = useState()

  useEffect(() => auth.onChange(setUser), [])

  return { user, signIn: auth.signIn, signOut: auth.signOut }
}
