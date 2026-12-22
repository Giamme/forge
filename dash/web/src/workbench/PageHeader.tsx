// The page header (Z6, Z7): Back and Forward, the breadcrumb (area, item, tab, each a link), search,
// Add panel, the region toggles, the Customized mark with Reset, and the page's menu; below it, the
// page's tabs. The tabs are the panels of the page's tabs group, whose own dockview header is hidden: a
// click goes to the tab's address, Ctrl click opens it beside, and a tab dragged out onto the page
// splits the main area there (Undo puts it back). In the app's own window the header is the window's
// title bar too (lib/desktop.ts): it drags the window and carries the window's buttons.
// The page of an extension that is an app of its own has the app's name and icon first, then what its panel
// says it shows (panel.set), the AI at work in it, and the panel's own keys (panel.actions); Add panel is in
// the page's menu there. One tab alone is no row of tabs.
import { Fragment, useEffect, useRef, useState, type DragEvent, type FormEvent, type MouseEvent } from 'react'
import { Icon, type IconName } from '@/components/icons'
import { Tip } from '@/components/tooltip-button'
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
import {
  DropdownMenu,
  DropdownMenuCheckboxItem,
  DropdownMenuContent,
  DropdownMenuGroup,
  DropdownMenuItem,
  DropdownMenuLabel,
  DropdownMenuSeparator,
  DropdownMenuShortcut,
  DropdownMenuSub,
  DropdownMenuSubContent,
  DropdownMenuSubTrigger,
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { FieldError } from '@/components/ui/field'
import { Input } from '@/components/ui/input'
import { Kbd } from '@/components/ui/kbd'
import { toast } from '@/components/ui/toast'
import { Toggle } from '@/components/ui/toggle'
import { copyText } from '@/lib/clipboard'
import { useChats, chatTitle } from '@/lib/chats'
import { aboutProject } from '@/lib/extension-pieces'
import { extensionBySlug, useExtensions, usePickedRoot } from '@/lib/extensions'
import { useRuns } from '@/lib/live'
import { usePanelFace } from '@/lib/panel-face'
import { planTitle, usePlanNamed } from '@/lib/plans'
import { useProjects } from '@/lib/projects'
import { runTitle } from '@/lib/runview'
import { cn } from '@/lib/utils'
import { format } from './address'
import { PanelActions } from './chrome'
import { AtWork, HeaderKeys, PanelMarks } from './HeaderKeys'
import { NewRunSteps } from './NewRunSteps'
import { PieceKeys } from './Pieces'
import { TerminalViewTabs } from './TerminalViews'
import { NameDialog, WorkspaceItems, WorkspaceShows, type Naming } from './WorkspaceHeader'
import { ProjectStrip } from './ProjectStrip'
import { RunStrip } from './RunStrip'
import { useWorkbench } from './context'
import { available, historyKeys, shortcut } from './keys'
import { crumbs, panelsOf, type PageTab } from './pages'
import { extensionPanelId, isExtensionPanel, registry, type ExtensionApp } from './registry'
import { NAME_MAX } from './saved-layouts'
import type { WorkbenchStore } from './store'
import { endTabDrag, startTabDrag, TAB_DRAG_TYPE } from './tab-drag'
import { useTabCount } from './tab-count'
import { usePlaced } from './use-pieces'
import { WindowControls } from './WindowControls'

export function PageHeader() {
  const store = useWorkbench()
  const r = store.resolved
  const name = useItemName(store)
  const [saving, setSaving] = useState(false)
  const [naming, setNaming] = useState<Naming>(null)
  const workspace = store.workspaceShown()
  const changed = store.customized()
  const locked = store.locked()
  const here = format(store.address())
  const app = r?.app
  // The panel an extension's page is about: the one in front of its tabs.
  const front = r?.page.id === 'extensions/panel' ? (store.frontPanel()?.id ?? extensionPanelId(r.params.extension, r.params.panel)) : undefined
  const face = usePanelFace(front)
  const placed = usePlaced('app.header', aboutProject(usePickedRoot()))
  const trail = r ? crumbs(r, name) : []
  if (face?.title) trail.push({ label: face.title, href: null })
  return (
    <div data-slot="page-header" className="flex-none border-b border-rule bg-desk">
      <div data-window-drag className="flex min-h-11 flex-wrap items-center gap-x-2.5 gap-y-1.5 px-2.5 py-1 box-border">
        <span className="flex flex-none">
          <Tip label="Back" shortcut={historyKeys().back}>
            <Button variant="ghost" size="icon-sm" aria-label="Back" disabled={!store.history.canBack()} onClick={() => store.back()}>
              <Icon name="chev-l" size={16} />
            </Button>
          </Tip>
          <Tip label="Forward" shortcut={historyKeys().forward}>
            <Button variant="ghost" size="icon-sm" aria-label="Forward" disabled={!store.history.canForward()} onClick={() => store.forward()}>
              <Icon name="chev-r" size={16} />
            </Button>
          </Tip>
        </span>
        <nav aria-label="Where you are" className="flex min-w-0 flex-[1_1_120px] items-center gap-1.5">
          {/* Without the room, the names between the area and what is shown give way. */}
          {trail.map((crumb, index) => {
            const last = index === trail.length - 1
            return (
              <span
                key={index}
                className={cn('flex items-center gap-1.5', last ? (index > 1 ? 'max-w-[60%] flex-none' : 'min-w-0') : index > 0 ? 'min-w-0' : 'flex-none')}
              >
                {index > 0 && (
                  <span aria-hidden="true" className="flex text-muted-foreground">
                    <Icon name="chev-r" size={12} />
                  </span>
                )}
                {app && index === 0 && <Icon name={app.icon} size={16} className="text-ink-strong" />}
                {last || !crumb.href ? (
                  <span aria-current={last ? 'page' : undefined} className={cn('truncate whitespace-nowrap', last ? 'text-[14px] font-semibold text-ink-strong' : 'text-ink-2')}>
                    {crumb.label}
                  </span>
                ) : (
                  <a
                    href={crumb.href}
                    title={index > 0 ? crumb.label : undefined}
                    className="truncate whitespace-nowrap text-ink-2 no-underline hover:text-ink-strong hover:underline"
                    onClick={(event) => {
                      if (event.button !== 0 || event.metaKey || event.ctrlKey) return
                      event.preventDefault()
                      store.go(crumb.href!)
                    }}
                  >
                    {crumb.label}
                  </a>
                )}
              </span>
            )
          })}
          {front && <PanelMarks panel={front} />}
        </nav>
        {workspace && <WorkspaceShows store={store} />}
        {app && <AtWork extension={app.key} />}
        {front && <HeaderKeys panel={front} />}
        {changed && (
          <span data-slot="page-customized" className="flex flex-none items-center gap-1.5">
            <span className="inline-flex items-center gap-1.5 rounded-small border border-warn-rule px-1.5 label-small text-warn-ink">Customized</span>
            <Tip label={`Put ${store.pageName()} back as it comes`}>
              <Button variant="outline" size="sm" onClick={() => store.resetPage()}>
                <Icon name="undo" size={13} />
                Reset
              </Button>
            </Tip>
          </span>
        )}
        <Tip label="Search or go to" shortcut={shortcut({ kind: 'palette' })}>
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => store.setPalette(true)}
            className="flex h-7 min-w-0 flex-[0_1_230px] cursor-pointer items-center gap-2 rounded-key border border-rule-2 bg-field px-2.5 text-muted-foreground outline-offset-0 box-border hover:text-ink focus-visible:border-route"
          >
            <Icon name="search" size={14} />
            <span className="flex-1 truncate text-left">Search or go to</span>
            <Kbd>{shortcut({ kind: 'palette' })}</Kbd>
          </button>
        </Tip>
        <PieceKeys placed={placed} />
        {!app && <AddPanel store={store} />}
        <Regions store={store} app={app} />
        <DropdownMenu>
          <Tip label="More for this page">
            <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="More for this page" />}>
              <Icon name="more" size={16} />
            </DropdownMenuTrigger>
          </Tip>
          <DropdownMenuContent align="end" className="w-72">
            {app && <AppItems store={store} app={app} />}
            {workspace && (
              <>
                <DropdownMenuGroup>
                  <DropdownMenuLabel>{name}</DropdownMenuLabel>
                  <WorkspaceItems store={store} id={workspace} page onName={setNaming} />
                </DropdownMenuGroup>
                <DropdownMenuSeparator />
              </>
            )}
            <DropdownMenuGroup>
              <DropdownMenuLabel>This page</DropdownMenuLabel>
              <DropdownMenuItem disabled={!store.canUndo()} onClick={() => store.undo()}>
                <Icon name="undo" size={14} />
                <span className="min-w-0 truncate">{store.undoLabel() ? `Undo: ${store.undoLabel()}` : 'Undo'}</span>
              </DropdownMenuItem>
              <DropdownMenuItem disabled={!!r?.page.tiles && !store.tilesHere().length && !store.terminalView()?.follows} onClick={() => store.resetPage()}>
                <Icon name="refresh" size={14} />
                {r?.page.tiles ? store.resetWords().ask : 'Reset this page'}
              </DropdownMenuItem>
              <DropdownMenuCheckboxItem checked={locked} onCheckedChange={(on) => store.setLocked(on)}>
                Lock this page
              </DropdownMenuCheckboxItem>
              {r?.page.id !== 'workspaces' && (
                <DropdownMenuItem disabled={store.saved.readOnly} onClick={() => setSaving(true)}>
                  <Icon name="save" size={14} />
                  Save as a workspace…
                </DropdownMenuItem>
              )}
              <DropdownMenuItem disabled={!store.canAddBarView()} onClick={() => store.setBarDialog({ mode: 'add', fromPage: true })}>
                <Icon name="pin" size={14} />
                Pin to the bar…
              </DropdownMenuItem>
              <DropdownMenuItem
                onClick={() =>
                  void copyText(here).then(
                    () => toast.add({ title: 'Address copied', description: here }),
                    () => toast.add({ title: 'The address was not copied', description: here, data: { lamp: 'amber' } }),
                  )
                }
              >
                <Icon name="link" size={14} />
                Copy address
              </DropdownMenuItem>
            </DropdownMenuGroup>
            <DropdownMenuSeparator />
            <DropdownMenuGroup>
              <DropdownMenuLabel>The bar</DropdownMenuLabel>
              <DropdownMenuCheckboxItem checked={store.barLabels()} onCheckedChange={(on) => store.setBarLabels(on)}>
                Names on the bar
              </DropdownMenuCheckboxItem>
            </DropdownMenuGroup>
          </DropdownMenuContent>
        </DropdownMenu>
        <WindowControls />
      </div>
      {r?.page.id === 'new' ? (
        <NewRunSteps store={store} added={<AddedTabs store={store} />} />
      ) : r?.page.tiles ? (
        <TerminalViewTabs store={store} />
      ) : r?.page.id === 'workspaces' ? null : (
        <PageTabs store={store} />
      )}
      {r?.page.id === 'runs/run' && r.params.run && <RunStrip runKey={r.params.run} />}
      {r?.page.id === 'projects/project' && r.params.project && <ProjectStrip store={store} id={r.params.project} />}
      <SaveDialog open={saving} store={store} onClose={() => setSaving(false)} />
      <NameDialog store={store} naming={naming} onDone={() => setNaming(null)} />
    </div>
  )
}

