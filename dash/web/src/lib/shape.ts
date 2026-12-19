// Shapes: what a JSON answer must look like, written once and used twice. As TypeScript types (Infer)
// for the panels, and as a check of the answer itself, so a field forge renamed or retyped shows up in
// a test (lib/forge.contract.test.ts) and in the status bar, not as a blank panel.
//
// Objects allow keys the shape does not name: forge may add fields at any time. A key the shape names
// must be there unless it is optional(), and hold the type it says.

export interface Shape<T> {
  readonly name: string // for messages: "string", "number or null", "RunSummary"...
  check(value: unknown, path: string, problems: string[]): value is T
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

function primitive<T>(name: string, test: (value: unknown) => boolean): Shape<T> {
  return {
    name,
    check: (value, path, problems): value is T => test(value) || fail(path, name, value, problems),
  }
}

export const str = primitive<string>('a string', (v) => typeof v === 'string')
export const num = primitive<number>('a number', (v) => typeof v === 'number' && Number.isFinite(v))
export const int = primitive<number>('an integer', (v) => typeof v === 'number' && Number.isInteger(v))
export const bool = primitive<boolean>('true or false', (v) => typeof v === 'boolean')
export const unknown = primitive<unknown>('anything', () => true)

// literal: one of the given strings. forge adding a word fails the check, which is the point: the app
// shows every word it knows with a lamp, and a new one needs one.
export function literal<const T extends string>(...words: T[]): Shape<T> {
  const set = new Set<string>(words)
  return primitive<T>(words.map((w) => JSON.stringify(w)).join(' | '), (v) => typeof v === 'string' && set.has(v))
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
  }
}

// optional marks an object key that may be absent (forge leaves some keys out when a run records none).
export function optional<T>(shape: Shape<T>): Shape<T | undefined> & { readonly optional: true } {
  return {
    name: shape.name,
    optional: true as const,
    check: (value, path, problems): value is T | undefined => value === undefined || shape.check(value, path, problems),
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
  }
}

export function union<A, B>(a: Shape<A>, b: Shape<B>): Shape<A | B> {
  return {
    name: `${a.name} or ${b.name}`,
    check(value, path, problems): value is A | B {
      const scratch: string[] = []
      if (a.check(value, path, scratch) || b.check(value, path, [])) return true
      return fail(path, `${a.name} or ${b.name}`, value, problems)
    },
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
