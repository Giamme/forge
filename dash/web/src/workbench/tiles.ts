// Terminal tiles (Z20, contract 6): on the Terminals page each terminal is a panel instance,
// terminal:<id>, so a view tiles, splits, tabs, floats and pops out terminals as dockview does any
// panel. Terminals live in the app, not in the page: taking a tile off a view leaves its terminal
// running; ending a terminal is its own action, and asks first while it runs.
//
// A new tile takes half of the largest tile, along its longer side, while both halves keep the least size
// of a tile (320 by 160 px); past that it opens as a tab of the one in focus. A split goes where it was asked.
import { openHarness } from '@/lib/harnesses'
import { folderOf, modelOf } from '@/lib/terminal-names'
import { openTerminal, type TerminalInfo } from '@/lib/terminals'
import { instanceId, instanceOf } from './registry'

export const TILE_KIND = 'terminal'

// The least size of a tile, in the desk's pixels: of one that a new terminal makes on its own, and of one the
// user splits.
export const TILE_MIN = { width: 320, height: 160 } as const
export const SPLIT_MIN = { width: 200, height: 100 } as const

export type Split = 'right' | 'below' | 'within'

interface Size {
  width: number
  height: number
}

const fits = ({ width, height }: Size, split: 'right' | 'below', least: Size) =>
  split === 'right' ? width / 2 >= least.width && height >= least.height : height / 2 >= least.height && width >= least.width

// splitOf is where a new tile goes beside a tile of this size: along its longer side, else the other, while both
// halves keep the least size of a tile; a tab of it when neither does. One the user splits (prefer) goes the way
// they said while the halves are of any use, else the other way. A tile with no size yet (not laid out) splits as
// asked, else to the right.
export function splitOf(size: Size, prefer?: 'right' | 'below'): Split {
  const { width, height } = size
  if (width <= 0 && height <= 0) return prefer ?? 'right'
  const first = prefer ?? (width >= height ? 'right' : 'below')
  const order = [first, first === 'right' ? 'below' : 'right'] as const
  return order.find((split) => fits(size, split, prefer ? SPLIT_MIN : TILE_MIN)) ?? 'within'
}

// roomiest is the tile a new terminal takes half of: the largest one, or the one in focus when it is as large.
// None has room for two: null.
export function roomiest<T extends Size>(tiles: readonly T[], focused?: T): T | null {
  const area = (tile: T) => tile.width * tile.height
  const roomy = tiles.filter((tile) => splitOf(tile) !== 'within')
  const most = Math.max(...roomy.map(area))
  if (focused && roomy.includes(focused) && area(focused) >= most * 0.9) return focused
  return roomy.find((tile) => area(tile) === most) ?? null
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
  launch?: TerminalLaunch // how its terminal was started
}

// tileOf is the tile a panel is, or null for one that is neither.
export function tileOf(panel: string, title?: string, launch?: unknown): Tile | null {
  const terminal = terminalOf(panel)
  const task = taskOf(panel)
  return terminal || task ? { panel, title: title ?? task?.task ?? panel, terminal, task, ...(isLaunch(launch) ? { launch } : {}) } : null
}

// goneNames is what a tile is called whose terminal is gone: what ran in it, and in which folder.
export function goneNames(title: string, launch: unknown): { name: string; about: string } {
  const { harness, model, dir } = isLaunch(launch) ? launch : {}
  return { name: harness ? [harness, model].filter(Boolean).join(' · ') : title, about: dir ? folderOf(dir) : '' }
}

// TerminalLaunch is enough to start a tile's terminal again (after it ended, or the app restarted): a
// harness with its model, or with a session that it goes on with, or a command (none: the user's shell), in a folder. A
// tile keeps it in its parameters, so its view keeps it.
export interface TerminalLaunch {
  harness?: string // a harness's id
  model?: string // a registry alias
  session?: string // of the harness, by its id
  home?: string // the harness's own folder, where that session is kept in another than the usual one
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
    text('session') &&
    text('home') &&
    text('dir') &&
    text('title') &&
    (v.command === undefined || (Array.isArray(v.command) && v.command.every((part) => typeof part === 'string')))
  )
}

// launchOf is how a terminal was started, as far as the app says: its harness with its model, else its command (a
// harness that its shell runs is none of it).
export function launchOf(info: TerminalInfo): TerminalLaunch {
  const model = modelOf(info)
  const session = goneOnWith(info.command)
  if (info.harness && !info.runs) return { harness: info.harness, dir: info.dir, ...(session ? { session } : model ? { model } : {}) }
  return { command: info.command, dir: info.dir, title: info.title }
}

// goneOnWith is the session that the command of a harness goes on with: claude --resume ID, codex resume ID, pi --session ID
// (internal/harness/manager.go Resume).
const goneOnWith = (command: readonly string[]) => (command.length === 3 && /^((--)?resume|--session)$/.test(command[1]) ? command[2] : undefined)

// startTerminal starts a terminal from a launch record, at a size.
export function startTerminal(launch: TerminalLaunch, size: { cols?: number; rows?: number } = {}): Promise<TerminalInfo> {
  if (launch.harness) {
    const { dir, model, session, home } = launch
    return openHarness(launch.harness, { dir: dir || undefined, model: model || undefined, session, home, ...size })
  }
  return openTerminal({ ...size, ...(launch.command?.length ? { command: launch.command } : {}), ...(launch.dir ? { dir: launch.dir } : {}), ...(launch.title ? { title: launch.title } : {}) })
}

// ---- what the store knows of the terminal in a tile, told by the tile's tab, which follows it: what tells it from
// the others now (the panel's own title is the one it opened with), and the folder it is in. It is kept once the tile
// has closed, for the notice that says so.

export interface TileNow {
  name: string
  dir?: string
}

const now = new Map<string, TileNow>()

export function noteTile(panel: string, tile: TileNow) {
  now.set(panel, tile)
}

export function tileNow(panel: string): TileNow | undefined {
  return now.get(panel)
}

// nameOfPanel is what a panel is called in a notice or a menu.
export function nameOfPanel(panel: { id: string; title?: string }): string {
  return now.get(panel.id)?.name ?? panel.title ?? panel.id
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
