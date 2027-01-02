// refs.js: the names of objects and materials that lie within an object: in its changes, its skin, its bones, the pieces of a ready
// part, and of a light body those of its sculpts. Whoever gives something another name has them say the new one.
import { CHANGES } from '../geo/change.js'
import { SHAPES } from '../geo/shapes.js'
import { BONE, SKIN } from '../rig/fields.js'
import { LIGHTENED } from './high.js'

// A field names something when it is of the kind object, or a spot that is no place, or says what it refers to.
const refersTo = (field) => (field.kind === 'object' || field.kind === 'spot' ? 'object' : field.refers)

// through gives what some fields hold, with every name in them asked for: name(what, one) gives the one that stands there
// from now on, or null for none. What has no other name stays the same object.
function through(fields, from, name) {
  let out = from
  if (from === null || typeof from !== 'object') return from // what somebody wrote by hand may be anything
  for (const [key, field] of Object.entries(fields)) {
    const value = from[key]
    if (value === undefined || value === null) continue
    const what = refersTo(field)
    let next = value
    if (what) next = Array.isArray(value) ? value.map((one) => (typeof one === 'string' ? name(what, one) : one)).filter((one) => one !== null) : typeof value === 'string' ? name(what, value) : value
    else if (field.kind === 'fields') next = through(field.fields, value, name)
    else if (field.kind === 'list' && Array.isArray(value)) next = value.map((one) => through(field.item, one, name))
    if (Array.isArray(next) && next.length === value.length && next.every((one, i) => one === value[i])) continue
    if (next === value) continue
    out = { ...out, [key]: next }
    if (next === null) delete out[key]
  }
  return out
}

const throughChange = (change, name) => (CHANGES[change?.kind] ? through(CHANGES[change.kind].fields, change, name) : change)

const all = (list, work) => {
  const out = list.map(work)
  return out.every((one, i) => one === list[i]) ? list : out
}

// named gives an object with every name within it asked for; what lies in its children is not looked at.
export function named(object, name) {
  let out = object
  const put = (key, value) => value !== object[key] && (out = { ...out, [key]: value })
  if (object.modifiers) put('modifiers', all(object.modifiers, (one) => throughChange(one, name)))
  if (object.forms) {
    const forms = Object.entries(object.forms).map(([form, one]) => [form, one, all(one.modifiers ?? [], (change) => throughChange(change, name))])
    if (forms.some(([, one, now]) => now !== (one.modifiers ?? now))) put('forms', Object.fromEntries(forms.map(([form, one, now]) => [form, now === one.modifiers ? one : { ...one, modifiers: now }])))
  }
  if (object.pieces && typeof object.pieces === 'object') {
    const pieces = Object.entries(object.pieces).map(([piece, one]) => [piece, typeof one === 'string' ? name('material', one) : one])
    if (pieces.some(([piece, one]) => one !== object.pieces[piece])) put('pieces', Object.fromEntries(pieces.filter(([, one]) => one !== null)))
  }
  if (object.of && SHAPES[object.shape]?.inside) out = through(SHAPES[object.shape].fields, out, name)
  if (object.skin) put('skin', through(SKIN, object.skin, name))
  if (object.bone) out = through(BONE, out, name)
  if (object.looksOf) out = through(LIGHTENED, out, name)
  return out
}

// saidIn are the names of objects, or of materials, that lie within an object, its own material with them.
export function saidIn(object, what) {
  const out = new Set(what === 'material' && object.material ? [object.material] : [])
  named(object, (kind, one) => (kind === what && out.add(one), one))
  return out
}
