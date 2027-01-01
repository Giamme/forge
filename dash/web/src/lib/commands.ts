// The app's changes: forge commands the server builds, the user confirms and the server runs
// (internal/command, POST /app/commands). A panel never runs anything: it asks for a command, and the
// confirm dialog (components/command-dialog.tsx) shows it, runs it on confirm and follows it on the
// "command:<id>" topic.
import { useCallback, useSyncExternalStore } from 'react'
import { api } from './api'
import { useSocket } from './live'
import type { Socket } from './socket'

// GoOn is on a change to a task of a run that nothing works on, or that may end before it takes the change: go_on starts
// the run again after it, and take_over does so though another session drives the run. stop_checks is for a run at its
// checks, which takes no change: they are stopped first.
export interface GoOn {
  go_on?: boolean
  take_over?: boolean
  stop_checks?: boolean
}

// A request names a kind and that kind's fields (internal/command/kinds.go lists them).
export type CommandRequest =
  // An extension's action that changes something (internal/command/extension.go): the broker checks it.
  | { kind: 'extension.act'; extension: string; project: string; action: string; fields: Record<string, unknown>; trigger?: string; tool?: string }
  | { kind: 'control.set'; run: string; key: string; value: string; task?: string }
  | { kind: 'control.drain' | 'control.resume'; run: string }
  | { kind: 'control.stop'; run: string; now?: boolean }
  | { kind: 'control.models' | 'control.agents'; run: string; tier: string; dwarf?: string; qa?: string }
  | { kind: 'control.agent'; run: string; task: string; agent: string; role?: 'dwarf' | 'qa' }
  | {
      kind: 'control.skills'
      run: string
      task: string
      force?: string[]
      drop?: string[]
      block?: string[]
      role?: 'dwarf' | 'qa'
      clear?: boolean
    }
  | { kind: 'control.extensions'; run: string; task: string; give?: string[]; take?: string[] }
  | { kind: 'control.pin'; run: string; task: string; spec: string }
  | { kind: 'control.unpin'; run: string; task: string }
  | ({ kind: 'control.retry'; run: string; task: string; dwarf?: string; text?: string } & GoOn)
  | ({ kind: 'control.answer'; run: string; task: string; text: string } & GoOn)
  | ({ kind: 'control.decide'; run: string; task: string; reason: string; choice?: string; files?: string[]; dwarf?: string } & GoOn)
  | ({ kind: 'control.accept'; run: string; reason: string } & ({ task: string } | { tasks: string[] }) & GoOn)
  | { kind: 'control.steer'; run: string; task: string; text: string; now?: boolean }
  | ({ kind: 'control.done'; run: string; task: string; evidence: string } & GoOn)
  | ({ kind: 'group.retry'; run: string; group: string; tasks?: string[]; retry?: string[] } & GoOn)
  | ({ kind: 'group.alone'; run: string; group: string } & GoOn)
  | { kind: 'runs.rm'; run: string; dry_run?: boolean; archive?: boolean; worktrees?: boolean; branches?: boolean }
  | { kind: 'handoff.note'; run: string; text: string }
  // No run: the models every run uses, and the agent harnesses on this machine.
  | { kind: 'profile.use'; name: string }
  | { kind: 'profile.use'; none: true } // no default: each run names its own
  | { kind: 'profile.create' | 'profile.edit'; name: string; body: Record<string, unknown> }
  | { kind: 'profile.rm'; name: string }
  | { kind: 'harness.update'; harness: string }
  | { kind: 'harness.install'; harness: string; channel: string }
  | { kind: 'harness.link' }
  // New run: plan a run in a repository (the goal goes in on stdin), start a plan once approved, or throw
  // a plan away. plan is a plan's key (lib/plans.ts).
  | {
      kind: 'run.plan'
      repo: string
      also?: string[] // further repositories: one run in all of them
      goal: string
      planner?: string
      profile?: string
      decompose_level?: 'low' | 'medium' | 'high'
      gate?: 'auto' | 'always' | 'never'
      max_parallel?: number
      timeout?: number
      replaces?: string // the plan it takes the place of, one that failed
      after?: string // the run whose work it goes on from, taken in or not
      at?: string | string[] // with after: the merge of that work with the user's branch to start from; name=commit of each of several
      chat?: string // the planning chat that the goal comes from, by its key
      chat_goal?: number // with chat: the number of the goal's message in it
    }
  // The next stage of the goal of plan, which its planner found larger than one plan.
  | { kind: 'run.next'; plan: string; planner?: string; decompose_level?: 'low' | 'medium' | 'high'; max_parallel?: number; timeout?: number; replaces?: string }
  | { kind: 'run.start'; plan: string; max_parallel?: number; timeout?: number }
  | { kind: 'run.discard'; plan: string }
  // What goes on with a run that stopped (each task of retry made ready for another try first), and what ends one:
  // its checks again, a final review by one model (qa: a model spec, else the run's own), and its work taken into the
  // branch checked out in its repository: reviewed first by final_review, or by the one its profile names for it, whom
  // no_final_review leaves out.
  | { kind: 'run.resume'; plan: string; retry?: string[]; take_over?: boolean; stop_checks?: boolean }
  | { kind: 'run.verify'; plan: string }
  | { kind: 'run.review'; plan: string; qa?: string }
  | { kind: 'run.integrate'; plan: string; final_review?: string; no_final_review?: boolean }
  // A planner (a model spec, else the run's own) is asked to split a task, or a part of one by its path, and the run
  // goes on with what it wrote; fresh sets the work done so far aside. One is asked at a time: run.split-stop ends it.
  | { kind: 'run.split'; plan: string; task: string; reason: string; planner?: string; fresh?: boolean; take_over?: boolean }
  | { kind: 'run.split-stop'; plan: string }
  // A folder is made a repository with a commit in it (internal/command/repository.go).
  | { kind: 'repository.start'; dir: string }
  // The library and housekeeping (internal/command/library.go). project is forge-ui's 8-hex project id:
  // the server finds its folders in forge's data.
  | LibraryRequest

