// The Terminals panel of the drawer (board 6, Z23): shells inside the app, so nothing needs a terminal
// of its own. A tab for each terminal the app has (they live in the app, not the page: a reload finds
// them running) and one of them on screen; the Terminals page tiles many (Z20). "+" opens a shell in
// its place; a tab shows its terminal, and its × ends the terminal and everything it started. "Open in
// Terminals" moves the terminal to a view of the Terminals page.
//
// Which terminals this window shows, and where, is the window's own (sessionStorage): another window
// shows what it likes. The font size and scrollback are settings (Settings in the header).
//
// The chevron beside "+" opens the launcher: a harness (or a plain shell) in a repository with a model (F4);
// the session list beside them, in a wide panel, groups forge's agents at work, the terminals opened here
// and those that ended. Another panel can ask for a terminal to be shown (showTerminal).
import { useEffect, useMemo, useRef, useState } from 'react'
import { useCommands } from '@/workbench/context'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { working } from '@/lib/forge'
import { openHarness } from '@/lib/harnesses'
import { SHELL, type Launch } from '@/lib/launch'
import { useAppStatus, useRuns, useTopic } from '@/lib/live'
import { usePref } from '@/lib/prefs'
import { DEFAULT_UI_SCALE, isUIScale, UI_SCALE_KEY, zoomOf } from '@/theme/theme'
import { useNarrow } from '@/lib/size'
import { namesOf, useSaidTitles } from '@/lib/terminal-names'
import {
  closeTerminal,
  DEFAULT_FONT_SIZE,
  DEFAULT_SCROLLBACK,
  FONT_SIZE_KEY,
  SCREEN_READER_KEY,
  isScreenReader,
  isFontSize,
  isScrollback,
  onShowTerminal,
  openTerminal,
  SCROLLBACK_KEY,
  terminalLamp,
  terminalShown,
  wantedTerminal,
  type OpenTerminal,
  type TerminalInfo,
  type TerminalList,
} from '@/lib/terminals'
import { cn } from '@/lib/utils'
import { platform } from '@/workbench/keys'
import type { PanelProps } from '@/workbench/panels'
import { Launcher, SessionList } from './terminal-launcher'
import { loadView, VIEW_KEY, type View } from './terminal-parts'
import { TerminalView, type TerminalHandle } from './terminal-view'

const lampOf = terminalLamp

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

function isBool(value: unknown): value is boolean {
  return typeof value === 'boolean'
}

