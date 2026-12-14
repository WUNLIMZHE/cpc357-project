import { useState } from 'react'
import { FlaskConical } from 'lucide-react'
import { Button } from '@/components/ui/button'
import { SCENARIO_NAMES, SCENARIOS, getScenario, setScenario } from '@/data'

// Offline mode only: switch the sample data between scenarios.
export default function ScenarioPanel() {
  const [current, setCurrent] = useState(getScenario)

  function choose(name) {
    setScenario(name)
    setCurrent(name)
  }

  return (
    <div className="flex flex-wrap items-center gap-2 border-b bg-amber-50 px-4 py-2 text-sm">
      <FlaskConical className="size-4 text-amber-700" />
      <span className="font-medium text-amber-900">Offline demo data:</span>
      {SCENARIOS.map((name) => (
        <Button
          key={name}
          size="sm"
          variant={name === current ? 'default' : 'outline'}
          onClick={() => choose(name)}
        >
          {SCENARIO_NAMES[name]}
        </Button>
      ))}
    </div>
  )
}
