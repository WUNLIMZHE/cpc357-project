import { BrowserRouter, Navigate, Route, Routes } from 'react-router'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Toaster } from '@/components/ui/sonner'
import Layout from '@/components/Layout'
import RequireAuth from '@/components/RequireAuth'
import { configError } from '@/data'
import ConsolePage from '@/pages/ConsolePage'
import HistoryPage from '@/pages/HistoryPage'
import LoginPage from '@/pages/LoginPage'
import PublicPage from '@/pages/PublicPage'
import SettingsPage from '@/pages/SettingsPage'

function ConfigErrorScreen() {
  return (
    <main className="mx-auto max-w-xl p-6">
      <Card>
        <CardHeader>
          <CardTitle>Firebase not configured</CardTitle>
        </CardHeader>
        <CardContent className="space-y-2 text-sm">
          <p>{configError}.</p>
          <p>Fill in <code>.env</code> as described in <code>docs/connect-firebase.md</code>, or set <code>VITE_DATA_SOURCE=mock</code>.</p>
        </CardContent>
      </Card>
    </main>
  )
}

export default function App() {
  if (configError) return <ConfigErrorScreen />

  return (
    <BrowserRouter>
      <Routes>
        <Route path="/" element={<PublicPage />} />
        <Route path="/login" element={<LoginPage />} />
        <Route element={<RequireAuth />}>
          <Route element={<Layout />}>
            <Route path="/console" element={<ConsolePage />} />
            <Route path="/history" element={<HistoryPage />} />
            <Route path="/settings" element={<SettingsPage />} />
          </Route>
        </Route>
        {/* Unknown addresses, and /public where the public page used to be */}
        <Route path="*" element={<Navigate to="/" replace />} />
      </Routes>
      <Toaster richColors />
    </BrowserRouter>
  )
}
