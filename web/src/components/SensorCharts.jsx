import { useMemo, useState } from 'react'
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { floodLevelCm } from '@/lib/levels'

// rows: [{ ts, levelA_cm, levelB_cm, levelC_cm, levelA_pct, levelB_pct, levelC_pct, level_diff_cm,
//          turbidity_ntu, ph, ec_mscm, turbidity_pct, ph_pct, ec_pct, mud_score, rain }] — same shape as FastAPI /history.
// Every value, including the % ones, comes from the backend; this file only draws them.
// A sensor with an EMA-smoothed copy (<key>_s, from vm/subscriber.py) is drawn twice: the
// smoothed line strong and solid, the raw line thin, dashed and faded behind it.
// Exception: the cm flood lines. The container height is not sent, so it is worked out
// from the rows' cm and % readings (lib/levels.js); a line is hidden until that is possible.
function Chart({ title, rows, lines, unit, refs = [], domain, ticks, longRange }) {
  const timeFormat = (ts) =>
    longRange
      ? new Date(ts).toLocaleString([], { month: 'short', day: 'numeric', hour: '2-digit', minute: '2-digit' })
      : new Date(ts).toLocaleTimeString()

  return (
    <div>
      <p className="text-sm font-medium text-slate-600">{title}</p>
      <ResponsiveContainer width="100%" height={220}>
        <LineChart data={rows} margin={{ top: 10, right: 20, bottom: 0, left: 0 }}>
          <CartesianGrid strokeDasharray="3 3" stroke="#e2e8f0" />
          <XAxis dataKey="ts" tickFormatter={timeFormat} minTickGap={40} fontSize={12} />
          <YAxis unit={unit} domain={domain} ticks={ticks} fontSize={12} width={60} />
          <Tooltip labelFormatter={(ts) => new Date(ts).toLocaleString()} />
          <Legend />
          {lines.flatMap((l) => {
            const line = { type: l.type ?? 'linear', stroke: l.color, dot: false, isAnimationActive: false, connectNulls: true }
            const smoothKey = `${l.key}_s`
            if (!rows.some((r) => r[smoothKey] != null)) {
              return [<Line key={l.key} {...line} dataKey={l.key} name={l.name} />]
            }
            return [
              <Line key={l.key} {...line} dataKey={l.key} name={`${l.name} (raw)`} strokeWidth={1} strokeDasharray="4 3" strokeOpacity={0.45} />,
              <Line key={smoothKey} {...line} dataKey={smoothKey} name={`${l.name} (smoothed)`} strokeWidth={2.5} />,
            ]
          })}
          {refs.map((r) => (
            <ReferenceLine
              key={r.label}
              y={r.y}
              stroke={r.color ?? '#dc2626'}
              strokeDasharray="4 4"
              label={{ value: r.label, fontSize: 11, fill: r.color ?? '#dc2626', position: r.position ?? 'insideTopRight' }}
            />
          ))}
        </LineChart>
      </ResponsiveContainer>
    </div>
  )
}

// Names use the dashboard letters, which differ from the data keys (CONTAINER_LABELS in config.js).
const LEVEL_LINES = [
  { key: 'levelC', name: 'A (flood zone)', color: '#16a34a' },
  { key: 'levelA', name: 'B (upstream)', color: '#dc2626' },
  { key: 'levelB', name: 'C (downstream)', color: '#2563eb' },
]

// Same name and colour in the exact and the % view.
const TURBIDITY = { name: 'Turbidity', color: '#92400e' }
const PH = { name: 'pH', color: '#7c3aed' }
const EC = { name: 'EC', color: '#0891b2' }

