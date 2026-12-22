// The next run, as Home, a new chat and Describe write it together: the goal and the settings (lib/plans.ts)
// and what is attached to the goal (the desk NEW_RUN). It is talked over with a model first, or planned.
import { useAsk } from '@/lib/ask'
import { changeDesk, clearDesk, goalWith, NEW_RUN, sendFrom, useDesk } from '@/lib/chat-desk'
import { useChatModels } from '@/lib/chats'
import { draftProblem, planRequest, useDraft } from '@/lib/plans'
import { useCommands } from '@/workbench/context'

const MAX_FILE = 256 << 10 // a goal is a paragraph or a short spec

const say = (problem: string | null) => changeDesk(NEW_RUN, { problem })

export function useNextRun() {
  const [draft, change] = useDraft()
  const desk = useDesk(NEW_RUN)
  const { model } = useChatModels()
  const store = useCommands()
  const ask = useAsk()

  // talk starts a chat with the goal as its first message, and opens it.
  const talk = async () => {
    const project = draft.repo.trim()
    if (!project) return say('Pick the repository to talk about first.')
    const chat = await sendFrom(NEW_RUN, { text: draft.goal.trim(), to: null, model, project })
    if (!chat) return
    change({ goal: '' })
    clearDesk(NEW_RUN)
    store.openChat(chat.key)
  }

  // plan asks to plan the goal now, with what is attached written below it.
  const plan = () => {
    const whole = { ...draft, goal: goalWith(draft.goal, desk.attached) }
    const why = draftProblem(whole)
    say(why)
    if (why) return
    const pictures = desk.pictures.length > 0 ? ' The pictures do not go with it: a planner takes words alone.' : ''
    ask({
      title: 'Plan this run?',
      text: `forge calls the planner alone, in the background, and stops at the plan for you to approve: nothing else runs before you do. Closing the app loses nothing.${pictures}`,
      action: 'Plan it',
      closeOnDone: true,
      request: planRequest(whole),
      onDone: (state) => {
        if (state.plan) store.openPlan(state.plan)
      },
    })
  }

  // read takes the goal from a text file: a spec written elsewhere.
  const read = async (file: File) => {
    if (file.size > MAX_FILE) return say(`${file.name} is over 256 KB: a goal is a paragraph or a short spec.`)
    change({ goal: await file.text() })
    say(null)
  }

  return { draft, change, desk, talk, plan, read, ready: !!draft.goal.trim() || desk.attached.length > 0 }
}
