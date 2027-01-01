// What the keys of lib/next.ts say and ask for. One that changes something has a dialog with the exact forge command
// first; the others only show a page. useLanding is where the work of a run that is done would go.
import type { Ask } from './ask'
import { NO_CHAIN, type Chain } from './chain'
import type { CommandRequest, GoOn } from './commands'
import { RunLanding, working, type RunDetail, type Task } from './forge'
import { useLookAgain } from './fresh'
import { useFollow, useForgeData } from './live'
import { atChecks, driverOf, type Act } from './next'
import { findTask } from './parts'
import { bareOf, branchesIn, hasPart, intoText, waitingOf } from './run-repos'
import { atWorkOn } from './splits'
import { allDone, judged } from './status'
import { signInLabel } from './stops'
import { agoSaid } from './time'
import { joined, listed, quoted } from './words'

const HARD = ['high', 'medium', 'low']
const rank = (task: Task) => (HARD.includes(task.difficulty ?? '') ? HARD.indexOf(task.difficulty ?? '') : HARD.length)

// reviewersOf are the models that may read the whole of a run: the ones it already runs, the likeliest first, that is
// the plan's own final reviewer, the one its profile names, or the reviewer of its hardest tasks.
export function reviewersOf(run: RunDetail): string[] {
  const byTask = [...run.tasks].sort((a, b) => rank(a) - rank(b)).map((task) => task.qa)
  return [...new Set([run.settings.final_qa, run.settings.profile?.final_reviewer, ...byTask, ...run.models].filter((spec): spec is string => !!spec && !spec.includes(',')))]
}

// reviewFirst is the box of a run on its way in: have the whole of it reviewed first. forge does that unasked where the
// run's profile names who reviews it. There the box is there each time, ticked, and without the tick no review holds
// the run back, one that asked for changes neither.
function reviewFirst(run: RunDetail): Ask['choice'] {
  const [reviewer] = reviewersOf(run)
  const review = judged(run)
  const unasked = !!run.settings.profile?.final_reviewer
  const settled = !!review && review !== 'unclear'
  if (!reviewer || (settled && !unasked)) return undefined
  const refused = review === 'changes' // the person knows what a review can do to the run, not how to go past it
  const reads = `${reviewer} reads all of it${settled ? ' again' : ''}. ${refused ? 'Without the tick the run goes in as it is' : 'Changes it asks for keep the run out'}.`
  return {
    label: settled ? 'Have it reviewed again first' : 'Have it reviewed as a whole first',
    hint: unasked ? `The run's profile asks for this: ${reads}` : reads,
    checked: unasked,
    apply: (request, on) =>
      on === unasked ? request : ({ ...request, ...(on ? { final_review: reviewer } : { no_final_review: true }) } as CommandRequest),
  }
}

export function actLabel(act: Act, run: RunDetail, landing?: RunLanding | null): string {
  switch (act.do) {
    case 'plan':
    case 'run':
    case 'see':
    case 'read':
      return act.label
    case 'fix':
      return 'Plan a fix'
    case 'follow-up':
      return 'Plan a follow-up'
    case 'next-stage':
      return 'Plan the next stage'
    case 'go-on':
      return act.retry.length === 0 ? 'Go on' : act.retry.length === 1 ? 'Try again' : act.retry.length === 2 ? 'Try both again' : 'Try them again'
    case 'as-done':
      return act.tasks.length === 1 ? 'Take it as done' : 'Take them as done'
    case 'carry-on':
      return 'Go on'
    case 'stop-work':
      return STOPS[workOf(run)]?.label ?? 'Stop it'
    case 'stop-split':
      return 'Stop it'
    case 'settle':
      return groupOf(act.group, run)?.status === 'NEEDS_DECISION' ? 'Say who fixes it' : 'Review it again'
    case 'alone':
      return 'Review each alone'
    case 'checks':
      return run.verification_status ? 'Run the checks again' : 'Run the checks'
    case 'review':
      return run.final_review ? 'Review it again' : 'Review it as a whole'
    case 'look':
      return 'See how it looks'
    case 'take-in': {
      const into = intoText(landing)
      return into ? `Take it into ${into}` : 'Take it in'
    }
    case 'by-hand':
      return 'Open a terminal'
    case 'catch-up': {
      const lacks = waitingOf(landing)
      return `Bring ${lacks.length > 1 ? 'your branches' : (lacks[0]?.branch ?? landing?.branch ?? 'your branch')} up to date`
    }
    case 'commit':
      return 'Commit it'
    case 'sign-in':
      return signInLabel(act.harness)
    case 'task':
      return `See ${act.task}`
  }
}

