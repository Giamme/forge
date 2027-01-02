// Plans (E13, boards 1 and 4): the plans the app started with `forge run plan`, and what `forge run show`
// says of a plan (GET /app/plans, GET /app/plans/<key>). forge plans in the background, so a plan
// outlives the page: closing the app while the planner works loses nothing, and the plan is still there
// to approve. Planning, starting and discarding are commands the confirm dialog shows first
// (run.plan, run.start, run.discard in lib/commands.ts).
import { useEffect, useMemo, useState, useSyncExternalStore } from 'react'
import type { LampState } from '@/components/forge/states'
import { CallFailure } from './failure'
import type { Root } from './conversation'
import { PlanGroup, PlanStage, repoName, RunExtensions, RunOrigin, TranscriptEvent, type RunDetail, type RunSummary, type Task } from './forge'
import { useFollow, useForgeData, useRead, useRuns, useTopic } from './live'
import { noPlan } from './no-plan'
import { findTask, partsOf } from './parts'
import { usePrefsStore, type PrefsStore } from './prefs'
import { repairsFindings, standingOf } from './profile-words'
import { PlanScreens } from './project-screens'
import { sameFolder, worksIn } from './projects'
import { namesOf } from './run-repos'
import { useSetup, type Routing, type Setup } from './setup'
import { arr, bool, int, literal, nullable, num, obj, optional, problemsOf, str, union, unknown, type Infer } from './shape'
import { eventLines, type Line } from './transcript'

export const PlannedTask = obj('planned task', {
  id: str,
  title: str,
  difficulty: nullable(str),
  deps: arr(str),
  files: arr(str),
  dwarf: nullable(str),
  qa: nullable(str),
  wave: nullable(int),
  repo: optional(nullable(str)), // where it works, by its name, in a run of several repositories
})
export type PlannedTask = Infer<typeof PlannedTask>

const CommandLine = obj('command line', { argv: arr(str), line: str })

export const PLAN_STATES = ['planning', 'failed', 'stopped', 'waiting', 'started', 'unknown'] as const
export type PlanStateName = (typeof PLAN_STATES)[number]

// A plan as `forge run show` tells it (docs/commands.md, forge run), with its key and whether the app
// started it. unknown: forge could not read it (error says why).
export const Plan = obj('plan', {
  key: str,
  app: bool,
  plan_dir: str,
  state: literal(...PLAN_STATES),
  repo: optional(nullable(str)),
  // Those of a run in several repositories, the first of which is repo; screens is what `screens` below is of an ordinary one.
  repos: optional(arr(obj('repository of a plan', { name: str, path: str, screens: optional(nullable(PlanScreens)) }))),
  goal: optional(nullable(str)),
  made: optional(nullable(num)), // epoch seconds, when `forge run plan` made it; null: made another way
  // The run whose work it goes on from; stage: which part of a larger goal it is, when it is one.
  follows: optional(nullable(obj('the plan before', { key: str, plan_dir: str, goal: nullable(str), stage: nullable(int), at: optional(nullable(union(str, arr(str)))) }))),
  origin: optional(nullable(RunOrigin)), // what it was started from: a planning chat, an agent's session, or by hand
  error: optional(str),
  plan: optional(
    obj('planning', { pid: optional(nullable(int)), log: optional(nullable(str)), started: optional(nullable(num)), exit: optional(nullable(int)) }),
  ),
  failure: optional(CallFailure), // why there is no plan (lib/no-plan.ts puts it in words)
  request: optional(nullable(str)), // the whole goal, while there is no plan
  log: optional(arr(str)), // the end of plan.log
  planner_events: optional(arr(TranscriptEvent)), // the planner's transcript while it plans
  run_id: optional(nullable(str)),
  planner: optional(nullable(str)), // the planner's spec, once planned
  tasks: optional(arr(PlannedTask)),
  groups: optional(arr(PlanGroup)),
  later: optional(arr(PlanStage)), // the parts of its goal that are planned after it
  extensions: optional(nullable(RunExtensions)), // of the app, that its tasks can work with
  waves: optional(int),
  screens: optional(nullable(PlanScreens)), // how its reviews will see the pages that its tasks change; null: it changes none
  start: optional(CommandLine),
  run_command: optional(CommandLine),
  run: optional(
    nullable(obj('started run', { pid: nullable(int), log: nullable(str), done: nullable(str), exit: nullable(int), alive: bool, at: nullable(num) })),
  ),
})
export type Plan = Infer<typeof Plan>

