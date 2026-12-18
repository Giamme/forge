// Start a run (E13, board 1): Home's composer for the next run. Enter talks it over with a model first
// (the Chat screen: the model reads the repository and drafts the goal when you are ready); Plan it
// skips the talk and plans the text as the goal, as before, with the settings of Plan settings.
import { useState } from 'react'
import { Icon } from '@/components/icons'
import { Button } from '@/components/ui/button'
import { useAsk } from '@/lib/ask'
import { chatApi, useChatModels } from '@/lib/chats'
import { useAppStatus } from '@/lib/live'
import { draftProblem, planRequest, useDraft } from '@/lib/plans'
import { useCommands } from '@/workbench/context'
import { Composer, ModelChip, RepoChip } from './chat-parts'

export default function StartRunPanel() {
  const [draft, change] = useDraft()
  const store = useCommands()
  const ask = useAsk()
  const status = useAppStatus()
  const { models, model, choose } = useChatModels()
  const [problem, setProblem] = useState<string | null>(null)
  const [sending, setSending] = useState(false)
  const readOnly = status?.read_only ?? false

  const talk = async () => {
    if (!draft.repo.trim()) {
      setProblem('Pick the repository first.')
      return
    }
    setProblem(null)
    setSending(true)
    try {
      const chat = await chatApi.create(draft.repo.trim(), model, draft.goal.trim())
      change({ goal: '' })
      store.openChat(chat.key)
    } catch (error) {
      setProblem(`The chat could not start: ${error instanceof Error ? error.message : String(error)}`)
    } finally {
      setSending(false)
    }
  }

  const plan = () => {
    const why = draftProblem(draft)
    setProblem(why)
    if (why) return
    ask({
      title: 'Plan this run?',
      text: 'forge calls the planner alone, in the background, and stops at the plan for you to approve: nothing else runs before you do. Closing the app loses nothing.',
      action: 'Plan it',
      closeOnDone: true,
      request: planRequest(draft),
      onDone: (state) => {
        if (state.plan) store.openPlan(state.plan)
      },
    })
  }

  return (
    <div data-slot="start-run" aria-label="Start a run" role="group" className="flex h-full min-h-0 flex-col gap-1.5 overflow-auto px-3 py-2.5">
      <Composer
        label="What should this run do?"
        placeholder={readOnly ? 'The app is read-only: turn it off in Settings to start a run.' : 'What should this run do? Enter talks it over with a model first.'}
        value={draft.goal}
        onChange={(goal) => change({ goal })}
        onSend={() => void talk()}
        disabled={readOnly || sending || !model}
        chips={
          <>
            <RepoChip repo={draft.repo} onPick={(repo) => change({ repo })} />
            <ModelChip model={model} models={models} onPick={choose} />
          </>
        }
        extra={
          <Button size="sm" variant="ghost" disabled={readOnly || !draft.goal.trim()} onClick={plan} title="Plan this goal now, with no talk first">
            Plan it
            <Icon name="arrow" size={12} />
          </Button>
        }
      />
      {problem && (
        <p role="alert" className="m-0 px-1 text-[12px] text-alert-ink">
          {problem}
        </p>
      )}
    </div>
  )
}
