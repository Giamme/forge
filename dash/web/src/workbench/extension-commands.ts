// Running an extension's palette command (lib/extension-contributions.ts): open one of its panels, or
// act one of its actions with the fields the manifest fixed, through the broker as a frame's call goes.
// Its key works as the app's own keys do, and never in a field or a terminal.
import { toast } from '@/components/ui/toast'
import { api } from '@/lib/api'
import type { AskFunction } from '@/lib/ask'
import { askAction } from '@/lib/extension-act'
import type { ExtensionCommand } from '@/lib/extension-contributions'
import { listedExtension } from '@/lib/extensions'
import { pressed } from './keys'
import { registry } from './registry'
import type { WorkbenchStore } from './store'

// CommandPlace is what a command needs of where it runs: the confirm dialog, and the picked project.
export interface CommandPlace {
  ask: AskFunction
  project: string // the picked project's root, or ''
}

export function runExtensionCommand(store: WorkbenchStore, command: ExtensionCommand, place: CommandPlace, beside = false) {
  if (command.open) {
    if (beside) store.openPanelBeside(command.open)
    else store.openPanel(command.open)
    return
  }
  if (!command.act) return
  const { action: name, fields } = command.act
  const failed = (description: string) => toast.add({ title: `${command.title} did not run`, description, data: { lamp: 'red' } })
  const ran = (description: string) => toast.add({ title: command.title, description, data: { lamp: 'green' } })
  void api
    .post<{ page?: boolean; result?: { code?: number; stdout?: string }; error?: { message: string } }>('/app/extensions/call', {
      key: command.extensionKey,
      project: place.project,
      method: 'act',
      params: { name, fields },
    })
    .then(
      (answer) => {
        if (answer?.error) return failed(answer.error.message)
        if (!answer?.page) {
          const code = answer?.result?.code ?? 0
          return code === 0 ? ran(command.extension) : failed(`it ended with exit code ${code}`)
        }
        // A change: asked in the confirm dialog, which says how it ended.
        const e = listedExtension(command.extensionKey)
        const action = e?.manifest?.actions?.[name]
        if (!e || !action) return failed('the extension changed: try again')
        askAction(place.ask, { key: command.extensionKey, extension: e.name, name, action, project: place.project, fields, onEnd: () => {} })
      },
      (error: unknown) => failed(String(error)),
    )
}

// extensionCommandFor is the extension command a key press means, if any. Typing in a field or in a
// terminal is never one.
export function extensionCommandFor(event: KeyboardEvent): ExtensionCommand | undefined {
  const target = event.target as HTMLElement | null
  if (target && typeof target.closest === 'function' && target.closest('[data-terminal]')) return undefined
  if (target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return undefined
  return registry.commands().find((c) => c.chord && pressed(event, c.chord))
}
