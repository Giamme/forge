// Who works in an extension now: the AI whose live tool its background page answers (Contract 9). The
// header of the extension's page names it while it works and a moment after, in every window of the app:
// only one window runs the background pages, and it tells the others.
import { useSyncExternalStore } from 'react'
import { hearWindows, tellWindows } from './windows'

export interface Activity {
  extension: string // the extension's key
  by: string // who calls, as it names itself: Claude Code, a chat's agent
  title: string // the tool's title
  changes: boolean
  running: boolean
  at: number // when it started, or ended
}

// How long an activity that ended still shows: long enough to read between one call and the next.
export const LINGERS = 4000

const NAME = 'activity'

let now: ReadonlyMap<string, Activity> = new Map()
const listeners = new Set<() => void>()
const timers = new Map<string, ReturnType<typeof setTimeout>>()
const running = new Map<string, number>() // the calls under way here, per extension
let stop: (() => void) | null = null

function put(activity: Activity) {
  now = new Map(now).set(activity.extension, activity)
  clearTimeout(timers.get(activity.extension))
  if (!activity.running) {
    timers.set(
      activity.extension,
      setTimeout(() => {
        timers.delete(activity.extension)
        const next = new Map(now)
        next.delete(activity.extension)
        now = next
        changed()
      }, LINGERS),
    )
  }
  changed()
}

function changed() {
  for (const listener of [...listeners]) listener()
}

function tell(activity: Activity) {
  put(activity)
  tellWindows(NAME, activity)
}

// atWork says that a call began; the function it answers says that it ended, and what to call it then.
export function atWork(call: Pick<Activity, 'extension' | 'by' | 'title' | 'changes'>): (title?: string) => void {
  running.set(call.extension, (running.get(call.extension) ?? 0) + 1)
  tell({ ...call, running: true, at: Date.now() })
  return (title = call.title) => {
    const left = (running.get(call.extension) ?? 1) - 1
    if (left > 0) running.set(call.extension, left)
    else {
      running.delete(call.extension)
      tell({ ...call, title, running: false, at: Date.now() })
    }
  }
}

function heard(data: unknown) {
  const a = data as Partial<Activity> | null
  if (typeof a?.extension === 'string' && typeof a.by === 'string' && typeof a.title === 'string') put({ changes: false, running: false, at: Date.now(), ...a } as Activity)
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  stop ??= hearWindows(NAME, heard)
  return () => {
    listeners.delete(listener)
    if (listeners.size > 0) return
    stop?.()
    stop = null
  }
}

export function useActivity(extension: string | undefined): Activity | undefined {
  return useSyncExternalStore(subscribe, () => (extension ? now.get(extension) : undefined))
}
