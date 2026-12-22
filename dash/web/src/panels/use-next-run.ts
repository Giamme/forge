// The next run, as Home, a new chat and Describe write it together: the goal and the settings (lib/plans.ts)
// and what is attached to the goal (the desk NEW_RUN). It is talked over with a model first, or planned.
import { useAsk } from '@/lib/ask'
import { changeDesk, clearDesk, goalWith, NEW_RUN, sendFrom, useDesk } from '@/lib/chat-desk'
import { useChatModels } from '@/lib/chats'
import { draftProblem, keepGoal, planRequest, useDraft, type Draft } from '@/lib/plans'
import { usePrefsStore } from '@/lib/prefs'
import { useCommands } from '@/workbench/context'
import { fromHere } from '@/workbench/from-here'

const MAX_FILE = 256 << 10 // a goal is a paragraph or a short spec

const say = (problem: string | null) => changeDesk(NEW_RUN, { problem })

// usePlanIt asks to plan a goal: the command shows first, and only the planner is called. The plan opens once
// forge has it, and keeps the goal it was made from.
export function usePlanIt() {
  const ask = useAsk()
  const prefs = usePrefsStore()
  const store = useCommands()
  return (draft: Draft, { again = false, note = '', onPlanned }: { again?: boolean; note?: string; onPlanned?: () => void } = {}) =>
    ask({
      title: again ? 'Plan this goal again?' : 'Plan this run?',
      text: `forge calls the planner alone, in the background, and stops at the plan for you to approve: nothing else runs before you do. ${
        again ? 'The plan you have now stays until you discard it.' : 'Closing the app loses nothing.'
      }${note}`,
      action: 'Plan it',
      closeOnDone: true,
      request: planRequest(draft),
      onDone: (state) => {
        if (!state.plan) return
        keepGoal(prefs, state.plan, draft.goal)
        onPlanned?.()
      },
      goOn: (state) => state.plan && store.openPlan(state.plan),
    })
}

export function useNextRun() {
  const [draft, change] = useDraft()
  const desk = useDesk(NEW_RUN)
  const { model } = useChatModels()
  const store = useCommands()
  const planIt = usePlanIt()

  // clear empties the composer: its goal went out, and the next one starts anew.
  const clear = () => {
    change({ goal: '' })
    clearDesk(NEW_RUN)
  }

  // talk starts a chat with the goal as its first message, and opens it.
  const talk = async () => {
    const project = draft.repo.trim()
    if (!project) return say('Pick the repository to talk about first.')
    const way = fromHere(store)
    const chat = await sendFrom(NEW_RUN, { text: draft.goal.trim(), to: null, model, project })
    if (!chat) return
    clear()
    way.go(() => store.openChat(chat.key), 'Your chat has started')
  }

  // plan asks to plan the goal now, with what is attached written below it.
  const plan = () => {
    const whole = { ...draft, goal: goalWith(draft.goal, desk.attached) }
    const why = draftProblem(whole)
    say(why)
    if (why) return
    planIt(whole, { note: desk.pictures.length > 0 ? ' The pictures do not go with it: a planner takes words alone.' : '', onPlanned: clear })
  }

  // read takes the goal from a text file: a spec written elsewhere.
  const read = async (file: File) => {
    if (file.size > MAX_FILE) return say(`${file.name} is over 256 KB: a goal is a paragraph or a short spec.`)
    change({ goal: await file.text() })
    say(null)
  }

  return { draft, change, desk, talk, plan, read, ready: !!draft.goal.trim() || desk.attached.length > 0 }
}
