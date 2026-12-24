// The palette's commands about the page and its terminals, beside those of the keyboard map (Palette.tsx): what the
// page's menu, a view's, a workspace's and a terminal's offer, so that each is found by typing too. One that would do
// nothing on the page shown is not among them.
import { toast } from '@/components/ui/toast'
import { copyText } from '@/lib/clipboard'
import { askEnd, askName } from '@/lib/terminal-asks'
import { folderOf, namesOf } from '@/lib/terminal-names'
import { busyWith, terminalLamp, waitsForYou, type TerminalInfo } from '@/lib/terminals'
import { format } from './address'
import { MAX_BAR_VIEWS } from './bar-views'
import { shortcut } from './keys'
import { failed } from './new-workspace'
import type { PaletteData } from './palette-destinations'
import type { PaletteItem } from './palette-search'
import type { WorkbenchStore } from './store'
import { launchFrom, terminalFor, tileFor } from './terminal-for'
import { PRESETS, type TerminalViewDef } from './terminal-views'
import { terminalOf, tileId } from './tiles'

// PaletteAsk is what a command asks for in a dialog of its own: the name of a workspace or of a view.
export type PaletteAsk =
  | { kind: 'save' } // the page, as a workspace
  | { kind: 'workspace'; naming: { kind: 'blank' } | { kind: 'copy' | 'rename'; id: string } }
  | { kind: 'view'; view: TerminalViewDef | null } // null: a new one

type Command = Omit<PaletteItem, 'group'>

const doing = (commands: Command[]): PaletteItem[] => commands.map((command) => ({ group: 'Do', ...command }))

// pageCommands are those of the page shown, and the ones that make a page.
export function pageCommands(store: WorkbenchStore, ask: (about: PaletteAsk) => void): PaletteItem[] {
  const commands: Command[] = []
  const page = store.resolved?.page
  const here = format(store.address())
  if (!store.saved.readOnly) {
    commands.push({ id: 'command:new-workspace', title: 'New workspace…', icon: 'plus', words: 'make create blank page own', act: () => ask({ kind: 'workspace', naming: { kind: 'blank' } }) })
    const shown = store.workspaceShown()
    if (page && page.id !== 'workspaces') {
      commands.push({ id: 'command:save-page', title: 'Save this page as a workspace…', icon: 'save', words: 'keep arrangement layout', act: () => ask({ kind: 'save' }) })
    } else if (shown) {
      const name = store.workspaceName(shown)
      if (store.saved.get(shown)) {
        commands.push({ id: 'command:rename-workspace', title: `Rename ${name}…`, icon: 'kit:pencil', words: 'workspace name', act: () => ask({ kind: 'workspace', naming: { kind: 'rename', id: shown } }) })
        if (store.isChanged()) {
          commands.push({
            id: 'command:keep-workspace',
            title: `Keep ${name} as it is now`,
            icon: 'save',
            words: 'save workspace arrangement',
            act: () => void store.saveWorkspace().then(() => toast.add({ title: `${name} keeps this arrangement`, data: { lamp: 'green' } }), failed(`${name} was not saved`)),
          })
        }
      }
      commands.push({ id: 'command:copy-workspace', title: `Duplicate ${name}…`, icon: 'copy', words: 'workspace copy', act: () => ask({ kind: 'workspace', naming: { kind: 'copy', id: shown } }) })
    }
  }
  commands.push({ id: 'command:open-folder', title: 'Open a folder as a project…', icon: 'folder', words: 'add new repository', keys: shortcut({ kind: 'open-folder' }), act: () => store.setOpeningFolder(true) })
  if (store.canAddPanel()) {
    commands.push({ id: 'command:add-panel', title: 'Add a panel to this page…', icon: 'plus', words: 'open show view', act: () => store.setAdding(true) })
  }
  const full = !store.canAddBarView()
  commands.push({
    id: 'command:pin',
    title: 'Pin this page to the bar…',
    icon: 'pin',
    words: 'view own add',
    note: full ? { text: 'the bar is full' } : undefined,
    act: () => {
      if (full) toast.add({ title: `The bar holds ${MAX_BAR_VIEWS} views at most`, description: 'Take one off first, in its menu.', data: { lamp: 'hollow-amber' } })
      else store.setBarDialog({ mode: 'add', fromPage: true })
    },
  })
  commands.push({
    id: 'command:copy-address',
    title: 'Copy the address of this page',
    icon: 'link',
    words: 'link url',
    act: () =>
      void copyText(here).then(
        () => toast.add({ title: 'Address copied', description: here }),
        () => toast.add({ title: 'The address was not copied', description: here, data: { lamp: 'hollow-amber' } }),
      ),
  })
  return doing(commands)
}

