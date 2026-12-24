// What an extension's open frame says of its own panel: a title, a badge and an unsaved mark for its tab
// (panel.set), the keys the page header draws while the page is about it (panel.actions), and what the
// command palette offers of it (commands.set). All of it goes when the frame closes.
import { useSyncExternalStore } from 'react'
import type { IconName } from '@/components/icons'
import type { MenuItem } from './extension-menu'

export interface HeaderKey {
  id: string
  title: string // its name, and its tooltip
  icon?: IconName
  label?: string // words beside the icon; without them the icon stands alone
  on?: boolean // a key that stays down: pressed or not
  disabled?: boolean
  primary?: boolean
  menu?: MenuItem[]
}

export interface FrameCommand {
  id: string
  title: string
}

export interface PanelFace {
  title?: string
  home?: boolean // there is something to go back to from what the title names: the extension's name is a key for it
  dirty?: boolean
  badge?: string
  keys: readonly HeaderKey[]
  commands: readonly FrameCommand[]
  extension: string // the extension's name, beside its commands
  press(key: string, item?: string, pasted?: Promise<string>): void // pasted: the clipboard's text, for a Paste of its menu
  run(command: string): void
  focus(): void // gives its page the keyboard
}

let faces: ReadonlyMap<string, PanelFace> = new Map() // as the pages say them
let shown = faces // as the app draws them
const stoodIn = new Set<string>() // the panels in whose place the app itself stands
const listeners = new Set<() => void>()

function set(next: ReadonlyMap<string, PanelFace>) {
  faces = next
  const drawn = ([panel, face]: [string, PanelFace]): [string, PanelFace] => [panel, stoodIn.has(panel) ? { ...face, keys: [], commands: [] } : face]
  shown = stoodIn.size ? new Map([...next].map(drawn)) : next
  for (const listener of [...listeners]) listener()
}

// standIn says that the app stands in the place of a panel's page, until what it answers is called: what the page offers
// can do nothing then, and is not there.
export function standIn(panel: string): () => void {
  stoodIn.add(panel)
  set(faces)
  return () => {
    stoodIn.delete(panel)
    set(faces)
  }
}

// setFace changes a panel's face, by the panel's id in the workbench.
export function setFace(panel: string, face: PanelFace) {
  set(new Map(faces).set(panel, face))
}

export function faceOf(panel: string): PanelFace | undefined {
  return faces.get(panel)
}

// someUnsaved is whether a page says of its panel that it is not saved.
export const someUnsaved = () => [...faces.values()].some((face) => face.dirty)

// clearFace takes the panel's face away, when it still is the one given.
export function clearFace(panel: string, face?: PanelFace) {
  if (!faces.has(panel) || (face && faces.get(panel) !== face)) return
  const next = new Map(faces)
  next.delete(panel)
  set(next)
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => listeners.delete(listener)
}

export function usePanelFace(panel: string | undefined): PanelFace | undefined {
  return useSyncExternalStore(subscribe, () => (panel ? shown.get(panel) : undefined))
}

export function usePanelFaces(): ReadonlyMap<string, PanelFace> {
  return useSyncExternalStore(subscribe, () => shown)
}
