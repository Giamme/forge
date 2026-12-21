// A terminal tile (Z20): one terminal of the app, drawn as a panel instance terminal:<id> of the
// Terminals page, so a view tiles, splits, tabs, floats and pops out terminals as dockview does any
// panel. Closing the tile takes the terminal off the view and leaves it running; ending it is in the
// tile's menu and asks first while it runs. A tile whose terminal ended offers Start again, from the
// launch record the tile keeps.
import { useEffect, useEffectEvent, useRef, useState } from 'react'
import {
  AlertDialog,
  AlertDialogBody,
  AlertDialogCancel,
  AlertDialogContent,
  AlertDialogDescription,
  AlertDialogFooter,
  AlertDialogTitle,
} from '@/components/ui/alert-dialog'
import { Button } from '@/components/ui/button'
import { Empty, EmptyContent, EmptyDescription, EmptyTitle } from '@/components/ui/empty'
import { toast } from '@/components/ui/toast'
import { useTopic } from '@/lib/live'
import { usePref } from '@/lib/prefs'
import {
  closeTerminal,
  DEFAULT_FONT_SIZE,
  DEFAULT_SCROLLBACK,
  FONT_SIZE_KEY,
  isFontSize,
  isScreenReader,
  isScrollback,
  SCREEN_READER_KEY,
  SCROLLBACK_KEY,
  sessionOf,
  type TerminalInfo,
  type TerminalList,
} from '@/lib/terminals'
import { DEFAULT_UI_SCALE, isUIScale, UI_SCALE_KEY, zoomOf } from '@/theme/theme'
import { useWorkbench } from '@/workbench/context'
import { onPanelFocus } from '@/workbench/panel-focus'
import { PANEL_BY_ID, type PanelProps } from '@/workbench/panels'
import { isLaunch, launchOf, onAskToEnd, startTerminal, type TerminalLaunch } from '@/workbench/tiles'
import { TerminalView, type TerminalHandle } from './terminal-view'

function message(error: unknown): string {
  return error instanceof Error ? error.message : String(error)
}

export default function TerminalTile({ instance, api }: PanelProps) {
  const store = useWorkbench()
  const list = useTopic<TerminalList>('terminals')
  const [fontSize] = usePref(FONT_SIZE_KEY, DEFAULT_FONT_SIZE, isFontSize)
  const [scrollback] = usePref(SCROLLBACK_KEY, DEFAULT_SCROLLBACK, isScrollback)
  const [screenReader] = usePref(SCREEN_READER_KEY, false, isScreenReader)
  const [scale] = usePref(UI_SCALE_KEY, DEFAULT_UI_SCALE, isUIScale)
  const [searching, setSearching] = useState(false)
  const [asking, setAsking] = useState(false) // End the terminal? while it runs
  const handle = useRef<TerminalHandle>(null)
  const panel = api?.id
  const id = instance?.key
  const session = id ? sessionOf(list, id) : undefined
  const launch: TerminalLaunch | undefined = isLaunch(instance?.params.launch) ? instance.params.launch : session ? launchOf(session) : undefined
  const shown = !!session

  // A tile opened by the terminal's id alone takes its name and launch record once the list has it.
  useEffect(() => {
    if (!api || !session) return
    if (api.title === PANEL_BY_ID.terminal.title && session.title) api.setTitle(session.title)
    if (!isLaunch(instance?.params.launch)) api.updateParameters({ ...(instance?.params ?? {}), launch: launchOf(session) })
  }, [api, session, instance?.params])

  // The direction keys and a new tile give the keys to the terminal, not to the tab.
  useEffect(() => (panel && shown ? onPanelFocus(panel, () => handle.current?.focus()) : undefined), [panel, shown])

  // takeOff takes the tile off the view, with no Undo: its terminal is gone.
  const takeOff = () => {
    if (panel) store.removeQuietly(panel)
  }
  // end ends the terminal and takes its tile off.
  const end = (target: TerminalInfo) => {
    closeTerminal(target.id).catch((failure: unknown) => toast.add({ title: `${target.title} did not end`, description: message(failure), data: { lamp: 'red' } }))
    takeOff()
  }
  // again starts the terminal again from its launch record, in the tile's place.
  const again = () => {
    if (!launch || !panel) return
    const size = handle.current?.size()
    startTerminal(launch, size ? { cols: size.cols, rows: size.rows } : {}).then(
      (info) => {
        store.replaceTile(panel, info, launch)
        if (session) void closeTerminal(session.id).catch(() => {})
      },
      (failure: unknown) => toast.add({ title: 'The terminal did not start', description: message(failure), data: { lamp: 'red' } }),
    )
  }

  // End the terminal, from the tile's menu: asks first while it runs.
  const askedToEnd = useEffectEvent(() => {
    if (!session) return takeOff()
    if (session.running) setAsking(true)
    else end(session)
  })
  useEffect(() => (panel ? onAskToEnd(panel, askedToEnd) : undefined), [panel])

  if (!session) {
    if (!list) return <div data-slot="terminal-tile" className="h-full" aria-busy="true" />
    return (
      <div data-slot="terminal-tile" data-gone="" className="h-full overflow-auto">
        <Empty>
          <EmptyTitle>This terminal is gone</EmptyTitle>
          <EmptyDescription>It ended, and the app no longer keeps it{launch ? ': it can start again as it was.' : '.'}</EmptyDescription>
          <EmptyContent>
            {launch && <Button onClick={again}>Start again</Button>}
            <Button variant="outline" onClick={takeOff}>
              Close the tile
            </Button>
          </EmptyContent>
        </Empty>
      </div>
    )
  }
  return (
    <div data-slot="terminal-tile" className="h-full min-h-0">
      <TerminalView
        ref={handle}
        session={session}
        fontSize={fontSize}
        zoom={zoomOf(scale)}
        scrollback={scrollback}
        screenReader={screenReader}
        searching={searching}
        onFocus={() => {
          // The tile with the keys is the one in focus: its ring, its header's keys.
          if (api && !api.isActive) api.setActive()
        }}
        onSearch={() => setSearching(true)}
        onSearchClose={() => setSearching(false)}
        onRestart={again}
        onClose={() => end(session)}
      />
      <AlertDialog open={asking} onOpenChange={setAsking}>
        <AlertDialogContent>
          <AlertDialogBody>
            <AlertDialogTitle>End {session.title}?</AlertDialogTitle>
            <AlertDialogDescription>
              {session.running ? 'It stops the terminal and everything it started. Its tile closes.' : 'It has ended already: the app stops keeping it, and its tile closes.'}
            </AlertDialogDescription>
          </AlertDialogBody>
          <AlertDialogFooter>
            <span className="flex-1" />
            <AlertDialogCancel>Cancel</AlertDialogCancel>
            <Button
              variant="destructive"
              onClick={() => {
                setAsking(false)
                end(session)
              }}
            >
              End the terminal
            </Button>
          </AlertDialogFooter>
        </AlertDialogContent>
      </AlertDialog>
    </div>
  )
}
