// The next run, as Home, a new chat and Describe write it together: the goal and the settings (lib/plans.ts)
// and what is attached to the goal (the desk NEW_RUN). It is talked over with a model first, or planned. A plan that
// is not wanted is thrown away, and its goal comes back.
import { useAsk } from '@/lib/ask'
import { changeDesk, clearDesk, goalWith, NEW_RUN, sendFrom, useDesk } from '@/lib/chat-desk'
import { useChatModels } from '@/lib/chats'
import { useAppStatus } from '@/lib/live'
import { draftProblem, goalOf, keepGoal, planRequest, useDraft, useRepoToStart, type Draft, type Plan } from '@/lib/plans'
import { usePrefsStore } from '@/lib/prefs'
import { useCommands } from '@/workbench/context'
import { fromHere } from '@/workbench/from-here'
import { giveBack } from './take-goal'

const MAX_FILE = 256 << 10 // a goal is a paragraph or a short spec

const say = (problem: string | null) => changeDesk(NEW_RUN, { problem })

// usePlanIt asks to plan a goal: the command shows first, and only the planner is called. The plan opens once
// forge has it, and keeps the goal it was made from. again: it was planned before, and that plan stays; replaces: the
// planning that failed, and that goes.
export function usePlanIt() {
  const ask = useAsk()
  const prefs = usePrefsStore()
  const store = useCommands()
  return (draft: Draft, { again = false, replaces, note = '', onPlanned }: { again?: boolean; replaces?: string; note?: string; onPlanned?: () => void } = {}) =>
    ask({
      title: again || replaces ? 'Plan this goal again?' : 'Plan this run?',
      text: `forge calls the planner alone, in the background, and stops at the plan for you to approve: nothing else runs before you do. ${
        replaces ? 'It takes the place of the one that failed.' : again ? 'The plan you have now stays until you discard it.' : 'Closing the app loses nothing.'
      }${note}`,
      action: 'Plan it',
      closeOnDone: true,
      request: { ...planRequest(draft), ...(replaces ? { replaces } : {}) },
      onDone: (state) => {
        if (!state.plan) return
        if (replaces) store.planOver(replaces)
        keepGoal(prefs, state.plan, draft.goal)
        onPlanned?.()
      },
      goOn: (state) => state.plan && store.openPlan(state.plan, { replace: !!replaces }),
    })
}

// usePlanAgain plans the goal of a planning that failed once more, with the settings as they are now, in its place; null
// where it cannot.
export function usePlanAgain(plan: Plan): (() => void) | null {
  const [draft] = useDraft()
  const prefs = usePrefsStore()
  const planIt = usePlanIt()
  const readOnly = useAppStatus()?.read_only ?? false
  const whole = { ...draft, goal: goalOf(prefs, plan), repo: plan.repo ?? '' }
  if (readOnly || draftProblem(whole) !== null) return null
  // forge throws away only what `forge run plan` made, and only when it can read it.
  const mine = plan.state !== 'unknown' && plan.made !== null && plan.made !== undefined
  return () => planIt(whole, mine ? { replaces: plan.key } : { again: true })
}

// useDiscardPlan asks to throw a plan away: forge stops its planning first. Its goal stays.
export function useDiscardPlan() {
  const ask = useAsk()
  const prefs = usePrefsStore()
  const store = useCommands()
  return (plan: Pick<Plan, 'key' | 'goal' | 'repo' | 'state' | 'request'>, { request, label = 'Discard' }: { request?: string | null; label?: string } = {}) =>
    ask({
      title: plan.state === 'planning' ? 'Stop planning and discard this plan?' : 'Discard this plan?',
      text: 'forge removes the plan folder. Nothing ran, so nothing else changes. The goal stays, to plan it another way.',
      action: label,
      destructive: true,
      closeOnDone: true,
      request: { kind: 'run.discard', plan: plan.key },
      onDone: () => giveBack(prefs, goalOf(prefs, plan, request), plan.repo, store.leavePlan(plan.key)),
    })
}

export function useNextRun() {
  useRepoToStart()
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
