// What forge keeps in files, and other programs change too: its settings, profiles, agents and skills, which a person
// also edits in a terminal or an editor, and the harnesses they install there. Nothing tells the app of it. So what shows
// them looks again when it opens, when the person comes back to it (the window is in front again, or the keys left a
// terminal of the app), a moment after a line was entered in such a terminal, and after each change that the app made.
// What it showed before stays on screen meanwhile.
import { useEffect, useEffectEvent } from 'react'
import type { Live } from './forgedata'
import { useForgeData, useRead } from './live'
import type { Shape } from './shape'

// An answer asked for less than this ago, in ms, is new enough for a person who comes back.
export const YOUNG = 2000
// After a change, how long the panel that asked for it has to read again by itself, in ms: it is not read twice then.
const OWN = 50
// How long a command entered in a terminal of the app has to change something, in ms.
export const RAN = 1000

type Look = (since: number) => void // since: an answer asked for then (epoch ms) or later is new enough

const looks = new Set<Look>()

function tell(since: number) {
  for (const look of [...looks]) look(since)
}

function tellSeen(since: number) {
  if (document.visibilityState !== 'hidden') tell(since)
}

const cameBack = () => tellSeen(Date.now() - YOUNG)

const inTerminal = (target: EventTarget | null) => target instanceof Element && target.closest('.xterm') !== null

function leftTerminal(event: FocusEvent) {
  if (inTerminal(event.target) && !inTerminal(event.relatedTarget)) cameBack()
}

let ran: ReturnType<typeof setTimeout> | undefined

function entered(event: KeyboardEvent) {
  if (event.key !== 'Enter' || !inTerminal(event.target)) return
  const since = Date.now() // what was read before the line ran is old, however new it is
  clearTimeout(ran)
  ran = setTimeout(() => tellSeen(since), RAN)
}

// onComeBack calls look each time the person comes back, and after a change of the app's own. What it returns ends that.
export function onComeBack(look: Look): () => void {
  if (looks.size === 0) {
    document.addEventListener('keydown', entered, true) // xterm.js keeps its keys from going further
    window.addEventListener('focus', cameBack)
    document.addEventListener('visibilitychange', cameBack)
    document.addEventListener('focusout', leftTerminal)
  }
  looks.add(look)
  return () => {
    looks.delete(look)
    if (looks.size > 0) return
    clearTimeout(ran)
    document.removeEventListener('keydown', entered, true)
    window.removeEventListener('focus', cameBack)
    document.removeEventListener('visibilitychange', cameBack)
    document.removeEventListener('focusout', leftTerminal)
  }
}

// lookAgain says that the app changed something of forge's just now: what is on screen may be old, however new it is.
export function lookAgain() {
  const since = Date.now()
  setTimeout(() => tell(since), OWN)
}

// useLookAgain calls look when the panel that uses it opens, or turns to something else (about), and each time it should
// look again.
export function useLookAgain(look: Look, about?: unknown) {
  const now = useEffectEvent(look)
  useEffect(() => {
    now(Date.now() - YOUNG)
    return onComeBack((since) => now(since))
  }, [about])
}

// useFresh is useRead for an answer that other programs change too.
export function useFresh<T>(path: string | null, shape: Shape<T>, version?: unknown): [Live<T>, () => Promise<Live<T>>] {
  const data = useForgeData()
  const read = useRead(path, shape, version)
  useLookAgain((since) => {
    if (path !== null) data.refresh(path, since)
  }, path)
  return read
}
