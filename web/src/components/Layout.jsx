import { Droplets, LogIn, LogOut } from 'lucide-react'
import { Link, NavLink, Outlet } from 'react-router'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import ScenarioPanel from '@/components/ScenarioPanel'
import { isMock, subscribeLive } from '@/data'
import { useAuth } from '@/hooks/useAuth'
import { useNow } from '@/hooks/useNow'
import { useSubscription } from '@/hooks/useSubscription'
import { timeAgo } from '@/lib/format'

const links = [
  { to: '/', label: 'Console' },
  { to: '/history', label: 'History' },
  { to: '/settings', label: 'Settings' },
  { to: '/public', label: 'Public page' },
]

function ZoneBadge({ name, status }) {
  const online = status === 'online'
  return (
    <Badge variant={online ? 'secondary' : 'destructive'}>
      <span className={`size-2 rounded-full ${online ? 'bg-green-500' : 'bg-red-500'}`} />
      {name} {online ? 'online' : 'offline'}
    </Badge>
  )
}

export default function Layout() {
  const live = useSubscription(subscribeLive)
  const { user, signOut } = useAuth()
  const now = useNow()

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="border-b bg-white">
        <div className="mx-auto flex max-w-7xl flex-wrap items-center gap-4 px-4 py-3">
          <Link to="/" className="flex items-center gap-2 text-lg font-semibold text-blue-900">
            <Droplets className="size-6" /> FloodSense
          </Link>

          <nav className="flex gap-1">
            {links.map((l) => (
              <NavLink
                key={l.to}
                to={l.to}
                end
                className={({ isActive }) =>
                  `rounded-md px-3 py-1.5 text-sm ${isActive ? 'bg-blue-100 text-blue-900' : 'text-slate-600 hover:bg-slate-100'}`
                }
              >
                {l.label}
              </NavLink>
            ))}
          </nav>

          <div className="ml-auto flex flex-wrap items-center gap-2 text-sm text-slate-500">
            <ZoneBadge name="Zone 1" status={live?.status?.zone1} />
            <ZoneBadge name="Zone 2" status={live?.status?.zone2} />
            {live?.updated_at && <span>Updated {timeAgo(live.updated_at, now)}</span>}
            {user ? (
              <>
                <span className="text-slate-700">{user.email}</span>
                <Button size="sm" variant="outline" onClick={signOut}>
                  <LogOut /> Sign out
                </Button>
              </>
            ) : (
              <Button size="sm" asChild>
                <Link to="/login"><LogIn /> Sign in</Link>
              </Button>
            )}
          </div>
        </div>
      </header>

      {isMock && <ScenarioPanel />}

      <main className="mx-auto max-w-7xl p-4">
        <Outlet />
      </main>
    </div>
  )
}
