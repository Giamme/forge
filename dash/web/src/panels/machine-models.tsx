// Available models: every model this machine can run, from forge's registry and the harnesses' own
// lists, with filters, Latest only and Scan again (available-models.tsx). A model picked here shows in the
// Model pane, with how it did in forge's runs.
import { useModels } from '@/lib/model-scan'
import { usePickedModel } from '@/lib/models'
import { AvailableModels } from './available-models'

export default function MachineModelsPanel() {
  const models = useModels()
  const [picked, setPicked] = usePickedModel()
  return (
    <div data-slot="machine-models" className="h-full min-h-0">
      <AvailableModels models={models} picked={picked} onPick={setPicked} />
    </div>
  )
}