// named are a few tasks in the title of a dialog.
const named = (ids: readonly string[]) => (ids.length > 3 ? `these ${ids.length} tasks` : listed(ids))

const groupOf = (id: string, run: RunDetail) => run.groups?.find((group) => group.id === id)

// tryText is what another try of these tasks does: it goes on in the task's own copy, for one that passed its review
// only the way in is tried again, and one that changed nothing and had no review is told nothing more than before.
export function tryText(ids: readonly string[], run: RunDetail): string {
  const tasks = ids.flatMap((id) => findTask(run, id) ?? [])
  const how = new Set(tasks.map((task) => task.status))
  const [It, its, goes, is] = ids.length === 1 ? ['It', 'its', 'goes', 'is'] : ['They', 'their', 'go', 'are']
  if (how.size === 1 && how.has('CONFLICT'))
    return `forge puts ${its} work together with what merged since. Where they collide the model settles it, and that is reviewed again.`
  if (tasks.length && tasks.every((task) => task.stopped?.why === 'empty' && !task.trail.some((entry) => entry.verdict))) return `${It} ${is} asked the same once more.`
  return `${It} ${goes} on from ${its} own work so far${how.has('FAIL') ? `, with what ${its} last review found` : ''}.`
}

// askOfAct is the dialog of an act that changes something, or null for one that only shows a page.
export function askOfAct(act: Act, run: RunDetail, landing?: RunLanding | null, { before }: Chain = NO_CHAIN): Ask | null {
  const action = actLabel(act, run, landing)
  const base = { action, closeOnDone: true } as const
  switch (act.do) {
    case 'settle':
      return askOfGroup(act.group, run, base)
    case 'alone': {
      const [taken, over] = takingOver(run)
      const group = groupOf(act.group, run)
      const clash = group?.status === 'CONFLICT' ? ' Where two changed the same lines, the second waits to be put together with the first.' : ''
      return {
        ...base,
        title: `Review each task of ${quoted(group?.title ?? act.group)} alone?`,
        text: `What they wrote stays. The run goes on with a review for each, and each goes in once its own passes.${clash}${taken}`,
        request: { kind: 'group.alone', run: run.key, group: act.group, go_on: true, ...over },
      }
    }
    case 'go-on': {
      const [taken, over] = takingOver(run)
      return {
        ...base,
        title: act.retry.length ? `Try ${named(act.retry)} again?` : 'Go on with this run?',
        text: act.retry.length ? `${tryText(act.retry, run)} Then the run goes on.${taken}` : `forge starts the tasks that are left. What is merged stays.${taken}`,
        request: { kind: 'run.resume', plan: run.key, ...(act.retry.length ? { retry: act.retry } : {}), ...over },
      }
    }
    case 'as-done': {
      const [first, ...more] = act.tasks
      const [it, its] = more.length ? ['them', 'their'] : ['it', 'its']
      const { text, go, choice } = goingOn(run, `forge merges ${it} with no change of ${its} own`)
      return {
        ...base,
        title: `Take ${named(act.tasks)} as done?`,
        text: `You say that ${its} work is in the code already. ${text}`,
        request: { kind: 'control.accept', run: run.key, ...(more.length ? { tasks: act.tasks } : { task: first }), reason: 'The work is in the code already', ...go },
        choice,
      }
    }
    case 'stop-work': {
      const { title, text } = STOPS[workOf(run)] ?? { title: 'Stop what forge does on this run?', text: 'It is cut off.' }
      return { ...base, title, text, destructive: true, request: { kind: 'control.stop', run: run.key, now: true } }
    }
    case 'stop-split':
      return {
        ...base,
        title: 'Stop the planner?',
        text: `It is cut off, and ${atWorkOn(run) ?? 'its task'} stays as it was. You can have it split at any time.`,
        destructive: true,
        request: { kind: 'run.split-stop', plan: run.key },
      }
    case 'carry-on':
      return { ...base, title: 'Let the run go on?', text: 'Tasks that wait start again as there is room for them.', request: { kind: 'control.resume', run: run.key } }
    case 'checks':
      return { ...base, title: 'Run the checks on this run?', text: 'forge runs them on all of its merged work, in the background.', request: { kind: 'run.verify', plan: run.key } }
    case 'review': {
      const reviewers = reviewersOf(run)
      return {
        ...base,
        title: 'Have the whole run reviewed?',
        text: 'One model reads everything the run changed, and says whether it holds together. It works in the background.',
        request: { kind: 'run.review', plan: run.key },
        pick: reviewers.length
          ? { label: 'Reviewer', value: reviewers[0], options: reviewers.map((spec) => ({ value: spec, text: spec })), apply: (request, qa) => ({ ...request, qa }) as CommandRequest }
          : undefined,
      }
    }
    case 'take-in': {
      if (run.repos) return { ...base, ...intoSeveral(run, landing, before), request: { kind: 'run.integrate', plan: run.key }, choice: reviewFirst(run) }
      const branch = landing?.branch ?? 'your branch'
      const other = run.repo_branch && landing?.branch && run.repo_branch !== landing.branch ? ` The run started from ${run.repo_branch}; ${branch} is the one checked out now.` : ''
      const hook = landing?.hooks?.includes('pre-commit') ? " The repository's pre-commit hook does not run on it." : ''
      const Branch = branch === 'your branch' ? 'Your branch' : branch
      const checks =
        run.verification_status === 'UNVERIFIED'
          ? `, and ${branch} moves once that went well. The project has no checks to run on the two.`
          : ` and runs the checks on both together. ${Branch} moves only when they pass.`
      return {
        ...base,
        title: `Take this run into ${branch}?`,
        text: `forge merges it with a copy of ${branch}${checks}${before && !before.landed ? ` The work of ${quoted(before.title)}, which it goes on from, comes with it.` : ''}${other}${hook}`,
        request: { kind: 'run.integrate', plan: run.key },
        choice: reviewFirst(run),
      }
    }
  }
  return null
}

