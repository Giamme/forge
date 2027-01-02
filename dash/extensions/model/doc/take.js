// take.js: objects as somebody wrote them, a person's clipboard or an AI, taken into a scene: with the materials and the
// movements they bring, under names that the scene does not have yet.
import { alike, hasNo } from './fields.js'
import { Cannot, addClip, adopted, insert, made, renamed, track, withLook } from './edit.js'
import { PARTS } from '../geo/parts.js'
import { SHAPES, piecesOf } from '../geo/shapes.js'
import { MATERIAL } from './looks.js'
import { named } from './refs.js'
import { cleanName, freshName, namesOf, readLook, readObject, walk } from './scene.js'

const isPlain = (value) => value !== null && typeof value === 'object' && !Array.isArray(value)

// take puts { objects, materials, clips } into a scene, where `where` says (see insert). With strict, whatever is wrong
// in them is told in one Cannot, and nothing is taken; without, it is left out. seat may give an object another place.
// It answers { scene, objects, names, notes }: the objects as they are now, which name became which, and what somebody
// who wrote them ought to know.
export function take(scene, { objects, materials = {}, clips = {} }, { where = {}, strict = false, seat = (one) => one } = {}) {
  const wrong = []
  const notes = []
  // Two of one name are no fault: the later one gets another.
  const say = (at) => (field, message) => (field === 'name' ? notes.push(`${message[0].toUpperCase()}${message.slice(1)}.`) : wrong.push(`${at}: ${message}`))
  let out = scene

  // ---- materials: one that the scene has already is that one, another of its name gets a number

  const looks = new Map()
  for (const [name, look] of Object.entries(isPlain(materials) ? materials : {})) {
    const own = cleanName(name)
    if (!isPlain(look)) {
      attempt(own, () => {
        const has = made(out, look, own)
        looks.set(name, has.name)
        out = has.scene
      })
      continue
    }
    const { base, ...fields } = look
    const strange = strict ? Object.keys(fields).filter((key) => !(key in MATERIAL) && fields[key] !== undefined) : []
    if (strange.length) {
      wrong.push(`material ${own}: ${hasNo('a material', strange, Object.keys(MATERIAL))}`)
      continue
    }
    const read = base === undefined ? readLook(fields, say(`material ${own}`)) : null
    if (!read) {
      attempt(own, () => {
        const label = freshName(new Set(Object.keys(out.materials)), own)
        out = made(out, { ...look, name: label }, own).scene
        looks.set(name, label)
      })
      continue
    }
    const same = out.materials[own] && alike(out.materials[own], read)
    const label = same ? own : freshName(new Set(Object.keys(out.materials)), own)
    looks.set(name, label)
    if (!same) out = withLook(out, label, read)
  }
  function attempt(at, work) {
    try {
      work()
    } catch (error) {
      if (!(error instanceof Cannot)) throw error
      wrong.push(`${at}: ${error.message}`)
    }
  }
  // worn is the material an object asks for. One that nobody has heard of is there from then on, plain: all else that
  // was written is not lost for it.
  function worn(value, wanted) {
    try {
      return made(out, value, wanted)
    } catch (error) {
      if (!strict || !error.lacks) throw error
      notes.push(`Nobody said what the material ${error.lacks} looks like, and it is no ready one: it is plain until you do.`)
      return { scene: withLook(out, error.lacks, {}), name: error.lacks }
    }
  }
  // An object may say a colour, a ready material or a look of its own in the place of a name.
  const dressed = (raw) => {
    if (!isPlain(raw)) return raw
    const next = { ...raw }
    if (raw.material !== undefined && raw.material !== null) {
      if (looks.has(raw.material)) next.material = looks.get(raw.material)
      else {
        delete next.material
        attempt(raw.name ?? 'an object', () => {
          const has = worn(raw.material, raw.name)
          out = has.scene
          if (has.name) next.material = has.name
        })
      }
    }
    // Of a ready part whose pieces nobody spoke of they are of what such pieces are made of: with strict, somebody puts it there anew.
    const part = raw.shape === 'part' || SHAPES[raw.shape] ? piecesOf(raw) : PARTS[Object.keys(PARTS).find((one) => one.toLowerCase() === String(raw.shape).toLowerCase())]
    if (strict && part?.wears && raw.pieces === undefined) next.pieces = { ...part.wears }
    if (Array.isArray(raw.children)) next.children = raw.children.map(dressed)
    return next
  }

  // ---- objects

  const used = new Set()
  const read = objects.map((raw) => readObject(dressed(raw), { used, say, strict })).filter(Boolean)
  if (strict && wrong.length) throw new Cannot(told(wrong))
  const clad = (object) => {
    let next = object
    attempt(object.name, () => {
      const own = adopted(out, named(object, (what, one) => (what === 'material' ? (looks.get(one) ?? one) : one)))
      out = own.scene
      next = own.object
    })
    return next.children ? { ...next, children: next.children.map(clad) } : next
  }
  const inside = read.map(clad)
  if (strict && wrong.length) throw new Cannot(told(wrong))
  const fresh = renamed(out, inside.map(seat))
  out = insert(out, fresh.objects, where)
  const there = namesOf(out)
  const lost = []
  walk({ objects: fresh.objects }, (object) => void (typeof object.look === 'string' && !there.has(object.look) && lost.push(`${object.name} looks at ${object.look}, and there is no object of that name`)))
  if (strict && lost.length) throw new Cannot(told(lost))

  // ---- movements

  for (const [name, clip] of Object.entries(isPlain(clips) ? clips : {})) {
    if (!isPlain(clip)) continue
    const own = cleanName(name)
    if (!out.clips[own]) out = addClip(out, own, { length: clip.length, play: clip.play, tracks: {} }).scene
    for (const [object, fields] of Object.entries(isPlain(clip.tracks) ? clip.tracks : {})) {
      const to = fresh.names.get(object) ?? object
      if (!there.has(to)) {
        if (strict) throw new Cannot(`the clip ${own} moves ${object}, and there is no object of that name`)
        continue
      }
      for (const [field, keys] of Object.entries(isPlain(fields) ? fields : {})) {
        if (strict) out = track(out, own, to, field, keys)
        else attempt(own, () => (out = track(out, own, to, field, keys)))
      }
    }
  }
  return { scene: out, objects: fresh.objects, names: fresh.names, notes }
}

const told = (wrong) => `${wrong.slice(0, 10).join('; ')}${wrong.length > 10 ? `; and ${wrong.length - 10} more` : ''}`
