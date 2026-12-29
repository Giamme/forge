// The page header (Z6, Z7): Back and Forward, the breadcrumb (area, item, tab, each a link), search,
// Add panel, the region toggles, the Customized mark with Reset, and the page's menu; below it the strip of a
// run or a project, and the page's tabs, next to what they change. Where a strip says the item's name large, the
// breadcrumb says it quietly. The tabs are the panels of the page's tabs group, whose own dockview header is hidden: a
// click goes to the tab's address, Ctrl click opens it beside, and a tab dragged out onto the page
// splits the main area there (Undo puts it back). In the app's own window the header is the window's
// title bar too (lib/desktop.ts): it drags the window and carries the window's buttons.
// The page of an extension that is an app of its own has the app's name and icon first, then what its panel
// says it shows (panel.set), the AI at work in it, and the panel's own keys (panel.actions); Add panel is in
// the page's menu there. One tab alone is no row of tabs.
import { Fragment, useEffect, useRef, useState, type DragEvent, type MouseEvent, type ReactNode } from 'react'
import { Icon } from '@/components/icons'
import { NameForm } from '@/components/name-form'
import { useTabRow } from '@/components/tab-row'
import { Tip } from '@/components/tooltip-button'
import { AlertDialog, AlertDialogContent } from '@/components/ui/alert-dialog'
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
  DropdownMenuTrigger,
} from '@/components/ui/dropdown-menu'
import { Glide } from '@/components/ui/glide'
import { Kbd } from '@/components/ui/kbd'
import { toast } from '@/components/ui/toast'
import { Toggle } from '@/components/ui/toggle'
import { copyText } from '@/lib/clipboard'
import { useChats, chatTitle } from '@/lib/chats'
import { aboutProject } from '@/lib/extension-pieces'
import { extensionBySlug, useExtensions, usePickedRoot, worksInProject } from '@/lib/extensions'
import { useKeysHome } from '@/lib/keys-home'
import { useRuns } from '@/lib/live'
import { usePanelFace } from '@/lib/panel-face'
import { planTitle, usePlanNamed } from '@/lib/plans'
import { useProjects } from '@/lib/projects'
import { runTitle } from '@/lib/runview'
import { cn } from '@/lib/utils'
import { titlePage } from '@/lib/window-title'
import { AddPanelFrom, PanelKey } from './AddPanel'
import { address, format } from './address'
import { PanelActions } from './chrome'
import { AtWork, HeaderKeys, PanelMarks } from './HeaderKeys'
import { SHORT, useHeadRoom, WORDS } from './head-room'
import { NewRunSteps } from './NewRunSteps'
import { PieceKeys } from './Pieces'
import { TerminalViewTabs } from './TerminalViews'
import { NameDialog, WorkspaceItems, WorkspaceShows, type Naming } from './WorkspaceHeader'
import { ProjectKey } from './ProjectKey'
import { ProjectStrip } from './ProjectStrip'
import { RunStrip } from './RunStrip'
import { useWorkbench } from './context'
import { CrumbMark } from './CrumbMark'
import { carry } from './drag-picture'
import { available, historyKeys, shortcut } from './keys'
import { crumbs, panelsOf, type PageTab } from './pages'
import { documentOf } from './documents'
import { intoFront } from './go-into'
import { extensionOf, extensionPanelId, isExtensionPanel, registry, useComplete, type ExtensionApp } from './registry'
import { NAME_MAX } from './saved-layouts'
import type { WorkbenchStore } from './store'
import { endTabDrag, startTabDrag, TAB_DRAG_TYPE } from './tab-drag'
import { useTabCount } from './tab-count'
import { TabMarks } from './TabMarks'
import { usePlaced } from './use-pieces'

