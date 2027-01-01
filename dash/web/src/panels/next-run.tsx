// NextRunComposer is where a chat begins, and with it the next run: on Home, and in a panel of a workspace. What is written
// goes out as the first message of a chat (Enter), with the project it is about and the model to talk with. Plan it (Ctrl
// Enter) skips the talk and plans the text as it is: the command shows first, and forge stops at the plan for approval. A
// key names who answers: with an extension's agent there, the chat begins beside that extension's page, and nothing is planned. A
// goal that goes on from a finished run says so in a chip, and is planned: a chat reads the repository, which may not have
// that run's work yet. What a run would not see of what the goal is about is said below: it starts from the last commit.
import { useMemo } from 'react'
import { Icon } from '@/components/icons'
import { Problem } from '@/components/problem'
import { changeDesk, NEW_RUN } from '@/lib/chat-desk'
import { useChatModels } from '@/lib/chats'
import { pathsIn } from '@/lib/checkout'
import { useAppStatus } from '@/lib/live'
import { namesOf } from '@/lib/run-repos'
import { describe } from '@/workbench/keys'
import { CarriedChip, ChatComposer } from './chat-composer'
import { ModelChip, ProfileChip } from './chat-parts'
import { NotSeen } from './not-seen'
import { PlanKey } from './plan-key'
import { RepoChips } from './repo-chips'
import type { useNextRun } from './use-next-run'
import { WhoChip } from './who-chip'

const ALT_ENTER = describe({ ctrl: true, code: 'Enter' })

interface NextRunProps {
  next: ReturnType<typeof useNextRun>
  label: string
  placeholder: string
  onTalk: () => void
  leaving?: boolean // its message is out: the page is the chat's already, and what is written is the next one
  autoFocus?: boolean
  minRows?: number
}

export function NextRunComposer({ next, label, placeholder, onTalk, leaving = false, autoFocus, minRows = 2 }: NextRunProps) {
  const { draft, change, desk, who, plan, read, ready } = next
  const { models, model, reading, choose } = useChatModels(who.extension)
  const readOnly = useAppStatus()?.read_only ?? false
  const off = readOnly || leaving || !!desk.sending
  const { after, also } = draft
  const names = useMemo(() => pathsIn(draft.goal), [draft.goal])
  const folders = [draft.repo.trim(), ...also]
  const called = namesOf(folders)
  return (
    <div data-slot="next-run" className="flex min-w-0 flex-col gap-1.5">
      <ChatComposer
        place={NEW_RUN}
        project={draft.repo.trim()}
        also={also}
        label={label}
        placeholder={readOnly ? 'The app is read-only: turn it off in Settings to write here.' : leaving ? 'The model is answering…' : after ? 'What should come on top of it?' : who.at ? who.hint : placeholder}
        value={leaving ? desk.text : draft.goal}
        onChange={(text) => (leaving ? changeDesk(NEW_RUN, { text }) : change({ goal: text }))}
        onSend={after ? plan : onTalk}
        onAlt={who.at ? undefined : plan}
        onText={(file) => void read(file)}
        disabled={readOnly}
        busy={leaving || !!desk.sending}
        alone={!after && !model}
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
            <RepoChips repo={draft.repo} also={also} folder={draft.folder} onPick={(repo, folder = '') => change({ repo, folder })} onAlso={(also) => change({ also })} disabled={off} />
            {!after && <WhoChip at={who.at} disabled={off} onPick={(to) => changeDesk(NEW_RUN, { who: to.at, focus: desk.focus + 1 })} />}
            {/* Only planning needs one: it is asked for once there is something to plan. */}
            {!leaving && !who.at && (draft.profile || draft.goal.trim()) && <ProfileChip profile={draft.profile} onPick={(profile) => change({ profile })} disabled={off} />}
          </>
        }
        extra={
          <>
            {!after && <ModelChip model={model} models={models} reading={reading} onPick={choose} disabled={off} />}
            {(after || !who.at) && (
              <PlanKey
                onPlan={plan}
                disabled={off || !ready}
                also={also}
                look={after ? 'default' : 'ghost'}
                earlier
                title={`Skip the talk and plan this (${after ? 'Enter' : ALT_ENTER}): nothing runs before you approve the plan`}
              />
            )}
          </>
        }
        keys={after ? <></> : undefined}
      />
      <Problem small text={desk.problem} className="px-1" />
      {/* A run that goes on from another starts from that one's work, whatever is committed here. The branch and the commit that
          a goal is about are of the first repository. */}
      {!after &&
        !leaving &&
        draft.goal.trim() &&
        folders.map((folder, n) => (
          <NotSeen
            key={folder}
            folder={folder}
            repo={also.length ? called[n] : undefined}
            names={names}
            {...(n ? {} : { branch: draft.branch, newest: draft.newest })}
            fetched
            along
            className="px-1 pt-0.5"
          />
        ))}
    </div>
  )
}
