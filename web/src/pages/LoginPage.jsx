import { useState } from 'react'
import { Link, Navigate, useLocation } from 'react-router'
import { toast } from 'sonner'
import { Button } from '@/components/ui/button'
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card'
import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'
import { isMock } from '@/data'
import { useAuth } from '@/hooks/useAuth'
import { validateLogin } from '@/lib/validate'

export default function LoginPage() {
  const { user, signIn } = useAuth()
  const { state } = useLocation()
  const [form, setForm] = useState({ email: '', password: '' })
  const [errors, setErrors] = useState({})
  const [busy, setBusy] = useState(false)

  function update(e) {
    setForm({ ...form, [e.target.name]: e.target.value })
  }

  async function submit(e) {
    e.preventDefault()
    const found = validateLogin(form)
    setErrors(found)
    if (Object.keys(found).length) return

    setBusy(true)
    try {
      await signIn(form.email, form.password)
    } catch (err) {
      toast.error(`Sign-in failed: ${err.message}`)
    } finally {
      setBusy(false)
    }
  }

  // Also runs right after a successful sign-in.
  if (user) return <Navigate to={state?.from ?? '/console'} replace />

  return (
    <main className="min-h-screen bg-slate-50 p-4">
      <Card className="mx-auto mt-10 max-w-sm">
        <CardHeader>
          <CardTitle>Operator sign in</CardTitle>
          <CardDescription>
            {isMock ? 'Offline demo: any email and password works.' : 'Use your FloodSense operator account.'}
          </CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={submit} className="space-y-4" noValidate>
            <div className="space-y-1.5">
              <Label htmlFor="email">Email</Label>
              <Input id="email" name="email" type="email" value={form.email} onChange={update} aria-invalid={!!errors.email} />
              {errors.email && <p className="text-sm text-red-600">{errors.email}</p>}
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="password">Password</Label>
              <Input id="password" name="password" type="password" value={form.password} onChange={update} aria-invalid={!!errors.password} />
              {errors.password && <p className="text-sm text-red-600">{errors.password}</p>}
            </div>
            <Button type="submit" className="w-full" disabled={busy}>
              {busy ? 'Signing in…' : 'Sign in'}
            </Button>
          </form>
          <Link to="/" className="mt-4 block text-center text-sm text-slate-600 underline">Back to flood status</Link>
        </CardContent>
      </Card>
    </main>
  )
}
