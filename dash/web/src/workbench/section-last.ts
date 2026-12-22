// How each section of an extension showed last (PieceSections.tsx): how high its page was, and whether there was
// something to show in it. A section that comes back, for another run or after the app started again, takes that
// room at once, so that what is below it does not move when its page has drawn. Kept by this browser, not with the
// settings: nobody chose it.
const KEY = 'fd.sections'
const MOST = 60 // sections, the ones seen last

export interface Last {
  height?: number // px
  shown?: boolean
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
    const { height, shown } = value as Record<string, unknown>
    return [[piece, { height: typeof height === 'number' && height > 0 ? height : undefined, shown: shown === true }]]
  })
  return new Map(list)
}

export const lastOf = (piece: string): Last => sections().get(piece) ?? {}

export function keepLast(piece: string, now: Last) {
  const all = sections()
  const before = all.get(piece)
  const next = { ...before, ...now }
  if (before && before.height === next.height && before.shown === next.shown) return
  all.delete(piece)
  all.set(piece, next)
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
