import { useState } from 'react'
import { Bell, BellOff, BellRing, DoorClosed, DoorOpen, RotateCcw, Volume2, VolumeX } from 'lucide-react'
import { toast } from 'sonner'
import {
  AlertDialog,
  AlertDialogAction,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogHeader,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Label } from '@/components/ui/label'
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from '@/components/ui/select'
import { DEFAULT_HOLD_MIN, HOLD_OPTIONS } from '@/config'
import { clearControl, sendControl } from '@/data'
import { useNow } from '@/hooks/useNow'
import { countdown } from '@/lib/format'

// Manual control of the Zone 1 buzzer and road barrier. The backend applies the override
// for the chosen time; this panel only sends requests and shows what the backend reports.
export default function ControlPanel({ cmd, override, alerts = [], canAct }) {
  const now = useNow()
  const [holdMin, setHoldMin] = useState(String(DEFAULT_HOLD_MIN))
  const [pending, setPending] = useState(null) // command waiting for confirmation
  const [busy, setBusy] = useState(false)

  const danger = alerts.some((a) => a.type === 'FLOOD' || a.type === 'MUD')
  // until === null is a 'forever' override: it runs until someone returns to automatic
  const overrideActive = override && (override.until === null || override.until > now)

  async function send(command) {
    setBusy(true)
    try {
      await sendControl(command)
      toast.success(
        command.test
          ? 'Test alarm sent (5 s)'
          : command.forever
            ? 'Manual override until you return to automatic'
            : `Manual override for ${command.hold_min} min`,
      )
    } catch (err) {
      toast.error(err.message)
    } finally {
      setBusy(false)
    }
  }

  function request(values) {
    const command = holdMin === 'forever' ? { ...values, forever: true } : { ...values, hold_min: Number(holdMin) }
    // Opening the road or muting during a flood/mud alert needs a second click.
    if (danger && (values.barrier === 0 || values.mute === 1)) setPending(command)
    else send(command)
  }

  async function backToAutomatic() {
    try {
      await clearControl()
      toast.success('Returned to automatic control')
    } catch (err) {
      toast.error(err.message)
    }
  }

  const disabled = !canAct || busy

  return (
    <Card>
      <CardHeader>
        <CardTitle>Device control (Zone 1)</CardTitle>
      </CardHeader>
      <CardContent className="space-y-4">
        <div className="flex flex-wrap gap-2 text-sm">
          <Badge variant={cmd?.alarm ? 'destructive' : 'secondary'}>
            {cmd?.alarm ? <BellRing /> : <Bell />} Alarm {cmd?.alarm ? 'ON' : 'off'}
          </Badge>
          <Badge variant={cmd?.barrier ? 'destructive' : 'secondary'}>
            {cmd?.barrier ? <DoorClosed /> : <DoorOpen />} Road {cmd?.barrier ? 'closed' : 'open'}
          </Badge>
          {cmd?.mute ? <Badge variant="outline"><VolumeX /> Muted</Badge> : null}
        </div>

        <div className="rounded-md bg-slate-100 p-3 text-sm">
          {overrideActive ? (
            <div className="flex items-center justify-between gap-2">
              <span>
                <b>Manual override</b> —{' '}
                {override.until === null
                  ? 'until you return to automatic'
                  : `auto resumes in ${countdown(override.until, now)}`}
                {override.by ? ` (by ${override.by})` : ''}
              </span>
              <Button size="sm" variant="outline" disabled={!canAct} onClick={backToAutomatic}>
                <RotateCcw /> Return to automatic
              </Button>
            </div>
          ) : (
            <span><b>Automatic</b> — the cloud controls the alarm and barrier.</span>
          )}
        </div>

        <div className="flex items-center gap-2">
          <Label htmlFor="hold">Override for</Label>
          <Select value={holdMin} onValueChange={setHoldMin} disabled={disabled}>
            <SelectTrigger id="hold" className="w-28">
              <SelectValue />
            </SelectTrigger>
            <SelectContent>
              {HOLD_OPTIONS.map((m) => (
                <SelectItem key={m} value={String(m)}>{m === 'forever' ? 'Forever' : `${m} min`}</SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>

        <div className="grid grid-cols-2 gap-2">
          <Button variant="destructive" disabled={disabled} onClick={() => request({ alarm: 1 })}><BellRing /> Sound alarm</Button>
          <Button variant="outline" disabled={disabled} onClick={() => request({ alarm: 0 })}><BellOff /> Stop alarm</Button>
          <Button variant="outline" disabled={disabled} onClick={() => request({ mute: 1 })}><VolumeX /> Mute</Button>
          <Button variant="outline" disabled={disabled} onClick={() => request({ mute: 0 })}><Volume2 /> Unmute</Button>
          <Button variant="destructive" disabled={disabled} onClick={() => request({ barrier: 1 })}><DoorClosed /> Close road</Button>
          <Button variant="outline" disabled={disabled} onClick={() => request({ barrier: 0 })}><DoorOpen /> Open road</Button>
          <Button variant="secondary" className="col-span-2" disabled={disabled} onClick={() => send({ test: true })}>
            <Bell /> Test alarm (5 s)
          </Button>
        </div>

        {!canAct && <p className="text-sm text-slate-500">Sign in to control devices.</p>}
      </CardContent>

      <AlertDialog open={!!pending} onOpenChange={(open) => !open && setPending(null)}>
        <AlertDialogContent>
          <AlertDialogHeader>
            <AlertDialogTitle>A flood or mud alert is active</AlertDialogTitle>
            <AlertDialogDescription>
              {pending?.barrier === 0 ? 'Opening the road' : 'Muting the alarm'} now overrides the automatic safety
              response {pending?.forever ? 'until you return to automatic' : `for ${pending?.hold_min} minutes`}. Continue?
            </AlertDialogDescription>
          </AlertDialogHeader>
          <AlertDialogFooter>
            <AlertDialogCancel>Keep automatic</AlertDialogCancel>
            <AlertDialogAction
              onClick={() => {
                send(pending)
                setPending(null)
              }}
            >
              Override anyway
            </AlertDialogAction>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </Card>
  )
}
