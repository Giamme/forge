// Asking the user for an extension's action that changes something (Contract 3): the confirm dialog
// shows the exact line the broker prepared (kind extension.act), names the extension, and runs it only
// once the user confirmed. A frame's act call and a palette command ask the same way.
import type { AskFunction } from './ask'
import type { CommandState } from './commands'
import type { ManifestAction } from './extensions'

export interface ActAsk {
  key: string // the extension's key
  extension: string // its name
  name: string // the action's name
  action: ManifestAction
  project: string // the picked project's root, or ''
  fields: Record<string, unknown>
  onEnd: (state: CommandState | undefined) => void
}

export function askAction(ask: AskFunction, a: ActAsk) {
  ask({
    title: `${a.action.title}?`,
    text: `${a.extension} asks to run this${a.project ? ' in the picked project' : ''}. Nothing runs until you confirm.`,
    action: 'Run',
    destructive: !!a.action.destructive,
    request: { kind: 'extension.act', extension: a.key, project: a.project, action: a.name, fields: a.fields },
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
