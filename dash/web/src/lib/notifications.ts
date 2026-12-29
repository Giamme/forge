// The notifications (C6, #310; board 21): what needs the user or ended, as the app noticed it in forge's
// run list (internal/notify), told once. The "notifications" topic carries the list; a change also names
// the notes worth telling at once (fresh), which a page that subscribes later never gets, so a reload
// tells nothing twice. System notifications are the user's choice: off until they say yes, and only
// once the browser allows them.
import { useMemo } from 'react'
import type { LampState } from '@/components/forge/states'
import { LAMP_STATES } from '@/components/forge/states'
import { api } from './api'
import { desktop, tellNotes } from './desktop'
import { useTopic } from './live'
import { arr, bool, int, obj, optional, problemsOf, rec, str, unknown, type Infer } from './shape'

export const TOPIC = 'notifications'

export const Note = obj('notification', {
  id: str,
  kind: str,
  title: str,
  meta: optional(str),
  lamp: str,
  at: int, // epoch milliseconds
  run: optional(str),
  task: optional(str),
  harness: optional(str),
  chat: optional(str), // the key of the planning chat whose note it is
  extension: optional(str), // the id of the extension whose note it is
  terminal: optional(str), // the id of the terminal whose note it is
  // The page of that extension the note leads to (ui.notify), what it is told, and the project it is about.
  opens: optional(obj('opens', { panel: str, context: optional(unknown), project: optional(str) })),
  // An action a run event's trigger offers: the bell opens the confirm dialog with it. Nothing ran.
  offer: optional(
    obj('offer', {
      key: str, // the extension's key
      project: optional(str),
      action: str,
      fields: rec(unknown),
      line: str,
      trigger: str, // the run event: "run.ended #12"
    }),
  ),
  read: bool,
  waiting: optional(bool), // a task, a plan or a terminal that still waits for the person
})
export type Note = Infer<typeof Note>

export const NoteList = obj('notifications', {
  notes: arr(Note),
  unread: int,
  kinds: arr(obj('kind', { id: str, on: bool })),
  fresh: optional(arr(str)),
})
export type NoteList = Infer<typeof NoteList>

// The kinds, as Settings words its switches (internal/notify Kinds keeps their order and defaults).
export const KIND_LABELS: Record<string, string> = {
  'needs-you': 'A task asks a question, needs a decision or waits on a person',
  'run-ended': 'A run finishes, fails, stops or is taken into your branch',
  review: 'A final review asks for changes, or one you started ends',
  verification: 'The checks fail, or the ones you started end',
  'plan-ready': 'A plan is ready for your approval, or its planning fails',
  chat: 'A chat about a plan has its answer, or gets none, while you are elsewhere',
  'task-failed': 'A task fails (forge often retries it by itself)',
  'harness-update': 'An update of a harness or of Forge is ready',
  'data-down': 'The data server stops',
  extension: 'An extension tells you something',
  terminal: 'A terminal waits for you, or a long command ends in one',
}

// The setting of one kind's switch, read by the app (notifications.<kind>).
export function kindKey(kind: string): string {
  return `notifications.${kind}`
}

// SYSTEM_KEY: the user asked for system notifications too (false until they do).
export const SYSTEM_KEY = 'notifications.system'

export function isNoteList(value: unknown): value is NoteList {
  return problemsOf(NoteList, value).length === 0
}

// useNotifications is the list as the topic last carried it; undefined until it came, or when it is
// not a list this page reads.
export function useNotifications(): NoteList | undefined {
  const event = useTopic<unknown>(TOPIC)
  return useMemo(() => (isNoteList(event) ? event : undefined), [event])
}

export function markRead(ids: string[] | 'all'): Promise<NoteList> {
  return api.post<NoteList>('/app/notifications/read', ids === 'all' ? { all: true } : { ids })
}

// clearNotes forgets the notes but those in keep: what still waits.
export function clearNotes(keep: string[] = []): Promise<NoteList> {
  return api.post<NoteList>('/app/notifications/clear', { keep })
}

// lampOf is a note's lamp; a word this page does not know is unlit.
export function lampOf(note: Pick<Note, 'lamp'>): LampState {
  return (LAMP_STATES as string[]).includes(note.lamp) ? (note.lamp as LampState) : 'off'
}

// waitsOnYou: a note about something that still waits: a task, a plan, or a terminal.
export function waitsOnYou(note: Pick<Note, 'kind' | 'waiting'>): boolean {
  return (note.kind === 'needs-you' || note.kind === 'plan-ready' || note.kind === 'terminal') && note.waiting === true
}

// cameTo says in a word what became of something that waited: the question was answered, the plan approved. A plan that
// was thrown away has no note any more, and one that did not come (red) never waited.
export function cameTo(note: Pick<Note, 'kind' | 'waiting' | 'lamp'>): 'answered' | 'approved' | null {
  if (note.waiting) return null
  if (note.kind === 'needs-you') return 'answered'
  return note.kind === 'plan-ready' && note.lamp !== 'red' ? 'approved' : null
}

// since is how long ago, as the bell's rows say it: now, 12m, 3h, 2d.
export function since(at: number, now: number): string {
  const seconds = Math.max(0, Math.floor((now - at) / 1000))
  if (seconds < 60) return 'now'
  if (seconds < 3600) return `${Math.floor(seconds / 60)}m`
  if (seconds < 86400) return `${Math.floor(seconds / 3600)}h`
  return `${Math.floor(seconds / 86400)}d`
}

// What the browser lets the page do with system notifications, or the system the app's window.
export type SystemPermission = 'unsupported' | NotificationPermission

// windowNotifies: the app's window shows them itself. The webview has none for its page on macOS and on Linux; on
// Windows it has.
export function windowNotifies(): boolean {
  const own = desktop()
  return own !== null && own.os !== 'windows'
}

export function systemPermission(): SystemPermission {
  if (windowNotifies()) return desktop()?.notes ?? 'unsupported'
  return typeof Notification === 'function' ? Notification.permission : 'unsupported'
}

// askForSystem asks the browser, from the user's own click: the browser asks the user once, and
// answers from then on what they said. In the app's window the system asks, and the window says it when they answered.
export async function askForSystem(): Promise<SystemPermission> {
  const now = systemPermission()
  if (now !== 'default') return now
  if (windowNotifies()) {
    tellNotes({ ask: true })
    return now
  }
  try {
    return await Notification.requestPermission()
  } catch {
    return Notification.permission
  }
}
