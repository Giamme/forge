// What the command palette finds (#309, board 19; by destination since Z27): where to go (the areas,
// the sidebars' items, the user's own views, the addresses visited last), what to do (commands, the
// extensions' too), and the items (runs, their tasks, projects, skills, models). Every place is a
// result with its address, shown beside it. The search matches every word typed, anywhere in a
// result's words; a result whose name starts with the query comes first.
import type { IconName } from '@/components/icons'
import type { LampState } from '@/components/forge/states'

export type PaletteGroup = 'On this page' | 'Go to' | 'Do' | 'Runs' | 'Tasks' | 'Projects' | 'Skills' | 'Models'

// The groups in the order they show before anything is typed: what an extension's open panel offers now,
// then places, then commands, then items.
export const GROUPS: PaletteGroup[] = ['On this page', 'Go to', 'Do', 'Runs', 'Tasks', 'Projects', 'Skills', 'Models']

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
  address?: string // where it goes: shown beside it, and searched
  qualifier?: string // what tells it from another result of the same name (a run's, a project's folder)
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
  // An address typed or pasted ("#/runs/", "/library") finds the results at it, the shortest first.
  if (q.startsWith('#/') || q.startsWith('/')) {
    const address = item.address?.toLowerCase()
    const typed = q.startsWith('#') ? q : `#${q}`
    if (!address?.startsWith(typed)) return null
    return address === typed ? 0 : 1
  }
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

// distinct makes one name name one destination (placement rule "One name, one destination"): results
// with an address that share a name with a result going elsewhere get their qualifier added to the name
// ("Runs · CI"), then their address when that is not enough. A result met twice at one address (an
// area and a recent address) is kept once, the first. Commands have no address and are left alone.
export function distinct(items: PaletteItem[]): PaletteItem[] {
  const seen = new Set<string>()
  const out = items.filter((item) => {
    if (!item.address) return true
    if (seen.has(item.address)) return false
    seen.add(item.address)
    return true
  })
  const clashing = (list: PaletteItem[]) => {
    const where = new Map<string, Set<string>>()
    for (const item of list) {
      if (!item.address) continue
      const key = item.title.toLowerCase()
      where.set(key, (where.get(key) ?? new Set()).add(item.address))
    }
    return (item: PaletteItem) => !!item.address && (where.get(item.title.toLowerCase())?.size ?? 0) > 1
  }
  const first = clashing(out)
  const named = out.map((item) => (first(item) && item.qualifier ? { ...item, title: `${item.title} · ${item.qualifier}` } : item))
  const second = clashing(named)
  return named.map((item) => (second(item) ? { ...item, title: `${item.title} · ${item.address}` } : item))
}

// clashes lists the names that lead to more than one address: none, once distinct has run.
export function clashes(items: PaletteItem[]): string[] {
  const where = new Map<string, Set<string>>()
  for (const item of items) {
    if (!item.address) continue
    const key = item.title.toLowerCase()
    where.set(key, (where.get(key) ?? new Set()).add(item.address))
  }
  return [...where].filter(([, addresses]) => addresses.size > 1).map(([name]) => name)
}
