// The bell (board 21): how many notes are unread, in red where one of them waits for the person, and in its list first what
// waits for them now, from every run and terminal (lib/waiting.ts), then what else happened, newest first. A press leads to
// what a note is about. A note that is new while the page looks comes as a toast, which goes once the note is read, unless
// the page says it already, being about the same run, or with the list of what needs you in sight: that reads it. While the
// page is hidden or another window has the focus it comes as a system notification, once the user ticked "Also as system
// notifications" and the browser allowed them. The tab's title counts the unread. Alt Shift A goes to what waits, one after
// the other.
import { useEffect, useRef, useState, type KeyboardEvent, type ReactNode } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { Kbd } from '@/components/ui/kbd'
import { toast } from '@/components/ui/toast'
import { useAsk, type AskFunction } from '@/lib/ask'
import { askAction } from '@/lib/extension-act'
import { extensionNotice } from '@/lib/extension-notices'
import { listedExtension } from '@/lib/extensions'
import { FORGE_ID } from '@/lib/forge-update'
import { useRuns, useSocket, useTopic } from '@/lib/live'
import { useAside, useFailedPlans } from '@/lib/needs'
import { openPageWith } from './press-piece'
import { extensionPanelId, isExtensionPanel, registry } from './registry'
import {
  cameTo,
  clearNotes,
  isNoteList,
  lampOf,
  markRead,
  since,
  TOPIC,
  useNotifications,
  waitsOnYou,
  type Note,
} from '@/lib/notifications'
import { usePrefsStore } from '@/lib/prefs'
import { UPDATES_ADDRESS } from '@/lib/settings'
import { inFront, tellSystem, useSystemNotes, useSystemPress } from '@/lib/system-notes'
import { sessionOf, type TerminalList } from '@/lib/terminals'
import { useNow } from '@/lib/time'
import { cn } from '@/lib/utils'
import { waitingNow } from '@/lib/waiting'
import { titleUnread } from '@/lib/window-title'
import type { Address } from './address'
import { BAR_TILE } from './bar-tile'
import { useAddress, useWorkbench } from './context'
import { goToNeed, goToPlan, needAt } from './go-to-need'
import { shortcut } from './keys'
import { useOfferNotes } from './offer-notes'
import type { WorkbenchStore } from './store'
import { showWhereItIs } from './terminal-for'

// The notes already told on this page: a handler that subscribes again gets the topic's last event,
// which may still name them.
const told = new Set<string>()
// MOST_TOASTS: a burst shows this many toasts, then one that counts the rest.
const MOST_TOASTS = 3

// SHOWN is how many of what waits stand in the list before a key shows the others.
const SHOWN = 5

const NONE: readonly Note[] = [] // while the list is on its way

