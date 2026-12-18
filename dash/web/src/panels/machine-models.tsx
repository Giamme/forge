// On this machine: the models forge can run here (forge models), each with the harnesses that serve it,
// read with forge's setup. Look again reads it again (a harness installed since shows up).
import { useSetup } from '@/lib/setup'
import { Say } from './library-parts'
import { ModelsFound } from './profile-parts'

export default function MachineModelsPanel() {
  const setup = useSetup()
  if (setup.error) return <Say alert>{`forge's setup could not be read: ${setup.error}.`}</Say>
  if (!setup.value) return <Say busy>Looking for the harnesses and the models they run.</Say>
  return (
    <div data-slot="machine-models" className="h-full overflow-auto">
      <ModelsFound scan={setup.value.models} error={setup.value.models_error} onRescan={() => setup.again()} />
    </div>
  )
}
