// fields.js: what a field of a model's document may hold. A field is { kind, of, about, ... }: `of` is what it is when
// nothing is said, and stays out of the file. read takes what a file, a person or an AI gave and gives it back in the
// one way it is written, or throws an Error that says what the field takes.
import { readChoice, way } from '../geo/select.js'
import { round } from '../geo/vec.js'

const FAR = 100_000 // metres; what is further away than this is a slip

// number reads a number, also one that came as text.
function number(value, what) {
  const n = typeof value === 'string' && value.trim() ? Number(value) : value
  if (typeof n !== 'number' || !Number.isFinite(n)) throw new Error(what)
  return n
}

const within = (n, low, high, what) => {
  if (n < low || n > high) throw new Error(what)
  return n
}

const list = (value, least, what) => {
  if (!Array.isArray(value) || value.length < least) throw new Error(what)
  return value
}

const lengths = (value, count, what) => list(value, count, what).slice(0, count).map((n) => round(within(number(n, what), 0, FAR, what), 5))

// named finds a name among some, also where it is written a little differently; where there is none it says which are near.
export function named(said, names) {
  const plain = (one) => String(one).toLowerCase().replace(/[^a-z]+/g, ' ').replace(/\bthe\b /g, '').replace(/\beyebrow\b/g, 'brow').trim()
  const own = plain(said)
  const sorted = (one) => one.split(' ').sort().join(' ')
  const found = names.find((one) => plain(one) === own) ?? names.find((one) => sorted(plain(one)) === sorted(own)) // "corner of the left eye" too
  if (found) return found
  const words = new Set(own.split(' ').map((one) => one.slice(0, 4)))
  const near = names.map((one) => [one, plain(one).split(' ').filter((word) => words.has(word.slice(0, 4))).length]).filter(([, n]) => n).sort((a, b) => b[1] - a[1])
  throw new Error(`one of ${names.length} names, and ${said} is none of them: ${near.length ? `near to it are ${near.slice(0, 8).map(([one]) => one).join(', ')}` : `they are ${names.slice(0, 40).join(', ')}${names.length > 40 ? ', …' : ''}`}`)
}

const isNone = (value) => Array.isArray(value) && !value.length
const places = (value, count, least, most, what) => {
  const out = list(value, least, what)
  if (out.length > most) throw new Error(`${out.length} points are too many: ${most} at most`)
  return out.map((p) => {
    if (!Array.isArray(p) || p.length < count) throw new Error(what)
    return p.slice(0, count).map((n) => round(within(number(n, what), -FAR, FAR, what), 5))
  })
}

const SPAN = ({ min = -Infinity, max = Infinity }) => (Number.isFinite(min) && Number.isFinite(max) ? ` from ${min} to ${max}` : Number.isFinite(min) ? ` of ${min} or more` : Number.isFinite(max) ? ` up to ${max}` : '')