// intoSeveral is what the dialog says before a run is taken into a branch of each of its repositories.
function intoSeveral(run: RunDetail, landing: RunLanding | null | undefined, before: Chain['before']): Pick<Ask, 'title' | 'text'> {
  const lacks = waitingOf(landing)
  const parts = lacks.length ? lacks : (landing?.repos ?? [])
  const into = intoText(landing) ?? 'your branches'
  const branches = branchesIn(parts) ?? 'your branches'
  const alone = parts.length === 1
  const bare = bareOf(run)
  const checked = parts.map((part) => part.name).filter((name) => !bare.includes(name))
  const checks = !parts.length
    ? 'It runs the checks of each on the result.'
    : !checked.length
      ? `${listed(bare)} ${bare.length === 1 ? 'has' : 'have'} no checks to run on the result.`
      : `It runs the checks of ${bare.length ? listed(checked) : alone ? checked[0] : 'each'} on the result${bare.length ? `; ${listed(bare)} ${bare.length === 1 ? 'has' : 'have'} none` : ''}.`
  const move = alone ? `${branches} moves only when all of that went well.` : 'Either all of them move, or none does.'
  const moved = parts.flatMap(({ name, branch }) => {
    const began = run.repos?.find((repo) => repo.name === name)?.branch
    return began && branch && began !== branch ? [`${name} was on ${began} when the run started; ${branch} is the one checked out now.`] : []
  })
  const hooked = parts.filter((part) => part.hooks?.includes('pre-commit')).map((part) => part.name)
  return {
    title: `Take this run into ${into}?`,
    text: joined(
      `forge merges it with a copy of ${branches}. ${checks} ${move}`,
      hasPart(landing),
      before && !before.landed && `The work of ${quoted(before.title)}, which it goes on from, comes with it.`,
      ...moved,
      hooked.length > 0 && `The pre-commit ${hooked.length === 1 ? 'hook' : 'hooks'} of ${listed(hooked)} ${hooked.length === 1 ? 'does' : 'do'} not run on it.`,
    )!,
  }
}

