import { useState } from 'react'
import { BellOff, CircleCheck } from 'lucide-react'
import { toast } from 'sonner'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { ALERT_LABELS, CONTAINER_LABELS } from '@/config'
import { cancelAlert } from '@/data'
import { fmt } from '@/lib/format'

// Still present on alerts saved before the IR sensor was dropped.
const HIDDEN_DETAILS = ['ir_blocked']

function detailText([key, value]) {
  if (key === 'ec_mscm') return `EC: ${fmt(value, 'mS/cm', 2)}`
  const label = key.replace(/^level([ABC])_/, (_, c) => `level${CONTAINER_LABELS[c]}_`).replaceAll('_', ' ')
  return `${label}: ${value === null ? '–' : String(value)}`
}

function Details({ details = {} }) {
  return (
    <p className="text-xs text-slate-500">
      {Object.entries(details)
        .filter(([k]) => !HIDDEN_DETAILS.includes(k))
        .map(detailText)
        .join(' · ')}
    </p>
  )
}

export default function AlertList({ alerts = [], canAct }) {
  const [busyId, setBusyId] = useState(null)

  async function cancel(id) {
    setBusyId(id)
    try {
      await cancelAlert(id)
      toast.success('Alert cancelled — alarm silenced until the condition clears')
    } catch (err) {
      toast.error(err.message)
    } finally {
      setBusyId(null)
    }
  }

  return (
    <Card>
      <CardHeader>
        <CardTitle>Active alerts</CardTitle>
      </CardHeader>
      <CardContent className="space-y-3">
        {alerts.length === 0 && (
          <p className="flex items-center gap-2 text-green-700">
            <CircleCheck className="size-5" /> No active alerts
          </p>
        )}
        {alerts.map((a) => (
          <div
            key={a.id}
            className={`rounded-lg border-l-4 p-3 ${a.severity === 'high' ? 'border-red-500 bg-red-50' : 'border-amber-500 bg-amber-50'}`}
          >
            <div className="flex items-start justify-between gap-2">
              <div>
                <p className="font-semibold">
                  {ALERT_LABELS[a.type] ?? a.type}{' '}
                  <Badge variant={a.severity === 'high' ? 'destructive' : 'secondary'}>{a.severity}</Badge>
                </p>
                <p className="text-xs text-slate-600">
                  since {a.created_at ? new Date(a.created_at).toLocaleTimeString() : '–'}
                </p>
                <Details details={a.details} />
              </div>
              {canAct && (
                <Button size="sm" variant="outline" disabled={busyId === a.id} onClick={() => cancel(a.id)}>
                  <BellOff /> Cancel
                </Button>
              )}
            </div>
          </div>
        ))}
      </CardContent>
    </Card>
  )
}