const KINDS = {
  length: (value, { some }) => {
    const what = some ? 'a length in metres above 0' : 'a length in metres, 0 or more'
    const n = within(number(value, what), 0, FAR, what)
    if (some && n < 1e-6) throw new Error(what)
    return round(n, 5)
  },
  // offset is a way along a line, in or out.
  offset: (value, { min = -FAR, max = FAR }) => {
    const what = 'a length in metres; below 0 it goes the other way'
    return round(within(number(value, what), min, max, what), 5)
  },
  size: (value) => {
    const what = 'three lengths in metres above 0, such as [1, 0.5, 2]'
    const out = lengths(Array.isArray(value) ? value : [value, value, value], 3, what)
    if (out.some((n) => n < 1e-6)) throw new Error(what)
    return out
  },
  sheet: (value) => {
    const what = 'two lengths in metres above 0, such as [1, 2]'
    const out = lengths(Array.isArray(value) ? value : [value, value], 2, what)
    if (out.some((n) => n < 1e-6)) throw new Error(what)
    return out
  },
  // span is how large something is of which one says only as much as one wants to: its width, its height, its depth.
  span: (value, { most = 3 }) => {
    const what = `a length in metres above 0 for its width, or ${most > 2 ? 'two or three' : 'two'} such as [0.06, 0.1]: its width, ${most > 2 ? 'height and depth' : 'and its height'}`
    if (!Array.isArray(value)) return KINDS.length(value, { some: true })
    const out = lengths(value, Math.min(value.length, most), what)
    if (!out.length || out.some((n) => n < 1e-6)) throw new Error(what)
    return out
  },
  // pieces are parts of a body by what they are called, each with the name of its material.
  pieces: (value) => {
    const what = 'an object such as { "grip": "rubber" }: what a piece of it is called, and its material'
    if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error(what)
    const all = Object.entries(value).filter(([, one]) => one !== null)
    if (all.some(([name, one]) => !name.trim() || typeof one !== 'string' || !one.trim())) throw new Error(what)
    return all.length ? Object.fromEntries(all.map(([name, one]) => [name.trim(), one.trim()])) : null
  },
  // mix is how much there is of some things, by their names: { name: a number }.
  mix: (value, { from, min, max }) => {
    const names = Array.isArray(from) ? from : Object.keys(from)
    const what = `an object such as { "${names[0]}": ${max > 1 ? '.5' : max} }: names, and for each a number from ${min} to ${max}`
    if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error(what)
    const all = Object.entries(value).filter(([, n]) => n !== null).map(([said, n]) => [named(said, names), round(within(number(n, what), min, max, what), 4)])
    return all.some(([, n]) => n) || all.length ? Object.fromEntries(all) : null
  },
  lengths: (value) => {
    if (!Array.isArray(value)) return KINDS.length(value, {})
    const what = 'a length in metres, or a list of them'
    return list(value, 1, what).map((n) => round(within(number(n, what), 0, FAR, what), 5))
  },
  count: (value, field) => {
    const what = `a whole number${SPAN(field)}`
    const n = number(value, what)
    if (n === field.none) return n
    return within(Math.round(n), field.min, field.max, what)
  },
  angle: (value, field) => {
    const what = `an angle in degrees${SPAN(field)}`
    return round(within(number(value, what), field.min ?? -Infinity, field.max ?? Infinity, what), 3)
  },
  part: (value, field) => {
    const what = `a number from ${field.min ?? 0} to 1`
    return round(within(number(value, what), field.min ?? 0, 1, what), 4)
  },
  factor: (value, field) => {
    const what = `a number from ${field.min ?? 0} to ${field.max}`
    return round(within(number(value, what), field.min ?? 0, field.max, what), 4)
  },
  flag: (value) => {
    if (value === 'true' || value === 'false') return value === 'true'
    if (typeof value !== 'boolean') throw new Error('true or false')
    return value
  },
  detail: (value) => {
    if (['low', 'normal', 'high'].includes(value)) return value
    const what = 'low, normal, high, or a number from 0.1 to 4'
    return round(within(number(value, what), 0.1, 4, what), 2)
  },
  choice: (value, { from }) => {
    if (!from.includes(value)) throw new Error(`one of ${from.join(', ')}`)
    return value
  },
  text: (value, { most = 200 }) => {
    if (typeof value !== 'string') throw new Error('a text')
    if (value.length > most) throw new Error(`a text of ${most} letters at most`)
    return value
  },
  profile: (value) => places(value, 2, 2, 400, 'two points or more, each [out from the middle, up], such as [[0.3, 0], [0.4, 0.5]]').map(([out, up]) => [Math.max(out, 0), up]),
  // section is an outline by its name, or one as a path says it.
  section: (value, { from }) => {
    if (typeof value === 'string' && from.includes(value.trim())) return value.trim()
    try {
      return KINDS.path(value)
    } catch (error) {
      throw new Error(`${from.join(', ')}, or an outline of your own: ${error.message}`, { cause: error })
    }
  },
  // none says that a list with nothing in it means something too, as a mesh that is still to be laid.
  points: (value, { least = 2, none = false }) => (none && isNone(value) ? [] : places(value, 3, least, 20_000, `${least} points or more, each [x, y, z]${none ? ', or none at all' : ''}`)),
  // paths are several lines of places, `many` of them.
  paths: (value, { many }) => {
    const what = `${many} paths, each a list of two places or more, each [x, y, z]`
    if (!Array.isArray(value) || value.length !== many) throw new Error(what)
    return value.map((one) => places(one, 3, 2, 20_000, what))
  },
  path: (value) => {
    if (typeof value === 'string' && value.trim()) return value.trim()
    if (Array.isArray(value)) return places(value, 2, 3, 5000, 'SVG path data such as "M0 0H1V1Z", or three points or more, each [x, y]')
    throw new Error('SVG path data such as "M0 0H1V1Z", or three points or more, each [x, y]')
  },
  faces: (value, { none = false }) => {
    if (none && isNone(value)) return []
    const what = 'a list of faces, each the numbers of three points or more, such as [[0, 1, 2]]'
    const out = list(value, 1, what)
    if (out.length > 40_000) throw new Error(`${out.length} faces are too many: 40000 at most`)
    return out.map((face) => list(face, 3, what).map((n) => within(Math.round(number(n, what)), 0, 1e6, what)))
  },
  point: (value) => {
    const what = 'three numbers, such as [0, 1.5, 0]'
    return list(value, 3, what).slice(0, 3).map((n) => round(within(number(n, what), -FAR, FAR, what), 5))
  },
  // seats are where several stand: each a place, or a place and a turn in degrees.
  seats: (value) => {
    const what = 'a list of places, each [x, y, z], or [x, y, z, 0, 90, 0] with a turn in degrees'
    const out = list(value, 1, what)
    if (out.length > 500) throw new Error('500 places at most')
    return out.map((one) => {
      if (!Array.isArray(one) || (one.length !== 3 && one.length !== 6)) throw new Error(what)
      const seat = one.map((n, k) => round(k < 3 ? within(number(n, what), -FAR, FAR, what) : number(n, what), k < 3 ? 5 : 3))
      return seat.slice(3).some((n) => n) ? seat : seat.slice(0, 3)
    })
  },
  // spots are places on something, one or several: each in the scene, or from the middle of a side.
  spots: (value) => {
    const what = 'a place, or a list of them, each [x, y, z] in the scene, [right, up] from the middle of that side, or on a person a name such as "left brow"'
    const all = typeof value === 'string' || (Array.isArray(value) && typeof value[0] === 'number') ? [value] : list(value, 1, what)
    if (all.length > 500) throw new Error('500 places at most')
    return all.map((one) => {
      if (typeof one === 'string' && one.trim()) return one.trim()
      if (!Array.isArray(one) || (one.length !== 2 && one.length !== 3)) throw new Error(what)
      return one.map((n) => round(within(number(n, what), -FAR, FAR, what), 5))
    })
  },
  // counts is how many there are, or how many across and how many up.
  counts: (value) => {
    const what = 'a whole number from 1 to 200, or two such as [6, 3]: how many across, and how many up'
    const all = [value].flat()
    if (all.length !== 1 && all.length !== 2) throw new Error(what)
    return all.map((n) => within(Math.round(number(n, what)), 1, 200, what))
  },
  // One with single takes a number alone as well: a turn of what lies flat.
  turn: (value, { single = false }) => {
    const what = `${single ? 'an angle in degrees, or ' : ''}three angles in degrees, such as [0, 90, 0]`
    if (single && !Array.isArray(value)) return round(number(value, what), 3)
    return list(value, 3, what).slice(0, 3).map((n) => round(number(n, what), 3))
  },
  scale: (value) => {
    const what = 'a number, or three, such as [1, 2, 1]'
    const three = Array.isArray(value) ? list(value, 3, what).slice(0, 3) : [value, value, value]
    const out = three.map((n) => round(within(number(n, what), -10_000, 10_000, what), 5))
    if (out.some((n) => Math.abs(n) < 1e-5)) throw new Error('a size that is not 0')
    return out
  },
  colour: (value) => colour(value),
  select: (value) => readChoice(value),
  way: (value) => way(value),
  object: (value) => {
    if (typeof value !== 'string' || !value.trim()) throw new Error('the name of an object')
    return value.replace(/\s+/g, ' ').trim().slice(0, 60)
  },
  // spot is where something is: what an object is at, whose name it says, or a place.
  spot: (value) => {
    if (Array.isArray(value)) return KINDS.point(value)
    if (typeof value !== 'string' || !value.trim()) throw new Error('the name of an object, or a place [x, y, z]')
    return KINDS.object(value)
  },
  names: (value, { most = 200, from }) => {
    const out = [value].flat()
    if (from && (!out.length || out.some((one) => !from.includes(one)))) throw new Error(`${from.join(', ')}, or a list of them`)
    if (!out.length || out.some((one) => typeof one !== 'string' || !one.trim())) throw new Error('a name, or a list of names')
    if (from && out.some((one) => !from.includes(one.trim()))) throw new Error(`${from.join(', ')}, or a list of them`)
    if (out.length > most) throw new Error(`${most} names at most`)
    return out.map((one) => one.trim())
  },
  // fields is an object with fields of its own, list a list of such objects: item is what each may say. With short a text alone
  // is that field of it.
  fields: (value, { fields, short }) => readStrictly(fields, short && typeof value === 'string' ? { [short]: value } : value),
  list: (value, { item, each, least = 1, most = 1000 }) => {
    const out = list(value, least, `a list of ${least} or more, each { ${Object.keys(item).join(', ')} }`)
    if (out.length > most) throw new Error(`a list of ${most} at most`)
    return out.map((one, i) => {
      try {
        const own = readStrictly(item, one)
        each?.(own)
        return own
      } catch (error) {
        throw new Error(`a list, whose ${i + 1}. has a fault: ${error.message}`, { cause: error })
      }
    })
  },
  // pair is two numbers.
  pair: (value, field) => {
    const what = `a number, or two such as [2, 1]${field.max === undefined ? '' : `, each${SPAN(field)}`}`
    return list(Array.isArray(value) ? value : [value, value], 2, what).slice(0, 2).map((n) => round(within(number(n, what), field.min ?? -FAR, field.max ?? FAR, what), 5))
  },
  // kinds is a list of objects of several kinds, each with the fields of its kind and those that all have: `by` is the field
  // that says which one of `table` it is. One alone is a list too, and a name alone is one that says nothing else. first are
  // fields that all have and that stand before the others; what a kind has a field of its own for goes before what all have;
  // without names those that it has no use for. single takes one, and gives it as it is.
  kinds: (value, { by, table, common, first = {}, single = false, least = 1, most = 1000 }) => {
    const kinds = Object.keys(table).join(', ')
    const out = list(Array.isArray(value) ? value : [value], least, single ? `{ "${by}": one of ${kinds}, … }` : `a list, each { "${by}": one of ${kinds}, … }`)
    if (single && out.length > 1) throw new Error(`one { "${by}", … }, and no list`)
    if (out.length > most) throw new Error(`a list of ${most} at most`)
    const all = out.map((one, i) => {
      const where = out.length > 1 ? `the ${i + 1}. of the list: ` : ''
      const { [by]: kind, ...rest } = typeof one === 'string' ? { [by]: one } : (one ?? {})
      if (typeof kind !== 'string' || !Object.hasOwn(table, kind)) throw new Error(`${where}{ "${by}" }, which is one of ${kinds}${typeof kind === 'string' ? `, and not ${kind}` : ''}`)
      try {
        return { [by]: kind, ...readStrictly(fieldsFor({ table, common, first }, kind), rest) }
      } catch (error) {
        throw new Error(`${where}${kind}: ${error.message}`, { cause: error })
      }
    })
    return single ? all[0] : all
  },
  // named is an object by names that somebody gives, whose entries have the fields of item.
  named: (value, { item, most = 24 }) => {
    if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error(`an object by their names, each { ${Object.keys(item).join(', ')} }`)
    const all = Object.entries(value).map(([name, one]) => {
      const own = name.replace(/\s+/g, ' ').trim().slice(0, 40)
      if (!own) throw new Error('names with at least one letter')
      try {
        return [own, readStrictly(item, one)]
      } catch (error) {
        throw new Error(`${own}: ${error.message}`, { cause: error })
      }
    })
    if (all.length > most) throw new Error(`${most} names at most`)
    return all.length ? Object.fromEntries(all) : null
  },
  // entries are things that somebody lists by their names, each with the names of what it became: of a plan (plan.js).
  entries: (value, { most = 120 }) => {
    const what = 'a list of names, or an object by names that says what each became, such as { "Hex bolts": ["Guard bolts"], "Gasket": [] }'
    const all = Array.isArray(value) ? value.map((name) => [name, []]) : value !== null && typeof value === 'object' ? Object.entries(value) : null
    if (!all || all.some(([name]) => typeof name !== 'string')) throw new Error(what)
    const out = all.map(([name, by]) => {
      const own = name.replace(/\s+/g, ' ').trim().slice(0, 120)
      if (!own) throw new Error('names with at least one letter')
      const became = (typeof by === 'string' ? [by] : Array.isArray(by) ? by : []).map((one) => String(one).trim()).filter(Boolean)
      if (became.length > 60) throw new Error(`${own}: 60 names at most`)
      return [own, [...new Set(became)]]
    })
    if (out.length > most) throw new Error(`${most} entries at most`)
    return out.length ? Object.fromEntries(out) : null
  },
  // targets are the fields that a parameter turns (paint/smart.js): "Rust/opacity", or { at, low, high } for one that goes from
  // one number to another while the parameter goes from 0 to 1; or a list of them.
  targets: (value) => {
    const what = '"Rust/opacity", or { "at": "Rust/opacity", "low": 0, "high": 0.8 }, or a list of them: a layer by its name or number, then its field; a field alone is of the material itself'
    const one = (it) => {
      const said = typeof it === 'string' ? { at: it } : it
      if (said === null || typeof said !== 'object' || typeof said.at !== 'string' || !said.at.trim() || said.at.length > 200) throw new Error(what)
      const strange = Object.keys(said).filter((key) => !['at', 'low', 'high'].includes(key))
      if (strange.length || (said.low === undefined) !== (said.high === undefined)) throw new Error(what)
      const at = said.at.trim()
      return said.low === undefined ? at : { at, low: round(number(said.low, what), 5), high: round(number(said.high, what), 5) }
    }
    if (!Array.isArray(value)) return one(value)
    if (!value.length || value.length > 24) throw new Error(what)
    return value.length === 1 ? one(value[0]) : value.map(one)
  },
  // ramp is colours that run into one another: each with a place from 0 to 1, or without, evenly spread.
  ramp: (value) => {
    const what = 'two colours or more, from dark to light, each [0.3, "#b3261e"] with its place from 0 to 1, or alone'
    const out = list(value, 2, what)
    if (out.length > 16) throw new Error('16 colours at most')
    return out.map((one, i) => {
      if (typeof one === 'string') return [round(i / (out.length - 1), 4), colour(one)]
      if (!Array.isArray(one) || one.length !== 2) throw new Error(what)
      return [round(within(number(one[0], what), 0, 1, what), 4), colour(one[1])]
    }).sort((a, b) => a[0] - b[0])
  },
  backdrop: (value) => {
    if (['plain', 'sky', 'clear'].includes(value)) return value
    try {
      return colour(value)
    } catch {
      throw new Error('plain, sky, clear, or a colour such as #dfe7ea')
    }
  },
}

