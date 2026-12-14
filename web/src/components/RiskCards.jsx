import { CloudRain, Construction, Mountain } from 'lucide-react'
import { Card, CardContent } from '@/components/ui/card'
import { ALERT_LABELS } from '@/config'

const ICONS = { FLOOD: CloudRain, BLOCKAGE: Construction, MUD: Mountain }

const STYLES = {
  high: 'border-red-300 bg-red-50 text-red-800',
  medium: 'border-amber-300 bg-amber-50 text-amber-800',
  none: 'border-green-200 bg-green-50 text-green-800',
}

// One card per risk. Colour comes from the backend's active alert severity.
export default function RiskCards({ live, alerts = [] }) {
  const detail = {
    FLOOD: live?.eval?.flood ? 'Both zones high and raining' : 'Levels normal',
    BLOCKAGE: live?.eval?.blockage ? 'Drain flow restricted' : 'Drain flowing',
    MUD: `Mud risk score ${live?.eval?.mud_score ?? '–'} / 100`,
  }

  return (
    <div className="grid gap-4 sm:grid-cols-3">
      {['FLOOD', 'BLOCKAGE', 'MUD'].map((type) => {
        const alert = alerts.find((a) => a.type === type)
        const level = alert?.severity ?? 'none'
        const Icon = ICONS[type]
        return (
          <Card key={type} className={`border-2 ${STYLES[level]}`}>
            <CardContent className="flex items-center gap-4">
              <Icon className="size-10 shrink-0" />
              <div>
                <p className="text-sm font-medium opacity-80">{ALERT_LABELS[type]}</p>
                <p className="text-2xl font-bold">
                  {alert ? `${alert.severity.toUpperCase()} RISK` : 'Normal'}
                </p>
                <p className="text-sm opacity-80">{detail[type]}</p>
              </div>
            </CardContent>
          </Card>
        )
      })}
    </div>
  )
}