// What forge does on a run while none of its tasks is at work, and how one stops it.
const workOf = (run: RunDetail) => (atChecks(run) ? 'verify' : (run.at_work?.command ?? ''))
const STOPS: Record<string, { label: string; title: string; text: string }> = {
  solo: { label: 'Stop it', title: 'Stop this run?', text: 'It is cut off. What it changed so far stays in your files.' },
  run: { label: 'Stop it', title: 'Stop this run?', text: 'It is cut off before its tasks start. You can let it go on at any time.' },
  verify: { label: 'Stop the checks', title: 'Stop the checks?', text: 'They are cut off. You can run them again at any time.' },
  review: { label: 'Stop the review', title: 'Stop the final review?', text: 'Its reviewer is cut off. You can have the run reviewed again at any time.' },
  integrate: { label: 'Stop it', title: 'Stop taking this run in?', text: 'Your branch stays as it is. You can take the run in again at any time.' },
}

const CHECKS_STOP = ' The checks that run now stop, and run again at the end.'

// drives says which other session has the run, and when it was last there.
const drives = ({ harness, last_seen }: NonNullable<ReturnType<typeof driverOf>>) => `${harness} drives this run and was last seen ${agoSaid(Date.now() - last_seen * 1000)}`

// takingOver is what going on says and adds when another session drives the run, or when its checks run.
function takingOver(run: RunDetail): [string, Pick<GoOn, 'take_over' | 'stop_checks'>] {
  const driver = driverOf(run)
  const [checks, stop] = atChecks(run) ? [CHECKS_STOP, { stop_checks: true }] : ['', {}]
  return driver ? [`${checks} ${drives(driver)}: this takes it over.`, { take_over: true, ...stop }] : [checks, stop]
}

// splitAsk has a planner split a task, and the run go on with the parts: the plan's own planner, or another. A run at work
// goes on meanwhile; what else works on it, its checks say, ends before the parts go in.
export function splitAsk(run: RunDetail, { id }: Pick<Task, 'id'>, { reason, planner }: { reason: string; planner?: string }): Ask {
  const live = !!run.scheduler?.live
  const driver = live ? null : driverOf(run)
  const reads = `It reads the code and what went wrong so far${live ? ', while the rest of the run goes on' : '. Then the run goes on with the parts'}.`
  return {
    title: `Have a planner split ${id} into parts?`,
    text: `${reads} Each part gets a model and a review of its own, and at the end the whole is reviewed.${driver ? ` ${drives(driver)}: this takes it over.` : ''}`,
    action: 'Split it',
    closeOnDone: true,
    request: { kind: 'run.split', plan: run.key, task: id, reason, ...(planner ? { planner } : {}), ...(driver ? { take_over: true } : {}) },
  }
}

// takes: a run at work takes what one asks of its tasks by itself, but for one at its checks.
const takes = (run: RunDetail) => !!run.at_work && !atChecks(run)

// Hold is what one can do with a run at work: have it start nothing new for a while, end it once its tasks at work are
// done, or cut those off.
export type Hold = 'pause' | 'stop' | 'stop-now'

// askToHold is the dialog of that. The act carry-on ends a pause.
export function askToHold(how: Hold, { key: run }: Pick<RunDetail, 'key'>): Ask {
  switch (how) {
    case 'pause':
      return { title: 'Pause the run?', text: 'Its tasks at work finish, and nothing new starts until you let it go on.', action: 'Pause', closeOnDone: true, request: { kind: 'control.drain', run } }
    case 'stop':
      return {
        title: 'Stop the run once its tasks at work are done?',
        text: 'Nothing new starts, and the run ends without its checks unless every task is merged by then. You can go on with it later.',
        action: 'Stop',
        closeOnDone: true,
        request: { kind: 'control.stop', run },
      }
    case 'stop-now':
      return {
        title: 'Stop the run now?',
        text: 'Its tasks at work are cut off, as with Ctrl C, and the run ends without its checks. You can go on with it later.',
        action: 'Stop now',
        destructive: true,
        closeOnDone: true,
        request: { kind: 'control.stop', run, now: true },
      }
  }
}

