// How each section of an extension showed last (PieceSections.tsx), for each run or project that it was about: how high
// its page was, and whether there was something to show in it. A section that comes back takes that room at once, so that
// what is below it does not move when its page has drawn. For a run or a project it never was about it takes the room of
// the last one. What else a page tells late is kept the same way (use-last.ts): the badge of its tab, but for its own run or
// project alone, and whether its chat had something to go with a message. Kept by this browser, not with the settings:
// nobody chose it.
const KEY = 'fd.sections'
const MOST = 400 // of them, the ones seen last

export interface Last {
  height?: number // px
  shown?: boolean
  badge?: string // empty: there was none
}

let read: { from: string | null; sections: Map<string, Last> } | undefined

function sections(): Map<string, Last> {
  let from: string | null = null
  try {
    from = localStorage.getItem(KEY)
  } catch {
    // No storage here: what this window saw is all there is.
    return (read ??= { from, sections: new Map() }).sections
  }
  if (!read || read.from !== from) read = { from, sections: parse(from) }
  return read.sections
}

function parse(text: string | null): Map<string, Last> {
  let kept: unknown
  try {
    kept = JSON.parse(text ?? '{}')
  } catch {
    kept = {}
  }
  const list = Object.entries((kept ?? {}) as Record<string, unknown>).flatMap(([piece, value]): [string, Last][] => {
    if (!value || typeof value !== 'object') return []
    const { height, shown, badge } = value as Record<string, unknown>
    const last: Last = {
      height: typeof height === 'number' && height > 0 ? height : undefined,
      shown: typeof shown === 'boolean' ? shown : undefined,
      badge: typeof badge === 'string' ? badge.slice(0, 8) : undefined,
    }
    return [[piece, last]]
  })
  return new Map(list)
}

const nameOf = (piece: string, about: string) => (about ? `${piece} ${about}` : piece)

// about is the run or the project that the section is about.
export function lastOf(piece: string, about: string): Last {
  const all = sections()
  const [there, elsewhere] = [all.get(nameOf(piece, about)), all.get(piece)]
  return { height: there?.height ?? elsewhere?.height, shown: there?.shown ?? elsewhere?.shown, badge: there?.badge }
}

export function keepLast(piece: string, about: string, now: Last) {
  const all = sections()
  let changed = false
  for (const name of new Set([piece, nameOf(piece, about)])) {
    const before = all.get(name)
    const next = { ...before, ...now }
    if (before && before.height === next.height && before.shown === next.shown && before.badge === next.badge) continue
    changed = true
    all.delete(name)
    all.set(name, next)
  }
  if (!changed) return
  for (const oldest of all.keys()) {
    if (all.size <= MOST) break
    all.delete(oldest)
  }
  const from = JSON.stringify(Object.fromEntries(all))
  read = { from, sections: all }
  try {
    localStorage.setItem(KEY, from)
  } catch {
    // Full, or not allowed: kept for as long as this page is open.
  }
}
