// Start a run (E13, board 1): Home's composer for the next run. Enter talks it over with a model first
// (the Chat screen: the model reads the repository and drafts the goal when you are ready); Plan it
// skips the talk and plans the text as the goal, as before, with the settings of Plan settings.
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { NEW_RUN } from '@/lib/chat-desk'
import { useChatModels } from '@/lib/chats'
import { useAppStatus } from '@/lib/live'
import { ChatComposer } from './chat-composer'
import { Problem } from './chat-messages'
import { ModelChip, RepoChip } from './chat-parts'
import { useNextRun } from './use-next-run'

export default function StartRunPanel() {
  const { draft, change, desk, talk, plan, ready } = useNextRun()
  const status = useAppStatus()
  const { models, model, choose } = useChatModels()
  const readOnly = status?.read_only ?? false
  return (
    <div data-slot="start-run" aria-label="Start a run" role="group" className="flex h-full min-h-0 flex-col gap-1.5 overflow-auto px-3 py-2.5">
      <ChatComposer
        place={NEW_RUN}
        project={draft.repo.trim()}
        label="What should this run do?"
        placeholder={readOnly ? 'The app is read-only: turn it off in Settings to start a run.' : 'What should this run do? Enter talks it over with a model first.'}
        value={draft.goal}
        onChange={(goal) => change({ goal })}
        onSend={() => void talk()}
        disabled={readOnly || !!desk.sending || !model}
        chips={
          <>
            <RepoChip repo={draft.repo} onPick={(repo) => change({ repo })} />
            <ModelChip model={model} models={models} onPick={choose} />
          </>
        }
        extra={
          <Button size="sm" variant="ghost" disabled={readOnly || !ready} onClick={plan} title="Plan this goal now, with no talk first">
            Plan it
            <Icon name="arrow" size={12} />
          </Button>
        }
      />
      <Problem text={desk.problem} />
    </div>
  )
}
