import { CircleAlert, CloudRain, Construction, Dot, Mountain } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { ALERT_LABELS } from '@/config'
import { sensorLines } from '@/lib/sensorLines'

const ICONS = { FLOOD: CloudRain, BLOCKAGE: Construction, MUD: Mountain }

const STYLES = {
  high: 'border-red-300 bg-red-50 text-red-800',
  medium: 'border-amber-300 bg-amber-50 text-amber-800',
  none: 'border-green-200 bg-green-50 text-green-800',
}

// One card per risk. Colour comes from the backend's active alert severity;
// the lines below say which sensor measured what.
export default function RiskCards({ live, alerts = [], thresholds }) {
  return (
    <div className="grid gap-4 sm:grid-cols-3">
      {['FLOOD', 'BLOCKAGE', 'MUD'].map((type) => {
        const alert = alerts.find((a) => a.type === type)
        const level = alert?.severity ?? 'none'
        const Icon = ICONS[type]
        return (
          <Card key={type} className={`border-2 ${STYLES[level]}`}>
            <CardContent className="flex items-start gap-4">
              <Icon className="size-10 shrink-0" />
              <div className="min-w-0">
                <p className="text-sm font-medium opacity-80">{ALERT_LABELS[type]}</p>
                <p className="text-2xl font-bold">
                  {alert ? `${alert.severity.toUpperCase()} RISK` : 'Normal'}
                </p>
                <ul className="mt-1 space-y-0.5 text-sm" data-testid={`${type.toLowerCase()}-sensors`}>
                  {sensorLines(type, live, thresholds).map((l) => (
                    <li
                      key={l.text}
                      data-hit={l.hit === true ? 'true' : 'false'}
                      className={`flex items-start gap-1 ${l.hit ? 'font-semibold' : 'opacity-75'}`}
                    >
                      {l.hit ? <CircleAlert className="mt-0.5 size-4 shrink-0" /> : <Dot className="size-5 shrink-0" />}
                      <span>{l.text}</span>
                    </li>
                  ))}
                </ul>
              </div>
            </CardContent>
          </Card>
        )
      })}
    </div>
  )
}
