// The Terminals panel of the drawer (board 6, Z23): shells inside the app, beside what the page shows. A tab for each
// terminal the app has (they live in the app, not the page: a reload finds them running), and one of them on screen;
// the Terminals page tiles many (Z20). "+" opens a shell in the folder of what the page is about, the chevron beside
// it a harness, or a shell in another folder (F4). × ends a terminal and everything it started, after asking when
// that stops something. What else one can do with a terminal is in its menu, which a right click opens too.
//
// Which terminal this window shows is the window's own (sessionStorage): another window shows what it likes. A
// terminal is drawn once it has been shown here, and stays drawn. Another panel can ask for one (showTerminal).
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { useTabRow } from '@/components/tab-row'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuContent, DropdownMenuItem, DropdownMenuSeparator, DropdownMenuShortcut, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Empty, EmptyContent, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { working } from '@/lib/forge'
import { useRuns, useTopic } from '@/lib/live'
import { usePref } from '@/lib/prefs'
import { useNarrow } from '@/lib/size'
import { askEnd } from '@/lib/terminal-asks'
import { namesOf } from '@/lib/terminal-names'
import { busyWith, closeTerminal, onShowTerminal, terminalLamp, terminalShown, wantedTerminal, type TerminalInfo, type TerminalList, type WantedTerminal } from '@/lib/terminals'
import { cn } from '@/lib/utils'
import { useCommands } from '@/workbench/context'
import { shortcut } from '@/workbench/keys'
import { onCloseInside } from '@/workbench/panel-close'
import { onFindInside } from '@/workbench/panel-find'
import { keysFree, onPanelFocus } from '@/workbench/panel-focus'
import type { PanelProps } from '@/workbench/panels'
import { PointMenu } from '@/workbench/PieceMenu'
import { didNotStart, launchFrom } from '@/workbench/terminal-for'
import type { TerminalLaunch } from '@/workbench/tiles'
import { startToType } from '@/workbench/type-ahead'
import { pointOf, type Point } from '@/workbench/use-pieces'
import { useNoTerminal } from '@/workbench/use-tile'
import { TerminalEntries } from './terminal-entries'
import { Launcher, SessionList } from './terminal-launcher'
import { KEYS_HERE, loadShown, SHOWN_KEY, useTerminalLook } from './terminal-parts'
import { TerminalView, type TerminalHandle } from './terminal-view'

const isBool = (value: unknown): value is boolean => typeof value === 'boolean'

