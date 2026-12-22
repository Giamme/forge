// The bell (board 21): how many notes are unread, and the list of what needs the user or ended, newest
// first, with All or only what still needs you. A note that is new while the page looks comes as a toast;
// while the page is hidden or another window has the focus, as a system notification, once the user
// ticked "Also as system notifications" and the browser allowed them. The tab's title counts the unread.
import { useEffect, useState } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { toast } from '@/components/ui/toast'
import { ToggleGroup, ToggleGroupItem } from '@/components/ui/toggle-group'
import { useAsk, type AskFunction } from '@/lib/ask'
import { inDesktop } from '@/lib/desktop'
import { askAction } from '@/lib/extension-act'
import { listedExtension } from '@/lib/extensions'
import { useSocket } from '@/lib/live'
import { openPageWith } from './press-piece'
import { extensionPanelId, isExtensionPanel, registry } from './registry'
import {
  askForSystem,
  clearNotes,
  isNoteList,
  lampOf,
  markRead,
  since,
  SYSTEM_KEY,
  systemPermission,
  TOPIC,
  useNotifications,
  waitsOnYou,
  type Note,
  type SystemPermission,
} from '@/lib/notifications'
import { inAppWindow } from '@/lib/outside'
import { usePref, usePrefsStore } from '@/lib/prefs'
import { useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { BAR_TILE } from './bar-tile'
import { useWorkbench } from './context'
import type { WorkbenchStore } from './store'

type Show = 'all' | 'needs-you'

// The notes already told on this page: a handler that subscribes again gets the topic's last event,
// which may still name them.
const told = new Set<string>()
// MOST_TOASTS: a burst shows this many toasts, then one that counts the rest.
const MOST_TOASTS = 3

const isBool = (value: unknown): value is boolean => typeof value === 'boolean'

// Bell sits at the foot of the area bar (bar) or in a header: on the bar it is a 36 px tile whose list
// opens to its right.
export function Bell({ bar = false }: { bar?: boolean }) {
  const list = useNotifications()
  const store = useWorkbench()
  const ask = useAsk()
  const now = useNow(30_000)
  const [open, setOpen] = useState(false)
  const [show, setShow] = useState<Show>('all')
  // What was unread when the list opened keeps its look while it stays open: opening reads them.
  const [unseen, setUnseen] = useState<Set<string>>(() => new Set())
  const unread = list?.unread ?? 0
  const notes = list?.notes ?? []
  const needsYou = notes.filter(waitsOnYou)
  const shown = show === 'all' ? notes : needsYou

  useAnnounce(store, ask)
  useTitleCount(unread)

  const readAll = () => void markRead('all').catch(() => {}) // the next list says it again
  const onOpenChange = (next: boolean) => {
    setOpen(next)
    if (next) {
      setUnseen(new Set(notes.filter((note) => !note.read).map((note) => note.id)))
      if (unread > 0) readAll()
    } else if (notes.some((note) => !note.read)) {
      readAll() // what came while it was open was seen too
    }
  }
  const pick = (note: Note) => {
    setOpen(false)
    openNote(store, note, ask)
  }
  const label = unread > 0 ? `Notifications, ${unread} unread` : 'Notifications'

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <Tip label="Notifications" side={bar ? 'right' : 'bottom'}>
        <PopoverTrigger
          render={
            bar ? (
              <button type="button" aria-label={label} data-slot="bar-tile" className={BAR_TILE} />
            ) : (
              <Button variant="ghost" size="icon" aria-label={label} className="relative text-ink-2" />
            )
          }
        >
          <Icon name="bell" size={bar ? 18 : 16} />
          {unread > 0 && (
            <span
              aria-hidden="true"
              className="absolute -top-0.5 -right-0.5 min-w-4 rounded-full bg-lamp-red px-1 font-mono text-[10px] leading-4 text-desk"
            >
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </PopoverTrigger>
      </Tip>
      <PopoverContent side={bar ? 'right' : 'bottom'} align="end" aria-label="Notifications" className="w-[400px] overflow-hidden">
        <div className="flex items-center gap-2 border-b border-rule-2 px-3 py-2">
          <span className="label-small text-ink-strong">Notifications</span>
          <span className="flex-1" />
          {notes.length > 0 && (
            <Button variant="link" className="font-mono text-[12px]" onClick={() => void clearNotes().catch(() => {})}>
              Clear
            </Button>
          )}
          <ToggleGroup aria-label="Show" size="sm" value={[show]} onValueChange={(value) => value[0] && setShow(value[0] as Show)}>
            <ToggleGroupItem value="all">All</ToggleGroupItem>
            <ToggleGroupItem value="needs-you">Needs you {needsYou.length}</ToggleGroupItem>
          </ToggleGroup>
        </div>
        <ul aria-label={show === 'all' ? 'All notifications' : 'What needs you'} className="m-0 max-h-[420px] list-none overflow-y-auto p-0">
          {shown.map((note) => (
            <Row key={note.id} note={note} fresh={unseen.has(note.id) || !note.read} now={now} onPick={pick} />
          ))}
          {shown.length === 0 && (
            <li className="px-3 py-4 text-[12px] text-muted-foreground">
              {show === 'all' ? 'Nothing yet. Runs are watched while the app is open.' : 'Nothing waits on you.'}
            </li>
          )}
        </ul>
        <div className="border-t border-rule-2 bg-panel-head px-3 py-2">
          <SystemNotifications />
        </div>
      </PopoverContent>
    </Popover>
  )
}

// SystemNotifications is the switch for system notifications (also in Settings): on only once the
// browser allows them. The browser's answer is read each time the switch is shown.
export function SystemNotifications() {
  const [system, setSystem] = usePref(SYSTEM_KEY, false, isBool)
  const [permission, setPermission] = useState<SystemPermission>(systemPermission)
  const choose = async (on: boolean) => {
    if (!on) {
      setSystem(false)
      return
    }
    const answer = await askForSystem()
    setPermission(answer)
    setSystem(answer === 'granted')
  }
  const systemOn = system && permission === 'granted'
  return (
    <div className="flex flex-col gap-1">
      <label className="inline-flex min-h-7 items-center gap-1.5 text-[13px] text-ink">
        <input
          type="checkbox"
          className="m-0 accent-route"
          checked={systemOn}
          disabled={permission === 'unsupported' || permission === 'denied'}
          onChange={(event) => void choose(event.target.checked)}
        />
        Also as system notifications
      </label>
      {permission === 'denied' && (
        <p className="m-0 text-[12px] text-muted-foreground">The browser blocks them for this page: its site settings can allow them.</p>
      )}
      {permission === 'unsupported' && (
        <p className="m-0 text-[12px] text-muted-foreground">
          {inDesktop() ? 'The app’s window shows no system notifications here: the bell keeps them.' : 'This browser has no system notifications.'}
        </p>
      )}
      {systemOn && (
        <p className="m-0 text-[12px] text-muted-foreground">
          {inAppWindow() ? 'While the app’s window is not in front.' : 'While this tab is hidden.'} Nothing leaves this computer.
        </p>
      )}
    </div>
  )
}

function Row({ note, fresh, now, onPick }: { note: Note; fresh: boolean; now: number; onPick: (note: Note) => void }) {
  const answered = note.kind === 'needs-you' && !note.waiting
  const meta = [note.meta, answered ? 'answered' : ''].filter(Boolean).join(' · ')
  return (
    <li className="border-b border-rule last:border-b-0">
      <button
        type="button"
        data-note={note.id}
        onClick={() => onPick(note)}
        className="flex w-full cursor-pointer items-start gap-2 border-0 bg-transparent px-3 py-2 text-left outline-none hover:bg-key focus-visible:bg-key focus-visible:ring-2 focus-visible:ring-route focus-visible:ring-inset"
      >
        <Lamp state={lampOf(note)} decorative className="mt-1" />
        <span className="min-w-0 flex-1">
          {fresh && <span className="sr-only">Unread: </span>}
          <span className={cn('block font-semibold', fresh ? 'text-ink-strong' : 'text-ink-2')}>{note.title}</span>
          {meta && <span className="block truncate mono-meta text-muted-foreground">{meta}</span>}
          {note.offer && <span className="block text-[12px] text-route">Review the command…</span>}
        </span>
        <span className="shrink-0 mono-meta text-muted-foreground">{since(note.at, now)}</span>
      </button>
    </li>
  )
}

// openNote shows what a note is about: the task that waits (in Needs you), the run, its plan, the
// harness; an extension's offer opens the confirm dialog with its command. Opening it reads it.
function openNote(store: WorkbenchStore, note: Note, ask: AskFunction) {
  if (!note.read) void markRead([note.id]).catch(() => {})
  const run = note.run
  switch (note.kind) {
    case 'plan-ready':
      if (run) store.openPlan(run)
      return
    case 'harness-update':
      store.openPanel('harnesses')
      return
    case 'data-down':
      return
    case 'extension': {
      if (note.offer) {
        reviewOffer(ask, note, note.offer)
        return
      }
      // An extension's note opens the page it names, or its first one, while it is on.
      const own = registry.panels().filter((p) => isExtensionPanel(p)).filter((p) => p.extension === note.extension)
      const page = note.opens && own.find((p) => p.id === extensionPanelId(p.extension, note.opens!.panel))
      if (page?.extensionKey) void openPageWith(store, { key: page.extensionKey, page: note.opens!.panel, panel: page.id }, note.opens!.context, 'bell', note.opens!.project)
      else if (own.length) store.openPanel(own[0].id)
      return
    }
  }
  if (!run) return
  // A question waits on Home, in Needs you, picked: once there, so the page left keeps its own run.
  if (note.kind === 'needs-you' && note.waiting) {
    store.go('#/home')
    if (note.task) store.selection.pickTask(note.task, run)
    else store.selection.pickRun(run)
    return
  }
  const tab = note.kind === 'review' ? 'changes' : note.kind === 'verification' ? 'verification' : undefined
  store.openRun(run, tab, note.task)
}

// reviewOffer asks the user for an action a run event's trigger offered (Contract 5): the confirm
// dialog shows the line the broker prepares again now, and the log keeps the event it came from.
function reviewOffer(ask: AskFunction, note: Note, offer: NonNullable<Note['offer']>) {
  const e = listedExtension(offer.key)
  askAction(ask, {
    key: offer.key,
    extension: e?.name ?? note.meta?.split(' · ')[0] ?? 'An extension',
    name: offer.action,
    action: e?.manifest?.actions?.[offer.action] ?? { title: note.title, run: [] },
    project: offer.project ?? '',
    fields: offer.fields,
    trigger: offer.trigger,
    onEnd: () => {},
  })
}

// useAnnounce tells each fresh note once: a toast while the page is in front, a system notification
// while it is not (when the user chose them and the browser allows them).
function useAnnounce(store: WorkbenchStore, ask: AskFunction) {
  const socket = useSocket()
  const prefs = usePrefsStore()
  useEffect(
    () =>
      socket.subscribe(TOPIC, (event) => {
        if (!isNoteList(event) || !event.fresh?.length) return
        const fresh = event.notes.filter((note) => event.fresh?.includes(note.id) && !told.has(note.id))
        if (fresh.length === 0) return
        for (const note of fresh) told.add(note.id)
        const inFront = document.visibilityState === 'visible' && document.hasFocus()
        if (!inFront && prefs.get(SYSTEM_KEY) === true && systemPermission() === 'granted') {
          for (const note of fresh) system(store, note, ask)
        }
        if (document.visibilityState === 'visible') {
          for (const note of fresh.slice(0, MOST_TOASTS)) {
            toast.add({
              title: note.title,
              description: note.meta,
              data: { lamp: lampOf(note) },
              actionProps: note.kind === 'data-down' ? undefined : { children: note.offer ? 'Review' : 'Show', onClick: () => openNote(store, note, ask) },
            })
          }
          const more = fresh.length - MOST_TOASTS
          if (more > 0) toast.add({ title: `${more} more in the bell`, data: { lamp: 'off' } })
        }
      }),
    [socket, prefs, store, ask],
  )
}

function system(store: WorkbenchStore, note: Note, ask: AskFunction) {
  try {
    const shown = new Notification(note.title, { body: note.meta ?? '', tag: note.id, icon: '/favicon.svg' })
    shown.onclick = () => {
      window.focus()
      openNote(store, note, ask)
      shown.close()
    }
  } catch {
    // some systems allow notifications only from a service worker: the bell and the title still say it
  }
}

// useTitleCount puts the unread count before the tab's title: (3) forge.
function useTitleCount(unread: number) {
  useEffect(() => {
    const base = document.title.replace(/^\(\d+\+?\) /, '')
    document.title = unread > 0 ? `(${unread > 99 ? '99+' : unread}) ${base}` : base
  }, [unread])
}