// check is asked of what was read, where a field has more to say than its kind.
export function read(field, value) {
  const out = KINDS[field.kind](value, field)
  field.check?.(out)
  return out
}

// fieldsFor are the fields that one of a field of the kind `kinds` takes.
export function fieldsFor({ table, common = {}, first = {} }, kind) {
  const { fields = {}, without = [] } = table[kind]
  const all = { ...first, ...fields, ...common, ...fields }
  for (const key of without) if (!(key in fields)) delete all[key]
  return all
}

// readAll reads the fields of an object that `fields` names, one after the other. problem(field, message) is told of
// each that is wrong; what is wrong is left out.
export function readAll(fields, from, problem) {
  const out = {}
  for (const [name, field] of Object.entries(fields)) {
    if (from[name] === undefined || (from[name] === null && field.of === null)) continue
    try {
      const value = read(field, from[name])
      if (value !== null && !alike(value, field.of)) out[name] = value
    } catch (error) {
      problem(name, `${name} takes ${error.message}`)
    }
  }
  return out
}

// readStrictly reads an object of which every field has to be right, and known, or throws an Error that says what is not.
export function readStrictly(fields, value) {
  const all = `{ ${Object.keys(fields).join(', ')} }`
  if (value === null || typeof value !== 'object' || Array.isArray(value)) throw new Error(all)
  const strange = Object.keys(value).filter((key) => !(key in fields) && value[key] !== undefined && value[key] !== null)
  if (strange.length) throw new Error(`${all}, and no ${strange.join(', ')}`)
  const out = readAll(fields, value, (_, message) => {
    throw new Error(message)
  })
  for (const [name, field] of Object.entries(fields)) if (field.needed && out[name] === undefined) throw new Error(`${name}, which has to be said: ${field.about}`)
  return out
}