export default function SensorCharts({ rows = [], thresholds: t, longRange = false }) {
  const [view, setView] = useState('exact')
  const pct = view === 'pct'
  // Limit lines from [threshold key, label] pairs; none until the thresholds are loaded.
  const limits = (...pairs) => (t ? pairs.map(([key, label]) => ({ y: t[key], label })) : [])
  // rain is true/false; the chart needs 1 (raining) / 0 (dry).
  const data = useMemo(
    () => rows.map((r) => ({ ...r, rain_on: r.rain === null || r.rain === undefined ? null : Number(r.rain) })),
    [rows],
  )
  const common = { rows: data, longRange }
  const floodPct = t?.flood_level_pct
  const floodCm = useMemo(
    () => ({
      A: floodLevelCm(rows, 'levelA_cm', 'levelA_pct', floodPct),
      C: floodLevelCm(rows, 'levelC_cm', 'levelC_pct', floodPct),
    }),
    [rows, floodPct],
  )

  return (
    <div className="space-y-2">
      <Tabs value={view} onValueChange={setView}>
        <TabsList>
          <TabsTrigger value="exact">Exact values</TabsTrigger>
          <TabsTrigger value="pct">% view</TabsTrigger>
        </TabsList>
      </Tabs>

      <Tabs defaultValue="levels">
        <TabsList>
          <TabsTrigger value="levels">Water levels</TabsTrigger>
          <TabsTrigger value="quality">Water quality</TabsTrigger>
          <TabsTrigger value="mud">Mud risk</TabsTrigger>
        </TabsList>

        <TabsContent value="levels" className="space-y-2">
          {pct ? (
            <Chart
              {...common}
              title="Water level (% full)"
              unit=" %"
              domain={[0, 100]}
              lines={LEVEL_LINES.map((l) => ({ ...l, key: `${l.key}_pct` }))}
              refs={limits(['flood_level_pct', 'flood level'])}
            />
          ) : (
            <Chart
              {...common}
              title="Water level (cm)"
              unit=" cm"
              lines={LEVEL_LINES.map((l) => ({ ...l, key: `${l.key}_cm` }))}
              refs={[
                floodCm.A !== null && { y: floodCm.A, label: 'B flood level', color: '#dc2626' },
                floodCm.C !== null && { y: floodCm.C, label: 'A flood level', color: '#16a34a', position: 'insideTopLeft' },
              ].filter(Boolean)}
            />
          )}
          <Chart
            {...common}
            title="B − C difference (cm)"
            unit=" cm"
            lines={[{ key: 'level_diff_cm', name: 'B − C', color: '#ea580c' }]}
            refs={limits(['blockage_diff_cm', 'blockage'])}
          />
        </TabsContent>

        <TabsContent value="quality" className="space-y-2">
          {pct ? (
            <Chart
              {...common}
              title="Water quality (% of limit)"
              unit=" %"
              lines={[
                { ...TURBIDITY, key: 'turbidity_pct' },
                { ...PH, key: 'ph_pct' },
                { ...EC, key: 'ec_pct' },
              ]}
              refs={[{ y: 100, label: 'limit' }]}
            />
          ) : (
            <>
              <Chart
                {...common}
                title="Turbidity (NTU)"
                unit=" NTU"
                lines={[{ ...TURBIDITY, key: 'turbidity_ntu' }]}
                refs={limits(['turbidity_ntu', 'limit'])}
              />
              <Chart
                {...common}
                title="pH"
                unit=""
                lines={[{ ...PH, key: 'ph' }]}
                refs={limits(['ph_min', 'pH min'], ['ph_max', 'pH max'])}
              />
              <Chart
                {...common}
                title="EC (mS/cm)"
                unit=""
                lines={[{ ...EC, key: 'ec_mscm' }]}
                refs={limits(['ec_mscm', 'limit'])}
              />
            </>
          )}
        </TabsContent>

        {/* The score is already 0–100, so exact and % view show the same charts. */}
        <TabsContent value="mud" className="space-y-2">
          <Chart
            {...common}
            title="Mud risk score"
            unit=""
            domain={[0, 100]}
            lines={[{ key: 'mud_score', name: 'Risk score', color: '#92400e' }]}
            refs={limits(['mud_score_high', 'alert at'])}
          />
          <Chart
            {...common}
            title="Rain (1 = raining, 0 = dry)"
            unit=""
            domain={[0, 1]}
            ticks={[0, 1]}
            lines={[{ key: 'rain_on', name: 'Rain', color: '#2563eb', type: 'stepAfter' }]}
          />
        </TabsContent>
      </Tabs>
    </div>
  )
}
