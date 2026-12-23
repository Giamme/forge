// The words for a change of the arrangement (Z26): what one Undo step says, in its notice and in the
// page menu ("Moved Changes beside Tasks"). From where each panel was before the change and after it.
import type { Place } from './store'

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

// describeChange says what changed between before and after, or null when no panel moved, came or went.
export function describeChange(before: Map<string, Place>, after: Map<string, Place>, titleOf: (id: string) => string): Change | null {
  const gone = [...before.keys()].filter((id) => !after.has(id))
  const added = [...after.keys()].filter((id) => !before.has(id))
  const moved = [...after.keys()].filter((id) => before.has(id) && !same(before.get(id)!, after.get(id)!))
  if (gone.length) return { kind: 'close', label: gone.length === 1 ? `Closed ${titleOf(gone[0])}` : `Closed ${gone.length} panels`, closed: gone }
  if (added.length) return { kind: 'add', label: added.length === 1 ? `Added ${titleOf(added[0])}` : `Added ${added.length} panels`, added }
  if (!moved.length) return null
  // A move that only shifts its neighbours' places: name the panel whose group or side changed.
  const changed = moved.filter((id) => {
    const a = before.get(id)!
    const b = after.get(id)!
    return a.at !== b.at || (a.at === 'grid' && b.at === 'grid' && a.group !== b.group) || (a.at === 'edge' && b.at === 'edge' && a.side !== b.side)
  })
  const main = changed.length === 1 ? changed[0] : changed.length === 0 && moved.length <= 2 ? moved[0] : null
  if (!main) return { kind: 'move', label: `Moved ${changed.length || moved.length} panels` }
  const title = titleOf(main)
  const to = after.get(main)!
  if (to.at === 'popout') return { kind: 'popout', label: `Opened ${title} in its own window` }
  if (to.at === 'floating') return { kind: 'move', label: `Floated ${title}` }
  if (to.at === 'edge') return { kind: 'move', label: `Moved ${title} to ${SIDES[to.side] ?? 'a dock'}` }
  // Into another panel's tabs, or beside one.
  const mates = [...after.entries()].filter(([id, p]) => id !== main && p.at === 'grid' && p.group === to.group).map(([id]) => id)
  if (mates.length) return { kind: 'move', label: changed.length ? `Moved ${title} into the tabs of ${titleOf(mates[0])}` : `Moved ${title}` }
  if (to.beside) return { kind: 'move', label: `Moved ${title} beside ${titleOf(to.beside.panel)}` }
  return { kind: 'move', label: `Moved ${title}` }
}
