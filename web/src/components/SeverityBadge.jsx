import { Badge } from '@/components/ui/badge'

export default function SeverityBadge({ severity }) {
  return <Badge variant={severity === 'high' ? 'destructive' : 'secondary'}>{severity}</Badge>
}