// Regions are the keys that show and hide the page's regions. An app's page has those it uses: the ones its
// manifest fills, and any the user put a panel in. The page of all workspaces has none: it holds no panels.
function Regions({ store, app }: { store: WorkbenchStore; app?: ExtensionApp }) {
  const holds = store.holdsPanels()
  const detail = holds && (!app || app.detail.length > 0 || store.regionUsed('detail'))
  const drawer = holds && (!app || app.drawer.length > 0 || store.regionUsed('drawer'))
  if (!store.hasSidebar() && !detail && !drawer) return null
  return (
    <div role="group" aria-label="Regions of this page" className="inline-flex flex-none gap-0.5 rounded-key border border-rule-2 bg-module-2 p-0.5">
      {store.hasSidebar() && <RegionToggle store={store} region="sidebar" icon="dock-l" label="sidebar" />}
      {detail && <RegionToggle store={store} region="detail" icon="dock-r" label="detail pane" />}
      {drawer && <RegionToggle store={store} region="drawer" icon="dock-b" label="drawer" />}
    </div>
  )
}

// AppItems are an app's own entries of its page's menu: a window of its own for its panel, the panels that
// can stand beside it, and the extension behind it.
function AppItems({ store, app }: { store: WorkbenchStore; app: ExtensionApp }) {
  const panel = store.frontPanel()
  const onBar = store.barApps().some((a) => a.extension === app.extension)
  return (
    <>
      <DropdownMenuGroup>
        <DropdownMenuLabel>{app.title}</DropdownMenuLabel>
        {panel && available({ kind: 'popout' }) && (
          <DropdownMenuItem disabled={store.locked()} onClick={() => void store.popout(panel)}>
            <Icon name="popout" size={14} />
            Open in its own window
            <DropdownMenuShortcut>{shortcut({ kind: 'popout' })}</DropdownMenuShortcut>
          </DropdownMenuItem>
        )}
        <DropdownMenuSub>
          <DropdownMenuSubTrigger disabled={store.locked()}>
            <Icon name="plus" size={14} />
            Add a panel beside it
          </DropdownMenuSubTrigger>
          <DropdownMenuSubContent className="max-h-[70vh] w-64 overflow-y-auto">
            <AddableItems store={store} />
          </DropdownMenuSubContent>
        </DropdownMenuSub>
        <DropdownMenuItem onClick={() => store.go(`#/extensions/manage/${app.extension}`)}>
          <Icon name="gear" size={14} />
          Settings and permissions
        </DropdownMenuItem>
        <DropdownMenuCheckboxItem checked={onBar} onCheckedChange={(on) => store.setBarApp(app.extension, on)}>
          On the bar
        </DropdownMenuCheckboxItem>
      </DropdownMenuGroup>
      <DropdownMenuSeparator />
    </>
  )
}

