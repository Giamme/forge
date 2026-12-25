// A terminal tile's chrome in its group's head (Z20): on its tab the lamp, what runs in it and what that says it is
// doing, else its folder; Split right beside the panel's own keys. The rest is in its menu (PanelEntries.tsx).
import { useEffect, useState } from 'react'
import type { DockviewPanelApi, IDockviewPanel } from 'dockview-react'
import { Lamp } from '@/components/forge/lamp'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { Popover, PopoverContent, PopoverTrigger } from '@/components/ui/popover'
import { useRun } from '@/lib/live'
import { findTask } from '@/lib/parts'
import { taskLook } from '@/lib/status'
import { namesOf } from '@/lib/terminal-names'
import { terminalLamp } from '@/lib/terminals'
import { saysMore } from '@/lib/words'
import { Launcher } from '@/panels/terminal-launcher'
import { useWorkbench } from './context'
import { shortcut } from './keys'
import { useTabName } from './tab-name'
import { didNotStart, launchFrom } from './terminal-for'
import { goneNames, noteTile } from './tiles'
import { useNoTerminal, useTileSession } from './use-tile'

// TileTitle is a tile's tab: its lamp (at work, waiting for the person, ended well or not), its name, and in quieter
// ink what its program says it is doing, else the folder it is in. launch is how it was started, for a tile whose
// terminal is gone; className is the name's.
export function TileTitle({ api, title, launch, className }: { api: DockviewPanelApi; title: string; launch?: unknown; className?: string }) {
  const session = useTileSession(api.id)
  const lamp = session ? terminalLamp(session) : ({ state: 'off', word: 'gone' } as const)
  const { name, about } = session ? namesOf(session) : goneNames(title, launch)
  const shown = useTabName<HTMLSpanElement>([name, about].filter(Boolean).join(' '), api)
  const { id } = api
  const short = session && namesOf(session).short
  const dir = session && (session.folder ?? session.dir)
  useEffect(() => {
    if (short) noteTile(id, { name: short, dir })
  }, [id, short, dir])
  return (
    <>
      <Lamp state={lamp.state} label={lamp.word} className="mr-1" />
      <span ref={shown} className={className}>
        {name}
      </span>{' '}
      {about && (
        <span data-slot="tile-about" title={[about, dir].filter(Boolean).join('\n')} className="ml-1 min-w-0 truncate text-[12px] text-muted-foreground">
          {about}
        </span>
      )}
    </>
  )
}

// TaskTileTitle is the tab of a task's session in a view that follows a run: the task's lamp, its name, and in quieter
// ink what it is about. The bar under it leaves the name and the lamp to it (session.tsx).
export function TaskTileTitle({ api, run, task, className }: { api: DockviewPanelApi; run: string; task: string; className?: string }) {
  const { value } = useRun(run)
  const found = value && findTask(value, task)
  const look = found ? taskLook(found) : ({ lamp: 'off', word: 'gone' } as const)
  const about = saysMore(task, found?.title)
  const shown = useTabName<HTMLSpanElement>([task, about].filter(Boolean).join(' '), api)
  return (
    <>
      <Lamp state={look.lamp} label={look.word} className="mr-1" />
      <span ref={shown} className={className}>
        {task}
      </span>{' '}
      {about && (
        <span data-slot="tile-about" title={about} className="ml-1 min-w-0 truncate text-[12px] text-muted-foreground">
          {about}
        </span>
      )}
    </>
  )
}

// TileFolder is the folder of a tile whose tab says something else, where its head has the room (dock.css).
export function TileFolder({ panel }: { panel: IDockviewPanel }) {
  const session = useTileSession(panel.id)
  const names = session && namesOf(session)
  if (!names || names.about.endsWith(names.folder)) return null
  return (
    <span data-slot="tile-folder" title={session.folder ?? session.dir} className="max-w-48 min-w-0 truncate text-[12px] text-muted-foreground">
      {names.folder}
    </span>
  )
}

// SplitKey opens a shell beside a tile, in the folder its terminal is in.
export function SplitKey({ panel, name }: { panel: IDockviewPanel; name: string }) {
  const store = useWorkbench()
  const readOnly = useNoTerminal()
  const locked = store.locked()
  return (
    <Tip
      label={readOnly ? 'Read-only: no terminal opens' : locked ? 'This page is locked' : 'Split right: a new shell beside this one'}
      shortcut={readOnly || locked ? undefined : shortcut({ kind: 'split', to: 'right' })}
    >
      <Button data-slot="split-key" variant="ghost" size="icon-sm" aria-label={`Split ${name} right`} disabled={readOnly || locked} onClick={() => store.splitTile(panel.id, 'right')}>
        <Icon name="split" size={14} />
      </Button>
    </Tip>
  )
}

// NewTerminalKey is the Terminals sidebar's New terminal: the launcher (a harness or a shell, its folder,
// its model), whose terminal opens as a tile of the view.
export function NewTerminalKey() {
  const store = useWorkbench()
  const [launching, setLaunching] = useState(false)
  const readOnly = useNoTerminal()
  return (
    <Popover open={launching} onOpenChange={setLaunching}>
      <Tip label={readOnly ? 'Read-only: no terminal opens' : 'New terminal: a harness or a shell'} shortcut={readOnly ? undefined : shortcut({ kind: 'terminal' })}>
        <PopoverTrigger render={<Button variant="ghost" size="icon-sm" aria-label="New terminal" disabled={readOnly} />}>
          <Icon name="plus" size={15} />
        </PopoverTrigger>
      </Tip>
      <PopoverContent aria-label="New terminal" align="start" className="w-64">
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
