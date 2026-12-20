import { useEffect, useState } from 'react'
import AlertList from '@/components/AlertList'
import CameraCard from '@/components/CameraCard'
import ControlPanel from '@/components/ControlPanel'
import RiskCards from '@/components/RiskCards'
import SensorCharts from '@/components/SensorCharts'
import WaterQuality from '@/components/WaterQuality'
import ZonePanel from '@/components/ZonePanel'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import {
  getThresholds,
  subscribeActiveAlerts,
  subscribeCamera,
  subscribeControl,
  subscribeLive,
  subscribeRecentReadings,
} from '@/data'
import { useAuth } from '@/hooks/useAuth'
import { useSubscription } from '@/hooks/useSubscription'
import { chartValue } from '@/lib/format'

const ZONE1_SMOOTHED = ['levelA_cm', 'levelC_cm', 'levelA_pct', 'levelC_pct', 'turbidity_ntu', 'ph', 'tds_ppm']
const ZONE2_SMOOTHED = ['levelB_cm', 'levelB_pct']

// Readings from Firestore -> the flat row shape the charts use.
// level_diff_cm is not passed through chartValue: a negative A − B is a real value.
function toRow({ ts, zone1, zone2, eval: ev }) {
  return {
    ts,
    levelA_pct: chartValue(zone1?.levelA_pct),
    levelB_pct: chartValue(zone2?.levelB_pct),
    levelC_pct: chartValue(zone1?.levelC_pct),
    level_diff_cm: ev?.level_diff_cm ?? null,
    levelA_cm: chartValue(zone1?.levelA_cm),
    levelB_cm: chartValue(zone2?.levelB_cm),
    levelC_cm: chartValue(zone1?.levelC_cm),
    turbidity_ntu: chartValue(zone1?.turbidity_ntu),
    ph: chartValue(zone1?.ph),
    tds_ppm: chartValue(zone1?.tds_ppm),
    turbidity_pct: chartValue(ev?.quality_pct?.turbidity),
    ph_pct: chartValue(ev?.quality_pct?.ph),
    tds_pct: chartValue(ev?.quality_pct?.tds),
    mud_score: chartValue(ev?.mud_score),
    rain: zone1?.rain ?? null,
    // EMA-smoothed copies from the subscriber, drawn as the strong line next to the raw one
    ...Object.fromEntries(
      [...ZONE1_SMOOTHED.map((k) => [k, zone1]), ...ZONE2_SMOOTHED.map((k) => [k, zone2])]
        .map(([k, zone]) => [`${k}_s`, chartValue(zone?.[`${k}_s`])]),
    ),
  }
}

export default function ConsolePage() {
  const live = useSubscription(subscribeLive)
  const alerts = useSubscription(subscribeActiveAlerts) ?? []
  const camera = useSubscription(subscribeCamera)
  const override = useSubscription(subscribeControl)
  const readings = useSubscription(subscribeRecentReadings, 60) ?? []
  const { user } = useAuth()
  const [thresholds, setThresholds] = useState()

  // Thresholds come from FastAPI, which needs a signed-in user in live mode.
  useEffect(() => {
    if (!user) return
    getThresholds().then(setThresholds).catch(() => setThresholds(undefined))
  }, [user])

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
              <CardTitle>Live readings (last {readings.length})</CardTitle>
            </CardHeader>
            <CardContent>
              <SensorCharts rows={readings.map(toRow)} thresholds={thresholds} />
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