// Bell sits at the foot of the area bar (bar) or in a header: on the bar it is a 36 px tile whose list
// opens to its right.
export function Bell({ bar = false }: { bar?: boolean }) {
  const list = useNotifications()
  const runs = useRuns().value?.runs
  const terminals = useTopic<TerminalList>('terminals')
  const store = useWorkbench()
  const ask = useAsk()
  const now = useNow(30_000)
  const [aside] = useAside()
  const failed = useFailedPlans(now / 1000)
  const [open, setOpen] = useState(false)
  const [all, setAll] = useState(false)
  // What was unread when the list opened keeps its look while it stays open: opening reads them.
  const [unseen, setUnseen] = useState<Set<string>>(() => new Set())
  const popup = useRef<HTMLDivElement>(null)
  const unread = list?.unread ?? 0
  const notes = list?.notes ?? NONE
  const waiting = waitingNow({ notes, runs, terminals: terminals?.sessions ?? [], failed, aside, now })
  const waits = new Set(waiting.map((note) => note.id))
  const others = notes.filter((note) => !waits.has(note.id))
  const calls = notes.filter((note) => !note.read && waits.has(note.id)).length
  const more = all ? 0 : Math.max(0, waiting.length - SHOWN)

  useAnnounce(store, ask)
  useReadHere(notes)
  useOfferNotes(waiting)
  useEffect(() => titleUnread(unread), [unread])
  useNextWaiting(store, waiting, ask)

  const readAll = () => void markRead('all').catch(() => {}) // the next list says it again
  const onOpenChange = (next: boolean) => {
    setOpen(next)
    setAll(false)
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
  // Only a data server that stopped and a terminal that is closed have nowhere to go.
  const leads = (note: Note) => note.kind !== 'data-down' && !(note.terminal && terminals && !sessionOf(terminals, note.terminal))
  useSystemPress(list !== undefined, (id) => {
    const note = notes.find((one) => one.id === id)
    if (note && leads(note)) openNote(store, note, ask)
  })
  const row = (note: Note) => (
    <Row key={note.id} note={note} fresh={unseen.has(note.id) || !note.read} aside={!!note.waiting && !waits.has(note.id)} now={now} onPick={leads(note) ? pick : null} />
  )
  const label = ['Notifications', unread > 0 && `${unread} unread`, calls > 0 && (calls === 1 ? 'one needs you' : `${calls} need you`)].filter(Boolean).join(', ')

  return (
    <Popover open={open} onOpenChange={onOpenChange}>
      <Tip label="Notifications" side={bar ? 'right' : 'bottom'}>
        <PopoverTrigger
          render={
            bar ? (
              <button type="button" aria-label={label} data-slot="bar-tile" className={BAR_TILE} />
            ) : (
              <Button variant="ghost" size="icon-sm" aria-label={label} className="relative text-ink-2" />
            )
          }
        >
          <Icon name="bell" size={bar ? 18 : 16} />
          {unread > 0 && (
            <span
              aria-hidden="true"
              className={cn('absolute -top-0.5 -right-0.5 min-w-4 rounded-full px-1 font-mono text-[10px] leading-4', calls ? 'bg-lamp-red text-desk' : 'bg-key text-ink-strong inset-ring inset-ring-tile-line')}
            >
              {unread > 99 ? '99+' : unread}
            </span>
          )}
        </PopoverTrigger>
      </Tip>
      <PopoverContent
        ref={popup}
        side={bar ? 'right' : 'bottom'}
        align="end"
        aria-label="Notifications"
        className="w-[400px] overflow-hidden"
        initialFocus={() => popup.current?.querySelector<HTMLElement>('button[data-note]') ?? true}
      >
        <div className="flex flex-none items-center gap-1 pt-2.5 pr-2 pb-1 pl-4">
          <h2 className="m-0 flex-1 text-panel text-ink-strong">Notifications</h2>
          {others.length > 0 && (
            <Button variant="ghost" size="sm" onClick={() => void clearNotes(waiting.map((note) => note.id)).catch(() => {})}>
              Clear
            </Button>
          )}
          <Tip label="What the bell tells you">
            <Button
              variant="ghost"
              size="icon-sm"
              aria-label="What the bell tells you"
              onClick={() => {
                setOpen(false)
                store.go('#/settings/notifications')
              }}
            >
              <Icon name="sliders" size={14} />
            </Button>
          </Tip>
        </div>
        <div className="flex max-h-[460px] min-h-0 flex-col gap-3 overflow-y-auto overscroll-contain px-1.5 pt-1 pb-2" onKeyDown={throughRows}>
          {waiting.length > 0 && (
            <Group
              name="Needs you"
              count={waiting.length}
              action={
                <Button
                  variant="ghost"
                  size="sm"
                  onClick={() => {
                    setOpen(false)
                    store.run({ kind: 'waiting' })
                  }}
                >
                  Next <Kbd>{shortcut({ kind: 'waiting' })}</Kbd>
                </Button>
              }
            >
              {waiting.slice(0, waiting.length - more).map(row)}
              {more > 0 && (
                <li>
                  <Button variant="ghost" size="sm" className="ml-6" onClick={() => setAll(true)}>
                    {more} more
                  </Button>
                </li>
              )}
            </Group>
          )}
          {others.length > 0 && (
            <Group name="What happened" quiet={!waiting.length}>
              {others.map(row)}
            </Group>
          )}
          {!waiting.length && !others.length && (
            <p className="m-0 px-2.5 py-3 text-body text-muted-foreground" aria-busy={!list}>
              {list ? 'Nothing yet. Runs and terminals are watched while the app is open.' : 'Reading the notifications.'}
            </p>
          )}
        </div>
        <SystemNotifications />
      </PopoverContent>
    </Popover>
  )
}

// Group is one of the bell's two lists. The one of what happened needs no heading while it stands alone (quiet).
function Group({ name, count, action, quiet = false, children }: { name: string; count?: number; action?: ReactNode; quiet?: boolean; children: ReactNode }) {
  return (
    <section>
      {!quiet && (
        <div className="flex min-h-7 items-center gap-1.5 pr-1 pl-2.5">
          <h3 className="m-0 label-small text-muted-foreground">{name}</h3>
          {count !== undefined && <span className="mono-meta text-muted-foreground">{count}</span>}
          <span className="flex-1" />
          {action}
        </div>
      )}
      <ul aria-label={name} className="m-0 flex list-none flex-col gap-0.5 p-0">
        {children}
      </ul>
    </section>
  )
}

// throughRows: the arrow keys go from row to row.
function throughRows(event: KeyboardEvent<HTMLElement>) {
  if (event.key !== 'ArrowDown' && event.key !== 'ArrowUp' && event.key !== 'Home' && event.key !== 'End') return
  const rows = [...event.currentTarget.querySelectorAll<HTMLElement>('button')]
  if (!rows.length) return
  event.preventDefault()
  const at = rows.indexOf(document.activeElement as HTMLElement)
  const next = event.key === 'Home' ? 0 : event.key === 'End' ? rows.length - 1 : at + (event.key === 'ArrowDown' ? 1 : -1)
  rows[Math.max(0, Math.min(rows.length - 1, next))].focus()
}

// SystemNotifications is the choice to show them as the system's too, where that can be chosen: Settings has it as
// well, and says why it cannot be.
function SystemNotifications() {
  const { on, off, asks, says, choose } = useSystemNotes()
  if (off) return null
  return (
    <label className="flex min-h-9 flex-none items-center gap-2 border-t border-rule px-4 text-[12px] text-ink-2">
      <input type="checkbox" className="m-0 accent-route" checked={on} onChange={(event) => void choose(event.target.checked)} />
      {asks ? says : 'Also as system notifications'}
    </label>
  )
}

// Row is a note: a press goes to what it is about, where there is something to go to (onPick). aside: it waits, and the
// person took it off the list of what needs them.
function Row({ note, fresh, aside, now, onPick }: { note: Note; fresh: boolean; aside: boolean; now: number; onPick: ((note: Note) => void) | null }) {
  const settled = cameTo(note)
  const meta = [note.meta, settled].filter(Boolean).join(' · ')
  const body = (
    <>
      <Lamp state={settled || aside ? 'off' : lampOf(note)} decorative className="mt-[5px]" />
      <span className="min-w-0 flex-1">
        {fresh && <span className="sr-only">Unread: </span>}
        <span className={cn('line-clamp-3 text-row', fresh || (note.waiting && !aside) ? 'text-ink-strong' : 'text-ink-2')}>{note.title}</span>
        {meta && <span className="block truncate mono-meta text-muted-foreground">{meta}</span>}
        {note.offer && <span className="block text-[12px] text-ink">Review the command…</span>}
      </span>
      {note.at > 0 && <span className="mt-px shrink-0 mono-meta text-muted-foreground">{since(note.at, now)}</span>}
    </>
  )
  const look = 'relative flex w-full items-start gap-2.5 rounded-key border-0 bg-transparent px-2.5 py-1.5 text-left'
  return (
    <li>
      {onPick ? (
        <button type="button" data-note={note.id} onClick={() => onPick(note)} className={cn(look, 'cursor-pointer -outline-offset-2 transition-colors hover:bg-key-hover')}>
          {body}
        </button>
      ) : (
        <div data-note={note.id} className={look}>
          {body}
        </div>
      )}
    </li>
  )
}

// openNote shows what a note is about: the task that waits (in Needs you), the run, its plan, the harness, Forge's update, the
// terminal; an extension's offer opens the confirm dialog with its command. Opening it reads it.
function openNote(store: WorkbenchStore, note: Note, ask: AskFunction) {
  if (!note.read) void markRead([note.id]).catch(() => {})
  const run = note.run
  switch (note.kind) {
    case 'plan-ready':
      if (run && note.waiting) goToPlan(store, run)
      else if (run) store.openPlan(run)
      return
    case 'chat':
      if (note.chat) store.openChat(note.chat)
      return
    case 'harness-update':
      if (note.harness === FORGE_ID) store.go(UPDATES_ADDRESS)
      else store.openPanel('harnesses')
      return
    case 'terminal':
      if (note.terminal) showWhereItIs(store, note.terminal)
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
  if (note.waiting) return goToNeed(store, run, note.task)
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

// useNextWaiting: Alt Shift A goes to what waits, one after the other as the list has it. What was done meanwhile is
// no longer in the list, which then starts at its head again. What the page that shows is about comes first, unless the
// keys are in it already.
function useNextWaiting(store: WorkbenchStore, waiting: readonly Note[], ask: AskFunction) {
  const last = useRef<string | null>(null)
  useEffect(() => {
    store.goesToWaiting(() => {
      const there = waiting.find((note) => isAbout(store.address(), note) && needAt(note.run!, note.task))
      const inIt = there && needAt(there.run!, there.task)!.contains(document.activeElement)
      if (inIt) last.current = there.id
      const next = there && !inIt ? there : waiting[(waiting.findIndex((note) => note.id === last.current) + 1) % waiting.length]
      last.current = next?.id ?? null
      if (next) openNote(store, next, ask)
      else toast.add({ id: 'nothing-waits', title: 'Nothing waits for you', data: { lamp: 'off' } })
    })
    return () => store.goesToWaiting(null)
  }, [store, waiting, ask])
}

// isAbout: the page at this address is about the very run or plan of a note.
const isAbout = ({ path, query }: Address, { run }: Note): boolean => !!run && (path[0] === 'runs' ? path[1] === run : path[0] === 'new' && query.plan === run)

// saidHere: the page at this address is about the very run, plan or chat of a note, and shows how it stands on every
// tab, or it lists what needs you.
function saidHere(address: Address, note: Note): boolean {
  if (note.chat) return address.path[0] === 'new' && address.query.chat === note.chat
  if (!note.run || note.kind === 'extension') return false
  return isAbout(address, note) || (waitsOnYou(note) && needsInSight())
}

// needsInSight: the list of what needs you is on the page, on Home or in its panel, and not scrolled away.
function needsInSight(): boolean {
  return [...document.querySelectorAll('[data-slot=needs-you]')].some((list) => {
    const { top, bottom } = list.getBoundingClientRect()
    return bottom > 0 && top < window.innerHeight
  })
}

const DRAWN = 1500 // ms: a page that has to read something first has drawn it

// useReadHere reads the notes about what the page shows as the person has it in front of them.
function useReadHere(notes: readonly Note[]) {
  const address = useAddress()
  const sent = useRef(new Set<string>()) // on their way
  useEffect(() => {
    const read = () => {
      if (!inFront()) return
      const ids = notes.filter((note) => !note.read && !sent.current.has(note.id) && saidHere(address, note)).map((note) => note.id)
      if (!ids.length) return
      for (const id of ids) sent.current.add(id)
      markRead(ids).catch(() => ids.forEach((id) => sent.current.delete(id)))
    }
    read()
    const later = window.setTimeout(read, DRAWN)
    window.addEventListener('focus', read)
    document.addEventListener('visibilitychange', read)
    return () => {
      window.clearTimeout(later)
      window.removeEventListener('focus', read)
      document.removeEventListener('visibilitychange', read)
    }
  }, [notes, address])
}

// A note's toast: a terminal has one, which says what it has to say now. Those shown (by toast, the note it tells)
// go once their note is read or gone: the person saw it in the list, or went to what it is about.
const noticeOf = (note: Note) => (note.terminal ? `terminal:${note.terminal}` : `note:${note.id}`)
const noticed = new Map<string, string>()

// The notes that the system shows, by id: whether each waited, and how to take it back.
const inSystem = new Map<string, { waited: boolean; back: () => void }>()

// useAnnounce tells each fresh note once: a toast while the page is in front, a system notification
// while it is not (when the user chose them and the browser allows them). The system's goes once the note is read, or what
// waited is answered.
function useAnnounce(store: WorkbenchStore, ask: AskFunction) {
  const socket = useSocket()
  const prefs = usePrefsStore()
  useEffect(
    () =>
      socket.subscribe(TOPIC, (event) => {
        if (!isNoteList(event)) return
        const fresh = event.notes.filter((note) => event.fresh?.includes(note.id) && !told.has(note.id))
        for (const [notice, id] of noticed) {
          const stands = event.notes.some((note) => note.id === id && !note.read) || fresh.some((note) => noticeOf(note) === notice)
          if (stands) continue
          noticed.delete(notice)
          toast.close(notice)
        }
        for (const [id, { waited, back }] of inSystem) {
          const note = event.notes.find((one) => one.id === id)
          if (note && !note.read && (note.waiting || !waited)) continue
          inSystem.delete(id)
          back()
        }
        if (fresh.length === 0) return
        for (const note of fresh) told.add(note.id)
        if (!inFront()) {
          for (const note of fresh) {
            const back = tellSystem(prefs, { id: note.id, title: note.title, body: note.meta })
            if (back) inSystem.set(note.id, { waited: note.waiting === true, back })
          }
        }
        if (document.visibilityState === 'visible') {
          const news = inFront() ? fresh.filter((note) => !saidHere(store.address(), note)) : fresh
          for (const note of news.slice(0, MOST_TOASTS)) {
            const notice = {
              title: note.title,
              description: note.meta,
              data: { lamp: lampOf(note) },
              actionProps: note.kind === 'data-down' ? undefined : { children: note.offer ? 'Review' : 'Show', onClick: () => openNote(store, note, ask) },
            }
            if (note.extension) extensionNotice(note.extension, notice)
            else {
              noticed.set(noticeOf(note), note.id)
              toast.add({ ...notice, id: noticeOf(note) })
            }
          }
          const more = news.length - MOST_TOASTS
          if (more > 0) toast.add({ title: `${more} more in the bell`, data: { lamp: 'off' } })
        }
      }),
    [socket, prefs, store, ask],
  )
}
