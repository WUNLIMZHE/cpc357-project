import { useState } from 'react'
import { CartesianGrid, Legend, Line, LineChart, ReferenceLine, ResponsiveContainer, Tooltip, XAxis, YAxis } from 'recharts'
import { Tabs, TabsContent, TabsList, TabsTrigger } from '@/components/ui/tabs'

// rows: [{ ts, levelA_cm, levelB_cm, levelC_cm, levelA_pct, levelB_pct, levelC_pct, level_diff_cm,
//          turbidity_ntu, ph, tds_ppm, turbidity_pct, ph_pct, tds_pct }] — same shape as FastAPI /history.
// Every value, including the % ones, comes from the backend; this file only draws them.
function Chart({ title, rows, lines, unit, refs = [], domain, longRange }) {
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
          <YAxis unit={unit} domain={domain} fontSize={12} width={60} />
          <Tooltip labelFormatter={(ts) => new Date(ts).toLocaleString()} />
          <Legend />
          {lines.map((l) => (
            <Line key={l.key} dataKey={l.key} name={l.name} stroke={l.color} dot={false} isAnimationActive={false} connectNulls />
          ))}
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

const LEVEL_LINES = [
  { key: 'levelA', name: 'A (upstream)', color: '#dc2626' },
  { key: 'levelB', name: 'B (downstream)', color: '#2563eb' },
  { key: 'levelC', name: 'C (flood zone)', color: '#16a34a' },
]

export default function SensorCharts({ rows = [], thresholds: t, longRange = false }) {
  const [view, setView] = useState('exact')
  const pct = view === 'pct'
  const common = { rows, longRange }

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
        </TabsList>

        <TabsContent value="levels" className="space-y-2">
          {pct ? (
            <Chart
              {...common}
              title="Water level (% full)"
              unit=" %"
              domain={[0, 100]}
              lines={LEVEL_LINES.map((l) => ({ ...l, key: `${l.key}_pct` }))}
              refs={t ? [{ y: t.flood_level_pct, label: 'flood level' }] : []}
            />
          ) : (
            <Chart
              {...common}
              title="Water level (cm)"
              unit=" cm"
              lines={LEVEL_LINES.map((l) => ({ ...l, key: `${l.key}_cm` }))}
              refs={
                t?.flood_cm
                  ? [
                      { y: t.flood_cm.A, label: 'A flood level', color: '#dc2626' },
                      { y: t.flood_cm.C, label: 'C flood level', color: '#16a34a', position: 'insideTopLeft' },
                    ]
                  : []
              }
            />
          )}
          <Chart
            {...common}
            title="A − B difference (cm)"
            unit=" cm"
            lines={[{ key: 'level_diff_cm', name: 'A − B', color: '#ea580c' }]}
            refs={t ? [{ y: t.blockage_diff_cm, label: 'blockage' }] : []}
          />
        </TabsContent>

        <TabsContent value="quality" className="space-y-2">
          {pct ? (
            <Chart
              {...common}
              title="Water quality (% of limit)"
              unit=" %"
              lines={[
                { key: 'turbidity_pct', name: 'Turbidity', color: '#92400e' },
                { key: 'ph_pct', name: 'pH', color: '#7c3aed' },
                { key: 'tds_pct', name: 'TDS', color: '#0891b2' },
              ]}
              refs={[{ y: 100, label: 'limit' }]}
            />
          ) : (
            <>
              <Chart
                {...common}
                title="Turbidity (NTU)"
                unit=" NTU"
                lines={[{ key: 'turbidity_ntu', name: 'Turbidity', color: '#92400e' }]}
                refs={t ? [{ y: t.turbidity_ntu, label: 'limit' }] : []}
              />
              <Chart
                {...common}
                title="pH"
                unit=""
                lines={[{ key: 'ph', name: 'pH', color: '#7c3aed' }]}
                refs={t ? [{ y: t.ph_min, label: 'pH min' }, { y: t.ph_max, label: 'pH max' }] : []}
              />
              <Chart
                {...common}
                title="TDS (ppm)"
                unit=" ppm"
                lines={[{ key: 'tds_ppm', name: 'TDS', color: '#0891b2' }]}
                refs={t ? [{ y: t.tds_ppm, label: 'limit' }] : []}
              />
            </>
          )}
        </TabsContent>
      </Tabs>
    </div>
  )
}
