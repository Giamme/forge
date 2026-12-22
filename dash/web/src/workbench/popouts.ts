// Panels popped out into windows of their own, in an arrangement that is kept: saved, undone, exported,
// copied. A window closes with the page it was opened from, so an arrangement holds its panels in the
// group they came from, which is where dockview puts them when the window is closed by hand.
import type { SerializedDockview } from 'dockview-react'

type Node = SerializedDockview['grid']['root']
type Group = NonNullable<NonNullable<SerializedDockview['popoutGroups']>[number]['data']>

// FLOATING is the size and place a panel floats at when the app floats it.
export const FLOATING = { width: 480, height: 360, position: { top: 80, left: 120 } }

// groupsOf are the groups of a grid, in reading order.
function groupsOf(node: Node): Group[] {
  return Array.isArray(node.data) ? node.data.flatMap(groupsOf) : [node.data]
}

// shown is the group of a grid with an id, made visible with the branches that hold it: a group whose
// panels all popped out stays in the grid, hidden.
function shown(node: Node, id: string): Group | undefined {
  let found: Group | undefined
  if (!Array.isArray(node.data)) found = node.data.id === id ? node.data : undefined
  else for (const child of node.data) found ??= shown(child, id)
  if (found) delete node.visible
  return found
}

// groupIn is the group of an arrangement with an id: of the grid, a dock or a floating window. A dock
// left empty, which the app hides, shows again; one the user hid stays so.
function groupIn(json: SerializedDockview, id: string | undefined): Group | undefined {
  if (!id) return undefined
  const inGrid = shown(json.grid.root, id)
  if (inGrid) return inGrid
  for (const dock of Object.values(json.edgeGroups ?? {})) {
    const group = dock?.group as Group | undefined
    if (group?.id !== id) continue
    if (!group.views.length) dock.visible = true
    return group
  }
  return (json.floatingGroups ?? []).flatMap(({ data, grid }) => (grid ? groupsOf(grid.root) : data ? [data] : [])).find((group) => group.id === id)
}

// withPopoutsHome puts the panels of popped-out windows back in an arrangement, which it changes and
// answers: in the group they came from; floating, if they floated in one of their own; and should that
// group be gone, in the page's tabs group, else the first group there is.
export function withPopoutsHome(json: SerializedDockview, tabs: string | null = null): SerializedDockview {
  const windows = json.popoutGroups ?? []
  delete json.popoutGroups
  for (const { data, grid, gridReferenceGroup } of windows) {
    const groups = grid ? groupsOf(grid.root) : data ? [data] : []
    const views = groups.flatMap((group) => group.views)
    if (!views.length) continue
    const front = groups.find((group) => group.activeView)?.activeView ?? views[0]
    const own: Group = { id: groups[0].id, views, activeView: front }
    if (!gridReferenceGroup) {
      const { position, ...size } = FLOATING
      json.floatingGroups = [...(json.floatingGroups ?? []), { data: own, position: { ...position, ...size } }]
    } else {
      const home = groupIn(json, gridReferenceGroup) ?? groupIn(json, tabs ?? undefined) ?? groupIn(json, groupsOf(json.grid.root)[0]?.id)
      if (home) {
        home.views = [...home.views, ...views]
        home.activeView = front
        own.id = home.id
      } else {
        const { orientation, width, height } = json.grid
        json.grid.root = { type: 'branch', data: [{ type: 'leaf', data: own, size: orientation === 'HORIZONTAL' ? width : height }], size: orientation === 'HORIZONTAL' ? height : width }
      }
    }
    if (groups.some((group) => group.id === json.activeGroup)) json.activeGroup = own.id
  }
  return json
}
