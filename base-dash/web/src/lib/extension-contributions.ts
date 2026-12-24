// What an extension adds to the app besides its panels (X8, Contract 1): palette commands that open one
// of its panels or act one of its actions with fixed fields, a key for a command (never one of the
// app's), and layouts, which are workspaces, in the app's layout export format. They come and go with the
// extension: only one that is on adds anything.
import { useSyncExternalStore } from 'react'
import type { SerializedDockview } from 'dockview-react'
import type { IconName } from '@/components/icons'
import { describe, takenByApp, type Chord } from '@/workbench/keys'
import { registry, extensionPanelId } from '@/workbench/registry'
import { PANELS_VERSION, readLayoutFile } from '@/workbench/saved-layouts'
import { again, NO_ANSWER } from './again'
import { methodDef } from './bridge-api'
import { isHidden, piece } from './extension-hidden'
import { extensionIcon, iconOf } from './extension-icons'
import type { Extension } from './extensions'
import { own } from './own'

export interface ExtensionCommand {
  id: string // ext:<extension>:<command>
  title: string
  extension: string // its name, shown beside the title
  extensionKey: string
  icon: IconName // of the panel it opens, else the extension's
  open?: string // the panel's id in the workbench
  begin?: { panel: string; context: Record<string, string | number | boolean> } // what its page is told as it opens: the panel's id in the extension
  needs?: 'project' // offered only while a project is picked
  act?: { action: string; fields: Record<string, string> }
  chord?: Chord
  keys?: string // the chord as the app writes it
}

export interface ExtensionLayout {
  id: string // x-<extension>-<n>
  name: string
  extension: string
  panels: number
  arrangement: SerializedDockview
}

// A key an extension asks for, and why it was not given, for its Problems.
export interface KeyProblem {
  command: string
  keys: string
  problem: string
}

const MODIFIERS: Record<string, 'ctrl' | 'alt' | 'shift'> = {
  ctrl: 'ctrl',
  control: 'ctrl',
  cmd: 'ctrl',
  command: 'ctrl',
  mod: 'ctrl',
  meta: 'ctrl',
  alt: 'alt',
  option: 'alt',
  opt: 'alt',
  shift: 'shift',
}

// parseChord reads a key as a manifest writes it ("Alt+Shift+G", "Ctrl Alt 7"). It takes Alt, with
// Shift or Ctrl: the browser and the app keep the rest, and a key without Alt would take typing.
export function parseChord(text: string): Chord | string {
  const parts = text
    .split(/[+\s]+/)
    .map((p) => p.trim())
    .filter(Boolean)
  const key = parts.pop()
  const chord: Chord = { code: '' }
  for (const part of parts) {
    const modifier = own(MODIFIERS, part.toLowerCase())
    if (!modifier) return `“${part}” is not a modifier: write Ctrl, Alt or Shift`
    chord[modifier] = true
  }
  if (!key) return 'it names no key'
  if (/^[a-z]$/i.test(key)) chord.code = `Key${key.toUpperCase()}`
  else if (/^[0-9]$/.test(key)) chord.code = `Digit${key}`
  else return `“${key}” is not a key an extension may take: a letter or a digit`
  if (!chord.alt || !(chord.shift || chord.ctrl)) return 'a key of an extension takes Alt, with Shift or Ctrl'
  if (takenByApp(chord)) return `${describe(chord, false)} is the app’s own`
  return chord
}

// actsNow says whether the app runs actions yet: act is answered once its issue is done.
function actsNow(): boolean {
  const act = methodDef('act')
  return !!act && !act.later
}

// commandsOf is an extension's palette commands, with the keys it may have and the problems of the
// ones it may not; taken holds the keys of the extensions before it.
export function commandsOf(e: Extension, taken: Map<string, string>): { commands: ExtensionCommand[]; problems: KeyProblem[] } {
  const commands: ExtensionCommand[] = []
  const problems: KeyProblem[] = []
  if (e.state !== 'on' || !e.manifest) return { commands, problems }
  // A command that opens a panel the user hid goes with it.
  const panels = new Set((e.manifest.panels ?? []).filter((p) => !isHidden(e.id, piece.panel(p.id))).map((p) => p.id))
  for (const c of e.manifest.commands ?? []) {
    if (isHidden(e.id, piece.command(c.id))) continue
    const opens = e.manifest.panels?.find((p) => p.id === c.open)
    const icon = iconOf(opens?.icon, e.frame) ?? extensionIcon(e)
    const command: ExtensionCommand = { id: `ext:${e.id}:${c.id}`, title: c.title, extension: e.name, extensionKey: e.key, icon }
    if (c.needs) command.needs = c.needs
    if (c.open && panels.has(c.open)) {
      command.open = extensionPanelId(e.id, c.open)
      if (c.context) command.begin = { panel: c.open, context: c.context }
    } else if (c.act && e.manifest.actions?.[c.act] && actsNow()) command.act = { action: c.act, fields: { ...(c.fields ?? {}) } }
    else continue
    if (c.keys) {
      const chord = parseChord(c.keys)
      const name = typeof chord === 'string' ? '' : describe(chord, false)
      if (typeof chord === 'string') problems.push({ command: c.title, keys: c.keys, problem: chord })
      else if (taken.has(name)) problems.push({ command: c.title, keys: c.keys, problem: `${name} is ${taken.get(name)}’s already` })
      else {
        taken.set(name, e.name)
        command.chord = chord
        command.keys = describe(chord)
      }
    }
    commands.push(command)
  }
  return { commands, problems }
}

