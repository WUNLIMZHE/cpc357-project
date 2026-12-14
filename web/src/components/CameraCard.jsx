import { Camera } from 'lucide-react'
import { Badge } from '@/components/ui/badge'
import { Card, CardContent, CardHeader, CardTitle } from '@/components/ui/card'

// Latest Camera A snapshot and the Raspberry Pi's blockage result.
export default function CameraCard({ camera }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle className="flex items-center gap-2">
          <Camera className="size-5" /> Camera A — drain outlet
        </CardTitle>
      </CardHeader>
      <CardContent className="space-y-2">
        {camera?.src ? (
          <img src={camera.src} alt="Container A outlet" className="w-full rounded-md border" />
        ) : (
          <div className="flex h-40 items-center justify-center rounded-md bg-slate-100 text-slate-500">No image yet</div>
        )}
        <div className="flex items-center justify-between text-sm">
          <Badge variant={camera?.blocked ? 'destructive' : 'secondary'}>
            {camera?.blocked ? 'Blockage detected' : 'Clear'}
          </Badge>
          <span className="text-slate-500">
            score {camera?.score ?? '–'}
            {camera?.ts ? ` · ${new Date(camera.ts).toLocaleTimeString()}` : ''}
          </span>
        </div>
      </CardContent>
    </Card>
  )
}
