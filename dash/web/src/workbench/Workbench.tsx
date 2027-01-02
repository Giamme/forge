// The docking workbench: dockview, themed through dock.css, with Forge's panel chrome. The store lays
// out the layout once dockview is ready.
import { useEffect, useLayoutEffect, useMemo, useRef, useState, type FunctionComponent, type MouseEvent, type RefObject } from 'react'
import { DockviewReact, type DockviewApi, type DockviewTheme, type DroptargetOverlayModel, type IDockviewPanelProps } from 'dockview-react'
import { watchTheme } from '@/lib/bridge-theme'
import { keysStay } from '@/lib/keys-stay'
import { zoomNow } from '@/theme/theme'
import { HeaderActions, Tab, Watermark } from './chrome'
import { usePageKey, useWorkbench } from './context'
import { DeskClicks } from './DeskClicks'
import { useDetailOver } from './detail-over'
import { dragPictures } from './drag-picture'
import { dropZonesAsSeen } from './drop-zones'
import { InItsWindow } from './InItsWindow'
import { askBeforeClosing } from './last-moment'
import { useNarrow } from './narrow'
import { panelBody } from './panel-body'
import { PanelFrame } from './PanelFrame'
import { ExtensionPanel } from './ExtensionPanel'
import { PANELS } from './panels'
import { Placeholder } from './Placeholder'
import { EXTENSION_COMPONENT } from './registry'
import { listenForTab } from './frame-tab'

// The dock's component table: one component per panel of the app's own, and one that draws every
// extension's panel (it finds the panel in the registry by id). A panel's code loads when it first opens.
const PANEL_COMPONENTS: Record<string, FunctionComponent<IDockviewPanelProps>> = {
  ...Object.fromEntries(
    PANELS.map((def) => {
      const Code = def.load ? panelBody(def.load) : null
      const Body = ({ api, params }: IDockviewPanelProps) => (
        <InItsWindow api={api}>{Code ? <PanelFrame def={def} Body={Code} api={api} params={params} /> : <Placeholder def={def} />}</InItsWindow>
      )
      Body.displayName = `Panel(${def.id})`
      return [def.id, Body]
    }),
  ),
  [EXTENSION_COMPONENT]: ExtensionPanel,
}

const THEME: DockviewTheme = {
  name: 'forge',
  className: 'dockview-theme-forge',
  dndOverlayMounting: 'absolute',
  dndPanelOverlay: 'group',
}

// At the edge of the page a panel lands along its whole side, and has about a third of it beside the others.
const EDGES: DroptargetOverlayModel = { size: { type: 'percentage', value: 33 }, activationSize: { type: 'pixels', value: 10 } }

// The space between two panels is the theme's own (its gutter, as around them), which dockview wants as a number.
const gutter = () => parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--fd-gutter')) || 8

function useDockTheme(): DockviewTheme {
  const [gap, setGap] = useState(gutter)
  useEffect(() => watchTheme(() => setGap(gutter())), [])
  return useMemo(() => ({ ...THEME, gap }), [gap])
}

// A click on the open tab of a dock leaves the dock open. dockview folds a dock then, as VS Code's
// panel does, which hides the very panel the user clicked to look at; the header's dock keys show and
// hide docks instead. A folded dock still opens on a click. React's capture phase runs before
// dockview's own listener on the tab, which skips a click whose default is prevented.
function keepDocksOpen(event: MouseEvent<HTMLDivElement>) {
  const tab = (event.target as Element).closest('.dv-tab.dv-active-tab')
  const dock = tab?.closest('.dv-groupview-edge')
  if (dock && !dock.classList.contains('dv-edge-collapsed')) event.preventDefault()
}

// At an interface size other than 100% the desk is zoomed (theme.ts), and dockview moves a dock's edge by
// the pointer's pixels, which are not the desk's: the edge would run ahead of the pointer, or lag behind
// it. While an edge is dragged, its moves go to dockview in the desk's pixels instead.
const SCALED = Symbol('scaled')

