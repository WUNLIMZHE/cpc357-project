import AlertList from '@/components/AlertList'
import CameraCard from '@/components/CameraCard'
import ControlPanel from '@/components/ControlPanel'
import RiskCards from '@/components/RiskCards'
import SensorCharts from '@/components/SensorCharts'
import WaterQuality from '@/components/WaterQuality'
import ZonePanel from '@/components/ZonePanel'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  subscribeActiveAlerts,
  subscribeCamera,
  subscribeControl,
  subscribeLive,
  subscribeRecentReadings,
} from '@/data'
import { useAuth } from '@/hooks/useAuth'
import { useSubscription } from '@/hooks/useSubscription'
import { useThresholds } from '@/hooks/useThresholds'
import { cleanRow, toRow } from '@/lib/readings'

export default function ConsolePage() {
  const live = useSubscription(subscribeLive)
  const alerts = useSubscription(subscribeActiveAlerts) ?? []
  const camera = useSubscription(subscribeCamera)
  const override = useSubscription(subscribeControl)
  const readings = useSubscription(subscribeRecentReadings, 60) ?? []
  const { user } = useAuth()
  const thresholds = useThresholds(user)
  const rows = readings.map((r) => cleanRow(toRow(r)))

  if (!live) return <p className="p-6 text-slate-500">Waiting for data from the sensors…</p>

  return (
    <div className="space-y-4">
      <RiskCards live={live} alerts={alerts} thresholds={thresholds} />

      <div className="grid gap-4 lg:grid-cols-3">
        <div className="space-y-4 lg:col-span-2">
          <ZonePanel live={live} thresholds={thresholds} />
          <WaterQuality live={live} thresholds={thresholds} alerts={alerts} />
          <Card>
            <CardHeader>
              <CardTitle>Live readings (last {rows.length})</CardTitle>
            </CardHeader>
            <CardContent>
              <SensorCharts rows={rows} thresholds={thresholds} />
            </CardContent>
          </Card>
        </div>

        <div className="space-y-4">
          <AlertList alerts={alerts} canAct={!!user} />
          <ControlPanel cmd={live.cmd} override={override} alerts={alerts} canAct={!!user} />
          <CameraCard camera={camera} />
        </div>
      </div>
    </div>
  )
}
