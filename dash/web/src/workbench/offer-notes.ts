// The system's notifications are off until a person turns them on, and nobody looks for that before they have missed
// something. So who comes back to something that has waited for them meanwhile reads, once, that Forge can tell them. On a Mac
// the icon in the Dock counts what waits from then on too: macOS shows the number only of a program that may notify.
import { useEffect, useRef } from 'react'
import { toast } from '@/components/ui/toast'
import { SYSTEM_KEY, type Note } from '@/lib/notifications'
import { usePrefsLoaded, usePrefsStore } from '@/lib/prefs'
import { inFront, useSystemNotes } from '@/lib/system-notes'
import { counted } from '@/lib/words'

// OFFERED_KEY: they were offered, whatever the person said.
export const OFFERED_KEY = 'notifications.offered'

const LATE = 2 * 60_000 // ms: who was away for less was as good as there
const STAYS = 20_000 // ms: time to read it, for who has just come back and looks at the page first

const WHO: Record<string, string> = { 'plan-ready': 'A plan', 'needs-you': 'A task', terminal: 'A terminal' }

// waitedFor says for how long something stood there: 12 minutes, 1 hour.
function waitedFor(ms: number): string {
  const minutes = Math.floor(ms / 60_000)
  return minutes < 60 ? counted(minutes, 'minute') : counted(Math.floor(minutes / 60), 'hour')
}

// useOfferNotes: waiting is what waits for the person now, the newest first.
export function useOfferNotes(waiting: readonly Note[]) {
  const prefs = usePrefsStore()
  const loaded = usePrefsLoaded()
  const system = useSystemNotes()
  const now = useRef({ waiting, system })
  useEffect(() => {
    now.current = { waiting, system }
  })
  useEffect(() => {
    if (!loaded) return
    let left = inFront() ? null : Date.now()
    const look = () => {
      if (!inFront()) {
        left ??= Date.now()
        return
      }
      const since = left
      left = null
      const { waiting, system } = now.current
      if (since === null || system.off || prefs.get(SYSTEM_KEY) !== undefined || prefs.get(OFFERED_KEY) === true) return
      const first = waiting.findLast((note) => !note.read && note.at >= since && Date.now() - note.at >= LATE)
      if (!first) return
      void prefs.set(OFFERED_KEY, true)
      toast.add({
        id: 'offer-notes',
        title: `${WHO[first.kind] ?? 'A run'} waited ${waitedFor(Date.now() - first.at)} for you.`,
        description: 'Forge can tell you at once, in any app.',
        timeout: STAYS,
        data: { lamp: 'off' },
        actionProps: { children: 'Notify me', onClick: () => void now.current.system.choose(true) },
      })
    }
    window.addEventListener('focus', look)
    window.addEventListener('blur', look)
    document.addEventListener('visibilitychange', look)
    return () => {
      window.removeEventListener('focus', look)
      window.removeEventListener('blur', look)
      document.removeEventListener('visibilitychange', look)
    }
  }, [loaded, prefs])
}