// Layout files read, by extension key, hash and file: read again only when the extension's files change.
const read = new Map<string, Promise<ExtensionLayout | string>>()

async function readLayout(e: Extension, path: string, index: number): Promise<ExtensionLayout | string> {
  const cacheKey = `${e.key}\n${e.hash}\n${path}`
  let found = read.get(cacheKey)
  if (!found) {
    found = (async () => {
      const response = await again(() => fetch(`${e.frame}${path}`, { headers: { Accept: 'application/json' } }))
      if (!response.ok) return `${path} did not load (${response.status})`
      const file = readLayoutFile(await response.text())
      if (typeof file === 'string') return `${path}: ${file}`
      return { id: `x-${e.id}-${index + 1}`, name: file.name, extension: e.name, panels: PANELS_VERSION, arrangement: file.arrangement }
    })().catch(() => {
      read.delete(cacheKey)
      return `${path} did not load: ${NO_ANSWER}`
    })
    read.set(cacheKey, found)
  }
  return found
}

// layoutProblems are what went wrong reading each extension's layouts, by its key.
const layoutProblems = new Map<string, string[]>()
const keyProblems = new Map<string, KeyProblem[]>()
const takeInProblems = new Map<string, string[]>()

export interface ContributionProblems {
  keys: KeyProblem[]
  layouts: string[]
  takenIn: string[] // what it adds that the app stumbled over
}

export function problemsOf(key: string): ContributionProblems {
  return { keys: keyProblems.get(key) ?? [], layouts: layoutProblems.get(key) ?? [], takenIn: takeInProblems.get(key) ?? [] }
}

// takeIn reads something an extension adds. One the app stumbles over adds none of it, and says so on its page:
// the app and every other extension go on.
export function takeIn<T>(e: Extension, what: string, read: () => T, none: T): T {
  try {
    return read()
  } catch (error) {
    console.error(`The app could not take in ${what} of the extension ${e.id}.`, error)
    takeInProblems.set(e.key, [...(takeInProblems.get(e.key) ?? []), `The app could not take in ${what}: ${error instanceof Error ? error.message : String(error)}`])
    return none
  }
}

// takenAnew forgets what the app stumbled over: the list is read again from the start.
export function takenAnew() {
  takeInProblems.clear()
}

// Each sync tells the registry's listeners; seen counts them, so a render reads problemsOf again.
let seen = 0
const counted = () => seen

// useContributionProblems is problemsOf(key), kept current.
export function useContributionProblems(key: string): ContributionProblems {
  useSyncExternalStore(subscribeCounting, counted)
  return problemsOf(key)
}

function subscribeCounting(listener: () => void) {
  return registry.subscribe(() => {
    seen++
    listener()
  })
}

let generation = 0

// syncContributions puts the commands and layouts of the extensions that are on in the registry, and
// takes out the rest. Layout files are read in the background; a later list wins over an earlier one.
// complete: the list is whole, so once its layouts are read, so is the registry.
export function syncContributions(list: readonly Extension[], complete = true) {
  const now = ++generation
  const taken = new Map<string, string>()
  const on = list.filter((e) => e.state === 'on' && e.manifest && e.frame)
  keyProblems.clear()
  const commands: ExtensionCommand[] = []
  for (const e of on) {
    const got = takeIn(e, 'its commands', () => commandsOf(e, taken), { commands: [], problems: [] })
    commands.push(...got.commands)
    if (got.problems.length) keyProblems.set(e.key, got.problems)
  }
  registry.setCommands(commands)
  void Promise.all(
    on.map(async (e) => {
      // A workspace keeps its number when one before it is hidden.
      const results = await Promise.all((e.manifest!.layouts ?? []).map((path, i) => (isHidden(e.id, piece.workspace(path)) ? null : readLayout(e, path, i))))
      return { e, results: results.filter((r) => r !== null) }
    }),
  ).then((all) => {
    if (now !== generation) return
    layoutProblems.clear()
    const layouts: ExtensionLayout[] = []
    for (const { e, results } of all) {
      const problems = results.filter((r): r is string => typeof r === 'string')
      if (problems.length) layoutProblems.set(e.key, problems)
      layouts.push(...results.filter((r): r is ExtensionLayout => typeof r !== 'string'))
    }
    registry.setLayouts(layouts, complete)
  })
}
