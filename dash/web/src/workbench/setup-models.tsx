// The first launch, Models: which model writes, checks and plans, chosen as a profile. Each says in words what it does
// and what it lacks here. New profile makes one, from one of these or from one model for everything. The models this
// machine can run are folded away below.
import { Badge } from '@/components/ui/badge'
import { Button } from '@/components/ui/button'
import { Icon } from '@/components/icons'
import { Problem } from '@/components/problem'
import { useModels, useSharedScan } from '@/lib/model-scan'
import { choicesOf } from '@/lib/profile-draft'
import { lackOf, profileWords, standingOf, type Lack } from '@/lib/profile-words'
import { type Profile, type Setup } from '@/lib/setup'
import { listed, upper } from '@/lib/words'
import { AvailableModels } from '@/panels/available-models'
import { Problems } from '@/panels/profile-parts'
import { ProfileSheet } from '@/panels/profile-sheet'
import { UnreadConfig } from '@/panels/unread-config'
import { useProfiles } from '@/panels/use-profiles'
import { Part, Rows, SetupRow, StepHead } from './setup-parts'

const NO_PROFILE: Profile[] = []

export function ModelStep({ setup, onHarnesses }: { setup: { value?: Setup; error?: string; again: () => void }; onHarnesses: () => void }) {
  const current = setup.value?.profiles.default?.name ?? null
  const profiles = setup.value?.profiles.profiles ?? NO_PROFILE
  const { actions, create, sheet } = useProfiles(profiles, current, setup.again)
  const models = useModels()
  const scan = useSharedScan(setup.value?.models)
  const choices = choicesOf(scan)
  const standing = standingOf(current, profiles)
  // When none of them runs here: the first whose models another harness here has, to start a new one from.
  const lacks = profiles.map((profile) => lackOf(profile, scan))
  const none = profiles.length > 0 && profiles.every((profile, n) => lacks[n] || profile.problems?.length)
  const like = profiles[lacks.findIndex((lack) => lack?.elsewhere)] ?? null
  // A first profile is made to be used: saving it goes on to the question whether runs go by it.
  const saved = (name: string) => {
    setup.again()
    if (!current) setTimeout(() => actions.use({ name, level: 'user', default: false }))
  }
  return (
    <>
      <StepHead title="Which models do the work?" state={`${current} ${profiles.length}`}>A profile names the models that write, check and plan, by how hard a task is. A run uses the default one unless you pick another.</StepHead>
      {setup.error && !setup.value && (
        <div className="flex flex-col items-start gap-2.5">
          <Problem text={`forge's profiles could not be read: ${setup.error}`} />
          <Button size="sm" variant="outline" onClick={setup.again}>
            Try again
          </Button>
        </div>
      )}
      {!setup.error && !setup.value && (
        <p aria-busy="true" className="m-0 text-body text-muted-foreground">
          Reading forge's profiles.
        </p>
      )}
      {setup.value && (
        <>
          <Part
            title="Profiles"
            action={
              <Button size="sm" variant="ghost" onClick={() => create()}>
                <Icon name="plus" size={13} />
                New profile
              </Button>
            }
          >
            <UnreadConfig errors={setup.value.profiles.errors} onAgain={setup.again} className="mb-2" />
            <Rows label="Model profiles">
              {standing.stops && (
                <SetupRow
                  name="The default profile cannot be used"
                  detail={standing.text}
                  action={
                    <Button size="sm" variant="outline" onClick={() => actions.use(null)}>
                      Go without a default
                    </Button>
                  }
                />
              )}
              {none && (
                <SetupRow
                  name={choices.length ? 'None of these runs with what is here' : 'No model runs here yet'}
                  detail={!choices.length ? 'The profiles below wait for a harness.' : like ? `Another harness here has the models of ${like.name}: a copy can use them there.` : 'Make one from the models this machine has. One model can do everything.'}
                  action={
                    choices.length ? (
                      <Button size="sm" variant="outline" onClick={() => create(like)}>
                        Make one that does
                      </Button>
                    ) : (
                      <Button size="sm" variant="outline" onClick={onHarnesses}>
                        Add a harness
                      </Button>
                    )
                  }
                />
              )}
              {profiles.map((profile) => (
                <ProfileRow key={profile.name} profile={profile} lack={lackOf(profile, scan)} current={profile.name === current} onUse={() => actions.use(profile)} onMend={() => actions.edit(profile)} />
              ))}
            </Rows>
          </Part>
          <details>
            <summary className="w-fit rounded-small py-1 text-body text-ink-2 hover:text-ink-strong">
              {choices.length ? `The ${choices.length} models you can use here` : 'The models of this machine'}
            </summary>
            <div className="mt-2.5 overflow-hidden rounded-panel border border-rule bg-module">
              <AvailableModels models={models} compact />
            </div>
          </details>
          <ProfileSheet {...sheet} onSaved={saved} profiles={profiles} scan={scan} />
        </>
      )}
    </>
  )
}

function ProfileRow({ profile, lack, current, onUse, onMend }: { profile: Profile; lack: Lack | null; current: boolean; onUse: () => void; onMend: () => void }) {
  const { writes, rest } = profileWords(profile)
  const problems = profile.problems ?? []
  return (
    <SetupRow
      data-profile={profile.name}
      on={current}
      name={profile.name}
      beside={current ? <Badge variant="label">default</Badge> : profile.level === 'user' ? <span className="text-body text-muted-foreground">yours</span> : undefined}
      detail={
        <>
          {problems.length > 0 ? <Problems of={problems} /> : <span className="block text-ink">{writes ? `${upper(writes)}.` : 'It names no model.'}</span>}
          {rest && !problems.length && <span className="block">{`${upper(rest)}.`}</span>}
          {lack && !problems.length && (
            <span className="mt-0.5 block text-warn-ink">
              {lack.harnesses.length
                ? `It needs ${listed(lack.harnesses)}, which ${lack.harnesses.length === 1 ? 'is' : 'are'} not on this machine.`
                : `forge does not know ${listed(lack.models, 'or')}.`}
            </span>
          )}
        </>
      }
      action={
        problems.length > 0 ? (
          profile.level === 'user' && (
            <Button size="sm" variant="outline" aria-label={`Mend ${profile.name}`} onClick={onMend}>
              Mend
            </Button>
          )
        ) : (
          !current && (
            <Button size="sm" variant="outline" aria-label={`Use ${profile.name}`} onClick={onUse}>
              Use
            </Button>
          )
        )
      }
    />
  )
}