export const PlanList = obj('plan list', { plans: arr(Plan) })
export type PlanList = Infer<typeof PlanList>

// PLAN_LOOKS is each state's lamp and word in a list of plans.
export const PLAN_LOOKS: Record<PlanStateName, { lamp: LampState; word: string }> = {
  planning: { lamp: 'amber', word: 'Planning' },
  waiting: { lamp: 'hollow-red', word: 'Waits for you' },
  failed: { lamp: 'red', word: 'No plan' },
  stopped: { lamp: 'hollow-amber', word: 'Stopped' },
  unknown: { lamp: 'red', word: 'Cannot be read' },
  started: { lamp: 'green', word: 'Started' },
}

const PLANS_EVERY = 5000

// The plans the app started: read again whenever the "plans" topic says the list changed, and every
// few seconds while one of them plans. The seconds are the clock's, so the lists on a page that read it
// at the same time (the sidebar's, Home's) ask for the same answer once.
export function usePlans(): { value?: Plan[]; error?: string; loading: boolean } {
  const changed = useTopic<{ at?: number }>('plans')
  const [tick, setTick] = useState(0)
  const [live] = useRead('/app/plans', PlanList, `${changed?.at ?? 0}:${tick}`)
  const planning = live.value?.plans.some((p) => p.state === 'planning') ?? false
  useEffect(() => {
    if (!planning) return
    const timer = setInterval(() => setTick(Math.floor(Date.now() / PLANS_EVERY)), PLANS_EVERY)
    return () => clearInterval(timer)
  }, [planning])
  return { value: live.value?.plans, error: live.error, loading: live.loading }
}

// useUnlistedPlans are the plans the app started that forge's run list does not hold: it has a plan only
// once it is made, so not one being made, nor one whose planning ended with none.
export function useUnlistedPlans(): Plan[] {
  const plans = usePlans()
  const runs = useRuns()
  const listed = new Set(runs.value?.runs.map((run) => run.key))
  return (plans.value ?? []).filter((plan) => plan.state !== 'started' && !listed.has(plan.key))
}

// planHref is the address of a plan's own page.
export function planHref(key: string): string {
  return `#/plans/${encodeURIComponent(key)}`
}

// LOG_LINES and PLANNER_EVENTS: how much of the planning one plan's view shows.
export const LOG_LINES = 40
export const PLANNER_EVENTS = 60

// FOLLOW is how often a plan is read again while forge plans it; a plan that waits or ran changes
// rarely, and is read again more slowly.
const FOLLOW = { planning: 1500, other: 6000 }

const planPath = (key: string | null | undefined) => (key ? `/app/plans/${encodeURIComponent(key)}?log=${LOG_LINES}&events=${PLANNER_EVENTS}` : null)

// usePlan is one plan, followed: often while it plans (its log and its planner's events as they come),
// and at once when the app made, started or discarded a plan.
export function usePlan(key: string | null | undefined) {
  const path = planPath(key)
  const changed = useTopic<{ at?: number }>('plans')
  const [every, setEvery] = useState(FOLLOW.planning)
  const live = useFollow(path, Plan, every, changed?.at)
  const state = live.value?.state
  const want = state === 'planning' || state === undefined ? FOLLOW.planning : FOLLOW.other
  if (want !== every) setEvery(want) // the pace follows the state the last answer gave
  return live
}

// usePlanAgain reads one plan again at once, after something in it was changed.
export function usePlanAgain(key: string): () => void {
  const data = useForgeData()
  return () => data.refresh(planPath(key)!, Date.now())
}

// usePlanNamed is one plan for its name alone: read once, and as the panels that follow it read it.
export function usePlanNamed(key: string | null | undefined): Plan | undefined {
  const [live] = useRead(planPath(key), Plan)
  return live.value
}

// planTitle is a plan's goal, its first line, as a title.
export function planTitle(plan: Pick<Plan, 'goal' | 'plan_dir'>): string {
  const goal = (plan.goal ?? '').replace(/^#+\s*/, '').trim()
  if (goal) return goal
  const parts = plan.plan_dir.split(/[\\/]+/).filter(Boolean)
  return parts[parts.length - 1] ?? plan.plan_dir
}

// plannerOf is the planner's spec: the plan's own once it planned, else the one forge's log says it
// dispatched ("auto: dispatching the planner (opus:high) for the whole plan"), else null.
export function plannerOf(plan: Pick<Plan, 'planner' | 'log'>): string | null {
  if (plan.planner) return plan.planner
  for (const line of [...(plan.log ?? [])].reverse()) {
    const found = /dispatching the planner \(([^)\s]+)\)/.exec(line)
    if (found) return found[1]
  }
  return null
}