// Other words that people and AIs have for a field. What is not among them is taken for the field that it is nearly spelt as.
const MEANT = {
  at: 'position', pos: 'position', location: 'position', place: 'position', translate: 'position', translation: 'position', offset: 'position',
  rot: 'rotation', rotate: 'rotation', angle: 'rotation', orientation: 'rotation', turn: 'rotation', metal: 'metalness', metallic: 'metalness', rough: 'roughness',
  colour: 'color', albedo: 'color', basecolor: 'color', diffuse: 'color', tint: 'color', emission: 'emissive', glow: 'emissive', look: 'material', materials: 'material',
  dimensions: 'size', width: 'size', depth: 'size', length: 'height', diameter: 'radius', r: 'radius', thickness: 'width', path: 'points', profile: 'points', outline: 'points',
  copies: 'repeat', array: 'repeat', ops: 'modifiers', changes: 'modifiers', env: 'light', environment: 'light', sky: 'light', floor: 'ground', backdrop: 'background',
} // prettier-ignore

// far is how many letters have to change to make one word of another.
function far(a, b) {
  let row = Array.from({ length: b.length + 1 }, (_, i) => i)
  for (let i = 1; i <= a.length; i++) {
    const next = [i]
    for (let k = 1; k <= b.length; k++) next.push(Math.min(row[k] + 1, next[k - 1] + 1, row[k - 1] + (a[i - 1] === b[k - 1] ? 0 : 1)))
    row = next
  }
  return row[b.length]
}

