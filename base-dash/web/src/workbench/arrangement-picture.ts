// The picture of an arrangement: where each group of panels stands on the page, in shares of it, with the names of its
// tabs. It is read from the arrangement the dock itself keeps, and a template is laid out for it in a dock nobody
// sees, so a picture shows what opens and nothing else.
import { createDockview, type SerializedDockview } from 'dockview-react'
import type { IconName } from '@/components/icons'
import { build } from './layouts'
import { registry } from './registry'
import { migrate, PANELS_VERSION } from './saved-layouts'
import { TEMPLATE_BY_ID, templateOf } from './templates'

export interface PictureGroup {
  x: number
  y: number
  w: number
  h: number
  panels: { id: string; title: string; icon: IconName }[] // the one in front first
  floating?: true
}

const SIZE = { width: 1280, height: 780 } // a page of a common window, for a template's picture

const laidOut = new Map<string, SerializedDockview>()

// templateArrangement is a template as the dock would keep it.
export function templateArrangement(id: string): SerializedDockview | null {
  const known = laidOut.get(id)
  if (known) return known
  const template = TEMPLATE_BY_ID[id]
  if (!template) return null
  const api = createDockview(document.createElement('div'), { createComponent: () => ({ element: document.createElement('div'), init: () => {} }) })
  try {
    api.layout(SIZE.width, SIZE.height)
    build(api, template)
    const arrangement = api.toJSON()
    laidOut.set(id, arrangement)
    return arrangement
  } finally {
    api.dispose()
  }
}

// shapeOf is what to draw of a kept workspace: its arrangement as this app opens it, or the template it has not been
// laid out from yet. panels is the version of the panel names it was made with.
export function shapeOf(value: unknown, panels = PANELS_VERSION): SerializedDockview | null {
  const template = templateOf(value)
  if (template) return templateArrangement(template)
  return migrate(value, panels, undefined, undefined, true)?.arrangement ?? null
}

// panelCount counts the panels of an arrangement.
export function panelCount(shape: SerializedDockview | null): number {
  return shape ? Object.keys(shape.panels).length : 0
}

interface Room {
  x: number
  y: number
  w: number
  h: number
}

interface Views {
  views?: unknown
  activeView?: unknown
}

// groupsOf are the groups of an arrangement in shares of the page: the grid's tree (each branch shares its room out
// along its own direction, the next across), with the docks around it and the floating groups over it.
export function groupsOf(shape: SerializedDockview): PictureGroup[] {
  const found: PictureGroup[] = []
  const add = (at: Room, group: Views | undefined, floating = false) => {
    const views = Array.isArray(group?.views) ? group.views.filter((id): id is string => typeof id === 'string') : []
    if (!views.length) return
    const front = typeof group?.activeView === 'string' && views.includes(group.activeView) ? group.activeView : views[0]
    const panels = [front, ...views.filter((id) => id !== front)].map((id) => {
      const def = registry.get(id)
      const kept = shape.panels[id]?.title
      return { id, title: def?.instances ? (kept ?? def.title) : (def?.title ?? kept ?? id), icon: def?.icon ?? ('layout' as const) }
    })
    found.push({ ...at, panels, ...(floating ? { floating: true as const } : {}) })
  }
  const edge = (side: 'left' | 'right' | 'top' | 'bottom') => {
    const dock = shape.edgeGroups?.[side]
    const group = dock?.group as Views | undefined
    return dock && dock.visible !== false && Array.isArray(group?.views) && group.views.length ? { size: dock.size, group } : undefined
  }
  const [left, right, top, bottom] = [edge('left'), edge('right'), edge('top'), edge('bottom')]
  // The grid alone when nothing says how large it was: a square of one.
  const grid = { w: shape.grid.width || 1, h: shape.grid.height || 1 }
  const whole = { w: (left?.size ?? 0) + grid.w + (right?.size ?? 0), h: (top?.size ?? 0) + grid.h + (bottom?.size ?? 0) }
  const share = (room: Room): Room => ({ x: room.x / whole.w, y: room.y / whole.h, w: room.w / whole.w, h: room.h / whole.h })
  const middle = { x: left?.size ?? 0, y: top?.size ?? 0 }
  if (left) add(share({ x: 0, y: 0, w: left.size, h: whole.h }), left.group)
  if (top) add(share({ x: middle.x, y: 0, w: grid.w, h: top.size }), top.group)
  const visit = (node: unknown, across: boolean, room: Room) => {
    if (!node || typeof node !== 'object') return
    const { type, data } = node as { type?: string; data?: unknown }
    if (type === 'leaf') return add(share(room), data as Views)
    if (type !== 'branch' || !Array.isArray(data)) return
    const children = (data as { size?: number; visible?: boolean }[]).filter((child) => child.visible !== false)
    const sizes = children.map((child) => (typeof child.size === 'number' && child.size > 0 ? child.size : 1))
    const sum = sizes.reduce((a, b) => a + b, 0)
    let used = 0
    children.forEach((child, i) => {
      const part = sizes[i] / sum
      visit(child, !across, across ? { ...room, x: room.x + used * room.w, w: part * room.w } : { ...room, y: room.y + used * room.h, h: part * room.h })
      used += part
    })
  }
  visit(shape.grid.root, shape.grid.orientation === 'HORIZONTAL', { ...middle, ...grid })
  if (bottom) add(share({ x: middle.x, y: whole.h - bottom.size, w: grid.w, h: bottom.size }), bottom.group)
  if (right) add(share({ x: whole.w - right.size, y: 0, w: right.size, h: whole.h }), right.group)
  for (const floating of shape.floatingGroups ?? []) {
    const { width, height, ...at } = floating.position as { width: number; height: number; left?: number; top?: number; right?: number; bottom?: number }
    const x = at.left ?? whole.w - (at.right ?? 0) - width
    const y = at.top ?? whole.h - (at.bottom ?? 0) - height
    add(share({ x: Math.max(0, x), y: Math.max(0, y), w: width, h: height }), floating.data as Views | undefined, true)
  }
  return found
}