function count(n: number, one: string, many: string): string {
  return `${n} ${n === 1 ? one : many}`
}

// planWords is what a planner said, with its plan in a line: the block itself is for forge to read.
export function planWords(text: string): string {
  const lines = text.split('\n')
  const from = lines.findIndex((line) => /^\s*```+\s*forge-plan\b/.test(line))
  if (from < 0) return text
  const rest = lines.slice(from + 1)
  const end = rest.findIndex((line) => /^\s*```+\s*$/.test(line))
  let told = 'Wrote a plan.'
  try {
    const { tasks } = JSON.parse(rest.slice(0, end < 0 ? undefined : end).join('\n')) as { tasks: { id: unknown }[] }
    told = tasks.length ? `Wrote a plan of ${count(tasks.length, 'task', 'tasks')}: ${tasks.map((task) => String(task.id)).join(', ')}.` : 'Wrote a plan with no tasks.'
  } catch {
    // cut short, or not as forge reads it: that there is one is all to say
  }
  return [...lines.slice(0, from), told, ...(end < 0 ? [] : rest.slice(end + 1))].join('\n').trim()
}

// plannerLines are the lines the panel prints: the planner's events, what is known of the end where no plan came of it
// and the planner logged none, then one that says how the planning ended.
export function plannerLines(plan: Plan): Line[] {
  const said = (event: TranscriptEvent) => (event.kind === 'message' || event.kind === 'result' ? { ...event, text: event.text && planWords(event.text) } : event)
  // The planner of one that goes on from a run reads a copy of that run's work, beside the plan. Of several repositories
  // each has its own, and a file says whose it is.
  const tree = plan.follows && `${plan.plan_dir}/planner.tree`
  const roots: Root[] = plan.repos?.length ? plan.repos.flatMap(({ name, path }): Root[] => [...(tree ? [[`${tree}.${name}`, name] as const] : []), [path, name]]) : [tree, plan.repo]
  const lines = (plan.planner_events ?? []).flatMap((event, index) => eventLines(said(event), index, 'planner', roots))
  const end = (label: string, text: string, tone: Line['tone']): Line => ({ key: 'end', label, labelTone: tone === 'red' ? 'red' : 'amber', text, tone })
  switch (plan.state) {
    case 'waiting': {
      const tasks = plan.tasks?.length ?? 0
      lines.push(end('done', `${count(tasks, 'task', 'tasks')} in ${count(plan.waves ?? 0, 'wave', 'waves')}, written to ${plan.plan_dir}`, 'strong'))
      break
    }
    case 'failed':
    case 'stopped':
    case 'unknown': {
      const { text, log, words } = noPlan(plan, 0)
      const rest = lines.length ? undefined : (log ?? words)
      if (rest) lines.push({ key: 'log', label: '', labelTone: 'dim', text: rest, tone: 'dim' })
      lines.push(end('error', text, 'red'))
      break
    }
    case 'started':
      lines.push(end('done', 'The plan was approved, and its run started: Runs has it.', 'strong'))
      break
  }
  return lines
}

// specParts is a model spec's alias and effort ("sol:high:codex" → sol, high); a pool shows its first.
export function specParts(spec: string | null | undefined): { model: string; effort?: string; more: number } | null {
  if (!spec) return null
  const pool = spec.split(',').filter(Boolean)
  const [model, effort] = (pool[0] ?? spec).split(':')
  return { model: model || spec, effort: effort || undefined, more: Math.max(0, pool.length - 1) }
}

// specWords is a model spec as its plate shows it ("sol high"), for the name of a key that has one on it.
export function specWords(spec: string): string {
  const parts = specParts(spec)
  if (!parts) return ''
  return [parts.model, parts.effort, parts.more > 0 && `+${parts.more}`].filter(Boolean).join(' ')
}