export function PageHeader() {
  const store = useWorkbench()
  const r = store.resolved
  const name = useItemName(store)
  const [saving, setSaving] = useState(false)
  const [naming, setNaming] = useState<Naming>(null)
  const [adding, setAdding] = useState(false)
  const more = useRef<HTMLSpanElement>(null)
  const workspace = store.workspaceShown()
  const changed = store.customized()
  const locked = store.locked()
  const here = format(store.address())
  const app = r?.app
  // The panel an extension's page is about: the one in front of its tabs.
  const front = r?.page.id === 'extensions/panel' && r.params.panel ? (store.frontPanel()?.id ?? extensionPanelId(r.params.extension, r.params.panel)) : undefined
  const face = usePanelFace(front)
  const own = front ? extensionOf(front) : null
  const whose = extensionBySlug(useExtensions()?.extensions ?? [], own?.extension ?? '')
  const about = !!whose && worksInProject(whose)
  const page = own && format(address(['extensions', own.extension, own.panel]))
  const placed = usePlaced('app.header', aboutProject(usePickedRoot()))
  const trail = r ? crumbs(r, name) : []
  const strip = r?.page.id === 'runs/run' || r?.page.id === 'projects/project'
  const { row, width } = useHeadRoom(strip ? 140 : 260) // a strip says the name once more, whole
  // A document's tab has a name before its page says one, and where the page cannot say any.
  const tab = front ? store.frontPanel() : undefined
  const title = face?.title ?? (documentOf(tab) ? tab?.title : undefined)
  if (title) trail.push({ label: title, href: null })
  const names = trail.map((crumb) => crumb.label).join('\n')
  useEffect(() => titlePage(names ? names.split('\n') : []), [names])
  return (
    <header data-slot="page-header" className="flex-none bg-desk">
      <div
        ref={row}
        data-window-drag
        className="relative flex min-h-11 items-center gap-x-2.5 gap-y-1.5 py-1 pr-[max(10px,var(--window-keys))] pl-[max(10px,var(--corner))] box-border data-[short~=rows]:flex-wrap data-[short~=rows]:gap-y-[3px] data-[short~=rows]:pt-2"
      >
        <span ref={width} aria-hidden="true" className="absolute top-0 right-[max(10px,var(--window-keys))] left-[max(10px,var(--corner))] h-0" />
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
        <nav aria-label="Where you are" className="flex min-w-24 flex-[1_1_120px] items-center gap-1.5">
          {trail.map((crumb, index) => {
            // An extension's name goes back to where its page begins, if that has said so. On the page itself it leads
            // nowhere else, and from a document's tab to the page.
            const here = crumb.href === page
            const back = here && face?.home ? () => face.press('home') : null
            return (
              <Fragment key={index}>
                <CrumbLink
                  label={crumb.label}
                  href={crumb.href && (!here || back || own?.key) ? crumb.href : null}
                  icon={app && index === 0 ? <Icon name={app.icon} size={16} className="flex-none text-ink-strong" /> : null}
                  index={index}
                  last={index === trail.length - 1}
                  heading={!strip}
                  go={back ?? (() => store.go(crumb.href!))}
                />
                {index === (app ? 0 : 1) && about && <ProjectKey />}
              </Fragment>
            )
          })}
          {front && <PanelMarks panel={front} />}
        </nav>
        {workspace && <WorkspaceShows store={store} />}
        {app && <AtWork extension={app.key} />}
        {/* What stands after this in the second row (head-room.ts) says so by its order. */}
        <span aria-hidden="true" className="hidden h-0 basis-full in-[[data-short~=rows]]:order-1 in-[[data-short~=rows]]:block" />
        {front && <HeaderKeys panel={front} />}
        {changed && (
          <span data-slot="page-customized" className="flex flex-none items-center gap-1.5">
            <span className="relative inline-flex items-center gap-1.5 rounded-small border border-warn-rule px-1.5 label-small text-warn-ink in-[[data-short~=keys]]:sr-only">
              Customized
            </span>
            <Tip label={`Put ${store.pageName()} back as it comes`}>
              <Button variant="outline" size="sm" className={SHORT} onClick={() => store.resetPage()}>
                <Icon name="undo" size={13} className="in-[[data-short~=keys]]:text-warn-ink" />
                <span className={WORDS}>Reset</span>
              </Button>
            </Tip>
          </span>
        )}
        <Tip label="Search or go to" shortcut={shortcut({ kind: 'palette' })}>
          <button
            type="button"
            aria-haspopup="dialog"
            onClick={() => store.setPalette(true)}
            className="relative flex h-key-small w-[230px] flex-none cursor-pointer items-center gap-2 rounded-key border border-rule bg-module px-2.5 text-muted-foreground outline-offset-0 transition-colors box-border hover:border-rule-2 hover:text-ink focus-visible:border-route in-[[data-short~=search]]:w-auto in-[[data-short~=search]]:px-1.5"
          >
            <Icon name="search" size={14} />
            <span className="flex-1 text-left whitespace-nowrap in-[[data-short~=search]]:sr-only">Search or go to</span>
            <Kbd className="in-[[data-short~=search]]:hidden">{shortcut({ kind: 'palette' })}</Kbd>
          </button>
        </Tip>
        <PieceKeys placed={placed} />
        {!app && <PanelKey store={store} />}
        <div className="flex flex-none items-center gap-2.5 in-[[data-short~=rows]]:order-1 in-[[data-short~=rows]]:mr-[calc(10px-max(10px,var(--window-keys)))] in-[[data-short~=rows]]:ml-auto">
          <Regions store={store} app={app} />
          <DropdownMenu>
            <span ref={more} className="flex flex-none">
              <Tip label="More for this page">
                <DropdownMenuTrigger render={<Button variant="ghost" size="icon-sm" aria-label="More for this page" />}>
                  <Icon name="more" size={16} />
                </DropdownMenuTrigger>
              </Tip>
            </span>
            <DropdownMenuContent align="end" className="w-72">
              {app && <AppItems store={store} app={app} onAdd={() => setAdding(true)} />}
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
                  <DropdownMenuShortcut>{shortcut({ kind: 'undo' })}</DropdownMenuShortcut>
                </DropdownMenuItem>
                {store.canRedo() && (
                  <DropdownMenuItem onClick={() => store.redo()}>
                    <Icon name="redo" size={14} />
                    <span className="min-w-0 truncate">{`Redo: ${store.redoLabel()}`}</span>
                    <DropdownMenuShortcut>{shortcut({ kind: 'redo' })}</DropdownMenuShortcut>
                  </DropdownMenuItem>
                )}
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
                      () => toast.add({ title: 'The address was not copied', description: here, data: { lamp: 'hollow-amber' } }),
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
        </div>
        {app && <AddPanelFrom store={store} open={adding} anchor={more} onClose={() => setAdding(false)} />}
      </div>
      {r?.page.id === 'runs/run' && r.params.run && <RunStrip runKey={r.params.run} />}
      {r?.page.id === 'projects/project' && r.params.project && <ProjectStrip store={store} id={r.params.project} />}
      {r?.page.id === 'new' ? (
        <NewRunSteps store={store} added={<AddedTabs store={store} />} />
      ) : r?.page.tiles ? (
        <TerminalViewTabs store={store} />
      ) : r?.page.id === 'workspaces' ? null : (
        <PageTabs store={store} />
      )}
      <SaveDialog open={saving} store={store} onClose={() => setSaving(false)} />
      <NameDialog store={store} naming={naming} onDone={() => setNaming(null)} />
    </header>
  )
}

