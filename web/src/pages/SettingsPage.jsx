import { useEffect, useState } from 'react'
import { Link } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { THRESHOLD_FIELDS } from '@/config'
import { getThresholds, saveThresholds } from '@/data'
import { useAuth } from '@/hooks/useAuth'
import { validateThresholds } from '@/lib/validate'

export default function SettingsPage() {
  const { user } = useAuth()
  const [form, setForm] = useState(null)
  const [saving, setSaving] = useState(false)

  useEffect(() => {
    if (!user) return
    getThresholds()
      .then(setForm)
      .catch((err) => toast.error(`Could not load thresholds: ${err.message}`))
  }, [user])

  if (!user) {
    return (
      <Card className="mx-auto max-w-lg">
        <CardHeader>
          <CardTitle>Alert thresholds</CardTitle>
          <CardDescription>
            Sign in to edit thresholds. <Link to="/login" className="underline">Sign in</Link>
          </CardDescription>
        </CardHeader>
      </Card>
    )
  }

  if (!form) return <p className="p-6 text-slate-500">Loading thresholds…</p>

  const errors = validateThresholds(form)
  const hasErrors = Object.keys(errors).length > 0

  async function save(e) {
    e.preventDefault()
    setSaving(true)
    try {
      const values = Object.fromEntries(THRESHOLD_FIELDS.map(({ key }) => [key, Number(form[key])]))
      await saveThresholds(values)
      toast.success('Thresholds saved — the cloud uses them from the next reading')
    } catch (err) {
      toast.error(`Save failed: ${err.message}`)
    } finally {
      setSaving(false)
    }
  }

  return (
    <Card className="mx-auto max-w-lg">
      <CardHeader>
        <CardTitle>Alert thresholds</CardTitle>
        <CardDescription>The cloud compares sensor readings against these values to raise alerts.</CardDescription>
      </CardHeader>
      <CardContent>
        <form onSubmit={save} className="space-y-4" noValidate>
          {THRESHOLD_FIELDS.map(({ key, label, unit }) => (
            <div key={key} className="space-y-1.5">
              <Label htmlFor={key}>{label}{unit ? ` (${unit})` : ''}</Label>
              <Input
                id={key}
                inputMode="decimal"
                value={form[key] ?? ''}
                onChange={(e) => setForm({ ...form, [key]: e.target.value })}
                aria-invalid={!!errors[key]}
              />
              {errors[key] && <p className="text-sm text-red-600">{errors[key]}</p>}
            </div>
          ))}
          <Button type="submit" disabled={hasErrors || saving}>
            {saving ? 'Saving…' : 'Save thresholds'}
          </Button>
        </form>
      </CardContent>
    </Card>
  )
}