// dwarvesOf is how many dwarves the run starts at most at once: one for each task of its first wave, or for one that its
// planner split (which run tells) one for each part of it that waits for no other, and no more than max_parallel.
export function dwarvesOf(tasks: readonly PlannedTask[], maxParallel: number, run?: Pick<RunDetail, 'tasks'>): number {
  const first = Math.min(...tasks.map((t) => t.wave ?? 1))
  const sum = (of: readonly (Task | undefined)[]): number => of.reduce((n, task) => n + starting(task), 0)
  const starting = (task: Task | undefined): number => {
    const parts = task ? partsOf(task) : []
    return parts.length ? sum(parts.filter((part) => !part.deps.length)) : 1
  }
  const wave = sum(tasks.filter((t) => (t.wave ?? 1) === first).map((t) => run && findTask(run, t.id)))
  return Math.max(0, Math.min(wave, maxParallel))
}

// ---- the goal and the settings, kept while they are written

export const DRAFT_KEY = 'newrun.draft'

export type Level = '' | 'low' | 'medium' | 'high' // '': as the profile says
export type Gate = 'auto' | 'always' | 'never'

// After is the finished run whose work a new one goes on from, though it is not in the user's branch yet. at is the merge
// of that work with the user's branch to start from, where what is to be put right shows only there: of several
// repositories that of each, as name=commit.
export interface After {
  key: string
  title: string
  at?: string | string[]
}

// Newest is a commit that a goal needs, and the branch that it is of: GitHub may have it where this computer has not.
export interface Newest {
  branch: string
  commit: string
}

// Of is the planning chat that a goal comes from, and the number of the goal's message in it.
export interface Of {
  key: string
  goal?: number
}

export interface Draft {
  goal: string
  repo: string
  also: string[] // further repositories: one run may change several
  folder: string // the folder in repo that it is about; '': all of it
  after: After | null
  chat: Of | null
  branch: string // the one that has what the goal is about, as whoever wrote it in said; '': nobody did
  newest: Newest | null // the commit that has it, likewise
  profile: string // '': the default profile
  planner: string // '': the profile's planner
  level: Level
  gate: Gate
  parallel: number
  timeout: number // seconds, each dispatch's limit
}

// forge's own defaults: `run` starts 3 tasks at once, and a dispatch may take 2700 s.
export const DEFAULT_DRAFT: Draft = { goal: '', repo: '', also: [], folder: '', after: null, chat: null, branch: '', newest: null, profile: '', planner: '', level: '', gate: 'auto', parallel: 3, timeout: 2700 }

const LEVELS: readonly string[] = ['', 'low', 'medium', 'high']
const GATES: readonly string[] = ['auto', 'always', 'never']

export function readDraft(value: unknown): Draft {
  const v = (typeof value === 'object' && value !== null ? value : {}) as Record<string, unknown>
  const text = (key: keyof Draft) => (typeof v[key] === 'string' ? (v[key] as string) : (DEFAULT_DRAFT[key] as string))
  const after = v.after as Partial<After> | null | undefined
  const newest = v.newest as Partial<Newest> | null | undefined
  const chat = v.chat as Partial<Of> | null | undefined
  const count = (key: 'parallel' | 'timeout', low: number, high: number) => {
    const n = v[key]
    return typeof n === 'number' && Number.isInteger(n) && n >= low && n <= high ? n : DEFAULT_DRAFT[key]
  }
  const isText = (one: unknown) => typeof one === 'string'
  const at = after?.at
  return {
    goal: text('goal'),
    repo: text('repo'),
    also: Array.isArray(v.also) ? v.also.filter(isText) : [],
    folder: text('folder'),
    after:
      typeof after?.key === 'string' && typeof after.title === 'string'
        ? { key: after.key, title: after.title, ...(isText(at) || (Array.isArray(at) && at.every(isText)) ? { at } : {}) }
        : null,
    chat: typeof chat?.key === 'string' ? { key: chat.key, ...(typeof chat.goal === 'number' ? { goal: chat.goal } : {}) } : null,
    branch: text('branch'),
    newest: typeof newest?.branch === 'string' && typeof newest.commit === 'string' ? { branch: newest.branch, commit: newest.commit } : null,
    profile: text('profile'),
    planner: text('planner'),
    level: (LEVELS.includes(text('level')) ? text('level') : '') as Level,
    gate: (GATES.includes(text('gate')) ? text('gate') : 'auto') as Gate,
    parallel: count('parallel', 1, 64),
    timeout: count('timeout', 60, 86400),
  }
}

