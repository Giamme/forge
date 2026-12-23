// What a click on the workbench does, besides dragging. On a panel's head: a click gives the keys to the terminal
// there, and so does a drag; a right click, on a tab or beside the tabs, opens the panel's menu at the pointer; a middle
// click closes the tab, if it has a key for that; a double click has the panel fill the page, and puts it back. On the
// gap between two panels a double click evens them out.
import { useState, type HTMLAttributes, type KeyboardEvent, type MouseEvent, type Ref } from 'react'
import type { DockviewApi, IDockviewPanel } from 'dockview-react'
import { useWorkbench } from './context'
import { evenOut } from './even-out'
import { InItsWindow } from './InItsWindow'
import { focusPanel, takesFocus } from './panel-focus'
import { PanelEntries } from './PanelEntries'
import { PointMenu } from './PieceMenu'
import { registry } from './registry'
import { pointOf, type Point } from './use-pieces'

// panelAt is the panel whose tab is at an element, else the one in front of the head it is in.
function panelAt(api: DockviewApi | null, at: EventTarget): { panel: IDockviewPanel; tab: boolean } | null {
  if (!api || !(at as Partial<Element>).closest) return null
  const element = at as Element
  const head = element.closest('.dv-tabs-and-actions-container')
  if (!head) return null
  const id = element.closest<HTMLElement>('.dv-tab')?.dataset.tabPanelId // dockview's own mark
  const panel = id ? api.getPanel(id) : api.groups.find((group) => group.element.contains(head))?.activePanel
  return panel ? { panel, tab: !!id } : null
}

export function DeskClicks({ children, ...props }: HTMLAttributes<HTMLDivElement> & { ref?: Ref<HTMLDivElement> }) {
  const store = useWorkbench()
  const [menu, setMenu] = useState<{ panel: IDockviewPanel; point: Point } | null>(null)
  const toType = (target: EventTarget) => {
    const at = (target as Element).closest('button') ? null : panelAt(store.api, target)
    if (at && takesFocus(at.panel.id)) focusPanel(at.panel.id)
  }
  const onKeyDown = (event: KeyboardEvent<HTMLDivElement>) => {
    if (event.key === 'Enter' && (event.target as Element).matches('.dv-tab')) toType(event.target)
  }
  // The press that begins a drag gives the keys to the tab, and the tab goes with its panel: no click comes to say so,
  // and what one types next went nowhere. dockview is done with the drop once its events are over.
  const onDragged = () =>
    setTimeout(() => {
      const at = document.activeElement
      const front = store.api?.activePanel
      if (front && takesFocus(front.id) && (!at || at === document.body || at.matches('.dv-tab'))) focusPanel(front.id)
    })
  const onContextMenu = (event: MouseEvent<HTMLDivElement>) => {
    const at = panelAt(store.api, event.target)
    if (!at) return
    event.preventDefault()
    setMenu({ panel: at.panel, point: { ...pointOf(event), at: event.target as Element } })
  }
  // A middle press would have the browser scroll by the pointer. A right one, and one on a gap, would take the keys
  // from the panel in use.
  const onMouseDown = (event: MouseEvent<HTMLDivElement>) => {
    if (event.button > 0 ? panelAt(store.api, event.target) : (event.target as Element).closest('.dv-sash')) event.preventDefault()
  }
  const onAuxClick = (event: MouseEvent<HTMLDivElement>) => {
    const at = event.button === 1 ? panelAt(store.api, event.target) : null
    if (at?.tab && registry.get(at.panel.id)?.closable && !store.locked()) at.panel.api.close()
  }
  const onDoubleClick = (event: MouseEvent<HTMLDivElement>) => {
    const target = event.target as Element
    const gap = target.closest('.dv-sash')
    if (gap && store.api) return evenOut(store.api, gap, store.resolved?.page.drawerSize)
    const at = target.closest('button') ? null : panelAt(store.api, target)
    if (at) store.toggleMaximize(at.panel)
  }
  return (
    <>
      <div
        {...props}
        onClick={(event) => toType(event.target)}
        onKeyDown={onKeyDown}
        onContextMenu={onContextMenu}
        onMouseDown={onMouseDown}
        onAuxClick={onAuxClick}
        onDoubleClick={onDoubleClick}
        onDropCapture={onDragged}
        onDragEndCapture={onDragged}
      >
        {children}
      </div>
      {menu && store.api?.getPanel(menu.panel.id) && (
        <InItsWindow api={menu.panel.api}>
          <PointMenu point={menu.point} onClose={() => setMenu(null)}>
            <PanelEntries panel={menu.panel} />
          </PointMenu>
        </InItsWindow>
      )}
    </>
  )
}
