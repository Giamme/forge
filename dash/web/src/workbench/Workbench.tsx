// The docking workbench: dockview, themed through dock.css, with Forge's panel chrome. The store lays
// out the layout once dockview is ready.
import { useLayoutEffect, type FunctionComponent } from 'react'
import { DockviewReact, type DockviewTheme, type IDockviewPanelProps } from 'dockview-react'
import { HeaderActions, Tab, Watermark } from './chrome'
import { useWorkbench } from './context'
import { PANELS } from './panels'
import { Placeholder } from './Placeholder'

// The dock's component table: one component per panel id.
const PANEL_COMPONENTS: Record<string, FunctionComponent<IDockviewPanelProps>> = Object.fromEntries(
  PANELS.map((def) => {
    const Body = () => <Placeholder def={def} />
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

export function Workbench() {
  const store = useWorkbench()
  // Let go of the dock before dockview disposes it (a parent's cleanup runs before its children's), so
  // the store saves the layout while it can still be read and never uses a disposed dock.
  useLayoutEffect(() => () => store.detach(), [store])
  return (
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
  )
}
