// What the command palette finds (#309, board 19): runs, their tasks, projects, panels and layouts, and
// commands, each a result with what it opens or runs. The search matches every word typed, anywhere in
// a result's words; a result whose name starts with the query comes first.
import type { IconName } from '@/components/icons'
import type { LampState } from '@/components/forge/states'

export type PaletteGroup = 'Tasks' | 'Commands' | 'Runs' | 'Projects' | 'Panels and layouts'

// The groups in the order board 19 shows them.
export const GROUPS: PaletteGroup[] = ['Tasks', 'Commands', 'Runs', 'Projects', 'Panels and layouts']

export interface PaletteItem {
  id: string // unique among the results
  group: PaletteGroup
  title: string
  meta?: string // in mono after the title: the command, the run, the repository
  lamp?: LampState
  icon?: IconName
  note?: { text: string; alert?: boolean } // on the right: "Needs decision"
  keys?: string // its shortcut, on the right
  words?: string // more words the search matches (the title and meta always do)
  act: (beside: boolean) => void // Enter, or Ctrl Enter (beside)
}

export interface PaletteSection {
  value: PaletteGroup
  items: PaletteItem[]
}

// SHOWN is how many results a group shows: fewer before anything is typed.
export const SHOWN = { idle: 5, typed: 8 }

function haystack(item: PaletteItem): string {
  return `${item.title} ${item.meta ?? ''} ${item.words ?? ''}`.toLowerCase()
}

// rank is how well item matches query (lower is better), or null when it does not.
export function rank(item: PaletteItem, query: string): number | null {
  const q = query.trim().toLowerCase()
  if (!q) return 3
  const all = haystack(item)
  if (!q.split(/\s+/).every((word) => all.includes(word))) return null
  const title = item.title.toLowerCase()
  if (title.startsWith(q)) return 0
  if (title.split(/[\s·/:_-]+/).some((word) => word.startsWith(q))) return 1
  if (title.includes(q)) return 2
  return 3
}

// search is the results for query: by group, the best matches first, each group cut to SHOWN. total
// counts every match, shown or not.
export function search(items: PaletteItem[], query: string): { sections: PaletteSection[]; total: number } {
  const typed = query.trim() !== ''
  const ranked = new Map<PaletteGroup, { item: PaletteItem; score: number; at: number }[]>()
  let total = 0
  items.forEach((item, at) => {
    const score = rank(item, query)
    if (score === null) return
    total++
    const list = ranked.get(item.group) ?? []
    list.push({ item, score, at })
    ranked.set(item.group, list)
  })
  const sections = GROUPS.filter((group) => ranked.has(group)).map((group) => {
    const list = ranked.get(group)!.sort((a, b) => a.score - b.score || a.at - b.at)
    return { value: group, items: list.slice(0, typed ? SHOWN.typed : SHOWN.idle).map((r) => r.item), best: list[0].score }
  })
  // Typed: the group with the best match first; before that, board 19's order.
  if (typed) sections.sort((a, b) => a.best - b.best || GROUPS.indexOf(a.value) - GROUPS.indexOf(b.value))
  return { sections: sections.map(({ value, items }) => ({ value, items })), total }
}