// isAnother says that a goal was not edited but written over: an edit leaves most of what stands before and after it.
function isAnother(was: string, now: string): boolean {
  const most = Math.min(was.length, now.length)
  let [head, tail] = [0, 0]
  while (head < most && was[head] === now[head]) head++
  while (tail < most - head && was.at(-1 - tail) === now.at(-1 - tail)) tail++
  return (head + tail) * 2 < was.length
}

// The draft is one for the window, shared by the panels that write it (Start a run, Plan settings) and
// kept in the settings a moment after each change: it outlives a reload, and the next run starts from
// the last one's settings.
class DraftStore {
  private draft: Draft
  private readonly prefs: PrefsStore
  private readonly listeners = new Set<() => void>()
  private timer: ReturnType<typeof setTimeout> | undefined

  constructor(prefs: PrefsStore) {
    this.prefs = prefs
    this.draft = readDraft(prefs.get(DRAFT_KEY))
  }

  get = () => this.draft

  subscribe = (listener: () => void) => {
    this.listeners.add(listener)
    return () => {
      this.listeners.delete(listener)
    }
  }

  change = (next: Partial<Draft>) => {
    // Work to go on from is in its own repository, the first, and so are the branch and the commit that a goal is about.
    const moved = next.repo !== undefined && next.repo !== this.draft.repo
    const other = next.goal !== undefined && isAnother(this.draft.goal, next.goal)
    const whole = { ...this.draft, ...(moved ? { after: null, folder: '' } : {}), ...(other ? { chat: null } : {}), ...(moved || other ? { branch: '', newest: null } : {}), ...next }
    const also = whole.also.filter((path, at) => !sameFolder(path, whole.repo) && whole.also.findIndex((one) => sameFolder(one, path)) === at)
    this.draft = { ...whole, also, after: next.after === undefined ? startsIn(whole.after, this.draft, [whole.repo, ...also]) : next.after }
    for (const listener of [...this.listeners]) listener()
    clearTimeout(this.timer)
    this.timer = setTimeout(() => void this.prefs.set(DRAFT_KEY, this.draft), 600)
  }

  // lean puts the draft in a repository while nobody picked one. It is kept with the first thing that is written.
  lean = (repo: string) => {
    if (this.draft.repo.trim()) return
    this.draft = { ...this.draft, repo }
    for (const listener of [...this.listeners]) listener()
  }
}

// startsIn is the run that a draft goes on from, without the commits that it was to start from in repositories that were
// taken out of the draft.
function startsIn(after: After | null, { repo, also }: Pick<Draft, 'repo' | 'also'>, now: readonly string[]): After | null {
  if (!after || !Array.isArray(after.at)) return after
  const before = [repo, ...also]
  const gone = namesOf(before).filter((_, n) => !now.some((path) => sameFolder(path, before[n])))
  const { at, ...rest } = after
  const left = at.filter((one) => !gone.some((name) => one.startsWith(`${name}=`)))
  return left.length ? { ...rest, at: left } : rest
}

const drafts = new WeakMap<PrefsStore, DraftStore>()

function draftStore(prefs: PrefsStore): DraftStore {
  let store = drafts.get(prefs)
  if (!store) {
    store = new DraftStore(prefs)
    drafts.set(prefs, store)
  }
  return store
}

// writeGoal puts a goal in Start a run's draft (an extension's ui.start_run): the user still sends it. also are the
// further repositories it is for, beside repo, after is the run it goes on from, when it is one that does, chat the
// planning chat that it comes from, and branch and newest what has all that it is about.
export function writeGoal(
  prefs: PrefsStore,
  goal: string,
  repo?: string,
  { also = [], after = null, chat = null, branch = '', newest = null }: Partial<Pick<Draft, 'also' | 'after' | 'chat' | 'branch' | 'newest'>> = {},
) {
  draftStore(prefs).change({ goal, after, chat, branch, newest, ...(repo ? { repo, also } : {}) })
}

// draftNow is Start a run's draft as it stands.
export function draftNow(prefs: PrefsStore): Draft {
  return draftStore(prefs).get()
}

// useDraft is the goal and settings being written, and the function that changes them.
export function useDraft(): [Draft, (change: Partial<Draft>) => void] {
  const store = draftStore(usePrefsStore())
  return [useSyncExternalStore(store.subscribe, store.get), store.change]
}

// leanOn puts Start a run's draft in a repository while nobody picked one.
export function leanOn(prefs: PrefsStore, repo: string) {
  draftStore(prefs).lean(repo)
}

// ---- the goals of the plans made here

