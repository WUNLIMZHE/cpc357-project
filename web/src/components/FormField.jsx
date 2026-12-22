import { Input } from '@/components/ui/input'
import { Label } from '@/components/ui/label'

// A labelled input with its validation error below. Other props go to the input.
export default function FormField({ id, label, error, ...inputProps }) {
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <Input id={id} {...inputProps} aria-invalid={!!error} />
      {error && <p className="text-sm text-red-600">{error}</p>}
    </div>
  )
}
