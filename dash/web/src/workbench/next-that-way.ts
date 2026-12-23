// Which group of panels is next to another on a side, for the keys that go there: Alt Shift and an arrow.
// dockview's own answer (adjacentGroupInDirection) knows the grid only, and by the centres of its groups: the
// detail pane and the drawer are none of it, and below a wide, low group it finds neither of two narrow ones.
import type { DockviewApi, DockviewGroupPanel } from 'dockview-react'
import type { Direction } from './keys'

export interface Box {
  left: number
  top: number
  right: number
  bottom: number
}

// NEAR is how much two neighbours may lie over each other and still be side by side: a border and a part of
// a pixel.
const NEAR = 4

// boxThatWay is what is next to `from` that way: of the boxes past that side that share a stretch of it, the
// nearest, and of those as near the one that shares the most.
export function boxThatWay<T>(from: Box, boxes: readonly (readonly [T, Box])[], direction: Direction): T | undefined {
  let best: { item: T; gap: number; shared: number } | undefined
  for (const [item, box] of boxes) {
    const gap = { left: from.left - box.right, right: box.left - from.right, up: from.top - box.bottom, down: box.top - from.bottom }[direction]
    const shared =
      direction === 'left' || direction === 'right'
        ? Math.min(from.bottom, box.bottom) - Math.max(from.top, box.top)
        : Math.min(from.right, box.right) - Math.max(from.left, box.left)
    if (gap < -NEAR || shared <= 0) continue
    if (!best || gap < best.gap - NEAR || (gap <= best.gap + NEAR && shared > best.shared)) best = { item, gap, shared }
  }
  return best?.item
}

// boxesOf are the groups of the page as it shows, each with its place in the window: the grid's, the detail
// pane and the drawer.
function boxesOf(api: DockviewApi): [DockviewGroupPanel, Box][] {
  const shown = api.groups.filter((group) => {
    const at = group.api.location
    return group.panels.length > 0 && (at.type === 'grid' || (at.type === 'edge' && api.isEdgeGroupVisible(at.position)))
  })
  const boxes = shown.flatMap((group): [DockviewGroupPanel, Box][] => {
    const { left, top, right, bottom } = group.element.getBoundingClientRect()
    return right > left && bottom > top ? [[group, { left, top, right, bottom }]] : [] // what a maximised panel hides has no size
  })
  // In a narrow window the detail pane lies over the page (detail-over.ts): what it covers ends where it begins, and
  // a group it covers whole has no width left.
  const pane = boxes.find(([group]) => group.api.location.type === 'edge' && group.api.location.position === 'right')
  if (pane) for (const each of boxes) if (each !== pane) each[1].right = Math.min(each[1].right, pane[1].left)
  return boxes
}

// neighbour is the group next to `from` that way: any of the page's, or with grid one of the grid's. A panel
// that floats lies over the page: next to it is what is beside it, else the page's largest group. That one is
// also next to a panel in a window of its own, whatever the side.
export function neighbour(api: DockviewApi, from: DockviewGroupPanel, direction: Direction, grid = false): DockviewGroupPanel | undefined {
  const boxes = boxesOf(api)
  const at = from.api.location.type
  if (at === 'floating' || at === 'popout') {
    const area = ([, box]: [unknown, Box]) => (box.right - box.left) * (box.bottom - box.top)
    const beside = at === 'floating' ? boxThatWay(from.element.getBoundingClientRect(), boxes, direction) : undefined
    return beside ?? boxes.sort((a, b) => area(b) - area(a))[0]?.[0]
  }
  const own = boxes.find(([group]) => group.id === from.id)?.[1]
  const others = boxes.filter(([group, box]) => group.id !== from.id && box.right > box.left && (!grid || group.api.location.type === 'grid'))
  return own && boxThatWay(own, others, direction)
}
