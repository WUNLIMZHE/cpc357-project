import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { fmt } from '@/lib/format'

function Reading({ label, value, limit }) {
  return (
    <div className="rounded-lg bg-slate-100 p-3">
      <p className="text-sm text-slate-500">{label}</p>
      <p className="text-2xl font-bold">{value}</p>
      <p className="text-xs text-slate-500">{limit}</p>
    </div>
  )
}

// Container A water quality and the backend's mud risk score.
export default function WaterQuality({ live, thresholds, alerts = [] }) {
  const offline = !live?.zone1 || live?.status?.zone1 === 'offline'
  // The backend keeps the last telemetry after a device drops, so hide it when offline.
  const z1 = offline ? null : live.zone1
  const t = thresholds
  const score = live?.eval?.mud_score
  const mudAlert = alerts.some((a) => a.type === 'MUD')

  return (
    <Card className={mudAlert ? 'border-2 border-red-300' : ''}>
      <CardHeader>
        <CardTitle>Water quality (Container A)</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {offline && <p className="text-sm text-red-600">Zone 1 offline — no current readings</p>}
        <div className="grid grid-cols-3 gap-3">
          <Reading label="Turbidity" value={fmt(z1?.turbidity_ntu, 'NTU', 0)} limit={t && `limit ${t.turbidity_ntu} NTU`} />
          <Reading label="pH" value={fmt(z1?.ph, '', 2)} limit={t && `safe ${t.ph_min} – ${t.ph_max}`} />
          <Reading label="TDS" value={fmt(z1?.tds_ppm, 'ppm', 0)} limit={t && `limit ${t.tds_ppm} ppm`} />
        </div>

        <div>
          <div className="mb-1 flex justify-between text-sm">
            <span className="font-medium">Mud risk score</span>
            <span>{score ?? '–'} / 100</span>
          </div>
          <div className="relative h-3 rounded-full bg-slate-200">
            <div
              className={`h-3 rounded-full transition-all ${mudAlert ? 'bg-red-500' : 'bg-amber-400'}`}
              style={{ width: `${score ?? 0}%` }}
            />
            {t && (
              <div
                className="absolute -top-1 h-5 w-0.5 bg-slate-800"
                style={{ left: `${t.mud_score_high}%` }}
                title={`Alert at ${t.mud_score_high}`}
              />
            )}
          </div>
          {t && <p className="mt-1 text-xs text-slate-500">Alert raised at {t.mud_score_high}</p>}
        </div>
      </CardContent>
    </Card>
  )
}
