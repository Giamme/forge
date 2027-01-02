// smart.js: what makes a material, a group of layers or a mask smart: parameters, names for a few of its numbers and colours,
// so that one turns "Wear" and "Paint" and need not know the layers. They stand beside the layers that they turn:
//
//   "parameters": { "Wear": { "about": "how much paint is gone", "sets": { "at": "Paint/mask/1/to", "low": 0.95, "high": 0.3 } } }
//
// The value of one is no field of its own: it is read from the first field that it turns, so the layers say what is so, also
// after somebody changed them by hand. A target is a path through what it stands on, with slashes: a layer by its name or its
// number ("Rust", "2.1"), mask and the number of a mask, and a field; or a field alone, which is the material's or the
// group's own.
import { fieldsFor, read } from '../doc/fields.js'
import { NAMED, PAINTED, PAINTS, relinked } from './fields.js'
import { MASK, PLACED } from './masks.js'
import { at, named, pathOf } from './stack.js'

const PLAIN = new Set(['colour', 'part', 'length', 'offset', 'factor', 'count', 'angle', 'flag', 'choice', 'text', 'way'])
const NUMBERS = new Set(['part', 'length', 'offset', 'factor', 'count', 'angle'])
const clamp = (n, low = 0, high = 1) => (n < low ? low : n > high ? high : n)
const targetsOf = ({ sets }) => (Array.isArray(sets) ? sets : [sets]).map((one) => (typeof one === 'string' ? { at: one } : one))

// placeOf goes along a target: { keys, field }, keys being the way through the thing, and field what stands there. own are the
// fields of the thing itself, MATERIAL for a material.
export function placeOf(thing, target, own) {
  const words = target.split('/').map((one) => one.trim()).filter(Boolean)
  const wrong = (why) => new Error(`${target}: ${why}`)
  const last = (of, fields, keys, word) => {
    const field = fields[word]
    if (!field) throw wrong(`there is no field ${word}: there are ${Object.keys(fields).filter((key) => PLAIN.has(fields[key].kind)).join(', ')}`)
    if (!PLAIN.has(field.kind)) throw wrong(`${word} is no number, colour or choice, which a parameter turns`)
    return { keys: [...keys, word], field, value: of[word] ?? null }
  }
  const masks = (of, keys, rest) => {
    const [n, ...more] = rest
    const list = [of.mask ?? of.masks ?? []].flat()
    const mask = /^\d+$/.test(n ?? '') ? list[n - 1] : undefined
    if (!mask) throw wrong(`mask is followed by the number of a mask, from 1 to ${list.length}`)
    const key = of.mask ? 'mask' : 'masks'
    const here = [...keys, key, n - 1]
    if (more.length === 1) return last({ ...PLACED[mask.by].usual, ...mask }, fieldsFor({ table: PLACED, common: MASK }, mask.by), here, more[0])
    if (more[0] === 'mask') return masks(mask, here, more.slice(1))
    throw wrong('a field of the mask comes last, such as from, to or scale')
  }
  // A mask of several is a thing as well: its targets go through its masks.
  if (thing.masks) {
    if (words[0] !== 'mask') throw wrong('of a mask it is mask, its number, and a field: "mask/1/from"')
    return masks(thing, [], words.slice(1))
  }
  if (words.length === 1) return last(thing, own, [], words[0])
  const layers = thing.layers ?? []
  const path = pathOf(layers, words[0])
  const layer = at(layers, path)
  const keys = path.flatMap((i) => ['layers', i])
  if (words[1] === 'mask') return masks(layer, keys, words.slice(2))
  if (words.length > 2) throw wrong('after a layer comes a field, or mask, its number and a field')
  return last({ ...PAINTS[layer.kind].base, ...layer }, fieldsFor({ table: PAINTS, common: PAINTED, first: NAMED }, layer.kind), keys, words[1])
}

// GROUP are the fields of a group that a target may name by themselves.
const GROUP = { opacity: PAINTED.opacity, blend: PAINTED.blend }
const ownOf = (thing, material) => (thing.kind === 'group' ? GROUP : (material ?? {}))

// parametersOf lists what one can turn of a thing: [{ name, about, field, value }]. field says what it takes, as those of
// doc/fields.js do: of one that goes from low to high it is a part from 0 to 1. material is MATERIAL (doc/looks.js), for a
// material. One whose layer is gone is there with wrong, which says so.
export function parametersOf(thing, material) {
  return Object.entries(thing?.parameters ?? {}).map(([name, one]) => {
    try {
      const [first] = targetsOf(one)
      const { field, value } = placeOf(thing, first.at, ownOf(thing, material))
      const now = value ?? field.of
      const about = one.about ?? field.about
      if (first.low === undefined) return { name, about, field: { ...field, about }, value: now }
      const part = first.high === first.low ? 0 : clamp((now - first.low) / (first.high - first.low))
      return { name, about, field: { kind: 'part', of: 0, about }, value: Number(part.toFixed(3)) }
    } catch (error) {
      return { name, about: one.about ?? '', field: null, value: null, wrong: error.message }
    }
  })
}

