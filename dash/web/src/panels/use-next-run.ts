// The next run, as Home and the panels of a workspace write it together: the goal and the settings (lib/plans.ts)
// and what is attached to the goal (the desk NEW_RUN). It is talked over with a model first, or planned. A plan that
// is not wanted is thrown away, and its goal comes back. One may go on from the work of a finished run: to put right
// what failed in it, to add to it, or as the next stage of its goal.
import { api } from '@/lib/api'
import { useAsk } from '@/lib/ask'
import { changeDesk, clearDesk, deskAt, goalWith, NEW_RUN, sendFrom, showChat, useDesk } from '@/lib/chat-desk'
import { answererOf, answerers } from '@/lib/chat-who'
import { useChatModels } from '@/lib/chats'
import type { CommandRequest } from '@/lib/commands'
import { atOf, checksGoal, reviewGoal, reviewToFix } from '@/lib/fix-goal'
import { rootsOf, type FinalReviewDetail, type RunDetail } from '@/lib/forge'
import { useInstalledExtensions } from '@/lib/extensions'
import { useAppStatus } from '@/lib/live'
import { lastTry, type Fix } from '@/lib/next'
import { afterOf, draftProblem, gateOf, goalOf, keepGoal, ofPlan, placesOf, planRequest, stageRequest, useDraft, type Draft, type Gate, type Plan } from '@/lib/plans'
import { readsText, usePointing } from '@/lib/pointing'
import { usePrefsStore } from '@/lib/prefs'
import { useRepoToStart } from '@/lib/repos'
import { namesOf, reposIn } from '@/lib/run-repos'
import { runTitle } from '@/lib/runview'
import { quoted } from '@/lib/words'
import { useChatWays } from '@/workbench/chat-ways'
import { useCommands } from '@/workbench/context'
import { fromHere } from '@/workbench/from-here'
import { giveBack, takeGoal } from './take-goal'

const MAX_FILE = 256 << 10 // a goal is a paragraph or a short spec

const say = (problem: string | null) => changeDesk(NEW_RUN, { problem })

interface PlanOptions {
  again?: boolean // it was planned before, and that plan stays
  replaces?: string // the planning that failed, and that goes
  note?: string
  request?: CommandRequest & { kind: 'run.plan' | 'run.next' } // in place of the draft's own
  onPlanned?: () => void
}

// What planning is. Only a planner is a call to a model, and forge takes all but a very long goal for one task.
const PLANNING: Record<Gate, string> = {
  auto: 'forge makes one task of it, or has its planner split it when it is very long, and stops at the plan for you to approve: nothing else runs before you do.',
  always: 'forge calls the planner alone, in the background, and stops at the plan for you to approve: nothing else runs before you do.',
  never: 'forge makes one task of it, and stops at the plan for you to approve: nothing runs before you do.',
}

// inAll says what becomes of a goal for several repositories.
function inAll({ repo, also }: Pick<Draft, 'repo' | 'also'>): string {
  return also.length ? `It is one run in ${reposIn(namesOf([repo, ...also]))}: each task changes one of them, and they are reviewed and taken in together. ` : ''
}

// usePlanIt asks to plan a goal: the command shows first, and at most a planner is called. The plan opens once
// forge has it, and keeps the goal it was made from.
export function usePlanIt() {
  const ask = useAsk()
  const prefs = usePrefsStore()
  const store = useCommands()
  return (draft: Draft, { again = false, replaces, note = '', request = planRequest(draft), onPlanned }: PlanOptions = {}) =>
    ask({
      title: again || replaces ? 'Plan this goal again?' : 'Plan this run?',
      text: `${PLANNING[request.kind === 'run.next' ? 'always' : gateOf(draft)]} ${inAll(draft)}${
        draft.after ? `It goes on from the work of ${quoted(draft.after.title)}${draft.after.at ? ' together with your branch' : ''}. ` : ''
      }${replaces ? 'It takes the place of the one that failed.' : again ? 'The plan you have now stays until you discard it.' : 'Closing the app loses nothing.'}${note}`,
      action: 'Plan it',
      closeOnDone: true,
      request: { ...request, ...(replaces ? { replaces } : {}) },
      onDone: (state) => {
        if (!state.plan) return
        if (replaces) store.planOver(replaces)
        keepGoal(prefs, state.plan, draft.goal)
        onPlanned?.()
      },
      goOn: (state) => state.plan && store.openPlan(state.plan, { replace: !!replaces }),
    })
}

// usePlanOnce plans the goal of a plan once more, with the settings as they are now and on the same work; null where
// it cannot. A stage of a larger goal is asked for as that stage.
export function usePlanOnce(plan: Plan, request?: string | null): ((options: PlanOptions) => void) | null {
  const [draft] = useDraft()
  const prefs = usePrefsStore()
  const planIt = usePlanIt()
  const readOnly = useAppStatus()?.read_only ?? false
  const whole = { ...draft, goal: goalOf(prefs, plan, request), ...placesOf(plan), after: afterOf(plan), chat: ofPlan(plan) }
  if (readOnly || draftProblem(whole) !== null) return null
  return (options) => planIt(whole, { ...options, ...(plan.follows?.stage ? { request: stageRequest(plan.follows.key, draft) } : {}) })
}

// usePlanAgain plans the goal of a planning that failed once more, in its place; null where it cannot.
export function usePlanAgain(plan: Plan): (() => void) | null {
  const planOnce = usePlanOnce(plan)
  // forge throws away only what `forge run plan` made, and only when it can read it.
  const mine = plan.state !== 'unknown' && plan.made !== null && plan.made !== undefined
  return planOnce && (() => planOnce(mine ? { replaces: plan.key } : { again: true }))
}