// hasNo says of a thing that it has none of some fields, and what they may be called: has are those that it has of its own, also all
// others that it may say.
export function hasNo(what, strange, has, also = []) {
  const all = [...has, ...also]
  const words = strange.map((key) => {
    const low = String(key).toLowerCase()
    const own = [MEANT[low], all.find((one) => one.toLowerCase() === low), ...(low.length > 3 ? all.filter((one) => far(low, one.toLowerCase()) <= 2) : [])].find((one) => one && one !== key && all.includes(one))
    return own ? `${key} (that is ${own} here)` : key
  })
  return `${what} has no ${words.join(', ')}: it has ${has.join(', ') || 'only its place'}`
}

// filled is every field with what it is, said or not.
export const filled = (fields, from) => Object.fromEntries(Object.entries(fields).map(([name, field]) => [name, from[name] ?? field.of]))

export const alike = (a, b) => a === b || (typeof a === 'object' && typeof b === 'object' && JSON.stringify(a) === JSON.stringify(b))

// ---- colours -------------------------------------------------------------------------------------------------

const NAMED = {
  black: '#1a1a1a', white: '#f5f5f4', grey: '#8b8f94', gray: '#8b8f94', silver: '#c5c9ce', red: '#d23f31', orange: '#ee7b2d', amber: '#f3a712',
  yellow: '#f6ce3c', lime: '#a4d13a', green: '#3f9c4d', teal: '#1f9e93', cyan: '#33bcd6', blue: '#2f6fde', navy: '#1f3a6e', indigo: '#4a4fc4',
  purple: '#7d4cc2', violet: '#8f5be0', magenta: '#c93b9a', pink: '#ef86ad', brown: '#7a4e2d', tan: '#cfa877', beige: '#e6d6b8', cream: '#f4ead2',
  gold: '#d9a83a', olive: '#7d7f36', maroon: '#7c2432', coral: '#f2775c', salmon: '#f29582', turquoise: '#40c4b4', crimson: '#c2213f', charcoal: '#34383d',
} // prettier-ignore