function useEdgesFollowThePointer() {
  useEffect(() => {
    let drag: { x: number; y: number; zoom: number } | null = null
    const down = (event: PointerEvent) => {
      const zoom = zoomNow()
      const sash = event.target instanceof Element && event.target.closest('.dv-sash')
      drag = sash && zoom !== 1 ? { x: event.clientX, y: event.clientY, zoom } : null
    }
    const move = (event: PointerEvent) => {
      if (!drag || (event as PointerEvent & { [SCALED]?: true })[SCALED]) return
      event.stopImmediatePropagation()
      const scaled = new PointerEvent('pointermove', {
        clientX: drag.x + (event.clientX - drag.x) / drag.zoom,
        clientY: drag.y + (event.clientY - drag.y) / drag.zoom,
        pointerId: event.pointerId,
        pointerType: event.pointerType,
        buttons: event.buttons,
        bubbles: true,
      })
      Object.assign(scaled, { [SCALED]: true })
      document.dispatchEvent(scaled)
    }
    const up = () => {
      drag = null
    }
    window.addEventListener('pointerdown', down, true)
    window.addEventListener('pointermove', move, true)
    window.addEventListener('pointerup', up, true)
    window.addEventListener('pointercancel', up, true)
    return () => {
      window.removeEventListener('pointerdown', down, true)
      window.removeEventListener('pointermove', move, true)
      window.removeEventListener('pointerup', up, true)
      window.removeEventListener('pointercancel', up, true)
    }
  }, [])
}

// dockview takes a new size of its box a frame late, so the first frame of a page drew its panels at the
// size of the page before: from Home, which has no sidebar and no tabs, a run's came out past the window's
// edge. Here the dock takes it in the frame that draws it. Each page looks anew: its dock was given the size that it had
// there last (store.roomFor), and where that is no longer its box's, nobody else says so.
function useDockFillsItsBox(root: RefObject<HTMLElement | null>) {
  const store = useWorkbench()
  const page = usePageKey()
  useLayoutEffect(() => {
    const dock = root.current?.querySelector('.dv-shell')
    if (!dock) return
    const observer = new ResizeObserver(([{ contentRect }]) => {
      const [width, height] = [contentRect.width, contentRect.height].map(Math.round)
      if (width && height) store.resize(width, height)
    })
    observer.observe(dock)
    return () => observer.disconnect()
  }, [store, root, page])
}

export function Workbench() {
  const store = useWorkbench()
  useEdgesFollowThePointer()
  // Let go of the dock before dockview disposes it (a parent's cleanup runs before its children's), so
  // the store saves the layout while it can still be read and never uses a disposed dock. React in development
  // runs each effect twice over the one dock (StrictMode), so the store takes it again.
  const dock = useRef<DockviewApi | null>(null)
  useLayoutEffect(() => {
    if (dock.current && !store.api) store.attach(dock.current)
    return () => store.detach()
  }, [store])
  // An extension's frame is drawn from the end of the page: Tab goes through it where it shows.
  useEffect(() => listenForTab(document, () => store.api), [store])
  useEffect(askBeforeClosing, [])
  const root = useRef<HTMLDivElement>(null)
  useEffect(
    () =>
      keysStay({
        give: () => store.giveKeys(),
        page: () => store.pageKey(),
        holds: (at) => at instanceof HTMLIFrameElement || !!root.current?.contains(at),
      }),
    [store],
  )
  // A narrow window's detail pane lays over the main area (Z28).
  useDockFillsItsBox(root)
  useNarrow()
  const over = useDetailOver(store, root)
  const theme = useDockTheme()
  return (
    <DeskClicks
      ref={root}
      className="h-full w-full"
      onClickCapture={keepDocksOpen}
      data-detail-over={over.over || undefined}
      style={over.over ? over.style : undefined}
    >
      <DockviewReact
        className="h-full w-full"
        theme={theme}
        components={PANEL_COMPONENTS}
        defaultTabComponent={Tab}
        rightHeaderActionsComponent={HeaderActions}
        watermarkComponent={Watermark}
        onReady={({ api }) => {
          dock.current = api
          dropZonesAsSeen(api, root.current)
          dragPictures(api)
          store.attach(api)
        }}
        popoutUrl="/popout.html"
        floatingGroupBounds="boundedWithinViewport"
        floatingGroupDragHandle="tabbar"
        dndEdges={EDGES}
        tabGroupAccent="off"
        singleTabMode="default"
        // The browser scrolls a row of tabs. dockview's own bar writes the place back that it reads, which WebKit rounds:
        // the row crept back by up to 9 px, and cut its last tab.
        scrollbars="native"
        // Not dockview's numbered chevron list of hidden tabs: the tab row scrolls, and every panel's
        // More menu lists the tabs of its group.
        disableTabsOverflowList
      />
    </DeskClicks>
  )
}