// forge tells a plan's goal by its first line. The whole text of the goals planned here is kept in the
// settings, the last few, so that a plan that came out wrong is planned again, or its goal changed, without
// writing it anew.
export const GOALS_KEY = 'newrun.goals'
const GOALS_KEPT = 12
const GOALS_LENGTH = 100_000 // characters of all but the newest

interface KeptGoal {
  plan: string
  goal: string
}

function readGoals(value: unknown): KeptGoal[] {
  if (!Array.isArray(value)) return []
  return value.filter((v): v is KeptGoal => typeof (v as KeptGoal | null)?.plan === 'string' && typeof (v as KeptGoal).goal === 'string')
}

// keepGoal keeps the goal a plan was made from.
export function keepGoal(prefs: PrefsStore, plan: string, goal: string) {
  let length = 0
  const others = readGoals(prefs.get(GOALS_KEY)).filter((kept) => kept.plan !== plan && (length += kept.goal.length) <= GOALS_LENGTH)
  void prefs.set(GOALS_KEY, [{ plan, goal }, ...others].slice(0, GOALS_KEPT))
}

// goalOf is a plan's whole goal: as forge has it, else as it was written here, else its first line.
export function goalOf(prefs: PrefsStore, plan: Pick<Plan, 'key' | 'goal' | 'request'>, request?: string | null): string {
  return request?.trim() || plan.request?.trim() || readGoals(prefs.get(GOALS_KEY)).find((kept) => kept.plan === plan.key)?.goal || plan.goal?.trim() || ''
}

// afterOf is the run a plan goes on from, as a draft of its goal names it.
export function afterOf(plan: Pick<Plan, 'follows'>): After | null {
  const { follows } = plan
  return follows ? { key: follows.key, title: follows.goal?.trim() || 'an earlier run', ...(follows.at ? { at: follows.at } : {}) } : null
}

// ofPlan is the planning chat that a plan's goal comes from, as a draft of its goal names it.
export function ofPlan({ origin }: Pick<Plan, 'origin'>): Of | null {
  return origin?.kind === 'chat' ? { key: origin.key, ...(origin.message ? { goal: origin.message } : {}) } : null
}

// earlierGoals are the goals of the runs so far, the newest first and each once: those of one repository
// when it is given and has any.
export function earlierGoals(runs: readonly RunSummary[], repo: string, most: number): RunSummary[] {
  const all = runs.filter((run) => run.goal?.trim() && run.approval !== 'waiting' && run.task_count > 0).sort((a, b) => (b.updated ?? 0) - (a.updated ?? 0))
  const here = repo ? all.filter((run) => worksIn(run, repo)) : []
  const seen = new Set<string>()
  const out: RunSummary[] = []
  for (const run of here.length ? here : all) {
    const goal = run.goal!.trim().toLowerCase()
    if (seen.has(goal)) continue
    seen.add(goal)
    out.push(run)
    if (out.length === most) break
  }
  return out
}

// placesText names where a plan works, as a list of runs does; '' where nothing says it.
export const placesText = ({ repo, repos }: { repo?: string | null; repos?: readonly { name: string }[] | null }): string =>
  repos?.length ? repos.map(({ name }) => name).join(' + ') : repo ? repoName(repo) : ''

// placesOf is where a plan works, as a draft of its goal has it.
export const placesOf = ({ repo, repos }: Pick<Plan, 'repo' | 'repos'>): Pick<Draft, 'repo' | 'also'> => ({ repo: repo ?? '', also: repos?.slice(1).map(({ path }) => path) ?? [] })

// draftProblem says what the draft lacks before it can be planned, or null.
export function draftProblem(draft: Draft): string | null {
  if (!draft.goal.trim()) return 'Write the goal first.'
  if (!draft.repo.trim()) return 'Pick the repository to work in.'
  if (![draft.repo.trim(), ...draft.also].every(isAbsolute)) return 'The repository is an absolute path, such as /home/you/src/shop: Browse finds it.'
  return null
}

function isAbsolute(path: string): boolean {
  return path.startsWith('/') || /^[A-Za-z]:[\\/]/.test(path) || path.startsWith('\\\\')
}

// gateOf is whether a planner is asked. forge takes all but a very long goal for one task: a split that somebody picked asks
// for a plan, as --decompose-level does on the command line. A task changes one repository, so a goal for several needs one.
export function gateOf(draft: Pick<Draft, 'also' | 'level' | 'gate'>): Gate {
  return draft.also.length || (draft.level && draft.gate === 'auto') ? 'always' : draft.gate
}

