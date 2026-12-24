// The words for a change of the arrangement (Z26): what one Undo step says, in its notice and in the
// page menu ("Moved Changes beside Tasks"). From where each panel was before the change and after it.
import type { SerializedDockview } from 'dockview-react'
import type { Place } from './store'
import { isTile } from './tiles'

export const UNDO_DEPTH = 20

export type ChangeKind = 'move' | 'close' | 'add' | 'popout'

export interface Change {
  kind: ChangeKind
  label: string
  closed?: string[] // the panels a close took out
  added?: string[] // the panels that came
}

const SIDES: Record<string, string> = { right: 'the detail pane', bottom: 'the drawer', left: 'the left dock', top: 'the top dock' }

function same(a: Place, b: Place): boolean {
  // Back from its own window, where it came from, a panel is where an Undo would put it.
  if (a.at === 'popout') return b.at === 'popout' || a.home === (b.at === 'grid' ? b.group : b.at === 'edge' ? b.side : undefined)
  if (a.at !== b.at) return false
  if (a.at === 'edge' && b.at === 'edge') return a.side === b.side && a.index === b.index
  if (a.at === 'grid' && b.at === 'grid') return a.group === b.group && a.index === b.index
  return true
}

// several is what more than one is called: terminals, where all of them are.
const several = (ids: string[]) => `${ids.length} ${ids.every(isTile) ? 'terminals' : 'panels'}`

const together = (a: Place, b: Place) =>
  a.at === b.at && (a.at !== 'grid' || b.at !== 'grid' || a.group === b.group) && (a.at !== 'edge' || b.at !== 'edge' || a.side === b.side)

type Grid = SerializedDockview['grid']
type Shape = string | Shape[]

// shapeOf is how the groups of a grid stand beside and below one another, whatever their sizes and their tabs: rows of
// columns of rows. A row of one is what is in it.
function shapeOf(grid: Grid): string {
  const of = (node: { data: unknown }): Shape => {
    if (!Array.isArray(node.data)) return (node.data as { id: string }).id
    return (node.data as { data: unknown }[]).flatMap((part) => {
      const shape = of(part)
      return Array.isArray(shape) && shape.length === 1 ? shape[0] : [shape]
    })
  }
  const all = of(grid.root)
  const one = all.length === 1 && Array.isArray(all[0])
  return JSON.stringify([(grid.orientation === 'HORIZONTAL') !== one, one ? all[0] : all])
}

// rearranged says whether a group of the grid went to another place in it. dockview takes the group there as it is, so
// that the places of its panels are the ones they had.
export const rearranged = (before: Grid, after: Grid) => shapeOf(before) !== shapeOf(after)

// describeChange says what changed between before and after, or null when no panel moved, came or went. told are the
// panels that dockview says it moved: the others only made room for them. whole: a group of them went to another place
// in the grid as it is.
export function describeChange(before: Map<string, Place>, after: Map<string, Place>, titleOf: (id: string) => string, told: string[] = [], whole = false): Change | null {
  const gone = [...before.keys()].filter((id) => !after.has(id))
  const added = [...after.keys()].filter((id) => !before.has(id))
  const moved = [...after.keys()].filter((id) => before.has(id) && !same(before.get(id)!, after.get(id)!))
  if (gone.length) return { kind: 'close', label: `Closed ${gone.length === 1 ? titleOf(gone[0]) : several(gone)}`, closed: gone }
  if (added.length) return { kind: 'add', label: `Added ${added.length === 1 ? titleOf(added[0]) : several(added)}`, added }
  // A move that only shifts its neighbours' places: name the panel whose group or side changed.
  const changed = moved.filter((id) => {
    const a = before.get(id)!
    const b = after.get(id)!
    return a.at !== b.at || (a.at === 'grid' && b.at === 'grid' && a.group !== b.group) || (a.at === 'edge' && b.at === 'edge' && a.side !== b.side)
  })
  // Several go at once by the head that they have: to one place, and the words say where.
  const went = changed.length ? changed : whole ? told : []
  const which = went.length ? went : moved.filter((id) => told.includes(id))
  if (!which.length && !moved.length) return null
  if (!which.length) which.push(...(moved.length <= 2 ? moved.slice(0, 1) : moved))
  const title = which.length === 1 ? titleOf(which[0]) : several(which)
  const to = after.get(which[0])!
  if (!which.every((id) => together(to, after.get(id)!))) return { kind: 'move', label: `Moved ${title}` }
  if (to.at === 'popout') return { kind: 'popout', label: `Opened ${title} in ${which.length === 1 ? 'its own window' : 'a window of their own'}` }
  if (to.at === 'floating') return { kind: 'move', label: `Floated ${title}` }
  if (to.at === 'edge') return { kind: 'move', label: `Moved ${title} to ${SIDES[to.side] ?? 'a dock'}` }
  if (!went.length) return { kind: 'move', label: `Moved ${title}` } // to another place among the same tabs
  // Into another panel's tabs, or beside one, above it or below it.
  const mates = [...after.entries()].filter(([id, p]) => !which.includes(id) && p.at === 'grid' && p.group === to.group).map(([id]) => id)
  if (mates.length) return { kind: 'move', label: `Moved ${title} into the tabs of ${titleOf(mates[0])}` }
  if (to.beside) {
    const { panel, direction } = to.beside
    const where = direction === 'above' || direction === 'below' ? direction : 'beside'
    return { kind: 'move', label: `Moved ${title} ${where} ${titleOf(panel)}` }
  }
  return { kind: 'move', label: `Moved ${title}` }
}
