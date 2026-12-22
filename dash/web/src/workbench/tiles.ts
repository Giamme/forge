// Terminal tiles (Z20, contract 6): on the Terminals page each terminal is a panel instance,
// terminal:<id>, so a view tiles, splits, tabs, floats and pops out terminals as dockview does any
// panel. Terminals live in the app, not in the page: taking a tile off a view leaves its terminal
// running; ending a terminal is its own action, and asks first while it runs.
//
// A new tile takes half of the tile it opens beside, along its longer side, while both halves keep
// the least size of a tile (320 by 160 px); past that it opens as a tab of that tile.
import { openHarness } from '@/lib/harnesses'
import { openTerminal, type TerminalInfo } from '@/lib/terminals'
import { instanceId, instanceOf } from './registry'

export const TILE_KIND = 'terminal'

// The least size of a tile, in the desk's pixels.
export const TILE_MIN = { width: 320, height: 160 } as const

export type Split = 'right' | 'below' | 'within'

// splitOf is where a new tile goes beside a tile of this size: prefer, when asked and it fits, else
// along the longer side, else the other; a tab of it when neither keeps the least size. A tile with no
// size yet (not laid out) splits as asked, else to the right.
export function splitOf(size: { width: number; height: number }, prefer?: 'right' | 'below'): Split {
  const { width, height } = size
  if (width <= 0 && height <= 0) return prefer ?? 'right'
  const fits = (split: 'right' | 'below') =>
    split === 'right' ? width / 2 >= TILE_MIN.width && height >= TILE_MIN.height : height / 2 >= TILE_MIN.height && width >= TILE_MIN.width
  if (prefer) return fits(prefer) ? prefer : 'within'
  const order: ('right' | 'below')[] = width >= height ? ['right', 'below'] : ['below', 'right']
  return order.find(fits) ?? 'within'
}

// tileId is the panel that shows a terminal as a tile.
export function tileId(terminal: string): string {
  return instanceId(TILE_KIND, terminal)
}

// terminalOf is the terminal a tile shows, or null for a panel that is no tile.
export function terminalOf(panel: string): string | null {
  const instance = instanceOf(panel)
  return instance?.kind === TILE_KIND ? instance.key : null
}

export const isTile = (panel: string) => terminalOf(panel) !== null

// A task's session as a tile (Z22): task-session:<run>.<task>. A run's key has no dot.
export const TASK_KIND = 'task-session'

export function taskTileId(run: string, task: string): string {
  return instanceId(TASK_KIND, `${run}.${task}`)
}

// taskOf is the run and task a task tile shows, or null for a panel that is no task tile.
export function taskOf(panel: string): { run: string; task: string } | null {
  const instance = instanceOf(panel)
  if (instance?.kind !== TASK_KIND) return null
  const dot = instance.key.indexOf('.')
  return dot > 0 && dot < instance.key.length - 1 ? { run: instance.key.slice(0, dot), task: instance.key.slice(dot + 1) } : null
}

// Tile is a tile of a Terminals view: a terminal, or the session of a task of the run the view follows.
export interface Tile {
  panel: string
  title: string
  terminal: string | null
  task: { run: string; task: string } | null
}

// tileOf is the tile a panel is, or null for one that is neither.
export function tileOf(panel: string, title?: string): Tile | null {
  const terminal = terminalOf(panel)
  const task = taskOf(panel)
  return terminal || task ? { panel, title: title ?? task?.task ?? panel, terminal, task } : null
}

// TerminalLaunch is enough to start a tile's terminal again (after it ended, or the app restarted): a
// harness with its model, or a command (none: the user's shell), in a folder. A tile keeps it in its
// parameters, so its view keeps it.
export interface TerminalLaunch {
  harness?: string // a harness's id
  model?: string // a registry alias
  command?: string[]
  dir?: string
  title?: string
}

export function isLaunch(value: unknown): value is TerminalLaunch {
  if (!value || typeof value !== 'object' || Array.isArray(value)) return false
  const v = value as Record<string, unknown>
  const text = (key: string) => v[key] === undefined || typeof v[key] === 'string'
  return (
    text('harness') &&
    text('model') &&
    text('dir') &&
    text('title') &&
    (v.command === undefined || (Array.isArray(v.command) && v.command.every((part) => typeof part === 'string')))
  )
}

// launchOf is how a terminal was started, as far as the app says: its harness, else its command.
export function launchOf(info: TerminalInfo): TerminalLaunch {
  if (info.harness) return { harness: info.harness, dir: info.dir }
  return { command: info.command, dir: info.dir, title: info.title }
}

// startTerminal starts a terminal from a launch record, at a size.
export function startTerminal(launch: TerminalLaunch, size: { cols?: number; rows?: number } = {}): Promise<TerminalInfo> {
  if (launch.harness) return openHarness(launch.harness, { dir: launch.dir || undefined, model: launch.model || undefined, ...size })
  return openTerminal({ ...size, ...(launch.command?.length ? { command: launch.command } : {}), ...(launch.dir ? { dir: launch.dir } : {}), ...(launch.title ? { title: launch.title } : {}) })
}

// metaOf is what a tile's header says beside its name: the harness, else the folder it runs in.
export function metaOf(info: Pick<TerminalInfo, 'harness' | 'dir'>): string {
  const folder = info.dir.replace(/[/\\]+$/, '').split(/[/\\]/).pop() || info.dir
  return info.harness ? `${info.harness} · ${folder}` : folder
}

// ---- ending a terminal from its tile's menu: the tile asks first

const END = 'forge:end-terminal'

export function askToEnd(panel: string) {
  window.dispatchEvent(new CustomEvent(END, { detail: panel }))
}

export function onAskToEnd(panel: string, listener: () => void): () => void {
  const handle = (event: Event) => {
    if ((event as CustomEvent<string>).detail === panel) listener()
  }
  window.addEventListener(END, handle)
  return () => window.removeEventListener(END, handle)
}

// ---- a session dragged from the sidebar onto the view: dockview asks whether to take it
// (onUnhandledDragOver) and says where it landed (onDidDrop); the store tiles it there.

export const SESSION_DRAG_TYPE = 'application/x-forge-terminal'

let draggedInfo: TerminalInfo | null = null

export function startSessionDrag(info: TerminalInfo) {
  draggedInfo = info
}

export function endSessionDrag() {
  draggedInfo = null
}

export function draggedSession(): TerminalInfo | null {
  return draggedInfo
}

export function isSessionDrag(event: DragEvent | PointerEvent): boolean {
  return !!draggedInfo && 'dataTransfer' in event && !!event.dataTransfer?.types.includes(SESSION_DRAG_TYPE)
}