// nameOf is a parameter by what somebody calls it, whatever its capitals.
export const parameterOf = (thing, said) => Object.keys(thing?.parameters ?? {}).find((name) => name.toLowerCase() === String(said).trim().toLowerCase()) ?? null

// withParameter turns one: it gives the thing with all its fields as they are then.
export function withParameter(thing, said, value, material) {
  const name = parameterOf(thing, said)
  const names = Object.keys(thing?.parameters ?? {})
  if (!name) throw new Error(`there is no parameter ${said}: ${names.length ? `there are ${names.join(', ')}` : 'it has none'}`)
  let out = thing
  for (const { at: target, low, high } of targetsOf(thing.parameters[name])) {
    try {
      const { keys, field } = placeOf(out, target, ownOf(thing, material))
      let next = value
      if (low !== undefined) {
        const n = typeof value === 'string' && value.trim() ? Number(value) : value
        if (typeof n !== 'number' || !(n >= 0 && n <= 1)) throw new Error('a number from 0 to 1')
        next = low + (high - low) * n
        if (field.kind === 'count') next = Math.round(next)
      }
      out = set(out, keys, value === null ? null : read(field, next))
    } catch (error) {
      throw new Error(`${name} takes ${error.message}`, { cause: error })
    }
  }
  return out
}

function set(of, [key, ...rest], value) {
  if (rest.length) {
    const next = set(of[key], rest, value)
    return Array.isArray(of) ? of.with(key, next) : { ...of, [key]: next }
  }
  if (value !== null) return { ...of, [key]: value }
  const { [key]: _, ...less } = of
  return less
}

// turned is a thing with several of its parameters turned: { "Wear": 0.6, "Paint": "#b3261e" }.
export const turned = (thing, values, material) => Object.entries(values ?? {}).reduce((of, [name, value]) => withParameter(of, name, value, material), thing)

// sound fails where a parameter of a thing turns something that is not there, or that takes no number, colour or choice.
export function sound(thing, material) {
  for (const { name, wrong } of parametersOf(thing, material)) if (wrong) throw new Error(`the parameter ${name}: ${wrong}`)
  for (const [name, one] of Object.entries(thing.parameters ?? {})) {
    for (const { at: target, low } of targetsOf(one)) {
      const { field } = placeOf(thing, target, ownOf(thing, material))
      if (low !== undefined && !NUMBERS.has(field.kind)) throw new Error(`the parameter ${name}: ${target} is no number, so it has no low and high`)
    }
  }
  return thing
}

// followed is a thing whose layers were changed, with its parameters after them, and those of the groups in it, and with the
// masks that go by the name of a layer: names says what layers are called now that were called otherwise. A target whose layer
// or mask is gone goes, and so does a parameter that turns nothing any more.
export function followed(thing, names = {}, material) {
  const layers = relinked(thing.layers, names)?.map((layer) => (layer.kind === 'group' ? followed(layer, names) : layer))
  let out = layers?.some((layer, i) => layer !== thing.layers[i]) ? { ...thing, layers } : thing
  if (!thing.parameters) return out
  const next = {}
  for (const [name, one] of Object.entries(thing.parameters)) {
    const sets = targetsOf(one).map((target) => {
      const [first, ...rest] = target.at.split('/')
      return rest.length && Object.hasOwn(names, first) ? { ...target, at: [names[first], ...rest].join('/') } : target
    }).filter(({ at: target }) => {
      try {
        return Boolean(placeOf(out, target, ownOf(out, material)))
      } catch {
        return false
      }
    })
    if (sets.length) next[name] = { ...one, sets: sets.length === 1 && !Array.isArray(one.sets) ? (sets[0].low === undefined ? sets[0].at : sets[0]) : sets.map((target) => (target.low === undefined ? target.at : target)) }
  }
  if (JSON.stringify(next) === JSON.stringify(thing.parameters)) return out
  const { parameters: _, ...rest } = out
  out = { ...rest, ...(Object.keys(next).length ? { parameters: next } : {}) }
  return out
}

// settled has the parameters of a thing name the layers that they turn, whatever they were said by ("2.1", "rust"), so that
// they still do when the layers are in another order, and fails where one turns something that is not there.
export function settled(thing, material) {
  if (!thing.parameters) return thing
  sound(thing, material)
  let { layers } = thing
  const parameters = Object.fromEntries(Object.entries(thing.parameters).map(([title, one]) => {
    const sets = targetsOf(one).map((target) => {
      const [first, ...rest] = target.at.split('/').map((word) => word.trim())
      if (!rest.length || thing.masks) return target
      const { layers: next, name } = named(layers, first)
      layers = next
      if (name.includes('/')) throw new Error(`the layer ${name} has a stroke in its name, which goes between a layer and its field: call it otherwise`)
      return { ...target, at: [name, ...rest].join('/') }
    }).map((target) => (target.low === undefined ? target.at : target))
    return [title, { ...one, sets: sets.length === 1 ? sets[0] : sets }]
  }))
  return { ...thing, ...(layers ? { layers } : {}), parameters }
}

// letGo has a thing be one of its own: it does not say any more what it came from, nor what one turns of it.
export function letGo({ from: _, parameters: __, ...rest }) {
  return rest
}
