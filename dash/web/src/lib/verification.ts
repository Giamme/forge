// How a run's verification went, for the Verification panel: forge-ui's verification view model
// (verifyview.js: each lane's row, the failing tests by lane, the log endpoints) and its environment
// banner's rule (checksview.js: a problem more than one task met), both loaded as they are; and the
// answers the panel reads: a log's tail, a log's lines from one line on, the run's environment problems.
import { useForgeUI, type Loaded } from './forge-ui'
import { arr, bool, int, type Infer, nullable, num, obj, optional, str } from './shape'

// VerificationLog: the last 64 KB of a verification log, numbered from tail_first_line when known.
export const VerificationLog = obj('VerificationLog', {
  name: str,
  size: int,
  mtime: nullable(num),
  tail: str,
  tail_first_line: nullable(int),
  truncated: bool,
})
export type VerificationLog = Infer<typeof VerificationLog>

// VerificationLines: up to 400 lines of a verification log from first_line on.
export const VerificationLines = obj('VerificationLines', {
  name: str,
  size: int,
  first_line: int,
  lines: arr(str),
  truncated: bool,
})
export type VerificationLines = Infer<typeof VerificationLines>

const Hit = obj('environment hit', {
  task: str,
  attempt: nullable(int),
  role: str,
  execution: nullable(str),
  index: optional(nullable(int)), // the event of its conversation that said it
  command: nullable(str),
  line: nullable(str),
})

// RunEnvironment: the environment problems every task's agents met (Docker, a sandbox's EPERM, a port in
// use…), each once, with the tasks that met it.
export const RunEnvironment = obj('RunEnvironment', {
  run: str,
  problems: arr(obj('environment problem', { problem: str, label: nullable(str), tasks: arr(str), count: nullable(int), hits: arr(Hit) })),
  warnings: arr(str),
})
export type RunEnvironment = Infer<typeof RunEnvironment>
export type EnvironmentProblem = RunEnvironment['problems'][number]

// What the app calls of verifyview.js (window.ForgeVerify).
export interface LaneView {
  name: string
  state: string
  time: string
  running: boolean
  runs: string // "rerun 1 of 2", or empty
  counts: string | null // "30 passed · 2 failed · 1 skipped"
  hasTests: boolean
  step: string | null
  last_line: string | null
  idle: string | null // "no output for 7 min"
  labels: string[] // "first", "group browser"
}

export interface FailingEntry {
  name: string
  badge: 'new' | 'known'
  message: string
  excerpt: string
  log_line: number | null
  suite: string | null
  file: string | null
}

export interface FailingGroup {
  lane: string
  entries: FailingEntry[]
  fresh: number
  known: number
}

export interface VerifyModel {
  running: boolean
  failed: boolean
  passed: boolean
  mode: 'lanes' | 'single'
  live: { elapsed: string; step: string | null; stepElapsed: string | null; last_line: string | null; idle: string | null } | null
  lanes: LaneView[]
  groups: FailingGroup[]
  mutated: boolean
  reportless: string[] // failed lanes that wrote no test report
  flaky: string[]
  known: string[]
  endStep: string | null // a single command that ended: the step it was in
}

export type LogLane = string | null | { retry: true }

// Within says whose checks are looked at in place of the run's own as a whole: those of a try to take the run in, which its
// name alone says too, and of a run in several repositories those of one of them.
export interface Within {
  try?: string
  repo?: string
}

export interface VerifyView {
  model(verification: unknown, now: number): VerifyModel | null
  logPath(key: string, lane: LogLane, k?: number | null, within?: string | Within): string
  linesPath(key: string, lane: string | null, line: number, within?: string | Within): string
  tailLines(body: unknown): { n: number | null; text: string }[]
  RETRY: { retry: true }
}

export function useVerifyView(): Loaded<VerifyView> {
  return useForgeUI<VerifyView>('verify')
}

// What the app calls of checksview.js (window.ForgeChecks).
export interface ChecksView {
  bannerProblems(environment: unknown, least?: number): EnvironmentProblem[]
}

export function useChecksView(): Loaded<ChecksView> {
  return useForgeUI<ChecksView>('checks')
}