export const colourNames = Object.keys(NAMED)
export const hexOf = (number) => `#${number.toString(16).padStart(6, '0')}`

// colour reads a colour as #rrggbb: from #rgb, #rrggbb, rgb(), a name, or three numbers from 0 to 1 (or to 255).
export function colour(value) {
  const what = 'a colour such as #d9a83a or red'
  const hex = (parts) => `#${parts.map((n) => Math.round(Math.min(255, Math.max(0, n))).toString(16).padStart(2, '0')).join('')}`
  if (Array.isArray(value) && value.length >= 3 && value.every((n) => typeof n === 'number')) return hex(value.slice(0, 3).map((n) => (value.every((m) => m <= 1) ? n * 255 : n)))
  if (typeof value !== 'string') throw new Error(what)
  const text = value.trim().toLowerCase()
  if (/^#?[0-9a-f]{6}$/.test(text)) return `#${text.replace('#', '')}`
  if (/^#[0-9a-f]{8}$/.test(text)) return text.slice(0, 7)
  if (/^#[0-9a-f]{3}$/.test(text)) return `#${[...text.slice(1)].map((c) => c + c).join('')}`
  const parts = /^rgba?\(([^)]+)\)$/.exec(text)?.[1].split(/[\s,/]+/).filter(Boolean).map(Number) // prettier-ignore
  if (parts?.length >= 3 && parts.slice(0, 3).every(Number.isFinite)) return hex(parts.slice(0, 3))
  if (NAMED[text]) return NAMED[text]
  throw new Error(what)
}
