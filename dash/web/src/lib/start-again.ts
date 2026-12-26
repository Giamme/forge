// The app starts again, for the Forge that came while it ran (lib/forge-update.ts). It cannot do so by itself: its own window
// starts it (dash/window/start.go), and makes room for the window of that Forge where that is another one too.
import { useSyncExternalStore } from 'react'
import { whyGone } from './app-gone'
import { tellWindow } from './desktop'
import { stopApp } from './quit'

const LOOK = 100 // ms between two looks whether it has ended
const PATIENCE = 15_000 // ms: its terminals get a while to end

let coming = '' // Forge 0.25
const listeners = new Set<() => void>()

function say(forge: string) {
  coming = forge
  for (const listener of listeners) listener()
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

// startAgain ends the app and has the Forge started that is in its place. It fails where the app does not end; once it has,
// AppGone says how it goes on.
export async function startAgain(forge: string) {
  await stopApp()
  say(forge)
  const until = Date.now() + PATIENCE
  while (!(await whyGone())) {
    if (Date.now() > until) {
      say('')
      throw new Error('it still answers')
    }
    await new Promise((next) => setTimeout(next, LOOK))
  }
  tellWindow('start')
}

// useStartingAgain is the Forge that starts now, or ''. The page goes once that one is here.
export function useStartingAgain(): string {
  return useSyncExternalStore(subscribe, () => coming)
}

// forgetStart is for the tests.
export const forgetStart = () => say('')
