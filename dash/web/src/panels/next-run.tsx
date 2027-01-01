// NextRunComposer is where the next run's goal is written, on Home and on Describe alike: the goal, the
// repositories it is for, the profile that plans it and the model to talk with. It goes one of two ways,
// each a key with its name. Talk it over (Enter) starts a chat with a model that reads the repository and
// drafts the goal when you are ready. Plan it (Ctrl Enter) plans the text as it is: the command shows
// first, and forge stops at the plan for approval. A goal that goes on from a finished run says so in a chip, and is
// planned: a chat reads the repository, which may not have that run's work yet. What the run
// would not see of what the goal is about is said below: it starts from the last commit.
import { useMemo } from 'react'
import { Icon } from '@/components/icons'
import { Problem } from '@/components/problem'
import { Button } from '@/components/ui/button'
import { NEW_RUN } from '@/lib/chat-desk'
import { useChatModels } from '@/lib/chats'
import { pathsIn } from '@/lib/checkout'
import { useAppStatus } from '@/lib/live'
import { namesOf } from '@/lib/run-repos'
import { describe } from '@/workbench/keys'
import { CarriedChip, ChatComposer } from './chat-composer'
import { ModelChip, ProfileChip } from './chat-parts'
import { NotSeen } from './not-seen'
import { RepoChips } from './repo-chips'
import { useNextRun } from './use-next-run'

const ALT_ENTER = describe({ ctrl: true, code: 'Enter' })

export function NextRunComposer({ label, placeholder, autoFocus, minRows = 2 }: { label: string; placeholder: string; autoFocus?: boolean; minRows?: number }) {
  const { draft, change, desk, talk, plan, read, ready } = useNextRun()
  const { models, model, reading, choose } = useChatModels()
  const readOnly = useAppStatus()?.read_only ?? false
  const off = readOnly || !!desk.sending
  const { after, also } = draft
  const names = useMemo(() => pathsIn(draft.goal), [draft.goal])
  const folders = [draft.repo.trim(), ...also]
  const called = namesOf(folders)
  return (
    <div data-slot="next-run" className="flex min-w-0 flex-col gap-1.5">
      <ChatComposer
        place={NEW_RUN}
        project={draft.repo.trim()}
        label={label}
        placeholder={readOnly ? 'The app is read-only: turn it off in Settings to start a run.' : after ? 'What should come on top of it?' : placeholder}
        value={draft.goal}
        onChange={(goal) => change({ goal })}
        onSend={() => (after ? plan() : void talk())}
        onAlt={plan}
        onText={(file) => void read(file)}
        disabled={off}
        autoFocus={autoFocus}
        minRows={minRows}
        lead={
          after && (
            <CarriedChip
              name={after.title}
              about={`The new run starts from the work of that run${after.at ? ' and your branch together, where the two do not fit yet' : ', whether or not it is in your branch yet'}. Taking the new one in brings both.`}
              onOff={() => change({ after: null })}
            >
              <Icon name="branch" size={12} className="ml-2 flex-none text-muted-foreground" />
              <span className="truncate">
                Goes on from <span className="text-ink-strong">{after.title}</span>
              </span>
            </CarriedChip>
          )
        }
        chips={
          <>
            <RepoChips repo={draft.repo} also={also} onPick={(repo) => change({ repo })} onAlso={(also) => change({ also })} disabled={off} />
            <ProfileChip profile={draft.profile} onPick={(profile) => change({ profile })} disabled={off} />
            {!after && <ModelChip model={model} models={models} reading={reading} onPick={choose} disabled={off} />}
          </>
        }
        keys={
          <span className="flex flex-none flex-wrap justify-end gap-1.5">
            {!after && (
              <Button
                variant="outline"
                disabled={off || !ready || !model}
                onClick={() => void talk()}
                title={
                  model || reading
                    ? `Talk it over with ${model || 'a model'} first (Enter): it reads ${also.length ? 'the repositories' : 'the repository'} and drafts the goal with you`
                    : 'Pick a model to talk with first'
                }
              >
                <Icon name="chat" size={13} />
                {desk.sending ? 'Starting the talk' : 'Talk it over'}
              </Button>
            )}
            <Button disabled={off || !ready} onClick={plan} title={`Plan this goal now (${after ? 'Enter' : ALT_ENTER}): the command shows first, and forge stops at the plan for you`}>
              Plan it
              <Icon name="arrow" size={13} />
            </Button>
          </span>
        }
      />
      <Problem small text={desk.problem} className="px-1" />
      {/* A run that goes on from another starts from that one's work, whatever is committed here. The branch and the commit that
          a goal is about are of the first repository. */}
      {!after &&
        draft.goal.trim() &&
        folders.map((folder, n) => (
          <NotSeen
            key={folder}
            folder={folder}
            repo={also.length ? called[n] : undefined}
            names={names}
            {...(n ? {} : { branch: draft.branch, newest: draft.newest })}
            fetched
            className="px-1 pt-0.5"
          />
        ))}
    </div>
  )
}