function RegionToggle({ store, region, icon, label }: { store: WorkbenchStore; region: 'sidebar' | 'detail' | 'drawer'; icon: IconName; label: string }) {
  const shown = store.regionShown(region)
  return (
    <Tip label={`${shown ? 'Hide' : 'Show'} the ${label}`} shortcut={shortcut({ kind: 'region', region })}>
      <Toggle size="icon" aria-label={`Show the ${label}`} pressed={shown} onPressedChange={() => store.toggleRegion(region)}>
        <Icon name={icon} size={15} />
      </Toggle>
    </Tip>
  )
}

// AddPanel lists the panels that fit this page and are not on it, by role; the chosen one lands in its
// role's region.
function AddPanel({ store }: { store: WorkbenchStore }) {
  return (
    <DropdownMenu>
      <Tip label="Add a panel to this page">
        <DropdownMenuTrigger render={<Button variant="outline" size="sm" disabled={!store.canAddPanel()} />}>
          <Icon name="plus" size={13} />
          Add panel
        </DropdownMenuTrigger>
      </Tip>
      <DropdownMenuContent align="end" className="max-h-[70vh] w-64 overflow-y-auto">
        <AddableItems store={store} />
      </DropdownMenuContent>
    </DropdownMenu>
  )
}

const ADD_GROUPS: { title: string; roles: string[] }[] = [
  { title: 'In the main area', roles: ['main'] },
  { title: 'In the detail pane', roles: ['detail', 'tool'] },
  { title: 'In the drawer', roles: ['stream'] },
]

