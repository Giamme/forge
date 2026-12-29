// Quit, the start of the app again, and the first close of the desktop window (workbench/Quit.tsx shows the questions).
import { useSyncExternalStore } from 'react'
import type { LampState } from '@/components/forge/states'
import { unanswered } from './again'
import { api } from './api'
import { whyGone } from './app-gone'
import { lastWords } from './bridge-host'
import { tellWindow, windowCommand } from './desktop'
import type { Job } from './jobs'
import { useSocketState } from './live'
import type { PanelFace } from './panel-face'
import { usePref, usePrefsLoaded } from './prefs'
import { namesOf } from './terminal-names'
import { busyWith, terminalLamp, type TerminalInfo } from './terminals'

// The setting that says the first close of the window was explained.
export const CLOSE_NOTICED_KEY = 'app.close-noticed'

export type Asked = 'quit' | 'close' | 'start-again' | null
let asked: Asked = null
let commands: readonly string[] = [] // that the app ran for the person as it was asked
let brought = '' // the version of the Forge that is to start, by the update that has just ended
const listeners = new Set<() => void>()
export function setAsked(next: Asked, atWork: readonly string[] = []) {
  asked = next
  if (next) commands = atWork
  for (const listener of listeners) listener()
}

// askQuit opens the Quit question, once it is known what would end with the app.
export async function askQuit() {
  setAsked('quit', await commandsAtWork())
}

// askStartAgain opens the question of whether the app may start again, for the Forge that came while it ran. Which one that is the
// app says itself, a moment after an update that brought it.
export async function askStartAgain(version = '') {
  brought = version
  setAsked('start-again', await commandsAtWork())
}

const PATIENCE = 1_000 // ms: an app that does not answer can be ended too

// commandsAtWork are the commands that the app runs for the person now, such as the update of an agent.
export async function commandsAtWork(): Promise<string[]> {
  const late = new Promise<null>((resolve) => setTimeout(() => resolve(null), PATIENCE))
  const health = await Promise.race([api.get<{ commands?: unknown }>('/app/health').catch(() => null), late])
  return Array.isArray(health?.commands) ? health.commands.filter((line) => typeof line === 'string') : []
}

const LIMIT = 10_000 // ms for the app's word that it ends

// stopApp ends the app. The pages of the extensions write first what the person did last in them.
export async function stopApp() {
  await lastWords()
  const late = new Promise((_, reject) => setTimeout(() => reject(new Error('the app does not answer')), LIMIT))
  await Promise.race([api.post('/app/shutdown', {}).catch(endedAlready), late])
}

// endApp ends the app, and its window with it.
export async function endApp() {
  await stopApp()
  tellWindow('quit')
}

// endedAlready lets an app be that is there no more, as after `forge dash stop` in a shell. The word alone can get lost, too.
async function endedAlready(error: unknown) {
  if (!unanswered(error) || (await whyGone()) !== 'stopped') throw error
}

// Ends is one thing that the end of the app would break off.
export interface Ends {
  id: string
  name: string
  about?: string // what it is about, or whose it is
  code?: boolean // its name is a command
  lamp: LampState
  word: string // its state
}

// whatEnds is all of that: what runs in the terminals, the commands of the app, the job of an extension, and the pages that
// are not saved. forge's runs and the chats are not among it, which run outside the app, nor is a shell at its prompt. Where
// nobody can tell whether a shell is at its prompt (blind), it counts too.
export function whatEnds(sessions: readonly TerminalInfo[], atWork: readonly string[], job: Job | null, unsaved: readonly PanelFace[], blind = false): Ends[] {
  return [
    ...unsaved.map((face, i) => ({ id: `page ${i}`, name: face.title ?? face.extension, about: face.title && face.extension, lamp: 'hollow-amber' as const, word: 'not saved' })),
    ...sessions.filter((session) => blind || busyWith(session)).map((session) => {
      const { name, about } = namesOf(session)
      const { state, word } = terminalLamp(session)
      return { id: session.id, name, about, lamp: state, word }
    }),
    ...atWork.map((line, i) => ({ id: `command ${i}`, name: line, code: true, lamp: 'amber' as const, word: 'at work' })),
    ...(job ? [{ id: job.id, name: job.title, about: job.name, lamp: 'amber' as const, word: 'at work' }] : []),
  ]
}

// useCloseWindow is what the window's close key does: the first time, it says that the app keeps
// running and offers Quit; afterwards it closes the window. It closes it at once, too, while nobody knows whether that
// was said (the settings are still on their way) or whether the app runs at all (it does not answer).
export function useCloseWindow(): () => void {
  const [noticed] = usePref(CLOSE_NOTICED_KEY, false, (v): v is boolean => typeof v === 'boolean')
  const loaded = usePrefsLoaded()
  const connection = useSocketState()
  return () => (noticed || !loaded || connection !== 'open' ? windowCommand('close') : setAsked('close'))
}

// terminalWords names the running terminals: "2 terminals (claude, bash)".
export function terminalWords(sessions: TerminalInfo[]): string {
  const names = sessions.map((s) => s.title || s.command[0] || 'a shell')
  const shown = names.length > 4 ? [...names.slice(0, 4), `${names.length - 4} more`] : names
  return `${sessions.length === 1 ? '1 terminal' : `${sessions.length} terminals`} (${shown.join(', ')})`
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

// useAsked is which question is open, if any.
export function useAsked(): Asked {
  return useSyncExternalStore(subscribe, () => asked)
}

// useBrought is the version that the update before the question brought, or ''.
export function useBrought(): string {
  return useSyncExternalStore(subscribe, () => brought)
}

// useCommandsAtWork are the commands that ran as Quit was asked.
export function useCommandsAtWork(): readonly string[] {
  return useSyncExternalStore(subscribe, () => commands)
}
