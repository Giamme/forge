// A terminal tile (Z20): one terminal of the app, drawn as a panel instance terminal:<id> of the
// Terminals page, so a view tiles, splits, tabs, floats and pops out terminals as dockview does any
// panel. Closing the tile takes the terminal off the view and leaves it running; ending it is in the
// tile's menu and asks first while it runs. A tile whose terminal ended offers Start again, from the
// launch record the tile keeps.
import { useCallback, useEffect, useRef, useState, useSyncExternalStore } from 'react'
import { Button } from '@/components/ui/button'
import { DropdownMenuItem, DropdownMenuSeparator } from '@/components/ui/dropdown-menu'
import { Empty, EmptyContent, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { useTopic } from '@/lib/live'
import { askName } from '@/lib/terminal-asks'
import { busyWith, closeTerminal, sessionOf, type TerminalList } from '@/lib/terminals'
import { useWorkbench } from '@/workbench/context'
import { onFindInside } from '@/workbench/panel-find'
import { onPanelFocus } from '@/workbench/panel-focus'
import { PANEL_BY_ID, type PanelProps } from '@/workbench/panels'
import { didNotStart, endTile } from '@/workbench/terminal-for'
import { isLaunch, launchOf, type TerminalLaunch } from '@/workbench/tiles'
import { useTerminalLook } from './terminal-parts'
import { TerminalView, type TerminalHandle } from './terminal-view'

// useInUse says whether the tile is the one in use of all on the page.
function useInUse(api: PanelProps['api']): boolean {
  const follow = useCallback(
    (changed: () => void) => {
      const following = api?.onDidActiveChange(changed)
      return () => following?.dispose()
    },
    [api],
  )
  return useSyncExternalStore(follow, () => api?.isActive ?? true)
}

export default function TerminalTile({ instance, api }: PanelProps) {
  const store = useWorkbench()
  const list = useTopic<TerminalList>('terminals')
  const look = useTerminalLook()
  const [searching, setSearching] = useState(false)
  const handle = useRef<TerminalHandle>(null)
  const restart = useRef<HTMLButtonElement>(null)
  const panel = api?.id
  const inUse = useInUse(api)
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

  // The direction keys and a new tile give the keys to the terminal, not to the tab; to Start again when it is gone.
  const known = !!list
  useEffect(() => (panel && known ? onPanelFocus(panel, () => (handle.current ? handle.current.focus() : restart.current?.focus())) : undefined), [panel, known, shown])

  useEffect(() => (panel && shown ? onFindInside(panel, () => handle.current?.find()) : undefined), [panel, shown])

  // end ends the terminal, and takes its tile off the view.
  const end = () => panel && endTile(store, panel, session, handle.current?.element())
  // again starts the terminal again from its launch record, in the tile's place.
  const again = () => {
    if (!launch || !panel) return
    store.startTile(launch, { size: handle.current?.size(), replace: panel }).then(
      () => {
        if (session) void closeTerminal(session.id).catch(() => {})
      },
      didNotStart,
    )
  }

  if (!session) {
    if (!list) return <div data-slot="terminal-tile" className="h-full" aria-busy="true" />
    const gone = store.goneTiles(list)
    return (
      <div data-slot="terminal-tile" data-gone="" className="h-full overflow-auto">
        <Empty className="min-h-full">
          <EmptyIcon name="term" />
          <EmptyTitle>This terminal is gone</EmptyTitle>
          <EmptyDescription>It ended, and the app no longer keeps it.</EmptyDescription>
          <EmptyContent>
            {launch && (
              // Where several have ended, the bright key is the one of the tile in use.
              <Button ref={restart} variant={inUse || gone.length < 2 ? 'default' : 'outline'} onClick={again}>
                Start again
              </Button>
            )}
            {panel && gone.length > 1 && (
              <Button variant="outline" onClick={() => void store.startAllAgain(gone, panel)}>
                Start all {gone.length} again
              </Button>
            )}
            <Button variant="outline" onClick={end}>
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
        {...look}
        searching={searching}
        menu={
          <>
            <DropdownMenuItem disabled={!panel || store.locked()} onClick={() => panel && store.splitTile(panel, 'right')}>
              Split right
            </DropdownMenuItem>
            <DropdownMenuItem disabled={!panel || store.locked()} onClick={() => panel && store.splitTile(panel, 'below')}>
              Split down
            </DropdownMenuItem>
            <DropdownMenuSeparator />
            <DropdownMenuItem onClick={() => askName(session, handle.current?.element())}>Rename…</DropdownMenuItem>
            <DropdownMenuItem onClick={end}>{busyWith(session) ? 'End the terminal…' : 'End the terminal'}</DropdownMenuItem>
          </>
        }
        onFocus={() => {
          // The tile with the keys is the one in focus: its ring, its header's keys.
          if (api && !api.isActive) api.setActive()
        }}
        onSearch={() => setSearching(true)}
        onSearchClose={() => setSearching(false)}
        onRestart={again}
        onClose={end}
      />
    </div>
  )
}