function AddableItems({ store }: { store: WorkbenchStore }) {
  const addable = store.addable()
  if (!addable.length) return <DropdownMenuItem disabled>Every panel is on this page</DropdownMenuItem>
  const groups = ADD_GROUPS.map((group) => ({ ...group, items: addable.filter((p) => group.roles.includes(p.role)) })).filter((group) => group.items.length)
  return groups.map((group, index) => (
    <Fragment key={group.title}>
      {index > 0 && <DropdownMenuSeparator />}
      <DropdownMenuGroup>
        <DropdownMenuLabel>{group.title}</DropdownMenuLabel>
        {group.items.map((p) => (
          <DropdownMenuItem key={p.id} onClick={() => store.addFromHeader(p.id)}>
            {p.title}
          </DropdownMenuItem>
        ))}
      </DropdownMenuGroup>
    </Fragment>
  ))
}

// PageTabs are the tabs group's panels as the page's tabs. Those that do not fit are in More.
function PageTabs({ store }: { store: WorkbenchStore }) {
  const r = store.resolved
  const row = useRef<HTMLDivElement>(null)
  const [hidden, setHidden] = useState<string[]>([])
  const panels = store.tabPanels()
  const ids = panels.map((p) => p.id).join(' ')
  useEffect(() => {
    const el = row.current
    if (!el) return
    const measure = () => {
      const right = el.getBoundingClientRect().right - 80 // room for More
      const out = [...el.querySelectorAll<HTMLElement>('[data-tab]')].filter((tab) => tab.getBoundingClientRect().right > right && el.scrollWidth > el.clientWidth)
      const next = out.map((tab) => tab.dataset.tab ?? '')
      setHidden((prev) => (prev.join(' ') === next.join(' ') ? prev : next))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    return () => observer.disconnect()
  }, [ids])
  if (!r || !panels.length) return null
  // A page of one panel shows no tabs while it holds only that: Home, a list of all there is, an app's page.
  if (((r.page.build && !r.tabs.length) || r.page.tabs.length === 1 || r.app) && panels.length === 1 && panelsOf(r).includes(panels[0].id)) return null
  const defs = new Map(r.tabs.map((t) => [t.panel, t]))
  const own = panels.filter((p) => !registry.get(p.id) || !('extension' in (registry.get(p.id) ?? {})))
  const extension = panels.filter((p) => !own.includes(p))
  const activePanel = store.api?.getGroup(store.tabsGroup ?? '')?.activePanel
  const active = activePanel?.id
  const tab = (panelId: string) => {
    const def = defs.get(panelId)
    return <PageTabKey key={panelId} store={store} panelId={panelId} def={def} current={panelId === active} />
  }
  const more = panels.filter((p) => hidden.includes(p.id))
  return (
    <div data-slot="page-tabs-row" data-front={activePanel?.id} className="flex items-center border-t border-rule px-2.5">
      <div ref={row} role="tablist" aria-label="Tabs of this page" data-slot="page-tabs" className="flex min-h-9 min-w-0 flex-1 items-center gap-0.5 overflow-hidden">
        {own.map((p) => tab(p.id))}
        {own.length > 0 && extension.length > 0 && <span aria-hidden="true" className="mx-1.5 h-4 w-px flex-none bg-rule-2" />}
        {extension.map((p) => tab(p.id))}
      </div>
      {more.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="sm" aria-label={`${more.length} more tabs`} />}>
            More
            <Icon name="chev-d" size={12} />
          </DropdownMenuTrigger>
          <DropdownMenuContent align="end">
            {more.map((p) => (
              <DropdownMenuItem key={p.id} onClick={() => openTab(store, p.id, defs.get(p.id))}>
                {defs.get(p.id)?.title ?? p.title ?? p.id}
                {p.id === active && <DropdownMenuShortcut>shown</DropdownMenuShortcut>}
              </DropdownMenuItem>
            ))}
          </DropdownMenuContent>
        </DropdownMenu>
      )}
      {activePanel && <PanelActions panel={activePanel} tabsHere={false} keys={r.page.id !== 'extensions/panel'} />}
    </div>
  )
}

