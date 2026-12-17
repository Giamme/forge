// The app's changes: forge commands the server builds, the user confirms and the server runs
// (internal/command, POST /app/commands). A panel never runs anything: it asks for a command, and the
// confirm dialog (components/command-dialog.tsx) shows it, runs it on confirm and follows it on the
// "command:<id>" topic.
import { useCallback, useSyncExternalStore } from 'react'
import { api } from './api'
import { useSocket } from './live'

// A request names a kind and that kind's fields (internal/command/kinds.go lists them).
export type CommandRequest =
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
  | { kind: 'control.pin'; run: string; task: string; spec: string }
  | { kind: 'control.unpin'; run: string; task: string }
  | { kind: 'control.retry'; run: string; task: string; dwarf?: string }
  | { kind: 'control.answer'; run: string; task: string; text: string }
  | { kind: 'control.decide'; run: string; task: string; reason: string; choice?: string; dwarf?: string }
  | { kind: 'control.accept'; run: string; task: string; reason: string }
  | { kind: 'control.steer'; run: string; task: string; text: string; now?: boolean }
  | { kind: 'control.done'; run: string; task: string; evidence: string }
  | { kind: 'runs.rm'; run: string; dry_run?: boolean; archive?: boolean; worktrees?: boolean; branches?: boolean }
  | { kind: 'handoff.note'; run: string; text: string }

export type CommandStatus = 'prepared' | 'running' | 'done' | 'failed' | 'timeout' | 'stopped' | 'error'

export interface OutputSegment {
  stream: 'out' | 'err'
  text: string
}

// CommandState is a command as the server tells it (internal/command.State).
export interface CommandState {
  id: string
  kind: string
  run?: string
  task?: string
  line: string // what runs, quoted for a shell: the dialog's "Will run"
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
}

export function prepareCommand(request: CommandRequest): Promise<CommandState> {
  return api.post<CommandState>('/app/commands', request)
}

export function runCommand(id: string): Promise<CommandState> {
  return api.post<CommandState>(`/app/commands/${encodeURIComponent(id)}/run`, {})
}

export function ended(state: CommandState | undefined): boolean {
  return !!state && state.state !== 'prepared' && state.state !== 'running'
}

export function succeeded(state: CommandState | undefined): boolean {
  return state?.state === 'done'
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
      return 'Stopped: the app stopped'
    case 'error':
      return 'Did not start'
    case 'running':
      return 'Running'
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
