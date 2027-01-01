// What the command palette finds (#309, board 19; by destination since Z27): where to go (the areas,
// the tabs of the run and the project picked, the sidebars' items, the user's own views, the addresses
// visited last), what to do (commands, the extensions' too), and the items (terminals, runs, their tasks,
// projects, skills, agents, models, harnesses, settings). The search matches every word typed, anywhere in a result's
// words; a result whose name starts with the query comes first. A word that nothing has is looked for once
// more with a letter or two wrong. Words enough for a goal can start a run. Before anything is typed only a few
// results show: where the person was last, what they are likely to do, and their terminals.
import type { IconName } from '@/components/icons'
import type { LampState } from '@/components/forge/states'
import { format, parse } from './address'

export type PaletteGroup = 'On this page' | 'Recent' | 'Go to' | 'Do' | 'Settings' | 'Terminals' | 'Runs' | 'Tasks' | 'Projects' | 'Skills' | 'Agents' | 'Models' | 'Harnesses' | 'New chat'

// The groups in the order they show where none has a better match: what an extension's open panel offers now, then
// places, then commands, then items.
export const GROUPS: PaletteGroup[] = ['On this page', 'Go to', 'Do', 'Settings', 'Terminals', 'Runs', 'Tasks', 'Projects', 'Skills', 'Agents', 'Models', 'Harnesses']

export interface PaletteItem {
  id: string // unique among the results
  group: PaletteGroup
  title: string
  meta?: string // after the title: the command, the run, the repository
  lamp?: LampState
  icon?: IconName
  note?: { text: string; alert?: boolean } // on the right: "Needs decision"
  keys?: string // its shortcut, on the right
  words?: string // more words the search matches (the title and meta always do)
  also?: string // other names it is looked for by, as good as its own for byName
  address?: string // where it goes: shown at the palette's foot while it is the one marked, and searched
  qualifier?: string // what tells it from another result of the same name (a run's, a project's folder)
  byName?: boolean // found by its own name: what it is part of (a tab's run) finds that alone
  offer?: number // offered before anything is typed, the lowest first; 0 comes before the commands used last too
  beside?: string // what Ctrl Enter does with it, where that is something else than Enter: "open beside"
  act: (beside: boolean) => void // Enter, or Ctrl Enter (beside)
}

export interface PaletteSection {
  value: PaletteGroup
  items: PaletteItem[]
  all?: number // how many the group has, where it shows fewer
}

// SHOWN is how many results a group shows: fewer before anything is typed.
export const SHOWN = { idle: 5, typed: 8 }
const USED = 3 // commands used last that are offered again
const ENOUGH = 3 // with fewer places visited, the areas are offered too

// Found is what a search reads of a result.
type Found = Pick<PaletteItem, 'title' | 'meta' | 'words' | 'also' | 'address' | 'byName'>

function haystack(item: Found): string {
  return `${item.title} ${item.meta ?? ''} ${item.words ?? ''} ${item.also ?? ''}`.toLowerCase()
}