export default function TerminalsPanel({ api }: PanelProps) {
  const store = useCommands()
  const list = useTopic<TerminalList>('terminals')
  const runs = useRuns()
  const readOnly = useNoTerminal()
  const look = useTerminalLook()
  const [picked, setPicked] = useState(loadShown)
  const [drawn, setDrawn] = useState<string[]>([]) // shown here once
  const [pending, setPending] = useState<TerminalInfo[]>([]) // opened here, not on the list yet
  const [searching, setSearching] = useState<string | null>(null)
  const [launching, setLaunching] = useState(false) // the launcher beside "+"
  const [menu, setMenu] = useState<{ session: TerminalInfo; point: Point } | null>(null) // of a tab
  const handles = useRef(new Map<string, TerminalHandle>())
  const first = useRef<HTMLButtonElement>(null) // New terminal, where there is none
  const wantsKeys = useRef<string | null>(null) // the terminal to have the keys once it is drawn
  const [narrow, measure] = useNarrow(760)
  const [listOn, setListOn] = usePref('terminal.session-list', false, isBool)

  // A terminal opened here waits on a list of its own until the app lists it: from then on only the app's list says
  // whether it is still there.
  const listed = new Set(list?.sessions.map((session) => session.id))
  if (pending.some((info) => listed.has(info.id))) setPending(pending.filter((info) => !listed.has(info.id)))
  const sessions = [...(list?.sessions ?? []), ...pending.filter((info) => !listed.has(info.id))]
  const current = sessions.find((session) => session.id === picked) ?? sessions.at(-1)
  const shown = current?.id
  if (shown && !drawn.includes(shown)) setDrawn([...drawn, shown])
  const { ref: tabs, className: tabRow } = useTabRow<HTMLUListElement>(`${shown} ${sessions.length}`)

  useEffect(() => {
    try {
      if (shown) sessionStorage.setItem(SHOWN_KEY, shown)
    } catch {
      // storage refused: it lasts as long as the page
    }
  }, [shown])

  const show = (id: string, keys = true) => {
    wantsKeys.current = keys ? id : null
    setPicked(id)
  }

  // The keys go to the terminal the person picked once it is drawn, and to the one on screen when the drawer opens.
  useEffect(() => {
    const handle = shown && wantsKeys.current === shown ? handles.current.get(shown) : undefined
    if (!handle) return
    wantsKeys.current = null
    handle.focus()
  })
  const takeKeys = useEffectEvent(() => {
    const handle = shown ? handles.current.get(shown) : undefined
    return handle ? handle.focus() : first.current?.focus()
  })
  const ready = !!list
  useEffect(() => (ready ? onPanelFocus('terminals', () => takeKeys()) : undefined), [ready])

  // One that another panel asked for is shown once the list has it.
  const [asked, setAsked] = useState(() => wantedTerminal()?.id ?? null)
  useEffect(() => {
    // Taken: this panel shows it.
    const take = ({ id, keys }: WantedTerminal) => {
      terminalShown(id)
      wantsKeys.current = keys ? id : null
      setAsked(id)
    }
    const before = wantedTerminal()
    if (before) take(before)
    return onShowTerminal(take)
  }, [])
  const found = !!asked && sessions.some((session) => session.id === asked)
  if (found) {
    setAsked(null)
    setPicked(asked)
  }

  // open starts a terminal and shows it; instead is one that ended, which it takes the place of.
  const open = (launch: TerminalLaunch, instead?: TerminalInfo) => {
    const size = shown ? handles.current.get(shown)?.size() : undefined
    const free = keysFree()
    startToType(launch, { cols: size?.cols, rows: size?.rows }).then((info) => {
      setPending((all) => [...all, info])
      show(info.id, free())
      if (instead) void closeTerminal(instead.id).catch(() => undefined)
    }, didNotStart)
  }
  const openShell = () => {
    const dir = store.launchHere().dir ?? current?.folder ?? current?.dir
    open(dir ? { dir } : {})
  }

  // ended takes a terminal that the person ended off the panel; the one beside it shows.
  const ended = (session: TerminalInfo) => {
    setPending((all) => all.filter((info) => info.id !== session.id))
    if (searching === session.id) setSearching(null)
    if (session.id !== shown) return
    const at = sessions.findIndex((other) => other.id === session.id)
    const beside = sessions[at + 1] ?? sessions[at - 1]
    if (beside) show(beside.id)
  }
  const end = (session: TerminalInfo, from: Element | null | undefined) => askEnd(session, () => ended(session), from)

  // Cmd W ends the terminal on screen, as its × does, and the drawer goes with the last one.
  const closeOne = useEffectEvent(() => {
    if (!current) return false
    const last = sessions.length === 1
    const gone = () => {
      ended(current)
      if (last && store.inDrawer('terminals') && store.regionShown('drawer')) store.toggleRegion('drawer')
    }
    askEnd(current, gone, handles.current.get(current.id)?.element())
    return true
  })
  useEffect(() => onCloseInside('terminals', () => closeOne()), [])
  useEffect(() => (shown ? onFindInside('terminals', () => handles.current.get(shown)?.find()) : undefined), [shown])

  if (!list) return <div data-slot="terminals" className="h-full" aria-busy="true" />

  const listShown = listOn && !narrow && (sessions.length > 0 || !!runs.value?.runs.some(working))
  const none = readOnly ? 'Read-only: no terminal opens' : null
  return (
    <div ref={measure} data-slot="terminals" className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-9 items-center gap-1 border-b border-rule px-1.5">
        {/* A list of buttons, not a tablist: each terminal has a close key beside it, which a tablist may not hold,
            and a tab selects no panel of its own here. */}
        <ul ref={tabs} aria-label="Terminals" className={cn(tabRow, 'm-0 flex min-w-0 list-none items-center gap-1 px-0 py-1')}>
          {sessions.map((session) => (
            <TerminalTab
              key={session.id}
              session={session}
              shown={session.id === shown}
              onShow={() => show(session.id)}
              onMenu={(point) => setMenu({ session, point })}
              onEnd={(from) => end(session, from)}
            />
          ))}
        </ul>
        <Tip label={none ?? 'New terminal'} shortcut={none ? undefined : shortcut({ kind: 'terminal' })}>
          <Button variant="ghost" size="icon-sm" aria-label="New terminal" disabled={readOnly} onClick={openShell}>
            <Icon name="plus" size={15} />
          </Button>
        </Tip>
        {!readOnly && (
          <Popover open={launching} onOpenChange={setLaunching}>
            <Tip label="Open a harness or a shell in a folder">
              <PopoverTrigger render={<Button variant="ghost" size="icon-sm" aria-label="Open a harness or a shell in a folder" />}>
                <Icon name="chev-d" size={12} />
              </PopoverTrigger>
            </Tip>
            <PopoverContent aria-label="Open a harness or a shell in a folder" align="end" className="w-64">
              <Launcher
                disabled={readOnly}
                onOpen={(choice) => {
                  setLaunching(false)
                  open(launchFrom(choice))
                }}
              />
            </PopoverContent>
          </Popover>
        )}
        <span className="flex-1" />
        <DropdownMenu>
          <Tip label="More for terminals">
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="More for terminals" />}>
              <Icon name="more" size={14} />
            </DropdownMenuTrigger>
          </Tip>
          <DropdownMenuContent align="end">
            {current && (
              <>
                <DropdownMenuItem onClick={() => setSearching(current.id)}>
                  Find…
                  <DropdownMenuShortcut>{KEYS_HERE().find}</DropdownMenuShortcut>
                </DropdownMenuItem>
                <Entries session={current} from={() => handles.current.get(current.id)?.element()} onEnded={() => ended(current)} />
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuCheckboxItem checked={listOn && !narrow} disabled={narrow} onCheckedChange={(on) => setListOn(on)}>
              List what runs beside it
            </DropdownMenuCheckboxItem>
          </DropdownMenuContent>
        </DropdownMenu>
      </div>
      <div className="flex min-h-0 flex-1">
        {listShown && (
          <div className="w-60 flex-none border-r border-rule">
            <SessionList sessions={sessions} current={shown} onShow={show} />
          </div>
        )}
        {sessions.length === 0 ? (
          <div className="min-h-0 flex-1 overflow-auto">
            <Empty className="min-h-full">
              <EmptyIcon name="term" />
              <EmptyTitle>No terminal open</EmptyTitle>
              <EmptyDescription>{readOnly ? 'The app is read-only: it opens no terminal.' : 'A shell here keeps running when the page reloads.'}</EmptyDescription>
              {!readOnly && (
                <EmptyContent>
                  <Button ref={first} onClick={openShell}>
                    New terminal
                  </Button>
                </EmptyContent>
              )}
            </Empty>
          </div>
        ) : (
          <div className="min-h-0 min-w-0 flex-1">
            {sessions
              .filter((session) => session.id === shown || drawn.includes(session.id))
              .map((session) => (
                <section key={session.id} aria-label={namesOf(session).name} data-slot="terminal-pane" hidden={session.id !== shown} className="h-full min-h-0 bg-glass">
                  <TerminalView
                    ref={(handle) => {
                      if (handle) handles.current.set(session.id, handle)
                      else handles.current.delete(session.id)
                    }}
                    session={session}
                    {...look}
                    searching={searching === session.id}
                    menu={<Entries session={session} from={() => handles.current.get(session.id)?.element()} onEnded={() => ended(session)} />}
                    onFocus={() => {
                      if (api && !api.isActive) api.setActive() // the drawer with the keys is the panel in use
                    }}
                    onSearch={() => setSearching(session.id)}
                    onSearchClose={() => setSearching(null)}
                    onRestart={() => open({ command: session.command, dir: session.dir, title: session.title }, session)}
                    onClose={() => end(session, handles.current.get(session.id)?.element())}
                  />
                </section>
              ))}
          </div>
        )}
      </div>
      {menu && (
        <PointMenu point={menu.point} onClose={() => setMenu(null)}>
          <Entries session={menu.session} from={() => menu.point.at} onEnded={() => ended(menu.session)} />
        </PointMenu>
      )}
    </div>
  )
}

// Entries are what one can do with a terminal of the drawer: what one can anywhere, and to have it as a tile.
function Entries({ session, from, onEnded }: { session: TerminalInfo; from(): Element | null | undefined; onEnded(): void }) {
  const store = useCommands()
  return (
    <>
      <DropdownMenuItem onClick={() => store.openInTerminals(session)}>Open in Terminals</DropdownMenuItem>
      <TerminalEntries session={session} from={from} onEnded={onEnded} />
    </>
  )
}

// TerminalTab is a terminal's tab: its lamp, its name and what it says it is doing. A middle click ends it, as its ×.
function TerminalTab({ session, shown, onShow, onMenu, onEnd }: { session: TerminalInfo; shown: boolean; onShow(): void; onMenu(point: Point): void; onEnd(from: Element): void }) {
  const lamp = terminalLamp(session)
  const { name, about } = namesOf(session)
  const words = !session.running ? `Take ${name} off the list` : busyWith(session) ? `End ${name}, and what runs in it` : `End ${name}`
  return (
    <li
      data-slot="terminal-tab"
      data-chosen={shown || undefined}
      className={cn('flex h-7 flex-none items-center rounded-small text-body', shown ? 'bg-module-2 text-ink-strong shadow-[inset_0_0_0_1px_var(--fd-rule-2)]' : 'text-ink-2')}
      onContextMenu={(event) => {
        event.preventDefault()
        onMenu(pointOf(event))
      }}
      onMouseDown={(event) => event.button > 0 && event.preventDefault()}
      onAuxClick={(event) => event.button === 1 && onEnd(event.currentTarget)}
    >
      <button
        type="button"
        aria-current={shown ? 'true' : undefined}
        title={`${name}\n${about}\n${session.folder ?? session.dir}`}
        className="flex h-full cursor-pointer items-center gap-1.5 rounded-small pr-1 pl-2 outline-none hover:text-ink-strong focus-visible:ring-2 focus-visible:ring-route"
        onClick={onShow}
      >
        <Lamp state={lamp.state} label={lamp.word} />
        <span className="max-w-40 truncate">{name}</span> <span className="max-w-48 truncate text-[12px] text-muted-foreground">{about}</span>
        {!session.running && <span className="mono-meta text-muted-foreground">exit {session.exit_code ?? '?'}</span>}
      </button>
      <Tip label={words}>
        <button
          type="button"
          aria-label={words}
          className="mr-0.5 grid size-key-small cursor-pointer place-items-center rounded-small text-muted-foreground outline-none hover:bg-key-hover hover:text-ink-strong focus-visible:ring-2 focus-visible:ring-route"
          onClick={(event) => onEnd(event.currentTarget)}
        >
          <Icon name="close" size={12} />
        </button>
      </Tip>
    </li>
  )
}