export type LibraryRequest =
  | { kind: 'findings.fix'; project: string; fps: string[]; commit?: string; reason?: string }
  | { kind: 'findings.dismiss'; project: string; fps: string[]; reason: string }
  | { kind: 'findings.reopen'; project: string; fps: string[] }
  | { kind: 'findings.to-file'; project: string; fps: string[]; title?: string }
  | { kind: 'findings.file'; project: string; fps: string[]; title?: string; dry_run?: boolean }
  | { kind: 'triage.start'; project: string; spec: string; max_findings?: number }
  | { kind: 'triage.apply'; project: string; triage: string; proposal: string; hash: string }
  | { kind: 'triage.reject'; project: string; triage: string; proposal: string; reason?: string }
  | { kind: 'memory.add'; project: string; checkout?: string; category: 'verify' | 'trap' | 'finding'; text: string; paths?: string[] }
  | { kind: 'memory.edit'; project: string; checkout?: string; key: string; text: string }
  | { kind: 'memory.forget'; project: string; checkout?: string; keys: string[]; dry_run?: boolean }
  | { kind: 'skills.install'; name: string; harnesses?: string[]; force?: boolean; dry_run?: boolean }
  | { kind: 'skills.update'; names?: string[]; force?: boolean }
  | { kind: 'skills.remove'; name: string; harnesses?: string[]; force?: boolean }
  // The skills that an extension brings: its key, the project it was found in ("" for one of the person's), and with expect the
  // digest of the skills that were shown (lib/extension-skill.ts).
  | { kind: 'skills.install'; extension: string; root: string; expect?: string; force?: boolean }
  | { kind: 'skills.update'; extension: string; root: string; expect?: string }
  | { kind: 'skills.remove'; extension: string; root: string; force?: boolean }
  | { kind: 'skills.scan' }
  | ({ kind: 'agents.create' | 'agents.edit' } & AgentFields)
  | { kind: 'agents.remove'; project?: string; name: string; level: 'user' | 'repo' }
  | { kind: 'agents.check'; project?: string; names?: string[] }
  | { kind: 'worktrees.rm'; paths: string[]; branches?: boolean; dry_run?: boolean }
  | { kind: 'disk.compact'; project?: string; all?: boolean; dry_run?: boolean }
  | { kind: 'config.set'; project?: string; key: string; value: string }
  | { kind: 'config.unset'; project?: string; key: string }
  | { kind: 'screens.on' | 'screens.try'; project: string; start?: string }
  | { kind: 'screens.auto' | 'screens.off'; project: string }
  | { kind: 'app.icon'; remove?: boolean }

