// A window made small squeezes the drawer and the detail pane, and dockview gives the room that a larger one has again
// to the page alone: a run's Session stayed three lines high for good. DockSizes knows the size that the page, or the
// person, gave each dock, and a dock has it back as soon as there is the room. A small window leaves the page half of
// its room, or as much as it had where the person gave the dock more.
import type { DockviewApi, SerializedDockview } from 'dockview-react'
import { DOCK_SIDES, LEAST_DRAWER, type DockSide } from './layouts'
import { narrowWindow } from './narrow'

const HALF = 0.5

interface Wanted {
  size: number // in px, with the dock's part of the gap beside it, as dockview takes and keeps a size
  part: number // of the workbench's room that way, when it had the size
}

// Room is the size of the box that the dock fills.
export interface Room {
  width: number
  height: number
}

export type DocksWanted = Partial<Record<DockSide, Wanted>>

// docksOf is the size of each dock of a kept arrangement.
export function docksOf({ grid, edgeGroups }: SerializedDockview): DocksWanted {
  const out: DocksWanted = {}
  for (const side of DOCK_SIDES) {
    const size = edgeGroups?.[side]?.size
    if (size) out[side] = { size, part: size / (size + (side === 'bottom' ? grid.height : grid.width)) }
  }
  return out
}

// withLeastDrawer gives the drawer of an arrangement that an earlier app kept the least height of this one.
export function withLeastDrawer(arrangement: SerializedDockview): SerializedDockview {
  const drawer = arrangement.edgeGroups?.bottom
  if (drawer) drawer.minimumSize = LEAST_DRAWER
  return arrangement
}

export class DockSizes {
  // set is the size that a dock was given last here, and has what it measures since.
  private docks = new Map<DockSide, Wanted & { set?: number; has?: number }>()

  // begin takes the sizes of a page that was just laid out.
  begin(api: DockviewApi, wanted: DocksWanted) {
    this.docks = new Map(DOCK_SIDES.flatMap((side) => (wanted[side] ? [[side, wanted[side]]] : [])))
    this.fit(api)
  }

  // resize gives the workbench another size, and its docks theirs.
  resize(api: DockviewApi, width: number, height: number) {
    this.note(api)
    api.layout(width, height)
    this.fit(api)
  }

  // note takes a size that a dock has, and was not given here, as the one that the person wants.
  note(api: DockviewApi) {
    let kept: SerializedDockview | undefined
    for (const side of DOCK_SIDES) {
      const now = measure(api, side)
      if (!now || now === this.docks.get(side)?.has) continue
      kept ??= api.toJSON()
      this.docks.set(side, { size: kept.edgeGroups?.[side]?.size ?? now, part: now / room(api, side), has: now })
    }
  }

  // fit gives each dock that shows the size wanted, as far as there is the room.
  fit(api: DockviewApi) {
    for (const [side, dock] of this.docks) {
      const now = measure(api, side)
      if (!now) continue
      // The detail pane of a narrow window lies over the page, and takes nothing of its room.
      const over = side === 'right' && narrowWindow.detailOver()
      const size = over ? dock.size : Math.min(dock.size, Math.round(room(api, side) * Math.max(HALF, dock.part)))
      if (now === dock.has && size === dock.set) continue
      api.getEdgeGroup(side)!.setSize(side === 'bottom' ? { height: size } : { width: size })
      dock.set = size
      dock.has = measure(api, side)
    }
  }

  // keep says the sizes wanted in an arrangement that is to be kept.
  keep(api: DockviewApi, arrangement: SerializedDockview) {
    this.note(api)
    for (const [side, { size }] of this.docks) {
      const dock = arrangement.edgeGroups?.[side]
      if (dock) dock.size = size
    }
  }
}

// measure is what a dock measures that way: nothing where it does not show.
function measure(api: DockviewApi, side: DockSide): number {
  const dock = api.getEdgeGroup(side)
  if (!dock || !api.isEdgeGroupVisible(side)) return 0
  return side === 'bottom' ? dock.height : dock.width
}

// room is what the page and its docks have together, that way.
const room = (api: DockviewApi, side: DockSide): number =>
  side === 'bottom' ? api.height + measure(api, side) : api.width + measure(api, 'left') + measure(api, 'right')
