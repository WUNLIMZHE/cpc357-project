import { CircleAlert, CircleCheck, Droplets, LayoutDashboard, LogIn, Siren, TrafficCone } from 'lucide-react'
import { Link } from 'react-router'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { PUBLIC_FLOOD_MEDIUM, PUBLIC_MESSAGES, STATUS_LABELS } from '@/config'
import { subscribeActiveAlerts, subscribeLive } from '@/data'
import { useAuth } from '@/hooks/useAuth'
import { useNow } from '@/hooks/useNow'
import { useSubscription } from '@/hooks/useSubscription'
import { timeAgo } from '@/lib/format'

const STYLE = {
  safe: { box: 'bg-green-600', Icon: CircleCheck, advice: 'No action needed.' },
  warning: { box: 'bg-amber-500', Icon: CircleAlert, advice: 'Stay alert and avoid drains and low roads.' },
  evacuate: { box: 'bg-red-600', Icon: Siren, advice: 'Leave the area now and move to higher ground.' },
}

function publicMessage({ type, severity }) {
  if (type === 'FLOOD' && severity === 'medium') return PUBLIC_FLOOD_MEDIUM
  return PUBLIC_MESSAGES[type] ?? 'Flood warning in your area.'
}

function ZoneStatus({ id, name, status = 'safe' }) {
  const { box, Icon, advice } = STYLE[status] ?? STYLE.safe
  return (
    <div className={`rounded-2xl p-6 text-white ${box}`}>
      <p className="text-lg opacity-90">{name}</p>
      <p data-testid={id} className="flex items-center gap-3 text-4xl font-bold">
        <Icon className="size-10" /> {STATUS_LABELS[status] ?? status}
      </p>
      <p className="mt-2 opacity-90">{advice}</p>
    </div>
  )
}

// Residents' view: shows the status the cloud worked out, in plain words, without sensor numbers.
export default function PublicPage() {
  const live = useSubscription(subscribeLive)
  const alerts = useSubscription(subscribeActiveAlerts) ?? []
  const now = useNow()
  const { user } = useAuth()
  const pub = live?.public

  return (
    <div className="min-h-screen bg-slate-50">
      <header className="bg-blue-900 px-4 py-4 text-white">
        <div className="mx-auto flex max-w-3xl items-center gap-2 text-xl font-semibold">
          <Droplets className="size-6" /> FloodSense — Flood status
          <Button size="sm" variant="secondary" className="ml-auto" asChild>
            {user ? (
              <Link to="/console"><LayoutDashboard /> Operator console</Link>
            ) : (
              <Link to="/login"><LogIn /> Sign in</Link>
            )}
          </Button>
        </div>
      </header>

      <main className="mx-auto max-w-3xl space-y-4 p-4">
        {!pub ? (
          <p className="text-slate-500">Loading status…</p>
        ) : (
          <>
            <div className="grid gap-4 sm:grid-cols-2">
              <ZoneStatus id="zone1-status" name="Zone 1 — high flood zone" status={pub.zone1} />
              <ZoneStatus id="zone2-status" name="Zone 2 — downstream" status={pub.zone2} />
            </div>

            <div className={`flex items-center gap-3 rounded-xl border-2 p-4 text-xl font-semibold ${pub.road_closed ? 'border-red-300 bg-red-50 text-red-800' : 'border-green-300 bg-green-50 text-green-800'}`}>
              <TrafficCone className="size-8" />
              {pub.road_closed ? 'Road closed — please use another route' : 'Road open'}
            </div>

            <Card>
              <CardHeader>
                <CardTitle>Current warnings</CardTitle>
              </CardHeader>
              <CardContent className="space-y-3">
                {alerts.length === 0 && <p className="text-green-700">No warnings right now.</p>}
                {alerts.map((a) => (
                  <div key={a.id} className={`rounded-lg border-l-4 p-3 ${a.severity === 'high' ? 'border-red-500 bg-red-50' : 'border-amber-500 bg-amber-50'}`}>
                    <p className="font-medium">{publicMessage(a)}</p>
                    <p className="text-sm text-slate-600">
                      Issued {a.created_at ? new Date(a.created_at).toLocaleTimeString() : ''}
                    </p>
                  </div>
                ))}
              </CardContent>
            </Card>

            {live?.updated_at && <p className="text-center text-sm text-slate-500">Last updated {timeAgo(live.updated_at, now)}</p>}
          </>
        )}
      </main>
    </div>
  )
}
