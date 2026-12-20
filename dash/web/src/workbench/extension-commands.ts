// Running an extension's palette command (lib/extension-contributions.ts): open one of its panels, or
// act one of its actions with the fields the manifest fixed, through the broker as a frame's call goes.
// Its key works as the app's own keys do, and never in a field or a terminal.
import { toast } from '@/components/ui/toast'
import { api } from '@/lib/api'
import type { ExtensionCommand } from '@/lib/extension-contributions'
import { pressed } from './keys'
import { registry } from './registry'
import type { WorkbenchStore } from './store'

export function runExtensionCommand(store: WorkbenchStore, command: ExtensionCommand, beside = false) {
  if (command.open) {
    if (beside) store.openPanelBeside(command.open)
    else store.openPanel(command.open)
    return
  }
  if (command.act) {
    const { action, fields } = command.act
    void api
      .post<{ error?: { message: string } }>('/app/extensions/call', { key: command.extensionKey, project: '', method: 'act', params: { name: action, fields } })
      .then(
        (answer) =>
          answer?.error
            ? toast.add({ title: `${command.title} did not run`, description: answer.error.message, data: { lamp: 'red' } })
            : toast.add({ title: command.title, description: command.extension, data: { lamp: 'green' } }),
        (error: unknown) => toast.add({ title: `${command.title} did not run`, description: String(error), data: { lamp: 'red' } }),
      )
  }
}

// extensionCommandFor is the extension command a key press means, if any. Typing in a field or in a
// terminal is never one.
export function extensionCommandFor(event: KeyboardEvent): ExtensionCommand | undefined {
  const target = event.target as HTMLElement | null
  if (target && typeof target.closest === 'function' && target.closest('[data-terminal]')) return undefined
  if (target && (target.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(target.tagName))) return undefined
  return registry.commands().find((c) => c.chord && pressed(event, c.chord))
}