// usePlanStage asks to plan the next stage of a run's goal, on the run's work.
export function usePlanStage() {
  const ask = useAsk()
  const store = useCommands()
  return (run: Pick<RunDetail, 'key' | 'later'>) => {
    const next = run.later?.stages[0]
    ask({
      title: 'Plan the next stage?',
      text: `${next ? `${quoted(next.title)}: ` : ''}forge calls the planner alone, with the models and the settings of this run. It reads this run's work as it is now, and stops at the plan for you to approve.`,
      action: 'Plan it',
      closeOnDone: true,
      request: stageRequest(run.key),
      goOn: (state) => state.plan && store.openPlan(state.plan),
    })
  }
}

// useGoOnFrom writes a goal that goes on from a finished run in the composer: what its checks or its final review found
// to put right, or, without a reason, nothing yet. What was found as the run was to go into the user's branch is put
// right where the two are together.
export function useGoOnFrom() {
  const prefs = usePrefsStore()
  const store = useCommands()
  return async (run: RunDetail, of?: Fix) => {
    const way = fromHere(store)
    const tried = lastTry(run)
    let goal = of === 'checks' ? checksGoal(run) : of === 'together' ? checksGoal(run, tried) : ''
    let at = of === 'together' ? atOf(tried) : {}
    if (of === 'review') {
      const name = reviewToFix(run)
      if (name === tried?.name) at = atOf(tried)
      // Its findings are read as the key is pressed. Without them the goal still says what to do.
      const found = name ? await api.get<FinalReviewDetail>(`/api/runs/${encodeURIComponent(run.key)}/final-reviews/${encodeURIComponent(name)}`).catch(() => null) : null
      goal = reviewGoal(run, found?.findings ?? [])
      if (!way.here()) return
    }
    const [repo, ...also] = rootsOf(run)
    takeGoal(prefs, { goal, repo, also, after: { key: run.key, title: runTitle(run), ...at } })
    store.openPlan(null)
  }
}

// useDiscardPlan asks to throw a plan away: forge stops its planning first. Its goal stays.
export function useDiscardPlan() {
  const ask = useAsk()
  const prefs = usePrefsStore()
  const store = useCommands()
  return (plan: Pick<Plan, 'key' | 'goal' | 'repo' | 'repos' | 'state' | 'request' | 'follows' | 'origin'>, { request, label = 'Discard' }: { request?: string | null; label?: string } = {}) => {
    // A stage is planned from the run before it, which has its goal.
    const stage = !!plan.follows?.stage
    ask({
      title: plan.state === 'planning' ? 'Stop planning and discard this plan?' : 'Discard this plan?',
      text: `forge removes the plan folder. Nothing ran, so nothing else changes. ${stage ? 'The stage can be planned again from the run before it.' : 'The goal stays, to plan it another way.'}`,
      action: label,
      destructive: true,
      closeOnDone: true,
      request: { kind: 'run.discard', plan: plan.key },
      onDone: () => {
        const shown = store.leavePlan(plan.key)
        if (!stage) giveBack(prefs, { goal: goalOf(prefs, plan, request), ...placesOf(plan), after: afterOf(plan), chat: ofPlan(plan) }, shown)
      },
    })
  }
}

// folderItem is the folder that a talk is about, as its first message has it.
const folderItem = (folder: string) => (folder ? [{ id: 'folder', title: `${folder}/`, text: 'This talk is about this folder of the repository: begin there.', icon: 'folder' }] : [])

export function useNextRun() {
  useRepoToStart()
  const [draft, change] = useDraft()
  const desk = useDesk(NEW_RUN)
  const who = answererOf(draft.after ? null : desk.who, answerers(useInstalledExtensions()?.extensions))
  const { model } = useChatModels(who.extension)
  const ways = useChatWays()
  const store = useCommands()
  const planIt = usePlanIt()
  const { readsOf } = usePointing([draft.repo.trim(), ...draft.also])

  // clear empties the composer: its goal went out, and the next one starts anew, in one repository.
  const clear = () => {
    change({ goal: '', also: [], folder: '', after: null, chat: null })
    clearDesk(NEW_RUN)
  }

  // talk starts a chat with the goal as its first message, and opens it, in the way that the page has for it. It answers
  // whether there is one. What is typed while it starts is what comes next in it.
  const talk = async (opens = (open: () => void) => open()): Promise<boolean> => {
    const project = draft.repo.trim()
    if (!project) {
      say('Pick the project to talk about first.')
      return false
    }
    const way = fromHere(store)
    const text = draft.goal.trim()
    const chat = await sendFrom(NEW_RUN, { text, items: folderItem(draft.folder), to: null, model, project, reads: readsOf(text), extension: who.at ?? undefined, ...(draft.also.length ? { also: draft.also } : {}) })
    if (!chat) return false
    const place = ways.deskOf(chat)
    showChat(place, chat.key)
    changeDesk(place, { answered: chat, text: deskAt(NEW_RUN).text })
    clear()
    way.go(() => opens(() => ways.open(chat)), 'Your chat has started')
    return true
  }

  // plan asks to plan the goal now, with what is attached written below it.
  const plan = () => {
    const about = [draft.folder && `Work in the folder \`${draft.folder}\`.`, readsText(readsOf(draft.goal))].filter(Boolean).join('\n\n')
    const whole = { ...draft, goal: goalWith(about && draft.goal.trim() ? `${draft.goal.trim()}\n\n${about}` : draft.goal, desk.attached) }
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

  return { draft, change, desk, who, talk, plan, read, ready: !!draft.goal.trim() || desk.attached.length > 0 }
}
