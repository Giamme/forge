// hand.js: where on an object somebody paints by hand, and what is written of it. A target says where:
//
//   look   the material whose layer it is, as this one object has it (paint.masks); without it, it is a layer of the paint on
//          the object
//   path   which layer (stack.js)
//   mask   true for the mask of that layer that is painted by hand, which is made where it has none, or a number from 0 for
//          one of its masks; without it, it is the layer itself, which is of the kind strokes
//   fresh  a layer that is not there yet: as if it were put at path
//   full   of a mask that is not there yet: whether it begins with all of the layer. Without it, it goes by the first stroke
import { update, withLook } from '../doc/edit.js'
import { find } from '../doc/scene.js'
import { PAINTS } from './fields.js'
import { at, change, named, pathOf, put, titleOf } from './stack.js'

// isStroked says whether a kind of layer goes along strokes that a hand paints.
export const isStroked = (kind) => Boolean(PAINTS[kind]?.fields.strokes)
const listOf = (mask) => [mask ?? []].flat()
const isPainted = (mask) => mask?.by === 'strokes'

// strokesAt is what is painted at a target of a scene now: { strokes, full, alone }. alone says that there is no other mask,
// so that full counts; full is null while nothing has said it.
export function strokesAt(scene, name, target) {
  const { paint } = find(scene, name).object
  if (target.look) {
    const layer = layerAt(scene.materials[target.look]?.layers ?? [], target)
    const own = layer.name && paint?.masks?.findLast((one) => one.layer === layer.name)
    return { strokes: own ? own.strokes : [], full: own?.full ?? target.full ?? null, alone: !listOf(layer.mask).length }
  }
  const layer = layerAt(paint?.layers ?? [], target)
  if (target.mask === undefined) return { strokes: isStroked(layer.kind) ? (layer.strokes ?? []) : [], full: null, alone: false }
  const masks = listOf(layer.mask)
  const own = masks[numberOf(masks, target.mask)]
  return { strokes: own?.strokes ?? [], full: own ? Boolean(own.full) : (target.full ?? null), alone: masks.length < (own ? 2 : 1) }
}

const layerAt = (layers, { path, fresh }) => fresh ?? at(layers, pathOf(layers, path))

function numberOf(masks, mask) {
  if (mask === true) return isPainted(masks.at(-1)) ? masks.length - 1 : masks.length
  if (!isPainted(masks[mask])) throw new Error(`mask ${mask + 1} is not painted by hand`)
  return mask
}

// fullAs says whether strokes begin with all of a layer.
export const fullAs = ({ strokes, full, alone }) => alone && (full ?? (strokes.length ? Boolean(strokes[0].erase) : true))

// withStrokes gives a scene in which other strokes are painted at a target: { scene, target }, the target being where that is
// from then on. live marks them for a pad (pad.js), which is of no use in a file.
export function withStrokes(scene, name, target, strokes, { live = false } = {}) {
  const { fresh, ...rest } = target
  const mark = live ? { live } : {}
  const { alone, full: said } = strokesAt(scene, name, target)
  const full = fullAs({ strokes, full: said, alone })
  if (target.look) {
    const look = scene.materials[target.look]
    const { layers, name: layer } = named(look.layers, target.path)
    const next = layers === look.layers ? scene : withLook(scene, target.look, { ...look, layers })
    const out = update(next, name, (object) => {
      const masks = object.paint?.masks ?? []
      const own = masks.findLastIndex((one) => one.layer === layer)
      const one = { ...masks[own], layer, strokes, ...(alone ? { full } : {}), ...mark }
      const all = own < 0 ? [...masks, one] : masks.with(own, one)
      return { ...object, paint: { ...object.paint, masks: strokes.length || live ? all : all.filter((it) => it !== one) } }
    })
    return { scene: out, target: rest }
  }
  let path
  const out = update(scene, name, (object) => {
    let layers = object.paint?.layers ?? []
    if (fresh) {
      const to = Array.isArray(target.path) ? target.path : [layers.length]
      ;({ layers, paths: [path] } = put(layers, fresh, { into: to.length > 1 ? to.slice(0, -1) : null, at: to.at(-1) }))
    } else path = pathOf(layers, target.path)
    const layer = at(layers, path)
    if (target.mask === undefined) {
      if (!isStroked(layer.kind)) throw new Error(`${titleOf(layer)} is no layer of strokes: put one over it, or paint its mask`)
      layers = change(layers, path, { strokes, ...mark }).layers
    } else {
      const masks = listOf(layer.mask)
      const i = numberOf(masks, target.mask)
      const { full: _, ...own } = masks[i] ?? { by: 'strokes' }
      layers = change(layers, path, { mask: masks.toSpliced(i, 1, { ...own, strokes, ...(full ? { full } : {}), ...mark }) }).layers
    }
    return { ...object, paint: { ...object.paint, layers } }
  })
  return { scene: out, target: { ...rest, path } }
}
