// The pieces of extensions the user hid in "Where it shows" (Z17): by extension id, each piece named
// 'panel:<id>', 'command:<id>', 'workspace:<file>', 'piece:<id>' (what it adds to one of the app's own
// panels) or 'bar' (an app's tile on the bar). A hidden piece stays out of the registry, so it has no tab,
// no palette entry, no sidebar row, no workspace and no place in a panel; the rest of its extension runs as
// before (an app without its tile keeps its page). Kept in the app's settings
// under HIDDEN_KEY.
import { own } from './own'

export const HIDDEN_KEY = 'extensions.hidden'

export type HiddenPieces = Record<string, string[]>

export const isHiddenPieces = (value: unknown): value is HiddenPieces =>
  !!value && typeof value === 'object' && !Array.isArray(value) && Object.values(value).every((v) => Array.isArray(v) && v.every((p) => typeof p === 'string'))

export const piece = {
  panel: (id: string) => `panel:${id}`,
  command: (id: string) => `command:${id}`,
  workspace: (file: string) => `workspace:${file}`,
  piece: (id: string) => `piece:${id}`,
  bar: 'bar',
}

let hidden: HiddenPieces = {}

// setHidden is what the settings say now; it answers whether that changed anything.
export function setHidden(next: HiddenPieces): boolean {
  if (JSON.stringify(next) === JSON.stringify(hidden)) return false
  hidden = next
  return true
}

// isHidden says whether the user hid an extension's piece.
export function isHidden(extension: string, name: string, from: HiddenPieces = hidden): boolean {
  return own(from, extension)?.includes(name) ?? false
}

// withPiece is the settings' value with a piece hidden or shown again.
export function withPiece(from: HiddenPieces, extension: string, name: string, shown: boolean): HiddenPieces {
  const rest = (own(from, extension) ?? []).filter((p) => p !== name)
  const mine = shown ? rest : [...rest, name]
  const next = { ...from }
  if (mine.length) next[extension] = mine
  else delete next[extension]
  return next
}