// AddedTabs are the tabs of the panels the user added to New run, whose header draws its steps in place
// of the page's tabs, and the actions of the one in front.
function AddedTabs({ store }: { store: WorkbenchStore }) {
  const added = store.addedTabs()
  if (!added.length) return null
  const front = added.find((panel) => store.shows(panel.id))
  return (
    <div className="flex min-w-0 items-center">
      <span aria-hidden="true" className="mr-1.5 h-4 w-px flex-none bg-rule-2" />
      <div role="tablist" aria-label="Panels you added" data-slot="page-tabs" className="flex min-w-0 items-center gap-0.5 overflow-hidden">
        {added.map((panel) => (
          <PageTabKey key={panel.id} store={store} panelId={panel.id} def={undefined} current={panel === front} />
        ))}
      </div>
      {front && <PanelActions panel={front} tabsHere={false} />}
    </div>
  )
}

// openTab shows a page tab: its address when the page names it, else its panel.
function openTab(store: WorkbenchStore, panelId: string, def: PageTab | undefined) {
  const to = def ? store.tabAddress(def.id) : null
  if (to) store.go(to)
  else store.api?.getPanel(panelId)?.api.setActive()
}

function PageTabKey({ store, panelId, def, current }: { store: WorkbenchStore; panelId: string; def: PageTab | undefined; current: boolean }) {
  const title = def?.title ?? registry.get(panelId)?.title ?? panelId
  const to = def ? store.tabAddress(def.id) : null
  const ext = !!def?.extension || panelId.startsWith('ext.')
  const found = registry.get(panelId)
  const own = isExtensionPanel(found) ? found : undefined
  const count = useTabCount(panelId)
  const onClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 0) return
    event.preventDefault()
    if (event.ctrlKey || event.metaKey) {
      const panel = store.api?.getPanel(panelId)
      const group = panel?.group
      if (panel && group && group.panels.length > 1 && !store.locked()) store.dropFromHeader(panelId, group, 'right')
      return
    }
    openTab(store, panelId, def)
  }
  const onDragStart = (event: DragEvent<HTMLAnchorElement>) => {
    if (store.locked()) return event.preventDefault()
    startTabDrag(panelId)
    event.dataTransfer.setData(TAB_DRAG_TYPE, panelId)
    event.dataTransfer.effectAllowed = 'move'
  }
  return (
    <a
      href={to ? format(to) : undefined}
      role="tab"
      aria-selected={current}
      aria-current={current ? 'page' : undefined}
      data-tab={panelId}
      draggable={!store.locked()}
      onDragStart={onDragStart}
      onDragEnd={endTabDrag}
      onClick={onClick}
      tabIndex={current ? 0 : -1}
      onKeyDown={(event) => {
        if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
        event.preventDefault()
        const tabs = [...(event.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])]
        const at = tabs.indexOf(event.currentTarget)
        tabs[(at + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length]?.focus()
      }}
      className={cn(
        'inline-flex h-9 flex-none cursor-pointer items-center gap-1.5 border-0 border-b-2 border-transparent px-2.5 label-plate text-[13px] whitespace-nowrap text-ink-2 no-underline outline-none box-border hover:text-ink-strong focus-visible:ring-2 focus-visible:ring-route',
        current && 'border-b-route text-ink-strong',
      )}
    >
      {ext && <Icon name={own?.icon ?? 'blocks'} size={12} />}
      {title}
      {!!count && (
        <>
          {' '}
          <span className="font-mono text-[11px] font-normal text-muted-foreground">{count}</span>
        </>
      )}
      <PanelMarks panel={panelId} />
    </a>
  )
}

