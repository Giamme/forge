// Profiles: forge's model profiles, the default one marked, with how each model of one did here on tasks of the
// difficulty it is picked for; Use to make another the default, New profile to build one from the models this
// machine can run, and a menu to copy one, or to change or delete one of yours. Each change is a forge command, shown
// first. Pressing a model shows it in the Model pane.
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { useSharedScan } from '@/lib/model-scan'
import { useModelBoard, usePickedModel } from '@/lib/models'
import { useSetup, type Profile } from '@/lib/setup'
import { Bar, Foot, Say } from './library-parts'
import { Share } from './models-parts'
import { ProfilesTable } from './profile-parts'
import { ProfileSheet } from './profile-sheet'
import { useProfiles } from './use-profiles'

const NONE: Profile[] = []

export default function ProfilesPanel() {
  const setup = useSetup()
  const profiles = setup.value?.profiles.profiles ?? NONE
  const current = setup.value?.profiles.default?.name ?? null
  const { actions, create, sheet } = useProfiles(profiles, current, setup.again)
  const scan = useSharedScan(setup.value?.models)
  const { board } = useModelBoard()
  const [picked, setPicked] = usePickedModel()
  if (setup.error) return <Say alert>{`forge's setup could not be read: ${setup.error}.`}</Say>
  if (!setup.value) return <Say busy>Reading forge's profiles.</Say>
  const counted = !!board?.lead.totals.tasksRun
  return (
    <div data-slot="profiles" className="flex h-full min-h-0 flex-col">
      <Bar>
        <span className="text-[13px] text-ink-2">{current ? `Every run uses ${current} unless it names another.` : 'No default profile: each run names its models.'}</span>
        <span className="flex-1" />
        <Button size="sm" variant="outline" onClick={() => create()}>
          <Icon name="plus" size={13} />
          New profile
        </Button>
      </Bar>
      <div className="min-h-0 flex-1 overflow-auto" data-scroll-key="profiles">
        <ProfilesTable
          profiles={profiles}
          current={current}
          scan={scan}
          actions={actions}
          about={{
            picked: picked || null,
            onPick: setPicked,
            record: (alias, tier) => {
              const row = board?.lead.byDifficulty[tier].find((r) => r.alias === alias)
              return row ? <Share rate={row.first} few={row.small} what={`first tries passed on ${tier} tasks`} /> : null
            },
          }}
        />
      </div>
      <ProfileSheet {...sheet} profiles={profiles} scan={scan} />
      {counted && <Foot className="font-sans text-[12px]">Beside a model: how many of its first tries on such tasks passed here, at any effort, with the filters of the Models page.</Foot>}
    </div>
  )
}
