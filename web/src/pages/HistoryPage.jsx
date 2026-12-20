import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import SensorCharts from '@/components/SensorCharts'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Table, TableBody, TableCell, TableHead, TableHeader, TableRow } from '@/components/ui/table'
import { Tabs, TabsList, TabsTrigger } from '@/components/ui/tabs'
import { ALERT_LABELS } from '@/config'
import { getAlertHistory, getHistory, getThresholds } from '@/data'
import { useAuth } from '@/hooks/useAuth'
import { chartValue } from '@/lib/format'

const RANGES = [
  { label: '1 hour', hours: 1 },
  { label: '24 hours', hours: 24 },
  { label: '7 days', hours: 168 },
]

const time = (ms) => (ms ? new Date(ms).toLocaleString() : '–')

const CHART_FIELDS = [
  'levelA_cm', 'levelB_cm', 'levelC_cm', 'levelA_pct', 'levelB_pct', 'levelC_pct',
  'turbidity_ntu', 'ph', 'tds_ppm', 'turbidity_pct', 'ph_pct', 'tds_pct', 'mud_score',
  // EMA-smoothed copies from the subscriber
  'levelA_cm_s', 'levelB_cm_s', 'levelC_cm_s', 'levelA_pct_s', 'levelB_pct_s', 'levelC_pct_s',
  'turbidity_ntu_s', 'ph_s', 'tds_ppm_s',
]

// No-echo (-1) values become gaps in the chart. level_diff_cm is left as-is: it can be negative.
const cleanRow = (row) => ({ ...row, ...Object.fromEntries(CHART_FIELDS.map((k) => [k, chartValue(row[k])])) })

export default function HistoryPage() {
  const { user } = useAuth()
  const [hours, setHours] = useState('24')
  const [rows, setRows] = useState([])
  const [alerts, setAlerts] = useState([])
  const [thresholds, setThresholds] = useState()
  const [error, setError] = useState(null)

  // History comes from FastAPI, which needs a signed-in operator.
  useEffect(() => {
    if (!user) return
    getHistory(Number(hours))
      .then((data) => {
        setRows(data.map(cleanRow))
        setError(null)
      })
      .catch((err) => setError(err.message))
  }, [hours, user])

  useEffect(() => {
    if (!user) return
    getAlertHistory().then(setAlerts).catch((err) => setError(err.message))
    getThresholds().then(setThresholds).catch(() => {})
  }, [user])

  if (user === undefined) return <p className="p-6 text-slate-500">Loading…</p>
  if (!user) {
    return (
      <Card className="mx-auto max-w-lg">
        <CardHeader>
          <CardTitle>History</CardTitle>
          <p className="text-sm text-slate-500">
            Sign in to view history. <Link to="/login" className="underline">Sign in</Link>
          </p>
        </CardHeader>
      </Card>
    )
  }

  return (
    <div className="space-y-4">
      <Card>
        <CardHeader>
          <CardTitle>Sensor history</CardTitle>
        </CardHeader>
        <CardContent className="space-y-3">
          <Tabs value={hours} onValueChange={setHours}>
            <TabsList>
              {RANGES.map((r) => (
                <TabsTrigger key={r.hours} value={String(r.hours)}>{r.label}</TabsTrigger>
              ))}
            </TabsList>
          </Tabs>
          {error && <p className="text-sm text-red-600">Could not load history: {error}</p>}
          <p className="text-sm text-slate-500">{rows.length} readings</p>
          <SensorCharts rows={rows} thresholds={thresholds} longRange={hours !== '1'} />
        </CardContent>
      </Card>

      <Card>
        <CardHeader>
          <CardTitle>Alert history</CardTitle>
        </CardHeader>
        <CardContent>
          <Table>
            <TableHeader>
              <TableRow>
                <TableHead>Alert</TableHead>
                <TableHead>Severity</TableHead>
                <TableHead>Status</TableHead>
                <TableHead>Started</TableHead>
                <TableHead>Resolved</TableHead>
                <TableHead>Cancelled by</TableHead>
              </TableRow>
            </TableHeader>
            <TableBody>
              {alerts.length === 0 && (
                <TableRow>
                  <TableCell colSpan={6} className="text-slate-500">No alerts yet</TableCell>
                </TableRow>
              )}
              {alerts.map((a) => (
                <TableRow key={a.id}>
                  <TableCell>{ALERT_LABELS[a.type] ?? a.type}</TableCell>
                  <TableCell>
                    <Badge variant={a.severity === 'high' ? 'destructive' : 'secondary'}>{a.severity}</Badge>
                  </TableCell>
                  <TableCell>{a.status}</TableCell>
                  <TableCell>{time(a.created_at)}</TableCell>
                  <TableCell>{time(a.resolved_at)}</TableCell>
                  <TableCell>{a.cancelled_by ?? '–'}</TableCell>
                </TableRow>
              ))}
            </TableBody>
          </Table>
        </CardContent>
      </Card>
    </div>
  )
}