// useItemName is the name of the item the address names: a run's goal, a project's, a workspace's...
function useItemName(store: WorkbenchStore): string | null {
  const r = store.resolved
  const runs = useRuns()
  const [projects] = useProjects()
  const chats = useChats()
  const extensions = useExtensions()
  const a = store.address()
  const planned = r?.page.id === 'new' ? runs.value?.runs.find((x) => x.key === a.query.plan) : undefined
  // forge's run list does not hold a plan before it is made: it names itself.
  const plan = usePlanNamed(r?.page.id === 'new' && !planned ? a.query.plan : null)
  if (!r) return null
  switch (r.page.id) {
    case 'runs/run': {
      const run = runs.value?.runs.find((x) => x.key === r.params.run)
      return run ? runTitle(run) : (r.params.run ?? null)
    }
    case 'projects/project':
      return projects.value?.projects.find((p) => p.id === r.params.project)?.name ?? r.params.project ?? null
    case 'workspaces':
      return r.params.workspace ? store.workspaceName(r.params.workspace) : null
    case 'terminals':
      return store.terminalView()?.name ?? null
    case 'extensions':
      return a.query.get === 'index' ? 'From the index' : a.query.get === 'new' ? 'New extension' : null
    case 'extensions/extension':
      return extensionBySlug(extensions?.extensions ?? [], r.params.extension)?.name ?? r.params.extension
    case 'extensions/panel':
      return extensions?.extensions.find((e) => e.id === r.params.extension)?.name ?? r.params.extension ?? null
    case 'new': {
      if (a.query.plan) return planned ? runTitle(planned) : plan ? planTitle(plan) : 'A plan'
      if (a.query.chat) {
        const chat = chats.value?.find((c) => c.key === a.query.chat)
        return chat ? chatTitle(chat) : null
      }
      return null
    }
    default:
      return null
  }
}

