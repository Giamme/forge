// The panel chrome dockview draws with: the tab (the shown one in strong ink and underlined, its grip
// on hover), the head's keys (the panel menu, maximise, close) and what an empty centre says.
import { useEffect, useReducer, useRef } from 'react'
import type { IDockviewHeaderActionsProps, IDockviewPanel, IDockviewPanelHeaderProps, IWatermarkPanelProps } from 'dockview-react'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import { DropdownMenu, DropdownMenuContent, DropdownMenuTrigger } from '@/components/ui/dropdown-menu'
import { Empty, EmptyContent, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { usePanelFace, type PanelFace } from '@/lib/panel-face'
import { useWorkbench } from './context'
import { documentOf } from './documents'
import { HeaderKeys, KeysWithoutRoom } from './HeaderKeys'
import { InItsWindow } from './InItsWindow'
import { shortcut } from './keys'
import { PanelEntries } from './PanelEntries'
import { registry } from './registry'
import { useFrontTabInSight } from './tab-in-sight'
import { useTabName } from './tab-name'
import { TabMarks } from './TabMarks'
import { terminalFor } from './terminal-for'
import { TerminalsHome } from './TerminalsHome'
import { SplitKey, TaskTileTitle, TileFolder, TileTitle } from './tile-chrome'
import { isTile, taskOf } from './tiles'
import { useNoTerminal, useTileName } from './use-tile'
import { WorkspacesHome } from './WorkspacesHome'

const TITLE = 'relative label-plate text-[13px] text-muted-foreground group-hover/tab:text-ink in-[.dv-active-tab]:text-ink-strong'

export function Tab({ api, params }: IDockviewPanelHeaderProps<{ count?: number; launch?: unknown }>) {
  const store = useWorkbench()
  const face = usePanelFace(api.id)
  useRerender([api.onDidLocationChange])
  const title = face?.title ?? store.tabWord(api.id) ?? api.title ?? registry.get(api.id)?.title ?? api.id
  const terminal = isTile(api.id)
  const task = taskOf(api.id)
  // A tile's tab shows more than the panel's title, and names itself.
  const tile = terminal || task !== null
  const shown = useTabName<HTMLSpanElement>(tile ? null : title, api)
  useFrontTabInSight(shown, api)
  return (
    <span
      ref={shown}
      data-slot="panel-tab"
      data-tile={tile || undefined}
      className="group/tab relative flex h-full min-w-0 items-center gap-1 px-1.5"
    >
      {/* In the room before the title, so that a title stands in the same place whichever tab is shown. */}
      <span
        aria-hidden="true"
        className="absolute top-1/2 -left-[3px] hidden -translate-y-1/2 cursor-grab text-muted-foreground opacity-0 group-hover/tab:opacity-100 in-[.dv-active-tab]:inline-flex"
      >
        <Icon name="grip" size={10} />
      </span>
      {terminal && <TileTitle api={api} title={title} launch={params?.launch} className={TITLE} />}
      {task && <TaskTileTitle api={api} {...task} className={TITLE} />}
      {!tile && <span className={TITLE}>{title}</span>}
      {typeof params?.count === 'number' && <span className="mono-meta text-muted-foreground">{params.count}</span>}
      <TabMarks panel={api.id} />
    </span>
  )
}

// useRerender re-renders on each event given.
function useRerender(subscribe: ((listener: () => void) => { dispose(): void })[]) {
  const [, rerender] = useReducer((n: number) => n + 1, 0)
  useEffect(() => {
    const subscriptions = subscribe.map((on) => on(() => rerender()))
    return () => subscriptions.forEach((s) => s.dispose())
    // eslint-disable-next-line react-hooks/exhaustive-deps -- the events are stable for one group
  }, subscribe)
}

export function HeaderActions({ api, containerApi, activePanel }: IDockviewHeaderActionsProps) {
  useRerender([containerApi.onDidMaximizedGroupChange, api.onDidLocationChange, api.onDidActivePanelChange, containerApi.onDidAddPanel, containerApi.onDidRemovePanel])
  if (!activePanel) return null
  return <InItsWindow api={activePanel.api}>{isTile(activePanel.id) ? <TileActions panel={activePanel} /> : <PanelActions panel={activePanel} />}</InItsWindow>
}

// PanelActions are a panel's own keys: what its extension puts there, its menu, maximise, and close (for those that
// close; in the drawer the last key puts the drawer away). A group's head shows them for its active panel; the page
// header for the panel of the page's tab in front (whose extension's keys an extension's page has in its first row).
export function PanelActions({ panel, tabsHere = true, keys = true }: { panel: IDockviewPanel; tabsHere?: boolean; keys?: boolean }) {
  const store = useWorkbench()
  const name = store.nameOf(panel.id)
  const inDrawer = store.inDrawer(panel.id)
  return (
    <div data-slot="panel-actions" className="flex h-full min-w-0 items-center gap-1 pr-1.5 pl-1">
      {keys && <HeaderKeys panel={panel.id} quiet />}
      <MoreKey panel={panel} name={name} tabsHere={tabsHere} />
      {panel.api.location.type === 'grid' && <MaximiseKey panel={panel} name={name} />}
      {inDrawer ? <HideDrawerKey /> : registry.get(panel.id)?.closable && <CloseKey panel={panel} label={`Close ${name}`} />}
    </div>
  )
}

// TileActions are a tile's: a split, its menu and close, on the tile in use and the one under the pointer (dock.css),
// so that a page of tiles is calm. Maximise is a double click on the head, or in the menu; a tile that fills the page
// has the key back.
function TileActions({ panel }: { panel: IDockviewPanel }) {
  const name = useTileName(panel)
  const filling = panel.api.isMaximized()
  return (
    <div data-slot="tile-actions" className="flex h-full min-w-0 items-center gap-1 pr-1.5 pl-1">
      <TileFolder panel={panel} />
      <span data-slot="tile-keys" data-filling={filling || undefined} className="flex flex-none items-center gap-1">
        <SplitKey panel={panel} name={name} />
        <MoreKey panel={panel} name={name} />
        {filling && <MaximiseKey panel={panel} name={name} />}
        <CloseKey panel={panel} label={`Take ${name} off this view`} tip={`Take ${name} off this view: it keeps running`} />
      </span>
    </div>
  )
}

function MoreKey({ panel, name, tabsHere = true }: { panel: IDockviewPanel; name: string; tabsHere?: boolean }) {
  const page = useRef<PanelFace | null>(null) // of the extension whose key was picked in the menu
  const left = () => {
    const face = page.current
    page.current = null
    face?.focus()
    return !face
  }
  return (
    <DropdownMenu>
      <Tip label={`More actions for ${name}`}>
        <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`More actions for ${name}`} />}>
          <Icon name="more" size={14} />
        </DropdownMenuTrigger>
      </Tip>
      <DropdownMenuContent align="end" finalFocus={left}>
        <KeysWithoutRoom panel={panel} picked={(face) => (page.current = face)} />
        <PanelEntries panel={panel} tabs={tabsHere ? panel.group.panels : []} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

function MaximiseKey({ panel, name }: { panel: IDockviewPanel; name: string }) {
  const store = useWorkbench()
  const filling = panel.api.isMaximized()
  const words = filling ? `Restore ${name}` : `Maximise ${name}`
  return (
    <Tip label={words} shortcut={shortcut({ kind: 'maximize' })}>
      <Button variant="ghost" size="icon-sm" aria-label={words} aria-pressed={filling} onClick={() => store.toggleMaximize(panel)}>
        <Icon name={filling ? 'restore' : 'max'} size={14} />
      </Button>
    </Tip>
  )
}

// HideDrawerKey puts the drawer away with what is in it, whatever that is: the next time it opens as it was, and the page
// counts as unchanged. One panel is taken off it in the panel's menu.
function HideDrawerKey() {
  const store = useWorkbench()
  const words = 'Hide the drawer'
  return (
    <Tip label={words} shortcut={shortcut({ kind: 'region', region: 'drawer' })}>
      <Button variant="ghost" size="icon-sm" aria-label={words} onClick={() => store.toggleRegion('drawer')}>
        <Icon name="close" size={14} />
      </Button>
    </Tip>
  )
}

function CloseKey({ panel, label, tip = label }: { panel: IDockviewPanel; label: string; tip?: string }) {
  const store = useWorkbench()
  const locked = store.locked() && !documentOf(panel) // what is open is no part of the layout
  return (
    <Tip label={locked ? 'This page is locked: unlock it in the page menu to close a panel' : tip} shortcut={locked ? undefined : shortcut({ kind: 'close' })}>
      <Button variant="ghost" size="icon-sm" aria-label={label} disabled={locked} onClick={() => panel.api.close()}>
        <Icon name="close" size={14} />
      </Button>
    </Tip>
  )
}

export function Watermark({ group }: IWatermarkPanelProps) {
  const store = useWorkbench()
  const dock = group?.api.location
  if (dock?.type === 'edge') return dock.position === 'bottom' ? <EmptyDrawer /> : <EmptyPane />
  if (store.resolved?.page.tiles) return <TerminalsHome />
  // Workspaces (Z29): the page of all of them, and one with nothing in it yet.
  if (store.resolved?.page.id === 'workspaces') {
    if (store.workspaceComing()) {
      return (
        <Empty className="h-full" data-area="workspaces" aria-busy="true">
          <EmptyIcon name="layout" />
          <EmptyTitle>Opening the workspace</EmptyTitle>
          <EmptyDescription>An extension brings it, and the app is reading its extensions.</EmptyDescription>
        </Empty>
      )
    }
    if (!store.resolved.params.workspace) return <WorkspacesHome />
    return (
      <Empty className="h-full" data-area="workspaces">
        <EmptyIcon name="layout" />
        <EmptyTitle>This workspace is empty</EmptyTitle>
        <EmptyDescription>What you arrange here is kept under its name.</EmptyDescription>
        <AddFirst />
      </Empty>
    )
  }
  // An extension's bare address, while the app reads its extensions: which page it is, their list says.
  if (!dock && store.resolved?.page.id === 'extensions/panel' && !store.resolved.params.panel) return <div data-slot="extension-waits" className="h-full" aria-busy="true" />
  return (
    <Empty className="h-full">
      <EmptyIcon name="layout" />
      <EmptyTitle>Nothing in the main area</EmptyTitle>
      <EmptyDescription>Add a panel, or drag one here by its tab.</EmptyDescription>
      <AddFirst />
    </Empty>
  )
}

// AddFirst opens the list of Add panel, which stays at its key in the page header as the page fills.
function AddFirst() {
  const store = useWorkbench()
  return (
    <EmptyContent>
      <Button data-main disabled={!store.canAddPanel()} onClick={() => store.setAdding(true)}>
        <Icon name="plus" size={13} />
        Add panel
      </Button>
    </EmptyContent>
  )
}

function EmptyPane() {
  return (
    <Empty className="h-full">
      <EmptyIcon name="layout" />
      <EmptyTitle>Nothing here</EmptyTitle>
      <EmptyDescription>Drag a panel here by its tab.</EmptyDescription>
    </Empty>
  )
}

// EmptyDrawer offers what a drawer is opened for most: a terminal beside what the page shows.
function EmptyDrawer() {
  const store = useWorkbench()
  const readOnly = useNoTerminal()
  return (
    <Empty className="h-full">
      <EmptyIcon name="term" />
      <EmptyTitle>Nothing in the drawer</EmptyTitle>
      <EmptyDescription>{readOnly ? 'Drag a panel here by its tab.' : 'A terminal has room here, or any panel you drag in by its tab.'}</EmptyDescription>
      {!readOnly && (
        <EmptyContent>
          <Button onClick={() => void terminalFor(store, store.launchHere())}>New terminal</Button>
        </EmptyContent>
      )}
    </Empty>
  )
}