// planRequest is the run.plan request of a draft: only the settings that differ from the profile's and
// forge's own, so a FORGE_TIMEOUT or a profile's setting is not overruled by a default the form shows.
export function planRequest(draft: Draft) {
  return {
    kind: 'run.plan' as const,
    repo: draft.repo.trim(),
    ...(draft.also.length ? { also: draft.also } : {}),
    goal: draft.goal,
    ...(draft.after ? { after: draft.after.key, ...(draft.after.at ? { at: draft.after.at } : {}) } : {}),
    ...(draft.chat ? { chat: draft.chat.key, ...(draft.chat.goal ? { chat_goal: draft.chat.goal } : {}) } : {}),
    ...(draft.profile ? { profile: draft.profile } : {}),
    ...(gateOf(draft) !== 'auto' ? { gate: gateOf(draft) } : {}),
    ...howOf(draft),
  }
}

// stageRequest is the run.next request that plans the next stage of a run's goal. Its models are that run's; of a
// draft it takes the rest of what differs from forge's own.
export function stageRequest(run: string, draft?: Draft) {
  return { kind: 'run.next' as const, plan: run, ...(draft ? howOf(draft) : {}) }
}

function howOf(draft: Draft) {
  return {
    ...(draft.planner.trim() ? { planner: draft.planner.trim() } : {}),
    ...(draft.level ? { decompose_level: draft.level } : {}),
    ...(draft.parallel !== DEFAULT_DRAFT.parallel ? { max_parallel: draft.parallel } : {}),
    ...(draft.timeout !== DEFAULT_DRAFT.timeout ? { timeout: draft.timeout } : {}),
  }
}

// ---- forge's model profiles, for the settings (GET /app/setup)

export interface ProfileChoice {
  name: string
  default: boolean
  odd: boolean // written by hand in a way that forge refuses
  routing?: Routing
  repairs?: boolean // its reviewer repairs the small findings it confirms
}

export interface Profiles {
  value?: ProfileChoice[]
  error?: string
  routed: boolean
  stops?: string
}

function profilesOf({ profiles, setup }: Setup): Profiles {
  const routing = setup?.answers?.routing
  const standing = standingOf(profiles.default?.name, profiles.profiles)
  return {
    value: profiles.profiles.map((row) => ({ name: row.name, default: row.default, odd: !!row.problems?.length, routing: row.body?.routing, repairs: repairsFindings(row) })),
    routed: typeof routing === 'object' && routing !== null && Object.keys(routing).length > 0,
    stops: standing.stops ? standing.text : undefined,
  }
}

// forge takes half a second to say its profiles, seconds on a busy computer, and nearly always says what it said the last
// time: that stands there until it has. Kept by this browser, not with the settings: nobody chose it.
const LAST_KEY = 'fd.profiles'
const LastProfiles = obj('profiles', {
  value: arr(obj('profile', { name: str, default: bool, odd: bool, routing: optional(unknown) })),
  routed: bool,
  stops: optional(str),
})

let last: { from: string | null; profiles?: Profiles } = { from: null }

function lastProfiles(): Profiles | undefined {
  try {
    const from = localStorage.getItem(LAST_KEY)
    if (from !== last.from) {
      const kept: unknown = JSON.parse(from ?? 'null')
      last = { from, profiles: problemsOf(LastProfiles, kept).length ? undefined : (kept as Profiles) }
    }
    return last.profiles
  } catch {
    return undefined // no storage here, or what is there is not what this wrote
  }
}

function keepProfiles(profiles: Profiles) {
  try {
    localStorage.setItem(LAST_KEY, JSON.stringify(profiles))
  } catch {
    // Full, or not allowed: the next page waits for forge.
  }
}

// useProfiles are forge's model profiles, and whether forge's own settings route models with no profile
// (`forge config` routing): without either, the planner's tasks get no dwarf, and forge stops before
// the table.
// stops is why a run that names no profile stops at once, when the default is one that forge cannot take.
export function useProfiles(): Profiles {
  const { value: setup, error } = useSetup()
  const profiles = useMemo(() => setup && profilesOf(setup), [setup])
  useEffect(() => {
    if (profiles) keepProfiles(profiles)
  }, [profiles])
  return profiles ?? (error ? { error, routed: false } : (lastProfiles() ?? { routed: false }))
}
