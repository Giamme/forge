// Changes to forge's data come as JSON Patch operations (RFC 6902) on the answer the page already has
// (internal/live/diff.go makes them). They are applied without touching the old value, and every part
// that did not change keeps its identity: React re-renders the row whose task changed, not the list.

export interface Op {
  op: 'add' | 'remove' | 'replace'
  path: string // a JSON Pointer: "/tasks/3/status"
  value?: unknown
}

export class PatchError extends Error {}

type Container = Record<string, unknown> | unknown[]

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

function isContainer(value: unknown): value is Container {
  return typeof value === 'object' && value !== null
}

function tokens(path: string): string[] {
  if (path === '') return []
  if (!path.startsWith('/')) throw new PatchError(`not a JSON Pointer: ${JSON.stringify(path)}`)
  return path
    .slice(1)
    .split('/')
    .map((token) => token.replace(/~1/g, '/').replace(/~0/g, '~'))
}

const INDEX = /^(0|[1-9][0-9]*)$/

function index(list: unknown[], token: string, path: string, room = 0): number {
  if (!INDEX.test(token) || Number(token) >= list.length + room) throw new PatchError(`${path}: no item ${token}`)
  return Number(token)
}

function child(parent: Container, token: string, path: string): unknown {
  if (Array.isArray(parent)) return parent[index(parent, token, path)]
  if (!Object.hasOwn(parent, token)) throw new PatchError(`${path}: no key ${JSON.stringify(token)}`)
  return parent[token]
}

// applyOps returns value with ops applied in order, or throws a PatchError when one does not fit (the
// page then asks for the whole answer again). value itself is never changed.
export function applyOps<T>(value: T, ops: readonly Op[]): T {
  // Containers this call made are changed in place: many changes to one list copy it once.
  const fresh = new WeakSet<object>()
  const own = <C extends Container>(container: C): C => {
    if (fresh.has(container)) return container
    const copy = (Array.isArray(container) ? [...container] : { ...container }) as C
    fresh.add(copy)
    return copy
  }
  let root: unknown = value
  for (const op of ops) {
    const keys = tokens(op.path)
    if (keys.length === 0) {
      if (op.op === 'remove') throw new PatchError('the whole answer cannot be removed')
      root = share(root, op.value)
      continue
    }
    if (!isContainer(root)) throw new PatchError(`${op.path}: the answer is not an object or a list`)
    root = own(root)
    let parent = root as Container
    for (const key of keys.slice(0, -1)) {
      const next = child(parent, key, op.path)
      if (!isContainer(next)) throw new PatchError(`${op.path}: ${JSON.stringify(key)} is not an object or a list`)
      const copy = own(next)
      if (Array.isArray(parent)) parent[Number(key)] = copy
      else parent[key] = copy
      parent = copy
    }
    const last = keys[keys.length - 1]
    if (Array.isArray(parent)) {
      if (op.op === 'add') {
        if (last === '-') parent.push(op.value)
        else parent.splice(index(parent, last, op.path, 1), 0, op.value)
      } else {
        const at = index(parent, last, op.path)
        if (op.op === 'remove') parent.splice(at, 1)
        else parent[at] = share(parent[at], op.value)
      }
    } else if (op.op === 'add') {
      parent[last] = Object.hasOwn(parent, last) ? share(parent[last], op.value) : op.value
    } else {
      const old = child(parent, last, op.path)
      if (op.op === 'remove') delete parent[last]
      else parent[last] = share(old, op.value)
    }
  }
  return root as T
}

// identity is what names an item of a list across answers: a run's key, or a task's id.
function identity(item: unknown): string | undefined {
  if (!isObject(item)) return undefined
  if (typeof item.key === 'string') return `key:${item.key}`
  if (typeof item.id === 'string' || typeof item.id === 'number') return `id:${String(item.id)}`
  return undefined
}

function byIdentity(list: unknown[]): Map<string, unknown> | null {
  const map = new Map<string, unknown>()
  for (const item of list) {
    const name = identity(item)
    if (name === undefined || map.has(name)) return null
    map.set(name, item)
  }
  return map
}

// share returns next, but with every part that equals the same part of prev replaced by prev's: equal
// answers keep their identity, and so does each run or task that did not change in one that did. Items
// of a list are matched by their key or id when they all have one, so a run added at the top leaves
// the others as they were.
export function share<T>(prev: unknown, next: T): T {
  if (Object.is(prev, next)) return next
  if (Array.isArray(prev) && Array.isArray(next)) {
    const named = byIdentity(prev)
    let same = prev.length === next.length
    const out = next.map((item: unknown, i) => {
      const name = named ? identity(item) : undefined
      const old = named ? (name === undefined ? undefined : named.get(name)) : prev[i]
      const kept = old === undefined ? item : share(old, item)
      if (kept !== prev[i]) same = false
      return kept
    })
    return (same ? prev : out) as T
  }
  if (isObject(prev) && isObject(next)) {
    const keys = Object.keys(next)
    let same = keys.length === Object.keys(prev).length
    const out: Record<string, unknown> = {}
    for (const key of keys) {
      const kept = Object.hasOwn(prev, key) ? share(prev[key], next[key]) : next[key]
      if (!Object.hasOwn(prev, key) || kept !== prev[key]) same = false
      out[key] = kept
    }
    return (same ? prev : out) as T
  }
  return next
}
