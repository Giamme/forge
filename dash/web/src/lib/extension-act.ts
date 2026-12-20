// Asking the user for an extension's action that changes something (Contract 3): the confirm dialog
// shows the exact line the broker prepared (kind extension.act), names the extension, and runs it only
// once the user confirmed. A frame's act call and a palette command ask the same way.
import type { AskFunction } from './ask'
import type { CommandRequest, CommandState } from './commands'
import { CONTROLS } from './extension-card'
import type { ManifestAction } from './extensions'

export interface ActAsk {
  key: string // the extension's key
  extension: string // its name
  name: string // the action's name
  action: ManifestAction
  project: string // the picked project's root, or ''
  fields: Record<string, unknown>
  trigger?: string // the run event whose trigger offers it ("run.ended #12"), for the log
  onEnd: (state: CommandState | undefined) => void
}

export function askAction(ask: AskFunction, a: ActAsk) {
  ask({
    title: `${a.action.title}?`,
    text: a.trigger
      ? `${a.extension} offers to run this after ${a.trigger}${a.project ? ' in its project' : ''}. Nothing runs until you confirm.`
      : `${a.extension} asks to run this${a.project ? ' in the picked project' : ''}. Nothing runs until you confirm.`,
    action: 'Run',
    destructive: !!a.action.destructive,
    request: { kind: 'extension.act', extension: a.key, project: a.project, action: a.name, fields: a.fields, ...(a.trigger ? { trigger: a.trigger } : {}) },
    onEnd: a.onEnd,
  })
}

export interface ControlAsk {
  key: string // the extension's key
  extension: string // its name
  kind: string // the control's command kind, which the broker found on the extension's list
  params: Record<string, unknown> // the call's: {kind, run, ...the command's fields}
  onEnd: (state: CommandState | undefined) => void
}

// askControl asks the user for a run control an extension asked for (runs.control, Contract 5): the
// app's own command of that kind, which the runner checks against the extension's list again and logs
// with its id. The dialog shows the forge line.
export function askControl(ask: AskFunction, a: ControlAsk) {
  const words = CONTROLS[a.kind] ?? a.kind
  ask({
    title: `${words.charAt(0).toUpperCase()}${words.slice(1)}?`,
    text: `${a.extension} asks to ${words}. Nothing runs until you confirm.`,
    action: 'Run',
    destructive: a.kind === 'control.stop',
    request: { ...a.params, kind: a.kind, extension: a.key } as unknown as CommandRequest,
    onEnd: a.onEnd,
  })
}

// actResult is a change's answer, as a read's: what it printed, and its exit code.
export function actResult(state: CommandState): { stdout: string; stderr: string; code: number; truncated?: boolean } {
  const of = (stream: 'out' | 'err') =>
    state.output
      .filter((s) => s.stream === stream)
      .map((s) => s.text)
      .join('')
  const result: { stdout: string; stderr: string; code: number; truncated?: boolean } = { stdout: of('out'), stderr: of('err'), code: state.exit ?? -1 }
  if (state.dropped) result.truncated = true
  return result
}
