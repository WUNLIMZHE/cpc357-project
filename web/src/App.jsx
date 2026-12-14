import { BrowserRouter, Route, Routes } from 'react-router'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'
import { Toaster } from '@/components/ui/sonner'
import Layout from '@/components/Layout'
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
        <Route element={<Layout />}>
          <Route path="/" element={<ConsolePage />} />
          <Route path="/history" element={<HistoryPage />} />
          <Route path="/settings" element={<SettingsPage />} />
          <Route path="/login" element={<LoginPage />} />
        </Route>
        <Route path="/public" element={<PublicPage />} />
      </Routes>
      <Toaster richColors />
    </BrowserRouter>
  )
}