export interface AgentFields {
  project?: string // a repository's agent: the project whose repository keeps it
  name: string
  level: 'user' | 'repo'
  description?: string
  skills?: string[]
  mode?: 'isolated' | 'additive'
  fallback?: 'refuse' | 'additive'
  roles?: ('dwarf' | 'qa')[]
  instructions?: string
}

// waiting: an update that was confirmed and runs once nothing uses its harness.
export type CommandStatus = 'prepared' | 'waiting' | 'running' | 'done' | 'failed' | 'timeout' | 'stopped' | 'error'

export interface OutputSegment {
  stream: 'out' | 'err' | 'step' // step: the next step of a command of several starts; its line is the text
  text: string
}

// Takes is what the first commit of a repository takes in (internal/command.Takes).
export interface Takes {
  root: string // the folder that is a repository then
  new: boolean // it is none yet, not one that only lacks a commit
  files: number
  bytes: number
  out?: string[] // what a new .gitignore keeps out: "node_modules/", ".env"
  secrets?: string[] // those of the files that are called as what holds passwords and keys is
}

// CommandState is a command as the server tells it (internal/command.State).
export interface CommandState {
  id: string
  kind: string
  run?: string
  task?: string
  line: string // what runs, quoted for a shell: the dialog's "Will run" (a command of several steps: one line each)
  harness?: string // the agent harness a harness command is about
  extension?: string // the id of the extension whose action it is
  trigger?: string // the run event whose trigger offered it: "run.ended #12"
  tool?: string // the extension's tool an AI called that asked for it: "branches__tag"
  plan?: string // the plan a New run command acts on; run.plan's: the plan it made, once it ended well
  takes?: Takes
  steps?: string[] // a command of several steps: their lines, each run once the one before ended well
  step?: number // the step running now, from 0
  waits_for?: string[] // a waiting update: the sessions and agents it waits for
  input?: string // what it reads on its standard input (an answer, a message)
  copy: string // line ready to paste in a terminal, with its input piped in
  state: CommandStatus
  exit?: number
  output: OutputSegment[]
  dropped?: number
  detail?: string
  prepared: number
  started?: number
  ended?: number
  timeout: number
  dry_run?: boolean
  destructive?: boolean
  read_only?: boolean
}

// An entry of the command log (GET /app/commands, the "commands" topic).
export interface CommandEntry {
  at: number
  id: string
  kind: string
  run?: string
  task?: string
  line: string
  state: CommandStatus
  exit?: number
  ms: number
  extension?: string // the id of the extension whose action it ran, or that asked for the run control
  trigger?: string // the run event whose trigger ran it: "run.ended #12"
  tool?: string // the extension's tool an AI called that ran it
}

export function prepareCommand(request: CommandRequest): Promise<CommandState> {
  return api.post<CommandState>('/app/commands', request)
}

// runCommand runs a prepared command. whenIdle: an update of a harness something uses waits until
// nothing does (state waiting) instead of being refused with 409 "in use".
export function runCommand(id: string, whenIdle = false): Promise<CommandState> {
  return api.post<CommandState>(`/app/commands/${encodeURIComponent(id)}/run${whenIdle ? '?when=idle' : ''}`, {})
}

// runThrough prepares a command, runs it and answers how it ended: for a change that the person confirmed on what the app showed
// them, such as an extension's card, and not in the dialog.
export async function runThrough(socket: Pick<Socket, 'subscribe' | 'lastEvent'>, request: CommandRequest): Promise<CommandState> {
  const { id } = await prepareCommand(request)
  const topic = `command:${id}`
  let stop = () => {}
  try {
    return await new Promise<CommandState>((resolve, reject) => {
      const look = (state: CommandState | undefined) => state && ended(state) && resolve(state)
      stop = socket.subscribe(topic, () => look(socket.lastEvent(topic) as CommandState | undefined))
      runCommand(id).then(look, reject)
    })
  } finally {
    stop()
  }
}

// cancelCommand stops a waiting update before it ran; the answer is its end (stopped).
export function cancelCommand(id: string): Promise<CommandState> {
  return api.post<CommandState>(`/app/commands/${encodeURIComponent(id)}/cancel`, {})
}

export function ended(state: CommandState | undefined): boolean {
  return !!state && state.state !== 'prepared' && state.state !== 'running' && state.state !== 'waiting'
}

// lines are what a command runs, one per step.
export function linesOf(state: CommandState): string[] {
  return state.steps?.length ? state.steps : [state.line]
}

export function succeeded(state: CommandState | undefined): boolean {
  return state?.state === 'done'
}