// viewCommands are those of the Terminals views: the one shown can be renamed, copied and its tiles laid out.
export function viewCommands(store: WorkbenchStore, ask: (about: PaletteAsk) => void): PaletteItem[] {
  const commands: Command[] = [{ id: 'command:new-view', title: 'New view of terminals…', icon: 'plus', words: 'make create tiles', act: () => ask({ kind: 'view', view: null }) }]
  const view = store.resolved?.page.tiles ? store.terminalView() : null
  if (view) {
    commands.push(
      { id: 'command:rename-view', title: `Rename the view ${view.name}…`, icon: 'kit:pencil', words: 'terminals name', act: () => ask({ kind: 'view', view }) },
      { id: 'command:copy-view', title: `Duplicate the view ${view.name}`, icon: 'copy', words: 'terminals copy', act: () => store.duplicateTerminalView(view.id) },
    )
    if (store.tilesHere().length && !store.locked()) {
      for (const preset of PRESETS) {
        commands.push({ id: `command:tiles:${preset.id}`, title: `Lay the tiles out: ${preset.label.toLowerCase()}`, icon: preset.icon, words: `terminals arrange grid ${preset.id}`, act: () => store.tileAs(preset.id) })
      }
    }
  }
  return doing(commands)
}

// Openable is a harness of this machine, with the model that Settings has for it.
export interface Openable {
  id: string
  model: string
}

// terminalCommands open a harness in a terminal, in the folder that a new terminal opens in here, and name or end a
// terminal: the one of the tile in use first. usual is the harness to offer before anything is typed.
export function terminalCommands(store: WorkbenchStore, sessions: readonly TerminalInfo[], harnesses: readonly Openable[], usual: string | undefined, folder: string): PaletteItem[] {
  const dir = store.launchHere().dir ?? folder
  const commands: Command[] = harnesses.map(({ id, model }) => ({
    id: `command:open:${id}`,
    title: dir ? `Open ${id} in ${folderOf(dir)}` : `Open ${id}`,
    meta: model || undefined,
    icon: 'term',
    words: `new terminal session start harness ${dir}`,
    offer: id === usual ? OFFER.harness : undefined,
    beside: 'in the drawer',
    act: (beside) => void (beside ? terminalFor : tileFor)(store, launchFrom({ harness: id, dir, model })),
  }))
  const inUse = terminalOf(store.activePanel()?.id ?? '')
  for (const session of [...sessions].sort((a, b) => Number(b.id === inUse) - Number(a.id === inUse))) {
    const about = lineOf(session)
    commands.push(
      { id: `command:name:${session.id}`, title: 'Rename the terminal…', meta: about, icon: 'kit:pencil', words: 'name session', byName: true, act: () => askName(session) },
      {
        id: `command:end:${session.id}`,
        title: session.running ? (busyWith(session) ? 'End the terminal…' : 'End the terminal') : 'Take the terminal off the list',
        meta: about,
        icon: 'close',
        words: 'close kill stop session',
        byName: true,
        act: () => askEnd(session, () => store.tileEnded(tileId(session.id))),
      },
    )
  }
  return doing(commands)
}

const lineOf = (session: TerminalInfo) => {
  const { name, about } = namesOf(session)
  return `${name} · ${about}`
}

// OFFER is the place of a command among those offered before anything is typed; 0 also comes before the ones used last.
export const OFFER = { waiting: 0, forRun: 1, undo: 2, run: 3, terminal: 4, harness: 5 } as const

// terminalResults are the terminals as the palette lists them: what waits for the person first, those that ended last.
export function terminalResults(sessions: readonly TerminalInfo[]): PaletteData['terminals'] {
  const place = (session: TerminalInfo) => (waitsForYou(session) ? 0 : session.running ? 1 : 2)
  return [...sessions]
    .sort((a, b) => place(a) - place(b))
    .map((session) => {
      const { name, about, folder } = namesOf(session)
      const lamp = terminalLamp(session)
      return {
        id: session.id,
        name,
        about: about.endsWith(folder) ? about : `${about} · ${folder}`,
        lamp: lamp.state,
        running: session.running,
        asks: waitsForYou(session) ? lamp.word : undefined,
        words: [session.harness, session.runs, session.title, session.folder ?? session.dir].filter(Boolean).join(' '),
      }
    })
}
