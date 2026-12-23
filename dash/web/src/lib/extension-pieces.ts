// The pieces extensions add to the app's own panels (Contract 10): a key, an entry of a menu, a mark, a
// section, something a composer can attach. A piece names a slot; the app draws it there with its own
// components (workbench/Pieces.tsx), after its own controls, and never in their place. Which slots there
// are, the kinds each takes and the context it gives is workbench/slots.json, which the app's server holds
// manifests to (internal/extensions/apps.go).
import type { IconName } from '@/components/icons'
import { isHidden, piece as named } from './extension-hidden'
import { iconOf } from './extension-icons'
import type { Extension, ManifestPiece } from './extensions'
import { repoOf, type RunSummary, type Task } from './forge'
import { fpOf, summaryOf, type Finding } from './projects'
import { runTitle } from './runview'
import { runState, type Stated } from './status'

export type PieceKind = ManifestPiece['kind']

export type SlotName =
  | 'app.header'
  | 'runs.row'
  | 'run.header'
  | 'run.sections'
  | 'task.row'
  | 'task.actions'
  | 'needs-you.item'
  | 'finding.row'
  | 'project.row'
  | 'project.sections'
  | 'diff.toolbar'
  | 'composer'

// SlotContext is what a slot is about: texts by name, empty where there is none.
export type SlotContext = Readonly<Record<string, string>>

export interface Piece {
  id: string // <the extension's id>/<the piece's>
  piece: string // its id in the manifest
  extension: string // the extension's id
  extensionKey: string
  extensionName: string
  slot: string
  kind: PieceKind
  title: string
  icon?: IconName
  when: Readonly<Record<string, string>>
  act?: { action: string; fields: Readonly<Record<string, string>> }
  open?: string // a panel or chat of the extension, by its id there
  state: boolean // the extension's background page says what it shows (piece.state)
  src?: string // the page of a section, or of the panel a provider opens
  host?: string // the name that page may come from (lib/frame-names.ts)
  capabilities?: readonly string[] // what that page may use
  height?: number // a section's, when its manifest fixes one
}

// piecesOf is what an extension that is on adds to the app's panels, without what the user hid and what
// would open a panel the user hid.
export function piecesOf(e: Extension): Piece[] {
  const m = e.manifest
  if (e.state !== 'on' || !m || !e.frame) return []
  const shown = (id: string) => !isHidden(e.id, named.panel(id))
  return (m.pieces ?? []).flatMap((p): Piece[] => {
    if (isHidden(e.id, named.piece(p.id)) || (p.open && !shown(p.open))) return []
    const page = p.kind === 'section' ? p.page : p.kind === 'provider' ? m.panels?.find((panel) => panel.id === p.open)?.page : undefined
    if ((p.kind === 'section' || p.kind === 'provider') && !page) return []
    return [
      {
        id: `${e.id}/${p.id}`,
        piece: p.id,
        extension: e.id,
        extensionKey: e.key,
        extensionName: e.name,
        slot: p.slot,
        kind: p.kind,
        title: p.title,
        icon: iconOf(p.icon, e.frame),
        when: p.when ?? {},
        act: p.act ? { action: p.act, fields: p.fields ?? {} } : undefined,
        open: p.open,
        state: p.kind === 'mark' || !!p.state,
        src: page ? e.frame + page : undefined,
        host: e.host,
        capabilities: page ? m.capabilities : undefined,
        height: p.height,
      },
    ]
  })
}

// fits says whether a piece shows in its slot now: every value its when names is the context's.
export function fits(piece: Piece, context: SlotContext): boolean {
  return Object.entries(piece.when).every(([name, value]) => (context[name] ?? '') === value)
}

// filled are an action's fields for a slot's context: {context.<name>} is the slot's value.
export function filled(fields: Readonly<Record<string, string>>, context: SlotContext): Record<string, string> {
  return Object.fromEntries(Object.entries(fields).map(([name, value]) => [name, value.replace(/\{context\.([a-z][a-z0-9_]*)\}/g, (_all, key: string) => context[key] ?? '')]))
}

// KEYS is how many keys of one extension a slot shows; the rest are in its More menu.
const KEYS = 2

// share says which of a slot's pieces stand as keys there, and which are entries of its More menu: what an
// extension has past its second key, and its menu entries.
export function share<T extends { piece: Piece }>(shown: readonly T[]): { keys: T[]; more: T[] } {
  const count = new Map<string, number>()
  const keys: T[] = []
  const more: T[] = []
  for (const one of shown) {
    const { kind, extension } = one.piece
    if (kind === 'menu') more.push(one)
    if (kind !== 'key' && kind !== 'provider') continue
    const n = (count.get(extension) ?? 0) + 1
    count.set(extension, n)
    ;(n > KEYS ? more : keys).push(one)
  }
  return { keys, more }
}

// ---- the contexts

const MOST = 2000 // characters of a value: a goal can be a page long

type InRepo = Parameters<typeof repoOf>[0]
type RunFacts = InRepo & Stated & Pick<RunSummary, 'key' | 'kind' | 'run_id' | 'goal' | 'repo_branch'>

// aboutRun is the context of a run: branch is the one its work lands on, which only a plan's run has, and
// base the one its repository was on when it started.
export function aboutRun(run: RunFacts): SlotContext {
  return {
    project: repoOf(run) ?? '',
    run: run.key,
    status: runState(run),
    branch: run.kind === 'plan' && run.run_id ? `forge/${run.run_id}-integration` : '',
    base: run.repo_branch ?? '',
    goal: runTitle(run).slice(0, MOST),
  }
}

// aboutTask is the context of a task of a run: status is forge's own word for it, such as RUNNING or MERGED.
export function aboutTask(project: string, run: string, task: Pick<Task, 'id' | 'status'>): SlotContext {
  return { project, run, task: task.id, status: task.status }
}

export function aboutFinding(project: string, finding: Finding): SlotContext {
  return {
    project,
    finding: fpOf(finding) ?? '',
    title: summaryOf(finding).slice(0, MOST),
    severity: finding.severity ?? '',
    file: finding.location ?? '',
    status: finding.status,
  }
}

export const aboutProject = (root: string): SlotContext => ({ project: root })
