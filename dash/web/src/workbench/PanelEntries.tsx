// What one can do with a panel, as the entries of a menu: More in its head, and a right click on its tab or its head.
import type { IDockviewPanel } from 'dockview-react'
import { Icon } from '@/components/icons'
import { DropdownMenuGroup, DropdownMenuItem, DropdownMenuLabel, DropdownMenuSeparator, DropdownMenuShortcut } from '@/components/ui/dropdown-menu'
import { TerminalEntries } from '@/panels/terminal-entries'
import { useWorkbench } from './context'
import { available, shortcut } from './keys'
import { REGION_SIDE } from './pages'
import { nameOfPanel, terminalOf } from './tiles'
import { useNoTerminal, useTileSession } from './use-tile'

const PLACES = [
  { region: 'main', name: 'the main area' },
  { region: 'detail', name: 'the detail pane' },
  { region: 'drawer', name: 'the drawer' },
] as const

type Region = (typeof PLACES)[number]['region']

// regionNow is the region of the page a panel is in: null for one that floats or has a window of its own.
function regionNow({ api }: IDockviewPanel): Region | null {
  const { location } = api
  if (location.type === 'grid') return 'main'
  if (location.type !== 'edge') return null
  return PLACES.find(({ region }) => region !== 'main' && REGION_SIDE[region] === location.position)?.region ?? null
}

// tabs are the panels of its group, for the menu that lists them.
export function PanelEntries({ panel, tabs = [] }: { panel: IDockviewPanel; tabs?: readonly IDockviewPanel[] }) {
  const store = useWorkbench()
  const { type } = panel.api.location
  const locked = store.locked()
  const terminal = terminalOf(panel.id)
  const here = regionNow(panel)
  return (
    <>
      {tabs.length > 1 && (
        <>
          <DropdownMenuGroup>
            <DropdownMenuLabel>Tabs here</DropdownMenuLabel>
            {tabs.map((tab) => (
              <DropdownMenuItem key={tab.id} onClick={() => tab.api.setActive()}>
                <span data-slot="menu-tick" className="w-3.5 flex-none">
                  {tab.id === panel.id && <Icon name="check" size={14} />}
                </span>
                {nameOfPanel(tab)}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
        </>
      )}
      <DropdownMenuGroup>
        <DropdownMenuLabel>{locked ? `${nameOfPanel(panel)} (this page is locked)` : nameOfPanel(panel)}</DropdownMenuLabel>
        {terminal && <SplitEntries panel={panel.id} />}
        {type === 'grid' && (
          <DropdownMenuItem onClick={() => store.toggleMaximize(panel)}>
            {panel.api.isMaximized() ? 'Restore' : 'Maximise'}
            <DropdownMenuShortcut>{shortcut({ kind: 'maximize' })}</DropdownMenuShortcut>
          </DropdownMenuItem>
        )}
        <DropdownMenuItem disabled={locked} onClick={() => store.toggleFloat(panel)}>
          {type === 'floating' ? 'Dock in the centre' : 'Float'}
          <DropdownMenuShortcut>{shortcut({ kind: 'float' })}</DropdownMenuShortcut>
        </DropdownMenuItem>
        {type !== 'popout' && available({ kind: 'popout' }) && (
          <DropdownMenuItem disabled={locked} onClick={() => void store.popout(panel)}>
            Open in its own window
            <DropdownMenuShortcut>{shortcut({ kind: 'popout' })}</DropdownMenuShortcut>
          </DropdownMenuItem>
        )}
        {PLACES.filter(({ region }) => region !== here).map(({ region, name }) => (
          <DropdownMenuItem key={region} disabled={locked} onClick={() => store.moveTo(panel, region)}>
            Move to {name}
          </DropdownMenuItem>
        ))}
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
      {terminal && <TileEntries panel={panel} />}
      <DropdownMenuItem disabled={locked} onClick={() => panel.api.close()}>
        {terminal ? 'Close the tile' : 'Close'}
        <DropdownMenuShortcut>{shortcut({ kind: 'close' })}</DropdownMenuShortcut>
      </DropdownMenuItem>
    </>
  )
}

function SplitEntries({ panel }: { panel: string }) {
  const store = useWorkbench()
  const off = useNoTerminal() || store.locked()
  return (
    <>
      <DropdownMenuItem disabled={off} onClick={() => store.splitTile(panel, 'right')}>
        Split right
        <DropdownMenuShortcut>{shortcut({ kind: 'split', to: 'right' })}</DropdownMenuShortcut>
      </DropdownMenuItem>
      <DropdownMenuItem disabled={off} onClick={() => store.splitTile(panel, 'below')}>
        Split down
        <DropdownMenuShortcut>{shortcut({ kind: 'split', to: 'below' })}</DropdownMenuShortcut>
      </DropdownMenuItem>
    </>
  )
}

function TileEntries({ panel }: { panel: IDockviewPanel }) {
  const store = useWorkbench()
  const session = useTileSession(panel.id)
  return session ? <TerminalEntries session={session} from={() => panel.group.element} onEnded={() => store.tileEnded(panel.id)} /> : null
}
