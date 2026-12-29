// Addresses (contract 1 of the new shell): every view of the app has one, such as
// #/runs/20261216-101744-52e6/changes?task=T3, and going to an address is the only way the app
// navigates. An address is data from outside the page (a link, a notification, `forge dash open`): it is
// parsed into plain segments and matched against the app's own patterns, never used as markup or as
// something to load.

// Address is a parsed address: its path segments (the first names the area) and its query.
export interface Address {
  path: string[]
  query: Record<string, string>
}

const MAX_LENGTH = 2048
const MAX_SEGMENT = 200
// A segment or a query value holds no control characters: what is left is shown as text only.
// eslint-disable-next-line no-control-regex -- the point is to refuse control characters
const CONTROL = /[\u0000-\u001f\u007f]/

// parse reads an address from a location hash ("#/runs/x/tasks?task=T3") or a path ("/runs/x"). It
// answers null for anything that is not one: too long, a segment that is empty or holds a control
// character, a part that does not decode.
export function parse(text: string): Address | null {
  if (typeof text !== 'string' || text.length > MAX_LENGTH) return null
  let rest = text.startsWith('#') ? text.slice(1) : text
  if (!rest.startsWith('/')) return null
  rest = rest.slice(1)
  const q = rest.indexOf('?')
  const pathPart = q < 0 ? rest : rest.slice(0, q)
  const queryPart = q < 0 ? '' : rest.slice(q + 1)
  const path: string[] = []
  for (const raw of pathPart.split('/')) {
    if (raw === '') continue
    const segment = decode(raw)
    if (segment === null || segment.length > MAX_SEGMENT || CONTROL.test(segment) || segment === '.' || segment === '..') return null
    path.push(segment)
  }
  const query: Record<string, string> = {}
  if (queryPart) {
    for (const pair of queryPart.split('&')) {
      if (!pair) continue
      const eq = pair.indexOf('=')
      const key = decode(eq < 0 ? pair : pair.slice(0, eq))
      const value = decode(eq < 0 ? '' : pair.slice(eq + 1))
      if (key === null || value === null || !/^[a-z][a-z0-9-]{0,31}$/.test(key) || value.length > MAX_SEGMENT || CONTROL.test(value)) return null
      query[key] = value
    }
  }
  return { path, query }
}

function decode(part: string): string | null {
  try {
    return decodeURIComponent(part.replace(/\+/g, ' '))
  } catch {
    return null
  }
}

// format writes an address as a location hash: segments and values encoded, query keys sorted, so one
// view always has one spelling.
export function format(address: Address): string {
  const path = address.path.map((s) => encodeURIComponent(s)).join('/')
  const keys = Object.keys(address.query)
    .filter((k) => address.query[k] !== '')
    .sort()
  const query = keys.map((k) => `${k}=${encodeURIComponent(address.query[k])}`).join('&')
  return `#/${path}${query ? `?${query}` : ''}`
}

// address builds an address from segments (empty ones left out) and a query (empty values left out).
export function address(path: (string | null | undefined)[], query: Record<string, string | null | undefined> = {}): Address {
  const q: Record<string, string> = {}
  for (const [k, v] of Object.entries(query)) if (v) q[k] = v
  return { path: path.filter((s): s is string => !!s), query: q }
}

// at writes an address from segments and a query in one step.
export function at(path: (string | null | undefined)[], query: Record<string, string | null | undefined> = {}): string {
  return format(address(path, query))
}

// match matches a pattern such as "/runs/:run/:tab?" against an address's path: the named segments
// on a match, else null. A literal segment matches only itself; ":name?" may be missing; the path
// must not be longer than the pattern.
export function match(pattern: string, a: Address): Record<string, string> | null {
  const parts = pattern.split('/').filter(Boolean)
  if (a.path.length > parts.length) return null
  const params: Record<string, string> = {}
  for (let i = 0; i < parts.length; i++) {
    const part = parts[i]
    const segment = a.path[i]
    if (part.startsWith(':')) {
      const optional = part.endsWith('?')
      const name = part.slice(1, optional ? -1 : undefined)
      if (segment === undefined) {
        if (!optional) return null
        continue
      }
      params[name] = segment
    } else if (segment !== part) {
      return null
    }
  }
  return params
}

// sameAddress says whether two addresses name the same view.
export function sameAddress(a: Address | null, b: Address | null): boolean {
  return !!a && !!b && format(a) === format(b)
}

// withQuery is the address with some query keys set (or, with null, taken away).
export function withQuery(a: Address, changes: Record<string, string | null>): Address {
  const query = { ...a.query }
  for (const [k, v] of Object.entries(changes)) {
    if (v === null || v === '') delete query[k]
    else query[k] = v
  }
  return { path: [...a.path], query }
}

// samePath says whether two addresses differ in their query at most: a selection inside one page.
export function samePath(a: Address, b: Address): boolean {
  return a.path.length === b.path.length && a.path.every((s, i) => s === b.path[i])
}
