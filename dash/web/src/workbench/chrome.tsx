// The panel chrome dockview draws with: the tab (the shown one in strong ink and underlined, its grip
// on hover), the header's actions (close for terminals, the panel menu, maximise) and what an empty
// centre says.
import { useEffect, useReducer } from 'react'
import type { IDockviewHeaderActionsProps, IDockviewPanel, IDockviewPanelHeaderProps, IWatermarkPanelProps } from 'dockview-react'
import { Icon } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
import { Button } from '@/components/ui/button'
import {
  DropdownMenu,
  DropdownMenuContent,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuGroup,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Empty, EmptyDescription, EmptyIcon, EmptyTitle } from '@/components/ui/empty'
import { usePanelFace } from '@/lib/panel-face'
import { useWorkbench } from './context'
import { HeaderKeys, PanelMarks } from './HeaderKeys'
import { InItsWindow } from './InItsWindow'
import { available, shortcut } from './keys'
import { registry } from './registry'
import { useTabName } from './tab-name'
import { TerminalsHome } from './TerminalsHome'
import { TileKeys, TileMenuItem, TileTitle } from './tile-chrome'
import { isTile } from './tiles'
import { WorkspacesHome } from './WorkspacesHome'

const TITLE = 'relative label-plate text-[13px] text-muted-foreground group-hover/tab:text-ink in-[.dv-active-tab]:text-ink-strong'

