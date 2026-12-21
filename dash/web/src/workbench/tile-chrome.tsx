// A terminal tile's chrome in its group's header (Z20): the lamp on its tab; beside the panel's own
// keys, the harness or folder it runs in, Split right and Split down; End the terminal in its menu.
import { useState } from 'react'
import type { IDockviewPanel } from 'dockview-react'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { Empty, EmptyContent, EmptyDescription, EmptyTitle } from '@/components/ui/empty'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { toast } from '@/components/ui/toast'
import { useAppStatus, useTopic } from '@/lib/live'
import { sessionOf, terminalLamp, type TerminalList } from '@/lib/terminals'
import { useWorkbench } from './context'
import { Launcher } from '@/panels/terminal-launcher'
import { SHELL, type Launch } from '@/panels/terminal-parts'
import { askToEnd, metaOf, startTerminal, terminalOf, type TerminalLaunch } from './tiles'

// launchFrom is what the launcher's choice starts: a harness with its model, or a shell, in a folder.
function launchFrom({ harness, dir, model }: Launch): TerminalLaunch {
  if (harness === SHELL) return dir ? { dir } : {}
  return { harness, ...(dir ? { dir } : {}), ...(model ? { model } : {}) }
}

function failed(failure: unknown) {
  toast.add({ title: 'The terminal did not start', description: failure instanceof Error ? failure.message : String(failure), data: { lamp: 'red' } })
}

// TileLamp is the lamp on a tile's tab: running, ended well or not.
export function TileLamp({ panel }: { panel: string }) {
  const list = useTopic<TerminalList>('terminals')
  const id = terminalOf(panel)
  const session = id ? sessionOf(list, id) : undefined
  if (!session) return <Lamp state="off" label="gone" />
  const lamp = terminalLamp(session)
  return <Lamp state={lamp.state} label={lamp.word} />
}

// TileKeys are a tile's own keys in its header: what it runs in, and a new shell beside it.
export function TileKeys({ panel }: { panel: IDockviewPanel }) {
  const store = useWorkbench()
  const list = useTopic<TerminalList>('terminals')
  const status = useAppStatus()
  const id = terminalOf(panel.id)
  const session = id ? sessionOf(list, id) : undefined
  const readOnly = list?.read_only ?? status?.read_only ?? false
  const locked = store.locked()
  const split = (prefer: 'right' | 'below') => {
    startTerminal(session?.dir ? { dir: session.dir } : {}).then(
      (info) => store.openTile(info, { beside: panel.id, prefer, launch: session?.dir ? { dir: session.dir } : {} }),
      failed,
    )
  }
  const name = panel.title ?? panel.id
  const disabled = readOnly || locked
  const why = readOnly ? 'Read-only: no terminal opens' : locked ? 'This page is locked' : null
  return (
    <>
      {session && (
        <span data-slot="tile-meta" title={session.dir} className="max-w-48 min-w-0 truncate mono-meta text-muted-foreground">
          {metaOf(session)}
        </span>
      )}
      <Tip label={why ?? 'Split right: a new shell beside this one'}>
        <Button variant="ghost" size="icon-sm" aria-label={`Split ${name} right`} disabled={disabled} onClick={() => split('right')}>
          <Icon name="split" size={14} />
        </Button>
      </Tip>
      <Tip label={why ?? 'Split down: a new shell under this one'}>
        <Button variant="ghost" size="icon-sm" aria-label={`Split ${name} down`} disabled={disabled} onClick={() => split('below')}>
          <Icon name="split-down" size={14} />
        </Button>
      </Tip>
    </>
  )
}

// TileMenuItem ends the tile's terminal; the tile asks first while it runs.
export function TileMenuItem({ panel }: { panel: IDockviewPanel }) {
  return <DropdownMenuItem onClick={() => askToEnd(panel.id)}>End the terminal…</DropdownMenuItem>
}

// TilesEmpty is what a Terminals view with no tile says, with the ways to open one.
export function TilesEmpty() {
  const store = useWorkbench()
  const list = useTopic<TerminalList>('terminals')
  const status = useAppStatus()
  const [launching, setLaunching] = useState(false)
  const readOnly = list?.read_only ?? status?.read_only ?? false
  const open = (launch: TerminalLaunch) => startTerminal(launch).then((info) => store.openTile(info, { launch }), failed)
  return (
    <Empty className="h-full justify-center" data-slot="tiles-empty">
      <EmptyTitle>No terminal in this view</EmptyTitle>
      <EmptyDescription>
        {readOnly ? 'The app is read-only: it opens no terminal.' : 'Terminals live in the app: they keep running when the page reloads, and a tile closed here keeps its terminal.'}
      </EmptyDescription>
      {!readOnly && (
        <EmptyContent>
          <Button onClick={() => void open({})}>New terminal</Button>
          <Popover open={launching} onOpenChange={setLaunching}>
            <PopoverTrigger render={<Button variant="outline" aria-label="Open a harness or a shell in a folder" />}>Harness or folder…</PopoverTrigger>
            <PopoverContent align="center" className="w-64">
              <Launcher
                disabled={readOnly}
                onOpen={(choice) => {
                  setLaunching(false)
                  void open(launchFrom(choice))
                }}
              />
            </PopoverContent>
          </Popover>
        </EmptyContent>
      )}
    </Empty>
  )
}

// NewTerminalKey is the Terminals sidebar's New terminal: the launcher (a harness or a shell, its folder,
// its model), whose terminal opens as a tile beside the one in focus.
export function NewTerminalKey() {
  const store = useWorkbench()
  const list = useTopic<TerminalList>('terminals')
  const status = useAppStatus()
  const [launching, setLaunching] = useState(false)
  const readOnly = list?.read_only ?? status?.read_only ?? false
  return (
    <Popover open={launching} onOpenChange={setLaunching}>
      <Tip label={readOnly ? 'Read-only: no terminal opens' : 'New terminal: a harness or a shell, beside the tile in focus'}>
        <PopoverTrigger render={<Button variant="ghost" size="icon-sm" aria-label="New terminal" disabled={readOnly} />}>
          <Icon name="plus" size={15} />
        </PopoverTrigger>
      </Tip>
      <PopoverContent align="start" className="w-64">
        <Launcher
          disabled={readOnly}
          onOpen={(choice) => {
            setLaunching(false)
            const launch = launchFrom(choice)
            startTerminal(launch).then((info) => store.openTile(info, { launch }), failed)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}
