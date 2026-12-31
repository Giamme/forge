// Shapes: what a JSON answer must look like, written once and used twice. As TypeScript types (Infer)
// for the panels, and as a check of the answer itself, so a field forge renamed or retyped shows up in
// a test (lib/forge.contract.test.ts) and in the status bar, not as a blank panel.
//
// Objects allow keys the shape does not name: forge may add fields at any time. A key the shape names
// must be there unless it is optional(), and hold the type it says.
//
// An answer that does not fit is mended before a panel reads it (mend): one field that forge renamed must not take
// a page with it. What fits stays as it is; an empty text, 0, no, an empty list or null stands in for what does not,
// and a row that is no row is left out.

// OTHER is mend's answer for a value that is of another kind altogether: nothing of it can be kept.
export const OTHER = Symbol('of another kind')

export interface Shape<T> {
  readonly name: string // for messages: "string", "number or null", "RunSummary"...
  check(value: unknown, path: string, problems: string[]): value is T
  mend(value: unknown): T | typeof OTHER // what fits of value keeps its identity
  empty(): T // stands in where there must be one
  readonly optional?: boolean // object keys only: the key may be absent
}

export type Infer<S> = S extends Shape<infer T> ? T : never

const MAX_PROBLEMS = 50

function fail(path: string, expected: string, value: unknown, problems: string[]): false {
  if (problems.length < MAX_PROBLEMS) {
    const got = value === null ? 'null' : Array.isArray(value) ? 'a list' : typeof value
    problems.push(`${path || 'the answer'}: expected ${expected}, got ${got}`)
  }
  return false
}

// near is what a value of another type says all the same: a number as a text, a number that is no integer.
function primitive<T>(name: string, test: (value: unknown) => boolean, stand: T, near: (value: unknown) => T | typeof OTHER = () => OTHER): Shape<T> {
  return {
    name,
    check: (value, path, problems): value is T => test(value) || fail(path, name, value, problems),
    mend: (value) => (test(value) ? (value as T) : near(value)),
    empty: () => stand,
  }
}

const isNumber = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v)

export const str = primitive<string>('a string', (v) => typeof v === 'string', '', (v) => (isNumber(v) ? String(v) : OTHER))
export const num = primitive<number>('a number', isNumber, 0)
export const int = primitive<number>('an integer', (v) => Number.isInteger(v), 0, (v) => (isNumber(v) ? v : OTHER))
export const bool = primitive<boolean>('true or false', (v) => typeof v === 'boolean', false)
export const unknown = primitive<unknown>('anything', () => true, null)

// literal: one of the given strings. forge adding a word fails the check, which is the point: the app
// shows every word it knows with a lamp, and a new one needs one. A panel gets the new word as it is.
export function literal<const T extends string>(...words: T[]): Shape<T> {
  const set = new Set<string>(words)
  return primitive<T>(
    words.map((w) => JSON.stringify(w)).join(' | '),
    (v) => typeof v === 'string' && set.has(v),
    words[0],
    (v) => (typeof v === 'string' ? (v as T) : OTHER),
  )
}

export function nullable<T>(shape: Shape<T>): Shape<T | null> {
  const name = `${shape.name} or null`
  return {
    name,
    check(value, path, problems): value is T | null {
      if (value === null) return true
      const inner: string[] = []
      if (shape.check(value, path, inner)) return true
      // The wrong type altogether says "or null"; a problem inside an object or list is passed on.
      if (inner.length === 1 && inner[0].startsWith(`${path || 'the answer'}: expected ${shape.name},`)) {
        return fail(path, name, value, problems)
      }
      problems.push(...inner.slice(0, Math.max(0, MAX_PROBLEMS - problems.length)))
      return false
    },
    mend: (value) => orElse(value === null ? null : shape.mend(value), null),
    empty: () => null,
  }
}

const orElse = <T, E>(value: T | typeof OTHER, stand: E): T | E => (value === OTHER ? stand : (value as T))

// optional marks an object key that may be absent (forge leaves some keys out when a run records none).
export function optional<T>(shape: Shape<T>): Shape<T | undefined> & { readonly optional: true } {
  return {
    name: shape.name,
    optional: true as const,
    check: (value, path, problems): value is T | undefined => value === undefined || shape.check(value, path, problems),
    mend: (value) => orElse(value === undefined ? undefined : shape.mend(value), undefined),
    empty: () => undefined,
  }
}

export function arr<T>(shape: Shape<T>): Shape<T[]> {
  return {
    name: `a list of ${shape.name}`,
    check(value, path, problems): value is T[] {
      if (!Array.isArray(value)) return fail(path, 'a list', value, problems)
      let ok = true
      value.forEach((item, index) => {
        if (!shape.check(item, `${path}[${index}]`, problems)) ok = false
      })
      return ok
    },
    mend(value) {
      if (!Array.isArray(value)) return OTHER
      const items = value.map((item) => shape.mend(item)).filter((item): item is T => item !== OTHER)
      return items.length === value.length && items.every((item, i) => Object.is(item, value[i])) ? (value as T[]) : items
    },
    empty: () => [],
  }
}

