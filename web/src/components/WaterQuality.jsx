import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { fmt } from '@/lib/format'

function Reading({ label, value, limit, warning }) {
  return (
    <div className="rounded-lg bg-slate-100 p-3">
      <p className="text-sm text-slate-500">{label}</p>
      <p className="text-2xl font-bold">{value}</p>
      {warning && <p className="text-xs font-medium text-amber-700">{warning}</p>}
      <p className="text-xs text-slate-500">{limit}</p>
    </div>
  )
}

// Container B (levelA in the data) water quality and the backend's mud risk score.
export default function WaterQuality({ live, thresholds, alerts = [] }) {
  const offline = !live?.zone1 || live?.status?.zone1 === 'offline'
  // The backend keeps the last telemetry after a device drops, so hide it when offline.
  const z1 = offline ? null : live.zone1
  const t = thresholds
  const score = live?.eval?.mud_score
  const mudAlert = alerts.some((a) => a.type === 'MUD')
  // The backend lists readings it rejected (missing or impossible, e.g. pH 15.4 from a
  // loose wire) in eval.missing. Show "–" for those; Firestore keeps the raw value.
  const rejected = live?.eval?.missing ?? []
  const value = (key, v) => (rejected.includes(key) ? null : v)
  const noReading = (key) => rejected.includes(key) && z1 ? 'no valid reading' : null

  return (
    <Card className={mudAlert ? 'border-2 border-red-300' : ''}>
      <CardHeader>
        <CardTitle>Water quality (Container B)</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        {offline && <p className="text-sm text-red-600">Zone 1 offline — no current readings</p>}
        <div className="grid grid-cols-3 gap-3">
          <Reading label="Turbidity" value={fmt(value('turbidity', z1?.turbidity_ntu), 'NTU', 0)}
            warning={noReading('turbidity')} limit={t && `limit ${t.turbidity_ntu} NTU`} />
          <Reading label="pH" value={fmt(value('ph', z1?.ph), '', 2)}
            warning={noReading('ph')} limit={t && `safe ${t.ph_min} – ${t.ph_max}`} />
          <Reading label="EC" value={fmt(value('ec', z1?.ec_mscm), 'mS/cm', 2)}
            warning={noReading('ec')} limit={t && `limit ${fmt(t.ec_mscm, 'mS/cm', 2)}`} />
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