// CrumbLink is one name of where one is. The last is the page's heading, unless a strip below says it; the others lead
// where they say. Without the room, the names between the area and what is shown give way.
function CrumbLink({
  label,
  href,
  icon,
  index,
  last,
  heading,
  go,
}: {
  label: string
  href: string | null
  icon: ReactNode
  index: number
  last: boolean
  heading: boolean
  go: () => void
}) {
  const words = cn('truncate', !last && icon && 'in-[[data-short~=main]]:sr-only in-data-[gone=words]:sr-only')
  // Where there is no room for all the names, those between the first and the last are shortened first. Then they go, the
  // first before the others (head-room.ts), and the last has the room that they had.
  const room = last ? cn('min-w-0', index > 1 && 'max-w-[60%] [[data-gone]~&]:max-w-full') : cn('data-[gone=whole]:hidden', index > 0 ? 'min-w-0 shrink-[99999]' : 'flex-none')
  return (
    <span data-goes={last ? undefined : icon ? 'words' : 'whole'} className={cn('flex items-center gap-1.5', room)}>
      {index > 0 && <CrumbMark />}
      {last && heading ? (
        <>
          {icon}
          <h1 aria-current="page" className="m-0 truncate text-[14px] font-semibold whitespace-nowrap text-ink-strong">
            {label}
          </h1>
        </>
      ) : last || !href ? (
        <>
          {icon}
          <span aria-current={last ? 'page' : undefined} className={cn(words, 'whitespace-nowrap', last ? 'text-ink' : 'text-muted-foreground')}>
            {label}
          </span>
        </>
      ) : (
        <a
          href={href}
          title={index > 0 ? label : undefined}
          className="relative flex min-w-0 items-center gap-1.5 whitespace-nowrap text-muted-foreground no-underline hover:text-ink-strong"
          onClick={(event) => {
            if (event.button !== 0 || event.metaKey || event.ctrlKey) return
            event.preventDefault()
            go()
          }}
        >
          {icon}
          <span className={words}>{label}</span>
        </a>
      )}
    </span>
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
    <div role="group" aria-label="Regions of this page" className="inline-flex flex-none gap-0.5">
      {store.hasSidebar() && <RegionToggle store={store} region="sidebar" icon="dock-l" label="sidebar" />}
      {detail && <RegionToggle store={store} region="detail" icon="dock-r" label="detail pane" />}
      {drawer && <RegionToggle store={store} region="drawer" icon="dock-b" label="drawer" />}
    </div>
  )
}