// rec: an object used as a map, every value of one shape.
export function rec<T>(shape: Shape<T>): Shape<Record<string, T>> {
  return {
    name: `a map of ${shape.name}`,
    check(value, path, problems): value is Record<string, T> {
      if (!isObject(value)) return fail(path, 'an object', value, problems)
      let ok = true
      for (const [key, item] of Object.entries(value)) {
        if (!shape.check(item, `${path}.${key}`, problems)) ok = false
      }
      return ok
    },
    mend(value) {
      if (!isObject(value)) return OTHER
      const entries = Object.entries(value)
        .map(([key, item]) => [key, shape.mend(item)] as const)
        .filter((entry): entry is readonly [string, T] => entry[1] !== OTHER)
      const same = entries.length === Object.keys(value).length && entries.every(([key, item]) => Object.is(item, value[key]))
      return same ? (value as Record<string, T>) : Object.fromEntries(entries)
    },
    empty: () => ({}),
  }
}

type Fields = Record<string, Shape<unknown>>
type OptionalKeys<F extends Fields> = { [K in keyof F]: F[K] extends { optional: true } ? K : never }[keyof F]
type Simplify<T> = { [K in keyof T]: T[K] } & {}
export type ObjectOf<F extends Fields> = Simplify<
  { [K in Exclude<keyof F, OptionalKeys<F>>]: Infer<F[K]> } & { [K in OptionalKeys<F>]?: Exclude<Infer<F[K]>, undefined> }
>

export function obj<F extends Fields>(name: string, fields: F): Shape<ObjectOf<F>> & { fields: F } {
  return {
    name,
    fields,
    check(value, path, problems): value is ObjectOf<F> {
      if (!isObject(value)) return fail(path, name, value, problems)
      let ok = true
      for (const [key, shape] of Object.entries(fields)) {
        const here = path ? `${path}.${key}` : key
        if (!(key in value)) {
          if (shape.optional) continue
          if (problems.length < MAX_PROBLEMS) problems.push(`${here}: missing`)
          ok = false
          continue
        }
        if (!shape.check(value[key], here, problems)) ok = false
      }
      return ok
    },
    mend: (value) => (isObject(value) ? filled(fields, value) : OTHER),
    empty: () => filled(fields, {}),
  }
}

// filled is value with every field it must have, each as its shape has it.
function filled<F extends Fields>(fields: F, value: Record<string, unknown>): ObjectOf<F> {
  let out = value
  for (const [key, shape] of Object.entries(fields)) {
    if (!(key in value) && shape.optional) continue
    const mended = key in value ? shape.mend(value[key]) : OTHER
    const next = mended === OTHER ? shape.empty() : mended
    if (key in value && Object.is(next, value[key])) continue
    if (out === value) out = { ...value }
    out[key] = next
  }
  return out as ObjectOf<F>
}

export function union<A, B>(a: Shape<A>, b: Shape<B>): Shape<A | B> {
  return {
    name: `${a.name} or ${b.name}`,
    check(value, path, problems): value is A | B {
      const scratch: string[] = []
      if (a.check(value, path, scratch) || b.check(value, path, [])) return true
      return fail(path, `${a.name} or ${b.name}`, value, problems)
    },
    mend(value) {
      if (a.check(value, '', []) || b.check(value, '', [])) return value
      const first = a.mend(value)
      return first === OTHER ? b.mend(value) : first
    },
    empty: () => a.empty(),
  }
}

// oneOf is one of several objects, told by the word that each has under the same key.
export function oneOf<M extends Record<string, Shape<unknown>>>(key: string, shapes: M): Shape<Infer<M[keyof M]>> {
  type T = Infer<M[keyof M]>
  const name = Object.values(shapes)
    .map((shape) => shape.name)
    .join(' or ')
  const its = (value: unknown) => {
    const word = isObject(value) ? value[key] : undefined
    return typeof word === 'string' && Object.hasOwn(shapes, word) ? (shapes[word] as Shape<T>) : undefined
  }
  return {
    name,
    check: (value, path, problems): value is T => its(value)?.check(value, path, problems) ?? fail(path, name, value, problems),
    mend: (value) => its(value)?.mend(value) ?? OTHER,
    empty: () => Object.values(shapes)[0].empty() as T,
  }
}

// lazy is a shape looked up only once it is used, for one that has itself in it: a task has the parts it was split into.
export function lazy<T>(name: string, shape: () => Shape<T>): Shape<T> {
  return {
    name,
    check: (value, path, problems): value is T => shape().check(value, path, problems),
    mend: (value) => shape().mend(value),
    empty: () => shape().empty(),
  }
}

function isObject(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value)
}

// problemsOf checks value against shape and lists what is wrong (at most 50), or nothing.
export function problemsOf<T>(shape: Shape<T>, value: unknown): string[] {
  const problems: string[] = []
  shape.check(value, '', problems)
  return problems
}
