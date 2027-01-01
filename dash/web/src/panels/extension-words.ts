// An extension in words and in one icon, for the list of them all and for its own page: its state, where it
// comes from, what it adds to the app in one line, and each of its pieces with the place it shows in.
import type { LampState } from '@/components/forge/lamp'
import { piece } from '@/lib/extension-hidden'
import { roleOf, type Extension, type ExtensionSource, type ExtensionState, type ManifestPiece } from '@/lib/extensions'
import { regionOf } from '@/workbench/pages'
import { extensionPanelId, registry } from '@/workbench/registry'
import slots from '@/workbench/slots.json'

export const STATES: Record<ExtensionState, { lamp: LampState; word: string }> = {
  on: { lamp: 'green', word: 'on' },
  off: { lamp: 'off', word: 'off' },
  consent: { lamp: 'hollow-red', word: 'waits for your OK' },
  changed: { lamp: 'hollow-red', word: 'changed what it asks for' },
  problems: { lamp: 'red', word: 'has problems' },
  replaced: { lamp: 'off', word: 'stands back' },
}

export const SOURCES: { source: ExtensionSource; title: string }[] = [
  { source: 'dev', title: 'Being written' },
  { source: 'user', title: 'Yours' },
  { source: 'project', title: 'This project’s (.forge/extensions)' },
  { source: 'built-in', title: 'Built in' },
]

const TRUST: Record<Extension['trust'], string> = {
  'built-in': 'built in',
  index: 'from the index',
  folder: 'from a folder',
}

// trustOf is where it comes from: one added from a repository says so.
export const trustOf = (e: Extension) => (e.trust === 'folder' && e.origin ? 'from a repository' : TRUST[e.trust])

// waitsFor says that nothing of it runs until the user reads its card.
export const waitsForOk = (e: Extension) => e.state === 'consent' || e.state === 'changed'

// A piece of an extension, as "Where it shows" lists it.
export interface Piece {
  name: string // its name among the hidden pieces
  where: string
  kind: string // Tab, Command, Key...
  title: string
  slot: string
  opens?: string // the panel in the registry a press on Open shows
}

const WHERE: Record<ReturnType<typeof regionOf>, { where: string; slot: string }> = {
  main: { where: 'Its own page', slot: 'page' },
  detail: { where: 'The detail pane', slot: 'detail' },
  drawer: { where: 'The drawer', slot: 'drawer' },
  sidebar: { where: 'The Extensions sidebar', slot: 'sidebar' },
}

// SLOTS says where each slot of the app's own panels is, in words.
const SLOTS = new Map(slots.map((s) => [s.name, s.where]))
const KIND_WORDS: Record<ManifestPiece['kind'], string> = { key: 'Key', menu: 'Menu entry', mark: 'Mark', section: 'Section', provider: 'Found with @' }

// piecesOf is every piece an extension adds to the app: its app's tile on the bar, its panels, its chats, what
// it puts in the app's own panels, its commands and its workspaces.
export function piecesOf(e: Extension): Piece[] {
  const m = e.manifest
  if (!m) return []
  const tile: Piece[] = m.app ? [{ name: piece.bar, where: 'The bar', slot: 'bar', kind: 'Tile', title: m.app.title ?? e.name }] : []
  const panels = (m.panels ?? []).map((p): Piece => {
    const region = m.app?.detail?.includes(p.id) ? 'detail' : m.app?.drawer?.includes(p.id) ? 'drawer' : regionOf(roleOf(p))
    const mine = { name: piece.panel(p.id), title: p.title, opens: extensionPanelId(e.id, p.id) }
    if (region === 'main' && p.scope) return { ...mine, where: p.scope === 'project' ? 'A project page' : 'A run page', slot: `${p.scope}.tabs`, kind: 'Tab' }
    return { ...mine, ...WHERE[region], kind: region === 'main' ? (p.id === m.app?.open ? 'App' : 'Tab') : 'Panel' }
  })
  const chats = (m.chats ?? []).map((c): Piece => ({ name: piece.panel(c.id), ...WHERE[m.app?.drawer?.includes(c.id) ? 'drawer' : 'detail'], kind: 'Chat', title: c.title }))
  const inside = (m.pieces ?? []).map((p): Piece => ({ name: piece.piece(p.id), where: SLOTS.get(p.slot) ?? p.slot, slot: p.slot, kind: KIND_WORDS[p.kind], title: p.title }))
  const commands = (m.commands ?? []).map((c): Piece => ({ name: piece.command(c.id), where: 'The palette', slot: 'command', kind: 'Command', title: `${c.title}${c.keys ? ` (${c.keys})` : ''}` }))
  const workspaces = (m.layouts ?? []).map((path, i): Piece => ({
    name: piece.workspace(path),
    where: 'Workspaces',
    slot: 'workspace',
    kind: 'Workspace',
    title: registry.layout(`x-${e.id}-${i + 1}`)?.name ?? path,
  }))
  return [...tile, ...panels, ...chats, ...inside, ...commands, ...workspaces]
}

// opensOn is the piece a press on Open shows of an extension that is no app of its own: its first panel that is
// no tab of a project's or a run's page, and that is not hidden.
export function opensOn(e: Extension): Piece | undefined {
  if (e.state !== 'on' || e.manifest?.app) return undefined
  return piecesOf(e).find((p) => p.opens && !p.slot.endsWith('.tabs') && registry.get(p.opens))
}

const count = (n: number, one: string, many = `${one}s`) => (n ? `${n} ${n === 1 ? one : many}` : '')

// addsLine is what it adds, counted, for its row in the list: "a page of its own, 1 chat, 24 tools for your AI".
export function addsLine(e: Extension): string {
  const m = e.manifest
  if (!m) return ''
  const main = (m.panels ?? []).filter((p) => !m.app?.detail?.includes(p.id) && !m.app?.drawer?.includes(p.id) && regionOf(roleOf(p)) === 'main')
  const tabs = (scope: 'project' | 'run') => count(main.filter((p) => p.scope === scope).length, `tab on ${scope} pages`, `tabs on ${scope} pages`)
  return [
    m.app ? 'an app of its own' : '',
    tabs('run'),
    tabs('project'),
    count(main.filter((p) => !p.scope && p.id !== m.app?.open).length, 'page of its own', 'pages of its own'),
    count(m.chats?.length ?? 0, 'chat'),
    count(m.pieces?.length ?? 0, 'piece in Forge’s panels', 'pieces in Forge’s panels'),
    count(m.commands?.length ?? 0, 'command'),
    count(m.layouts?.length ?? 0, 'workspace'),
    count(Object.keys(m.tools ?? {}).length, 'tool for your AI', 'tools for your AI'),
  ]
    .filter(Boolean)
    .join(' · ')
}
