import { Navigate, Outlet, useLocation } from 'react-router'
import { useAuth } from '@/hooks/useAuth'

// Wraps the operator pages: signed-out visitors go to the sign-in page, which sends them
// back to the page they asked for.
export default function RequireAuth() {
  const { user } = useAuth()
  const { pathname } = useLocation()

  if (user === undefined) return <p className="p-6 text-slate-500">Loading…</p>
  if (!user) return <Navigate to="/login" replace state={{ from: pathname }} />
  return <Outlet />
}