const GAPS = /[\s·/:_#.()-]+/

// matches says whether word is in text: anywhere, but one or two letters at the start of a word only, since
// "ci" is in "reconcile" too.
const matches = (text: string, word: string): boolean => (word.length > 2 ? text.includes(word) : text.split(GAPS).some((part) => part.startsWith(word)))

// addressText is the address in what was typed or pasted: "#/runs/", "/library", or a link to the app. Null for
// anything else.
function addressText(query: string): string | null {
  const q = query.trim()
  if (q.startsWith('#/')) return q
  if (q.startsWith('/')) return `#${q}`
  return /^https?:\/\/[^#\s]*(#\/.*)$/.exec(q)?.[1] ?? null
}

// addressIn is that address in its one spelling, once it is whole.
export function addressIn(query: string): string | null {
  const text = addressText(query)
  const address = text && parse(text)
  return address ? format(address) : null
}

// rank is how well item matches query (lower is better), or null when it does not.
export function rank(item: Found, query: string): number | null {
  const q = query.trim().toLowerCase()
  if (!q) return 3
  // An address typed or pasted finds the results at it, the shortest first.
  const typed = addressText(q)
  if (typed) {
    const address = item.address?.toLowerCase()
    if (!address?.startsWith(typed)) return null
    return address === typed ? 0 : 1
  }
  const title = item.title.toLowerCase()
  const parts = title.split(GAPS).filter(Boolean)
  const words = q.split(/\s+/)
  const all = haystack(item)
  const own = `${title} ${item.also?.toLowerCase() ?? ''}`
  if (words.every((word) => matches(all, word)) && (!item.byName || words.some((word) => matches(own, word)))) {
    if (title.startsWith(q)) return 0
    if (parts.some((part) => part.startsWith(q))) return 1
    return words.every((word) => matches(title, word)) ? 2 : 3
  }
  // The first letters of its name: "nt" is New terminal.
  return q.length > 1 && parts.map((part) => part[0]).join('') === q ? 2 : null
}

// slipsIn is how many letters of a word may be wrong: none in a short one, which would be another word.
const slipsIn = (word: string): number => (word.length < 5 ? 0 : word.length < 8 ? 1 : 2)

// slips is how many letters are wrong, missing, too many or in each other's place in word, read as how part starts:
// 1 for "verfi" in "verification". A wrong first letter counts twice, since few get that one wrong.
function slips(part: string, word: string): number {
  const most = Math.min(part.length, word.length + 2)
  let before: number[] = []
  let last = Array.from({ length: most + 1 }, (_, j) => j)
  for (let i = 1; i <= word.length; i++) {
    const row = [i]
    for (let j = 1; j <= most; j++) {
      const same = word[i - 1] === part[j - 1]
      row[j] = Math.min(last[j] + 1, row[j - 1] + 1, last[j - 1] + (same ? 0 : 1))
      if (i > 1 && j > 1 && word[i - 1] === part[j - 2] && word[i - 2] === part[j - 1]) row[j] = Math.min(row[j], before[j - 2] + 1)
    }
    before = last
    last = row
  }
  return Math.min(...last) + (part[0] === word[0] ? 0 : 1)
}

// nearly is rank for a query with a mistake in it: every word is in the item, or is how a word of its name starts but for
// its slips. The fewer the better, after everything that matches as typed.
export function nearly(item: Found, query: string): number | null {
  if (addressText(query)) return null
  const parts = item.title.toLowerCase().split(GAPS).filter(Boolean)
  const all = haystack(item)
  let wrong = 0
  for (const word of query.trim().toLowerCase().split(/\s+/)) {
    if (matches(all, word)) continue
    const least = Math.min(...parts.map((part) => slips(part, word)))
    if (least > slipsIn(word)) return null
    wrong += least
  }
  return wrong ? 3 + wrong : null
}

// search is the results for query: by group, the best matches first, each group cut to SHOWN. total counts every
// match, shown or not. What is written wrong is looked for once more, forgiving it, when nothing is written so.
export function search(items: PaletteItem[], query: string): { sections: PaletteSection[]; total: number } {
  const found = ranked(items, (item) => rank(item, query))
  return found.total ? found : ranked(items, (item) => nearly(item, query))
}

function ranked(items: PaletteItem[], scoreOf: (item: PaletteItem) => number | null): { sections: PaletteSection[]; total: number } {
  const groups = new Map<PaletteGroup, { item: PaletteItem; score: number; at: number }[]>()
  let total = 0
  items.forEach((item, at) => {
    const score = scoreOf(item)
    if (score === null) return
    total++
    const list = groups.get(item.group) ?? []
    list.push({ item, score, at })
    groups.set(item.group, list)
  })
  const sections = GROUPS.filter((group) => groups.has(group)).map((group) => {
    const list = groups.get(group)!.sort((a, b) => a.score - b.score || a.at - b.at)
    const shown = list.slice(0, SHOWN.typed).map((r) => r.item)
    // A setting gives way to a command or a task found as well: "shell" opens one before it leads to which one opens.
    const best = list[0].score + (group === 'Settings' ? 1 : 0)
    return { section: { value: group, items: shown, ...(list.length > shown.length ? { all: list.length } : {}) }, best }
  })
  // The group with the best match first.
  sections.sort((a, b) => a.best - b.best || GROUPS.indexOf(a.section.value) - GROUPS.indexOf(b.section.value))
  return { sections: sections.map(({ section }) => section), total }
}

// offered is what the palette shows before anything is typed: what an extension's open panel offers now, the places
// visited last, a few commands (what waits, those used last, then the usual ones) and the terminals. Everything else is
// found by typing. recent are addresses and used the ids of commands, the last first; the address shown is no place to go.
export function offered(items: PaletteItem[], { recent, used, current }: { recent: readonly string[]; used: readonly string[]; current?: string }): PaletteSection[] {
  const of = (group: PaletteGroup) => items.filter((item) => item.group === group)
  const byAddress = new Map(items.map((item) => [item.address, item]))
  const places = recent.flatMap((address) => (address === current ? [] : (byAddress.get(address) ?? [])))
  const commands = of('Do')
  const usual = commands.filter((item) => item.offer !== undefined).sort((a, b) => a.offer! - b.offer!)
  const again = used.flatMap((id) => commands.find((item) => item.id === id) ?? []).slice(0, USED)
  const sections: PaletteSection[] = [
    { value: 'On this page', items: of('On this page') },
    { value: 'Recent', items: places },
    { value: 'Go to', items: places.length < ENOUGH ? of('Go to').filter((item) => item.offer !== undefined && item.address !== current && !places.includes(item)) : [] },
    { value: 'Do', items: [...new Set([...usual.filter((item) => item.offer === 0), ...again, ...usual])] },
    { value: 'Terminals', items: of('Terminals').filter((item) => item.offer !== undefined) },
  ]
  return sections.map(({ value, items }) => ({ value, items: items.slice(0, SHOWN.idle) })).filter((section) => section.items.length)
}

// isGoal says whether what was typed can be the goal of a run: a sentence, not a word that found nothing or an
// address.
export const isGoal = (query: string): boolean => /^[^#/]/.test(query.trim()) && query.trim().split(/\s+/).length >= 3

// distinct makes one name name one destination (placement rule "One name, one destination"): results
// with an address that share a name with a result going elsewhere get their qualifier added to the name
// ("Runs · CI", which then says it once), then their address when that is not enough. A result met twice at
// one address (an area and a recent address) is kept once, the first. Commands have no address and are left
// alone.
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
  const named = out.map((item) =>
    first(item) && item.qualifier ? { ...item, title: `${item.title} · ${item.qualifier}`, meta: item.meta === item.qualifier ? undefined : item.meta } : item,
  )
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