function SaveDialog({ open, store, onClose }: { open: boolean; store: WorkbenchStore; onClose: () => void }) {
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && onClose()}>
      <AlertDialogContent>{open && <SaveForm store={store} onDone={onClose} />}</AlertDialogContent>
    </AlertDialog>
  )
}

function SaveForm({ store, onDone }: { store: WorkbenchStore; onDone: () => void }) {
  const [name, setName] = useState('')
  const [problem, setProblem] = useState<string | null>(null)
  const [busy, setBusy] = useState(false)
  const submit = async (event: FormEvent) => {
    event.preventDefault()
    const wrong = store.nameProblem(name)
    if (wrong) return setProblem(wrong)
    setBusy(true)
    try {
      await store.saveAsWorkspace(name)
      toast.add({ title: `Saved ${name.trim()} as a workspace`, data: { lamp: 'green' } })
      onDone()
    } catch (error) {
      setProblem(error instanceof Error ? error.message : String(error))
      setBusy(false)
    }
  }
  return (
    <form onSubmit={(event) => void submit(event)} className="contents">
      <AlertDialogBody>
        <AlertDialogTitle>Save as a workspace</AlertDialogTitle>
        <AlertDialogDescription>This page as it is now, kept under a name in Workspaces. The page itself keeps its arrangement.</AlertDialogDescription>
        <label className="label-small text-muted-foreground" htmlFor="workspace-name">
          Name
        </label>
        <Input
          id="workspace-name"
          autoFocus
          value={name}
          maxLength={NAME_MAX}
          aria-invalid={problem ? true : undefined}
          aria-describedby={problem ? 'workspace-name-problem' : undefined}
          onChange={(event) => {
            setName(event.target.value)
            setProblem(null)
          }}
        />
        {problem && <FieldError id="workspace-name-problem">{problem}</FieldError>}
      </AlertDialogBody>
      <AlertDialogFooter>
        <span className="flex-1" />
        <AlertDialogCancel>Cancel</AlertDialogCancel>
        <Button type="submit" disabled={busy}>
          Save
        </Button>
      </AlertDialogFooter>
    </form>
  )
}