const ALL = '' // every task of a group, where one is picked

// askOfGroup is the dialog of one review for several tasks: which of them puts right what none of them owns, or the
// same review once more. A live run tries the tasks again by itself; one that stopped is started for it.
function askOfGroup(id: string, run: RunDetail, base: Pick<Ask, 'action' | 'closeOnDone'>): Ask | null {
  const group = groupOf(id, run)
  if (!group) return null
  const name = quoted(group.title ?? id)
  const [taken, over] = takingOver(run)
  const on = takes(run) ? {} : { go_on: true, ...over }
  const asked = { kind: 'group.retry', run: run.key, group: id } as const
  if (group.status !== 'NEEDS_DECISION') return { ...base, title: `Have ${name} reviewed again?`, text: `Its tasks stay as they are. Then the run goes on.${taken}`, request: { ...asked, ...on } }
  const members = group.members ?? []
  const found = group.implicated ?? []
  const request = (one: string): CommandRequest => {
    const tasks = one === ALL ? members : [one]
    return { ...asked, tasks, ...on, ...(takes(run) ? {} : { retry: members.filter((task) => tasks.includes(task) || found.includes(task)) }) }
  }
  return {
    ...base,
    title: `Who fixes what the review of ${name} found?`,
    text: `The task you pick gets another try with what was found${found.length ? `, and so ${found.length === 1 ? 'does' : 'do'} ${listed(found)}` : ''}. Then the group is reviewed again.${takes(run) ? '' : taken}`,
    request: request(members[0]),
    pick: {
      label: 'Task',
      value: members[0],
      options: [...members.map((task) => ({ value: task, text: task })), ...(members.length > 1 ? [{ value: ALL, text: 'All of them' }] : [])],
      apply: (_, one) => request(one),
    },
  }
}

// goingOn is what an answer says of the run, and adds to the request, by who works on it: a run at work takes the answer
// itself, unless it ends before that, as one does whose last task waits for this very answer: then it is started again.
// One that stopped is started again, after its checks were stopped when they run. One that another session drives goes on
// there, unless you say otherwise.
export function goingOn(run: RunDetail, then: string): { text: string; go: GoOn; choice?: Ask['choice'] } {
  const driver = driverOf(run)
  if (takes(run)) {
    const text = `${then} as soon as the run has room for it.`
    return driver || run.scheduler?.stopping ? { text, go: {} } : { text: `${text} If the run ends before that, it goes on again.`, go: { go_on: true } }
  }
  const [checks, stop] = atChecks(run) ? [CHECKS_STOP, { stop_checks: true }] : ['', {}]
  if (!driver) return { text: `${then}, and the run goes on.${checks}`, go: { go_on: true, ...stop } }
  return {
    text: `${then}.${checks}`,
    go: stop,
    choice: {
      label: 'Go on with the run from here',
      hint: `${drives(driver)}. Without this, it is the one to go on.`,
      apply: (request, on) => (on ? ({ ...request, go_on: true, take_over: true } as CommandRequest) : request),
    },
  }
}

const LANDING_EVERY = 10_000 // ms: the user's own branch changes under a finished run, with a commit or a checkout

// lands: the run is done, so its work has somewhere to go. A run of one task that has ended left something in the user's
// files, however it went.
export const lands = (run: RunDetail) => (run.kind === 'solo' ? !run.removed && !working(run) : !run.parent && !run.at_work && allDone(run))

// useLanding is where the work of a run that is done would go; undefined until git was asked, and for any other run. A
// commit made in a terminal of the app shows a moment later.
export function useLanding(run: RunDetail | undefined): RunLanding | null | undefined {
  const done = !!run && lands(run)
  const path = done ? `/api/runs/${encodeURIComponent(run.key)}/landing` : null
  const data = useForgeData()
  const live = useFollow(path, RunLanding, LANDING_EVERY, run?.updated)
  useLookAgain((since) => {
    if (path !== null) data.refresh(path, since)
  }, path)
  return done ? (live.value ?? (live.error ? null : undefined)) : undefined
}