// AppItems are an app's own entries of its page's menu: a window of its own for its panel, the panels that
// can stand beside it, and the extension behind it.
function AppItems({ store, app, onAdd }: { store: WorkbenchStore; app: ExtensionApp; onAdd: () => void }) {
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
        <DropdownMenuItem disabled={store.locked()} onClick={onAdd}>
          <Icon name="plus" size={14} />
          Add a panel beside it…
        </DropdownMenuItem>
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

// A region key says by its icon whether the region is there: its part of the page is filled then.
function RegionToggle({ store, region, icon, label }: { store: WorkbenchStore; region: 'sidebar' | 'detail' | 'drawer'; icon: 'dock-l' | 'dock-r' | 'dock-b'; label: string }) {
  const shown = store.regionShown(region)
  return (
    <Tip label={`${shown ? 'Hide' : 'Show'} the ${label}`} shortcut={shortcut({ kind: 'region', region })}>
      <Toggle size="icon" variant="plain" aria-label={`Show the ${label}`} pressed={shown} onPressedChange={() => store.toggleRegion(region)}>
        <Icon name={shown ? `${icon}-on` : icon} size={16} />
      </Toggle>
    </Tip>
  )
}

// PageTabs are the tabs group's panels as the page's tabs. Without the room for all of them their row scrolls, and More
// names those that are out of sight.
function PageTabs({ store }: { store: WorkbenchStore }) {
  const r = store.resolved
  const [hidden, setHidden] = useState<string[]>([])
  const panels = store.tabPanels()
  const ids = panels.map((p) => p.id).join(' ')
  const activePanel = store.api?.getGroup(store.tabsGroup ?? '')?.activePanel
  const active = activePanel?.id
  const { ref: row, className: scrolls } = useTabRow<HTMLDivElement>(`${active} ${ids}`)
  const complete = useComplete()
  useEffect(() => {
    const el = row.current
    if (!el) return
    const measure = () => {
      const { left, right } = el.getBoundingClientRect()
      const out = [...el.querySelectorAll<HTMLElement>('[data-tab]')].filter((tab) => {
        const box = tab.getBoundingClientRect()
        return box.right > right + 1 || box.left < left - 1
      })
      const next = out.map((tab) => tab.dataset.tab ?? '')
      setHidden((prev) => (prev.join(' ') === next.join(' ') ? prev : next))
    }
    measure()
    const observer = new ResizeObserver(measure)
    observer.observe(el)
    el.addEventListener('scroll', measure, { passive: true })
    return () => {
      observer.disconnect()
      el.removeEventListener('scroll', measure)
    }
  }, [ids, row])
  if (!r || !panels.length) return null
  // A page of one panel shows no tabs while it holds only that: Home, a list of all there is, an app's page, and that of
  // an extension that is off or gone, which says so.
  const off = complete && r.page.id === 'extensions/panel' && !r.tabs.some((t) => registry.get(t.panel))
  if (((r.page.build && !r.tabs.length) || r.page.tabs.length === 1 || r.app || off) && panels.length === 1 && panelsOf(r).includes(panels[0].id)) return null
  const defs = new Map(r.tabs.map((t) => [t.panel, t]))
  // On a page of Forge the extensions' tabs come last, after a line; on an extension's own page all stand as they are.
  const guests = r.page.id === 'extensions/panel' ? [] : panels.filter((p) => extensionOf(p.id))
  const own = panels.filter((p) => !guests.includes(p))
  const tab = (panelId: string) => {
    const def = defs.get(panelId)
    return <PageTabKey key={panelId} store={store} panelId={panelId} def={def} current={panelId === active} />
  }
  const more = panels.filter((p) => hidden.includes(p.id))
  return (
    <div data-slot="page-tabs-row" data-front={activePanel?.id} className="flex items-center px-2 pb-1.5">
      <div ref={row} role="tablist" aria-label="Tabs of this page" data-slot="page-tabs" className={cn(scrolls, 'flex min-w-0 flex-1 items-center gap-0.5 p-0.5')}>
        <Glide on="[role=tab][aria-selected=true]" className="tab-shown" />
        {own.map((p) => tab(p.id))}
        {own.length > 0 && guests.length > 0 && <span aria-hidden="true" className="mx-1.5 h-4 flex-none border-l border-rule-2" />}
        {guests.map((p) => tab(p.id))}
      </div>
      {more.length > 0 && (
        <DropdownMenu>
          <DropdownMenuTrigger render={<Button variant="ghost" size="sm" className="text-[13px]" aria-label={`${more.length} more tabs`} />}>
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
      <span aria-hidden="true" className="mr-1.5 h-4 flex-none border-l border-rule-2" />
      <div role="tablist" aria-label="Panels you added" data-slot="page-tabs" className="relative flex min-w-0 items-center gap-0.5 overflow-hidden p-0.5">
        <Glide on="[role=tab][aria-selected=true]" className="tab-shown" />
        {added.map((panel) => (
          <PageTabKey key={panel.id} store={store} panelId={panel.id} def={undefined} current={panel === front} />
        ))}
      </div>
      {front && <PanelActions panel={front} tabsHere={false} />}
    </div>
  )
}

// addressOf is the address of a tab: of one of the page's own, or of a document that is open in it.
const addressOf = (store: WorkbenchStore, panelId: string, def: PageTab | undefined) => (def ? store.tabAddress(def.id) : store.documentAddress(panelId))

// openTab shows a page tab: its address when the page names it, else its panel.
function openTab(store: WorkbenchStore, panelId: string, def: PageTab | undefined) {
  const to = addressOf(store, panelId, def)
  if (to) store.go(to)
  else store.api?.getPanel(panelId)?.api.setActive()
}

function PageTabKey({ store, panelId, def, current }: { store: WorkbenchStore; panelId: string; def: PageTab | undefined; current: boolean }) {
  const { title, icon } = { ...registry.nameOf(panelId, store.api?.getPanel(panelId)?.title), ...(def && { title: def.title }) }
  const to = addressOf(store, panelId, def)
  const ext = !!def?.extension || !!extensionOf(panelId)
  const count = useTabCount(panelId)
  const [carried, setCarried] = useState(false)
  // While it has the keys another one came to the front, by the address or a key: that one has them now.
  const tab = useRef<HTMLAnchorElement>(null)
  useKeysHome(tab) // the tab goes where a page turns out to have one panel only
  const front = useRef(current)
  useEffect(() => {
    const left = front.current && !current
    front.current = current
    if (left && document.activeElement === tab.current) tab.current?.parentElement?.querySelector<HTMLElement>('[role="tab"][aria-selected="true"]')?.focus()
  }, [current])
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
    if (event.detail) intoFront(store) // pressed with the pointer: an extension's page has the keys, as from the sidebar
  }
  // The middle key closes a document, as in a browser; elsewhere it does nothing, for a link would open the app once more.
  const onAuxClick = (event: MouseEvent<HTMLAnchorElement>) => {
    if (event.button !== 1) return
    event.preventDefault()
    const panel = store.api?.getPanel(panelId)
    if (documentOf(panel)) panel?.api.close()
  }
  const onDragStart = (event: DragEvent<HTMLAnchorElement>) => {
    if (store.locked()) return event.preventDefault()
    startTabDrag(panelId)
    event.dataTransfer.setData(TAB_DRAG_TYPE, panelId)
    event.dataTransfer.effectAllowed = 'move'
    carry(event, title)
    setTimeout(() => setCarried(true)) // a browser may end a drag whose element changes as it starts
  }
  return (
    <a
      ref={tab}
      href={to ? format(to) : undefined}
      role="tab"
      aria-selected={current}
      aria-current={current ? 'page' : undefined}
      data-tab={panelId}
      data-chosen={current || undefined}
      draggable={!store.locked()}
      onDragStart={onDragStart}
      onDragEnd={() => {
        endTabDrag()
        setCarried(false)
      }}
      onClick={onClick}
      onAuxClick={onAuxClick}
      tabIndex={current ? 0 : -1}
      onKeyDown={(event) => {
        if (event.key !== 'ArrowRight' && event.key !== 'ArrowLeft') return
        event.preventDefault()
        const tabs = [...(event.currentTarget.parentElement?.querySelectorAll<HTMLElement>('[role="tab"]') ?? [])]
        const at = tabs.indexOf(event.currentTarget)
        tabs[(at + (event.key === 'ArrowRight' ? 1 : -1) + tabs.length) % tabs.length]?.focus()
      }}
      className={cn(
        'relative inline-flex h-key-small flex-none cursor-pointer items-center gap-1.5 rounded-small px-2.5 label-plate text-[13px] whitespace-nowrap text-ink-2 no-underline outline-none transition-colors box-border hover:text-ink-strong focus-visible:ring-2 focus-visible:ring-route',
        current && 'font-(--fd-tab-active-weight) text-ink-strong',
        carried && 'opacity-45',
      )}
    >
      {ext && <Icon name={icon ?? 'blocks'} size={12} className={cn(!icon && 'invisible')} />}
      {title}
      {!!count && (
        <>
          {' '}
          <span className="text-[12px] font-normal tabular-nums text-muted-foreground">{count}</span>
        </>
      )}
      <TabMarks panel={panelId} />
    </a>
  )
}

// useItemName is the name of the item the address names: a run's goal, a project's, a workspace's... While the list that
// names it is being read it has none; what the list does not hold has its id.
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
      return run ? runTitle(run) : runs.loading ? null : (r.params.run ?? null)
    }
    case 'projects/project':
      return projects.value?.projects.find((p) => p.id === r.params.project)?.name ?? (projects.loading ? null : (r.params.project ?? null))
    case 'workspaces':
      return r.params.workspace ? store.workspaceName(r.params.workspace) : null
    case 'terminals':
      return store.terminalView()?.name ?? null
    case 'extensions':
      return a.query.get === 'index' ? 'From the index' : a.query.get === 'from' ? 'From a repository' : a.query.get === 'new' ? 'New extension' : null
    case 'extensions/extension':
      return extensions ? (extensionBySlug(extensions.extensions, r.params.extension)?.name ?? r.params.extension) : null
    case 'extensions/panel': {
      const named = registry.get(extensionPanelId(r.params.extension, r.params.panel))
      if (!extensions) return isExtensionPanel(named) ? (named.extensionName ?? null) : null
      return extensions.extensions.find((e) => e.id === r.params.extension)?.name ?? r.params.extension ?? null
    }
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

export function SaveDialog({ open, store, onClose }: { open: boolean; store: WorkbenchStore; onClose: () => void }) {
  return (
    <AlertDialog open={open} onOpenChange={(next) => !next && onClose()}>
      <AlertDialogContent>
        {open && (
          <NameForm
            title="Save as a workspace"
            about="This page as it is now, kept under a name in Workspaces. The page itself keeps its arrangement."
            action="Save"
            longest={NAME_MAX}
            problem={(name) => store.nameProblem(name)}
            onName={async (name) => {
              await store.saveAsWorkspace(name)
              toast.add({ title: `Saved ${name} as a workspace`, data: { lamp: 'green' } })
            }}
            onDone={onClose}
          />
        )}
      </AlertDialogContent>
    </AlertDialog>
  )
}
