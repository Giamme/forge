// A terminal tile's chrome in its group's header (Z20): on its tab the lamp, what runs in it and what that
// says it is doing, else its folder; beside the panel's own keys, Split right and Split down; End the
// terminal in its menu.
import { useState } from 'react'
import type { DockviewPanelApi, IDockviewPanel } from 'dockview-react'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { DropdownMenuItem } from '@/components/ui/dropdown-menu'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useAppStatus, useTopic } from '@/lib/live'
import { namesOf, useSaidTitles } from '@/lib/terminal-names'
import { sessionOf, terminalLamp, type TerminalList } from '@/lib/terminals'
import { useWorkbench } from './context'
import { Launcher } from '@/panels/terminal-launcher'
import { useTabName } from './tab-name'
import { didNotStart, launchFrom } from './terminal-for'
import { askToEnd, terminalOf } from './tiles'

// TileTitle is a tile's tab: its lamp (running, ended well or not), its name, and in quieter ink what its
// program says it is doing, else the folder it runs in. className is the name's.
export function TileTitle({ api, title, className }: { api: DockviewPanelApi; title: string; className?: string }) {
  const list = useTopic<TerminalList>('terminals')
  const titles = useSaidTitles()
  const id = terminalOf(api.id)
  const session = id ? sessionOf(list, id) : undefined
  const lamp = session ? terminalLamp(session) : ({ state: 'off', word: 'gone' } as const)
  const names = session && namesOf(session, titles.get(session.id))
  const shown = useTabName<HTMLSpanElement>([names?.name ?? title, names?.about].filter(Boolean).join(' '), api)
  return (
    <>
      <Lamp state={lamp.state} label={lamp.word} />
      <span ref={shown} className={className}>
        {names?.name ?? title}
      </span>{' '}
      {session && names && (
        <span data-slot="tile-about" title={`${names.about}\n${session.dir}`} className="ml-1 max-w-64 min-w-0 truncate text-[12px] text-muted-foreground">
          {names.about}
        </span>
      )}
    </>
  )
}

// TileKeys are a tile's own keys in its header, a new shell beside it, after the folder it runs in when its
// tab says something else.
export function TileKeys({ panel }: { panel: IDockviewPanel }) {
  const store = useWorkbench()
  const list = useTopic<TerminalList>('terminals')
  const titles = useSaidTitles()
  const status = useAppStatus()
  const id = terminalOf(panel.id)
  const session = id ? sessionOf(list, id) : undefined
  const names = session && namesOf(session, titles.get(session.id))
  const readOnly = list?.read_only ?? status?.read_only ?? false
  const locked = store.locked()
  const split = (prefer: 'right' | 'below') => void store.startTile(session?.dir ? { dir: session.dir } : {}, { beside: panel.id, prefer }).catch(didNotStart)
  const name = panel.title ?? panel.id
  const disabled = readOnly || locked
  const why = readOnly ? 'Read-only: no terminal opens' : locked ? 'This page is locked' : null
  return (
    <>
      {session && names && names.about !== names.folder && (
        <span data-slot="tile-meta" title={session.dir} className="max-w-48 min-w-0 truncate mono-meta text-muted-foreground">
          {names.folder}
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
            store.startTile(launchFrom(choice)).catch(didNotStart)
          }}
        />
      </PopoverContent>
    </Popover>
  )
}
