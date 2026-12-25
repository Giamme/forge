// Running an extension's palette command (lib/extension-contributions.ts): open one of its panels, told what
// to begin there, or act one of its actions with the fields the manifest fixed, through the broker as a
// frame's call goes.
// Its key works as the app's own keys do, and never in a field or a terminal.
import { toast } from '@/components/ui/toast'
import type { AskFunction } from '@/lib/ask'
import { askAction } from '@/lib/extension-act'
import { brokerCall } from '@/lib/extension-broker'
import type { ExtensionCommand } from '@/lib/extension-contributions'
import { listedExtension } from '@/lib/extensions'
import { sentence } from '@/lib/words'
import { openedWith } from './extension-frames'
import { goInto } from './go-into'
import { pressed } from './keys'
import { registry } from './registry'
import type { WorkbenchStore } from './store'

// CommandPlace is what a command needs of where it runs: the confirm dialog, and the picked project.
export interface CommandPlace {
  ask: AskFunction
  project: string // the picked project's root, or ''
}

// worksIn says whether a command can do its work in the project that is picked, or with none.
export const worksIn = (command: ExtensionCommand, project: string) => command.needs !== 'project' || !!project

export function runExtensionCommand(store: WorkbenchStore, command: ExtensionCommand, place: CommandPlace, beside = false) {
  if (!worksIn(command, place.project)) {
    toast.add({
      title: `${command.title}: open a folder first`,
      description: `${command.extension} does it in a project.`,
      data: { lamp: 'hollow-amber' },
      actionProps: { children: 'Open a folder', onClick: () => store.setOpeningFolder(true) },
    })
    return
  }
  if (command.open) {
    if (command.begin) openedWith(command.extensionKey, command.begin.panel, command.begin.context, 'command')
    return goInto(store, command.open, { beside })
  }
  if (!command.act) return
  void runAction({ title: command.title, extension: command.extension, extensionKey: command.extensionKey, ...command.act }, place)
}

export interface ActionRun {
  title: string // what the user pressed, for the notice of how it went
  extension: string // the extension's name
  extensionKey: string
  action: string
  fields: Record<string, string>
}

// runAction runs one of an extension's actions: a read at once, a change after the user confirmed its line.
export async function runAction({ title, extension, extensionKey, action: name, fields }: ActionRun, place: CommandPlace): Promise<void> {
  const failed = (description: string) => void toast.add({ title: `${title} did not run`, description: sentence(description), data: { lamp: 'red' } })
  try {
    const answer = await brokerCall(extensionKey, place.project, 'act', { name, fields })
    if (answer.error) return failed(answer.error.message)
    if (!answer.page) {
      const code = (answer.result as { code?: number } | undefined)?.code ?? 0
      if (code !== 0) return failed(`it ended with exit code ${code}`)
      toast.add({ title, description: extension, data: { lamp: 'green' } })
      return
    }
    // A change: asked in the confirm dialog, which says how it ended.
    const e = listedExtension(extensionKey)
    const action = e?.manifest?.actions?.[name]
    if (!e || !action) return failed('the extension changed: try again')
    askAction(place.ask, { key: extensionKey, extension: e.name, name, action, project: place.project, fields, onEnd: () => {} })
  } catch (error) {
    failed(error instanceof Error ? error.message : String(error))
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