// whyFailed is why a command of forge's failed, in its own words: the last line of its error output, which starts with
// the command's name ("forge run start: the plan is started, …"). Null when it ended with anything else.
export function whyFailed(state: CommandState): string | null {
  if (state.state !== 'failed') return null
  const said = state.output.filter((segment) => segment.stream === 'err').map((segment) => segment.text)
  return /(?:^|\n)forge(?: [\w-]+)*: (.+)$/.exec(said.join('').trimEnd())?.[1] ?? null
}

// lastLines is the end of a command's output, for a failure: its last n lines that hold anything.
export function lastLines(state: CommandState, n = 6): string[] {
  const lines = state.output
    .map((segment) => segment.text)
    .join('')
    .split('\n')
    .map((line) => line.trimEnd())
    .filter((line) => line.trim() !== '')
  return lines.slice(-n)
}

// Where an answer in JSON begins in what a command printed: "[1/3] …" and "{name}" are words.
const ANSWER = /^[ \t]*(?:\{\s*(?:["}]|(?![^]))|\[\s*(?:[{"\]]|(?![^])))/m

// wordsOf is what a command printed for a person to read. An answer in JSON is for the app: it is left out from where it
// begins, and with it the line of a step that says nothing else.
export function wordsOf({ output }: Pick<CommandState, 'output'>): OutputSegment[] {
  const words: OutputSegment[] = []
  let mark: OutputSegment | undefined
  let step: OutputSegment[] = []
  const close = () => {
    const out = step.map(({ stream, text }) => (stream === 'out' ? text : '')).join('')
    let left = ANSWER.exec(out)?.index ?? out.length
    const said = step.flatMap((segment) => {
      if (segment.stream !== 'out') return [segment]
      const text = segment.text.slice(0, left)
      left -= text.length
      return text ? [{ ...segment, text }] : []
    })
    if (said.some(({ text }) => text.trim())) words.push(...(mark ? [mark] : []), ...said)
    step = []
  }
  for (const segment of output) {
    if (segment.stream === 'step') {
      close()
      mark = segment
    } else step.push(segment)
  }
  close()
  return words
}

// outputJSON is what a command printed on its standard output as JSON (forge's --json), one value per
// step: undefined for a step whose output is not JSON (it failed early, or printed text).
export function outputJSON(state: CommandState | undefined): unknown[] {
  if (!state) return []
  const steps: string[] = ['']
  for (const segment of state.output) {
    if (segment.stream === 'step') steps.push('')
    else if (segment.stream === 'out') steps[steps.length - 1] += segment.text
  }
  if (steps.length > 1 && steps[0] === '' && (state.steps?.length ?? 0) < steps.length) steps.shift()
  return steps.map((text) => {
    const trimmed = text.trim()
    if (!trimmed) return undefined
    try {
      return JSON.parse(trimmed) as unknown
    } catch {
      // forge printed a line before its JSON: the last line that parses
      const last = trimmed.split('\n').reverse().find((line) => line.trim().startsWith('{'))
      if (!last) return undefined
      try {
        return JSON.parse(last) as unknown
      } catch {
        return undefined
      }
    }
  })
}

// outcome is one line on how a command ended.
export function outcome(state: CommandState): string {
  switch (state.state) {
    case 'done':
      return state.dry_run ? 'Dry run done: nothing was changed' : 'Done'
    case 'failed':
      return `Failed: exit ${state.exit ?? '?'}`
    case 'timeout':
      return 'Stopped: it ran too long'
    case 'stopped':
      return state.started ? 'Stopped: the app stopped' : 'Not run'
    case 'error':
      return 'Did not start'
    case 'running':
      return state.steps && state.steps.length > 1 ? `Running: step ${(state.step ?? 0) + 1} of ${state.steps.length}` : 'Running'
    case 'waiting':
      return 'Waiting'
  }
  return 'Not run yet'
}

const noSubscription = () => () => {}

// useCommand follows a command on its topic; undefined until the first event, and with no id.
export function useCommand(id: string | null | undefined): CommandState | undefined {
  const socket = useSocket()
  const topic = id ? `command:${id}` : null
  const subscribe = useCallback(
    (changed: () => void) => (topic ? socket.subscribe(topic, changed) : noSubscription()),
    [socket, topic],
  )
  return useSyncExternalStore(subscribe, () => (topic ? (socket.lastEvent(topic) as CommandState | undefined) : undefined))
}
