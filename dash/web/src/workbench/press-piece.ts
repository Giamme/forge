// What a key, a menu entry or a mark of an extension does when the user presses it (Contract 10): one of the
// extension's actions, its fields filled from the slot, or one of its panels or chats, told what the slot is
// about. Both work in the slot's project, which becomes the picked one when a panel opens: a panel of an
// extension is about the picked project. A file opens on the page of an extension that is for its kind the same
// way, and so does a page that another extension opens.
import { api } from '@/lib/api'
import type { AskFunction } from '@/lib/ask'
import { MAX_CONTEXT } from '@/lib/chat-desk'
import { setAbout } from '@/lib/extension-chats'
import type { Opener } from '@/lib/extension-openers'
import { filled, type Piece, type SlotContext } from '@/lib/extension-pieces'
import { sameFolder, type ProjectList } from '@/lib/projects'
import { frameName } from './documents'
import { runAction } from './extension-commands'
import { openedWith } from './extension-frames'
import { goInto } from './go-into'
import { focusPanel } from './panel-focus'
import { extensionPanelId, isExtensionPanel, registry } from './registry'
import type { WorkbenchStore } from './store'

export async function pressPiece(store: WorkbenchStore, piece: Piece, context: SlotContext, ask: AskFunction): Promise<void> {
  const project = context.project ?? ''
  if (piece.act) {
    const { action, fields } = piece.act
    return runAction({ title: piece.title, extension: piece.extensionName, extensionKey: piece.extensionKey, action, fields: filled(fields, context) }, { ask, project })
  }
  if (!piece.open) return
  if (project) await pickProjectAt(store, project)
  const panel = extensionPanelId(piece.extension, piece.open)
  const def = registry.get(panel)
  if (isExtensionPanel(def) && def.chat) {
    setAbout(piece.extension, piece.open, [{ id: `piece:${piece.piece}`, title: nameOf(context), icon: 'target', text: words(context) }])
    return store.openPanel(panel)
  }
  openedWith(piece.extensionKey, piece.open, context, piece.piece)
  goInto(store, panel, { about: context })
}

// FileContext is what the page of an extension that opens a file is told: the file's path in the project, and the
// run or the task whose version of it was on the screen.
export interface FileContext {
  file: string
  project?: string
  run?: string
  task?: string
}

// openFileWith opens a file on the page of an extension that is for its kind: in the tab of its own that it has there, if it
// has one. What a run or a task made of it is not what that tab shows.
export function openFileWith(store: WorkbenchStore, opener: Opener, { project, ...about }: FileContext): Promise<void> {
  const document = about.run || about.task ? undefined : about.file
  return openPageWith(store, opener, { ...(project ? { project } : {}), ...about }, 'file', project, document)
}

// openPageWith opens a page of an extension about a project, the picked one when none is named, and tells it what
// it is opened with and by whom. document is what it is about, where that may have a tab of its own.
export async function openPageWith(store: WorkbenchStore, at: Pick<Opener, 'key' | 'page' | 'panel'>, context: unknown, from: string, project?: string, document?: string): Promise<void> {
  if (project) await pickProjectAt(store, project)
  const tab = document ? store.openDocument(at.panel, { document, project: project ?? store.pickedFolder() }, { only: true }) : undefined
  if (context !== undefined) openedWith(at.key, tab ? frameName(tab)! : at.page, context, from)
  if (document) focusPanel(tab ?? at.panel) // it shows by now
  else goInto(store, at.panel, { about: context })
}

// pickProjectAt picks the project with that root folder; one forge does not list leaves the pick as it is.
async function pickProjectAt(store: WorkbenchStore, root: string) {
  try {
    const { projects } = await api.get<ProjectList>('/api/projects')
    const row = projects.find((p) => sameFolder(p.root, root))
    if (row) store.pickProject(row.id)
  } catch {
    // The panel opens all the same, about the project picked before.
  }
}

// nameOf is a short name of what a slot is about, for a chat's chip.
function nameOf({ task, title, goal, file, run, project }: SlotContext): string {
  return (task || title || goal || file || run || project?.split(/[\\/]/).filter(Boolean).pop() || 'This').slice(0, 120)
}

const words = (context: SlotContext): string =>
  Object.entries(context)
    .filter(([, value]) => value)
    .map(([name, value]) => `${name}: ${value}`)
    .join('\n')
    .slice(0, MAX_CONTEXT)
