// Available models: every model this machine can run, from forge's registry and the harnesses' own
// lists, with filters, Latest only and Scan again (available-models.tsx).
import { useModels } from '@/lib/model-scan'
import { AvailableModels } from './available-models'

export default function MachineModelsPanel() {
  const models = useModels()
  return (
    <div data-slot="machine-models" className="h-full min-h-0">
      <AvailableModels models={models} />
    </div>
  )
}
