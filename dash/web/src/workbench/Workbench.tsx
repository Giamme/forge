// The docking workbench: dockview, themed through dock.css, with Forge's panel chrome. The store lays
// out the layout once dockview is ready.
import { lazy, useLayoutEffect, type FunctionComponent, type MouseEvent } from 'react'
import { DockviewReact, type DockviewTheme, type IDockviewPanelProps } from 'dockview-react'
import { HeaderActions, Tab, Watermark } from './chrome'
import { useWorkbench } from './context'
import { PanelFrame } from './PanelFrame'
import { PANELS } from './panels'
import { Placeholder } from './Placeholder'

// The dock's component table: one component per panel id. A panel's code loads when it first opens.
const PANEL_COMPONENTS: Record<string, FunctionComponent<IDockviewPanelProps>> = Object.fromEntries(
  PANELS.map((def) => {
    const Lazy = def.load ? lazy(def.load) : null
    const Body = () => (Lazy ? <PanelFrame def={def} Body={Lazy} /> : <Placeholder def={def} />)
    Body.displayName = `Panel(${def.id})`
    return [def.id, Body]
  }),
)

const THEME: DockviewTheme = {
  name: 'forge',
  className: 'dockview-theme-forge',
  gap: 6,
  dndOverlayMounting: 'absolute',
  dndPanelOverlay: 'group',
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

export function Workbench() {
  const store = useWorkbench()
  // Let go of the dock before dockview disposes it (a parent's cleanup runs before its children's), so
  // the store saves the layout while it can still be read and never uses a disposed dock.
  useLayoutEffect(() => () => store.detach(), [store])
  return (
    <div className="h-full w-full" onClickCapture={keepDocksOpen}>
      <DockviewReact
        className="h-full w-full"
        theme={THEME}
        components={PANEL_COMPONENTS}
        defaultTabComponent={Tab}
        rightHeaderActionsComponent={HeaderActions}
        watermarkComponent={Watermark}
        onReady={(event) => store.attach(event.api)}
        popoutUrl="/popout.html"
        floatingGroupBounds="boundedWithinViewport"
        floatingGroupDragHandle="tabbar"
        tabGroupAccent="off"
        singleTabMode="default"
      />
    </div>
  )
}