export function Tab({ api, params }: IDockviewPanelHeaderProps<{ count?: number }>) {
  const face = usePanelFace(api.id)
  const title = face?.title ?? api.title ?? registry.get(api.id)?.title ?? api.id
  const shown = useTabName<HTMLSpanElement>(isTile(api.id) ? null : title, api)
  return (
    <span ref={shown} data-slot="panel-tab" className="group/tab relative flex h-full items-center gap-1 px-1.5">
      {/* In the room before the title, so that a title stands in the same place whichever tab is shown. */}
      <span
        aria-hidden="true"
        className="absolute top-1/2 -left-[3px] hidden -translate-y-1/2 cursor-grab text-muted-foreground opacity-0 group-hover/tab:opacity-100 in-[.dv-active-tab]:inline-flex"
      >
        <Icon name="grip" size={10} />
      </span>
      {isTile(api.id) ? <TileTitle api={api} title={title} className={TITLE} /> : <span className={TITLE}>{title}</span>}
      {typeof params?.count === 'number' && <span className="mono-meta text-muted-foreground">{params.count}</span>}
      <PanelMarks panel={api.id} />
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
  return (
    <InItsWindow api={activePanel.api}>
      <PanelActions panel={activePanel} />
    </InItsWindow>
  )
}

// PanelActions are a panel's own keys: what its extension puts there, close (for those that close), its
// menu and maximise. A group's header shows them for its active panel; the page header for the panel of the
// page's tab in front (whose extension's keys an extension's page has in its first row).
export function PanelActions({ panel: activePanel, tabsHere = true, keys = true }: { panel: IDockviewPanel; tabsHere?: boolean; keys?: boolean }) {
  const store = useWorkbench()
  const name = activePanel.title ?? activePanel.id
  const def = registry.get(activePanel.id)
  const location = activePanel.api.location.type
  const maximized = activePanel.api.isMaximized()
  const locked = store.locked()
  const tabs = tabsHere ? activePanel.group.panels : []
  const tile = isTile(activePanel.id)
  return (
    <div data-slot="panel-actions" className="flex h-full min-w-0 items-center gap-1 pr-1.5 pl-1">
      {tile && <TileKeys panel={activePanel} />}
      {keys && <HeaderKeys panel={activePanel.id} quiet />}
      {def?.closable && (
        <Tip
          label={locked ? 'This page is locked: unlock it in the page menu to close a panel' : tile ? `Take ${name} off this view: it keeps running` : `Close ${name}`}
          shortcut={locked ? undefined : shortcut({ kind: 'close' })}
        >
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={tile ? `Take ${name} off this view` : `Close ${name}`}
            disabled={locked}
            onClick={() => activePanel.api.close()}
          >
            <Icon name="close" size={14} />
          </Button>
        </Tip>
      )}
      <DropdownMenu>
        <Tip label={`More actions for ${name}`}>
          <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label={`More actions for ${name}`} />}>
            <Icon name="more" size={14} />
          </DropdownMenuTrigger>
        </Tip>
        <DropdownMenuContent align="end">
          {tabs.length > 1 && (
            <>
              <DropdownMenuGroup>
                <DropdownMenuLabel>Tabs here</DropdownMenuLabel>
                {tabs.map((panel) => (
                  <DropdownMenuItem key={panel.id} onClick={() => panel.api.setActive()}>
                    <span className="w-3.5 flex-none">{panel.id === activePanel.id && <Icon name="check" size={13} />}</span>
                    {panel.title ?? panel.id}
                  </DropdownMenuItem>
                ))}
              </DropdownMenuGroup>
              <DropdownMenuSeparator />
            </>
          )}
          <DropdownMenuGroup>
            <DropdownMenuLabel>{name}</DropdownMenuLabel>
            {location === 'grid' && (
              <DropdownMenuItem onClick={() => store.toggleMaximize(activePanel)}>
                {maximized ? 'Restore' : 'Maximise'}
                <DropdownMenuShortcut>{shortcut({ kind: 'maximize' })}</DropdownMenuShortcut>
              </DropdownMenuItem>
            )}
            <DropdownMenuItem disabled={locked} onClick={() => store.toggleFloat(activePanel)}>
              {location === 'floating' ? 'Dock in the centre' : 'Float'}
              <DropdownMenuShortcut>{shortcut({ kind: 'float' })}</DropdownMenuShortcut>
            </DropdownMenuItem>
            {location !== 'popout' && available({ kind: 'popout' }) && (
              <DropdownMenuItem disabled={locked} onClick={() => void store.popout(activePanel)}>
                Open in its own window
                <DropdownMenuShortcut>{shortcut({ kind: 'popout' })}</DropdownMenuShortcut>
              </DropdownMenuItem>
            )}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          <DropdownMenuGroup>
            <DropdownMenuLabel>{locked ? 'Move to (this page is locked)' : 'Move to'}</DropdownMenuLabel>
            {(['main', 'detail', 'drawer'] as const).map((region) => (
              <DropdownMenuItem key={region} disabled={locked} onClick={() => store.moveTo(activePanel, region)}>
                {region === 'main' ? 'The main area' : region === 'detail' ? 'The detail pane' : 'The drawer'}
              </DropdownMenuItem>
            ))}
          </DropdownMenuGroup>
          <DropdownMenuSeparator />
          {tile && <TileMenuItem panel={activePanel} />}
          <DropdownMenuItem disabled={locked} onClick={() => activePanel.api.close()}>
            Close
            <DropdownMenuShortcut>{shortcut({ kind: 'close' })}</DropdownMenuShortcut>
          </DropdownMenuItem>
        </DropdownMenuContent>
      </DropdownMenu>
      {location === 'grid' && (
        <Tip label={maximized ? `Restore ${name}` : `Maximise ${name}`} shortcut={shortcut({ kind: 'maximize' })}>
          <Button
            variant="ghost"
            size="icon-sm"
            aria-label={maximized ? `Restore ${name}` : `Maximise ${name}`}
            aria-pressed={maximized}
            onClick={() => store.toggleMaximize(activePanel)}
          >
            <Icon name={maximized ? 'restore' : 'max'} size={14} />
          </Button>
        </Tip>
      )}
    </div>
  )
}

export function Watermark({ group }: IWatermarkPanelProps) {
  const store = useWorkbench()
  const dock = group?.api.location.type === 'edge'
  if (!dock && store.resolved?.page.tiles) return <TerminalsHome />
  // Workspaces (Z29): the page of all of them, and one with nothing in it yet.
  if (!dock && store.resolved?.page.id === 'workspaces') {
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
        <EmptyDescription>Add panel in the page header puts any panel here. What you arrange is kept under its name.</EmptyDescription>
      </Empty>
    )
  }
  // An extension's bare address, while the app reads its extensions: which page it is, their list says.
  if (!dock && store.resolved?.page.id === 'extensions/panel' && !store.resolved.params.panel) return <div data-slot="extension-waits" className="h-full" aria-busy="true" />
  return (
    <Empty className="h-full">
      <EmptyIcon name="layout" />
      <EmptyTitle>{dock ? 'Nothing here' : 'Nothing in the main area'}</EmptyTitle>
      <EmptyDescription>Add a panel from the page header, or drag one here by its tab.</EmptyDescription>
    </Empty>
  )
}