export default function TerminalsPanel(_props: PanelProps) {
  const commands = useCommands()
  const list = useTopic<TerminalList>('terminals')
  const titles = useSaidTitles()
  const status = useAppStatus()
  const runs = useRuns()
  const readOnly = list?.read_only ?? status?.read_only ?? false
  const [fontSize] = usePref(FONT_SIZE_KEY, DEFAULT_FONT_SIZE, isFontSize)
  const [scrollback] = usePref(SCROLLBACK_KEY, DEFAULT_SCROLLBACK, isScrollback)
  const [screenReader] = usePref(SCREEN_READER_KEY, false, isScreenReader)
  const [scale] = usePref(UI_SCALE_KEY, DEFAULT_UI_SCALE, isUIScale)
  const [view, setView] = useState<View>(loadView)
  const [pending, setPending] = useState<TerminalInfo[]>([]) // opened here, not on the list yet
  const [searching, setSearching] = useState<string | null>(null)
  const [launching, setLaunching] = useState(false) // the launcher popover beside "+"
  const [error, setError] = useState<string | null>(null)
  const handles = useRef(new Map<string, TerminalHandle>())
  const wantFocus = useRef(false)
  const [narrow, measure] = useNarrow(760)
  const [listOn, setListOn] = usePref('terminal.sessionList', true, isBool)
  // A terminal another panel asked for (showTerminal): shown once the list has it.
  const [asked, setAsked] = useState<string | null>(wantedTerminal)
  useEffect(() => {
    const first = wantedTerminal()
    if (first) terminalShown(first) // taken: this panel shows it
    return onShowTerminal((id) => {
      terminalShown(id)
      setAsked(id)
    })
  }, [])

  // A terminal opened here waits on its own list until the app lists it: then the list has it, and
  // from then on only the list says whether it is still there.
  const listed = list?.sessions
  const listedIds = useMemo(() => new Set((listed ?? []).map((session) => session.id)), [listed])
  if (pending.some((info) => listedIds.has(info.id))) setPending(pending.filter((info) => !listedIds.has(info.id)))
  const sessions = useMemo(() => [...(listed ?? []), ...pending.filter((info) => !listedIds.has(info.id))], [listed, listedIds, pending])
  const known = new Set(sessions.map((session) => session.id))
  let panes = view.panes.filter((id) => known.has(id)).slice(0, 1)
  if (panes.length === 0 && sessions.length > 0) panes = [sessions[sessions.length - 1].id]
  const focus = Math.min(view.focus, Math.max(panes.length - 1, 0))
  const current = panes[focus] as string | undefined
  // The panes in screen order, then the terminals off screen (kept, so their screens stay drawn).
  const byId = new Map(sessions.map((session) => [session.id, session]))
  const ordered = [...panes.map((id) => byId.get(id)!), ...sessions.filter((session) => !panes.includes(session.id))]

  const paneIds = panes.join(' ')
  useEffect(() => {
    try {
      sessionStorage.setItem(VIEW_KEY, JSON.stringify({ panes: paneIds ? paneIds.split(' ') : [], focus }))
    } catch {
      // storage refused: the view lasts as long as the page
    }
  }, [paneIds, focus])

  // The keys follow what the user picked, once its terminal is there.
  useEffect(() => {
    if (!wantFocus.current || !current) return
    const handle = handles.current.get(current)
    if (!handle) return
    wantFocus.current = false
    handle.focus()
  })

  const choose = (next: View, takeFocus = true) => {
    wantFocus.current = takeFocus
    setView(next)
  }

  // viewFor is the view that shows id: where it is, or in the focused pane.
  const viewFor = (id: string): View => {
    const at = panes.indexOf(id)
    if (at >= 0) return { panes, focus: at }
    if (panes.length === 0) return { panes: [id], focus: 0 }
    return { panes: panes.map((pane, index) => (index === focus ? id : pane)), focus }
  }
  const show = (id: string) => choose(viewFor(id))
  if (asked && known.has(asked)) {
    setAsked(null)
    setView(viewFor(asked))
  }

  const open = (
    request: OpenTerminal = {},
    replacing?: string,
    opener: (size: { cols?: number; rows?: number }) => Promise<TerminalInfo> = (size) => openTerminal({ ...size, ...request }),
  ) => {
    const size = current ? handles.current.get(current)?.size() : undefined
    opener({ cols: size?.cols, rows: size?.rows }).then(
      (info) => {
        setError(null)
        setPending((all) => [...all, info])
        if (replacing) {
          choose({ panes: panes.map((pane) => (pane === replacing ? info.id : pane)), focus })
          void closeTerminal(replacing).catch(() => {})
        } else if (panes.length === 0) {
          choose({ panes: [info.id], focus: 0 })
        } else {
          choose({ panes: panes.map((pane, index) => (index === focus ? info.id : pane)), focus })
        }
      },
      (failure: unknown) => setError(message(failure)),
    )
  }

  const end = (id: string) => {
    setPending((all) => all.filter((info) => info.id !== id))
    if (searching === id) setSearching(null)
    const at = panes.indexOf(id)
    if (at >= 0) choose({ panes: panes.filter((pane) => pane !== id), focus: at < focus ? focus - 1 : focus }, false)
    closeTerminal(id).catch((failure: unknown) => setError(message(failure)))
  }

  // launch opens what the launcher asks for: a harness with its model, or a shell, in its folder.
  const launch = ({ harness, dir, model }: Launch) => {
    if (harness === SHELL) return open(dir ? { dir } : {})
    open({}, undefined, (size) => openHarness(harness, { dir: dir || undefined, model: model || undefined, ...size }))
  }

  const toggleSearch = () => {
    if (!current) return
    setSearching(searching === current ? null : current)
  }

  if (!list) return <div data-slot="terminals" className="h-full" aria-busy="true" />

  const findKeys = platform() === 'mac' ? '⌘F' : 'Ctrl Shift F'
  // The list of the sessions, and of forge's agents at work: with neither there is nothing to list.
  const listShown = listOn && !narrow && (sessions.length > 0 || !!runs.value?.runs.some(working))
  return (
    <div ref={measure} data-slot="terminals" className="flex h-full min-h-0 flex-col">
      <div className="flex min-h-9 items-center gap-1 border-b border-rule px-1.5">
        {/* A list of buttons, not a tablist: each terminal has a close key beside it, which a tablist
            may not hold, and a tab selects no panel of its own here. */}
        <ul aria-label="Terminals" className="m-0 flex min-w-0 flex-1 list-none items-center gap-0.5 overflow-x-auto p-0">
          {sessions.map((session) => {
            const lamp = lampOf(session)
            const selected = session.id === current
            const shown = panes.includes(session.id)
            const { name, about } = namesOf(session, titles.get(session.id))
            return (
              <li
                key={session.id}
                data-slot="terminal-tab"
                data-shown={shown || undefined}
                className={cn(
                  'flex h-7 shrink-0 items-center rounded-small text-body',
                  selected ? 'bg-key text-ink-strong shadow-[inset_0_-2px_0_var(--fd-route)]' : shown ? 'text-ink' : 'text-ink-2',
                )}
              >
                <button
                  type="button"
                  aria-current={selected ? 'true' : undefined}
                  title={`${name}\n${about}\n${session.dir}`}
                  className="flex h-full cursor-pointer items-center gap-1.5 rounded-small pr-1 pl-2 outline-none hover:text-ink-strong focus-visible:ring-2 focus-visible:ring-route"
                  onClick={() => show(session.id)}
                >
                  <Lamp state={lamp.state} label={lamp.word} />
                  <span className="max-w-40 truncate">{name}</span>{' '}
                  <span className="max-w-48 truncate text-[12px] text-muted-foreground">{about}</span>
                  {!session.running && <span className="mono-meta text-muted-foreground">exit {session.exit_code ?? '?'}</span>}
                </button>
                <button
                  type="button"
                  aria-label={`Close ${session.title}`}
                  title="Close: ends the terminal and what runs in it"
                  className="mr-0.5 grid size-key-small cursor-pointer place-items-center rounded-small text-muted-foreground outline-none hover:bg-key-hover hover:text-ink-strong focus-visible:ring-2 focus-visible:ring-route"
                  onClick={() => end(session.id)}
                >
                  <Icon name="close" size={12} />
                </button>
              </li>
            )
          })}
        </ul>
        <Tip label={readOnly ? 'Read-only: no terminal opens' : 'New terminal: a plain shell'}>
          <Button variant="ghost" size="icon-sm" aria-label="New terminal" disabled={readOnly} onClick={() => open()}>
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
            <PopoverContent align="end" className="w-64">
              <Launcher
                disabled={readOnly}
                onOpen={(choice) => {
                  setLaunching(false)
                  launch(choice)
                }}
              />
            </PopoverContent>
          </Popover>
        )}
        <Tip label="Open in Terminals: a tile of a view, with room for many">
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label="Open in Terminals"
            disabled={!current}
            onClick={() => {
              const session = current ? sessions.find((s) => s.id === current) : undefined
              if (session) commands.openInTerminals(session)
            }}
          >
            <Icon name="popout" size={15} />
          </Button>
        </Tip>
        {!narrow && (
          <Tip label={listOn ? 'Hide the session list' : 'Show the session list'}>
            <Button variant="ghost" size="icon-sm" aria-label="Session list" aria-pressed={listOn} onClick={() => setListOn(!listOn)}>
              <Icon name="list" size={15} />
            </Button>
          </Tip>
        )}
        <Tip label="Find in the terminal" shortcut={findKeys}>
          <Button variant="ghost" size="icon-sm" aria-label="Find" aria-pressed={!!current && searching === current} disabled={!current} onClick={toggleSearch}>
            <Icon name="search" size={15} />
          </Button>
        </Tip>
      </div>
      {error && (
        <p role="alert" className="m-0 border-b border-rule px-3 py-1.5 text-body text-alert-ink">
          {error}
        </p>
      )}
      <div className="flex min-h-0 flex-1">
        {listShown && (
          <div className="w-60 flex-none border-r border-rule">
            <SessionList sessions={sessions} current={current} onShow={show} />
          </div>
        )}
        {sessions.length === 0 ? (
          <div className="min-h-0 flex-1 overflow-auto">
            <Empty className="min-h-full">
              <EmptyIcon name="term" />
              <EmptyTitle>No terminal open</EmptyTitle>
              <EmptyDescription>
                {readOnly
                  ? 'The app is read-only: it opens no terminal.'
                  : 'Shells live in the app: they keep running when the page reloads.'}
              </EmptyDescription>
              {!readOnly && (
                <EmptyContent>
                  <Button onClick={() => open()}>New terminal</Button>
                  <Button variant="outline" onClick={() => setLaunching(true)}>
                    Harness or folder…
                  </Button>
                </EmptyContent>
              )}
            </Empty>
          </div>
        ) : (
          <div data-slot="terminal-panes" className="flex min-h-0 min-w-0 flex-1 flex-col">
            {ordered.map((session) => {
              const index = panes.indexOf(session.id)
              const focused = index === focus && index >= 0
              return (
                <section
                  key={session.id}
                  aria-label={session.title}
                  data-slot="terminal-pane"
                  data-focused={focused || undefined}
                  hidden={index < 0}
                  className="flex min-h-0 min-w-0 flex-1 flex-col bg-glass"
                >
                  <div className="min-h-0 flex-1">
                    <TerminalView
                      ref={(handle) => {
                        if (handle) handles.current.set(session.id, handle)
                        else handles.current.delete(session.id)
                      }}
                      session={session}
                      fontSize={fontSize}
                      zoom={zoomOf(scale)}
                      scrollback={scrollback}
                      screenReader={screenReader}
                      searching={searching === session.id}
                      onFocus={() => {
                        const at = panes.indexOf(session.id)
                        if (at >= 0 && at !== focus) setView({ panes, focus: at })
                      }}
                      onSearch={() => setSearching(session.id)}
                      onSearchClose={() => setSearching(null)}
                      onRestart={() => open({ command: session.command, dir: session.dir, title: session.title }, session.id)}
                      onClose={() => end(session.id)}
                    />
                  </div>
                </section>
              )
            })}
          </div>
        )}
      </div>
    </div>
  )
}
