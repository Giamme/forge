// Profiles: forge's model profiles, the default one marked, Use to make another the default, and New
// profile to build one from the models this machine can run. Each change is a forge command, shown first.
import { useSharedScan } from '@/lib/model-scan'
import { useProfileUse, useSetup } from '@/lib/setup'
import { Say } from './library-parts'
import { NewProfile, ProfilesTable } from './profile-parts'

export default function ProfilesPanel() {
  const setup = useSetup()
  const use = useProfileUse(() => setup.again())
  const scan = useSharedScan(setup.value?.models)
  if (setup.error) return <Say alert>{`forge's setup could not be read: ${setup.error}.`}</Say>
  if (!setup.value) return <Say busy>Reading forge's profiles.</Say>
  const current = setup.value.profiles.default?.name ?? null
  const profiles = setup.value.profiles.profiles
  return (
    <div data-slot="profiles" className="flex h-full min-h-0 flex-col">
      <div className="flex flex-wrap items-center gap-3 border-b border-rule px-3 py-2">
        <span className="text-[13px] text-ink-2">{current ? `Every run uses ${current} unless it names another.` : 'No default profile: each run names its models.'}</span>
        <span className="flex-1" />
        <NewProfile profiles={profiles} current={current} scan={scan} onCreated={() => setup.again()} />
      </div>
      <div className="min-h-0 flex-1 overflow-auto">
        <ProfilesTable profiles={profiles} current={current} scan={scan} onUse={use} />
      </div>
    </div>
  )
}
