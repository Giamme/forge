// place.js: where the objects of a scene stand, and how far they have to go: beside another until they touch, onto the
// ground, about a place. All of it is told in the scene's own directions, whatever groups the objects lie in.
import { Cannot, need, shift } from '../doc/edit.js'
import { filled, named } from '../doc/fields.js'
import { find, walk } from '../doc/scene.js'
import { boxAround, localOf, placed } from '../geo/build.js'
import { Skin, gapOf, until } from '../geo/near.js'
import { placesOf } from '../geo/person.js'
import { SHAPES } from '../geo/shapes.js'
import { SAME, STILL, aimed, boxCentre, isNothing, matrixOf, moved, mul, product, round, turnOf, unit } from '../geo/vec.js'
import { quoted } from './words.js'

const LARGE = 60_000 // triangles of a body of which only the box is looked at

export class Space {
  // builder has the scene's bodies ready.
  constructor(scene, builder, pose = null) {
    Object.assign(this, { scene, builder, pose, known: new Map() })
  }

  // parts are the bodies of an object with all that lies in it, copies too, each { object, matrix, made }.
  parts(name) {
    if (this.known.has(name)) return this.known.get(name)
    const { scene, builder, pose } = this
    const { object, path } = need(scene, name)
    const base = this.base(path)
    const parts = placed({ ...scene, objects: [object] }, builder, pose, (one) => !one.hidden || one === object, scene).map((one) => ({ ...one, matrix: product(base, one.matrix) }))
    this.known.set(name, parts)
    return parts
  }

  // base is where the group is that an object lies in.
  base(path) {
    return path.reduce((matrix, one) => {
      const own = product(matrix, localOf(one, this.pose))
      const shifted = one.join && one.origin ? this.builder.of(one, this.scene)?.shift : null
      return shifted ? product(own, matrixOf(shifted, STILL, [1, 1, 1])) : own
    }, SAME)
  }

  around = (names) => boxAround(names.flatMap((name) => this.parts(name)))

  // persons are those among an object, or in the whole scene, with their named places (geo/person/places.js): { name, places: { "left
  // brow": { at, out } } }, all as the scene has it. What lies in a person, such as its eyes, means that person.
  persons(name) {
    const key = `persons\n${name ?? ''}`
    if (this.known.has(key)) return this.known.get(key)
    const out = []
    const own = name === undefined || name === null ? null : need(this.scene, name).object
    walk({ objects: own ? [own.of && SHAPES[own.shape]?.inside ? (find(this.scene, own.of)?.object ?? own) : own] : this.scene.objects }, (one) => {
      if (one.shape !== 'person') return
      const { path } = find(this.scene, one.name)
      const made = this.builder.of(one, this.scene)
      const matrix = product(product(this.base(path), localOf(one, this.pose)), matrixOf(made?.shift ?? [0, 0, 0], STILL, [1, 1, 1]))
      const places = Object.entries(placesOf(filled(SHAPES.person.fields, one))).map(([word, { at, out: way }]) => [word, { at: moved(matrix, at).map((n) => round(n, 5)), out: unit(aimed(matrix, way)) }])
      out.push({ name: one.name, places: Object.fromEntries(places) })
    })
    this.known.set(key, out)
    return out
  }

  // spot is a place that somebody said by its name, such as "left brow", or "left brow of old man" where there are several: { at, out }.
  spot(said, name) {
    const text = String(said).trim()
    const persons = this.persons(name)
    if (!persons.length) throw new Cannot(`${quoted(said)} is no place here: only a person (the shape person) has places with names${name ? `, and ${name} is none` : ''}. Give it as [x, y, z]; probe tells where something is`)
    const one = persons.find((it) => text.toLowerCase().endsWith(` of ${it.name.toLowerCase()}`))
    const among = one ? [one] : persons
    if (among.length > 1) throw new Cannot(`${quoted(said)} is there on ${among.map((it) => it.name).join(' and ')}: say of which, such as "${said} of ${among[0].name}"`)
    const [{ places }] = among
    try {
      return places[named(one ? text.slice(0, -one.name.length - 4) : text, Object.keys(places))]
    } catch (error) {
      throw new Cannot(`a place of ${among[0].name} is ${error.message}`, { cause: error })
    }
  }

  // spotted is a place as a tool got it: numbers stay, and a name becomes the place that it means.
  spotted = (value, name) => (typeof value === 'string' ? this.spot(value, name).at : value)

  // pivot is the place that an object stands at and turns about.
  pivot(name) {
    const { object, path } = need(this.scene, name)
    return product(this.base(path), localOf(object, this.pose)).slice(12, 15)
  }

  // where is what a line about an object says of its place.
  where = (name) => ({ box: this.around([name]), pivot: this.pivot(name) })

  // skins are the surfaces of objects, after they went some way; null when one of them is too large.
  skins(names, by = [0, 0, 0]) {
    const gone = matrixOf(by, STILL, [1, 1, 1])
    const bodies = names.flatMap((name) => this.parts(name)).filter(({ made }) => made?.mesh.index.length)
    if (bodies.some(({ made }) => made.mesh.index.length / 3 > LARGE)) return null
    return bodies.map(({ made, matrix }) => new Skin(made.mesh, product(gone, matrix)))
  }

  // gap is how near two objects come to one another: { far, from, to }; their boxes where a body is too large.
  gap(one, other) {
    const [a, b] = [this.skins([one]), this.skins([other])]
    if (!a || !b) {
      const [x, y] = [this.around([one]), this.around([other])]
      return { far: Math.hypot(...[0, 1, 2].map((k) => Math.max(x.min[k] - y.max[k], y.min[k] - x.max[k], 0))) }
    }
    let best = null
    for (const x of a) {
      for (const y of b) {
        const found = gapOf(x, y, { most: best?.far ?? Infinity })
        if (found && (!best || found.far < best.far)) best = found
      }
    }
    // One that lies wholly in the other is as far from its skin as it is deep.
    if (best?.far > 0) best.inside = b.some((skin) => skin.holds(best.from)) ? 'one' : a.some((skin) => skin.holds(best.to)) ? 'other' : undefined
    return best
  }
}

export const SIDE = { left: [0, -1], right: [0, 1], bottom: [1, -1], top: [1, 1], back: [2, -1], front: [2, 1] }

// beside is how far objects have to go to stand at a side of another: { by, met }. They go up to it until the two
// touch, and gap more or less than that; met is false where they would pass by, and only the boxes meet. align says
// where they stand on the two other axes: "center", "keep" for where they are, or sides that they share, such as "left".
export function beside(space, names, target, { side = 'top', gap = 0, align = 'center' } = {}) {
  const { path } = need(space.scene, target)
  for (const name of names) if (name === target || path.some((one) => one.name === name) || need(space.scene, name).path.some((one) => one.name === target)) throw new Cannot(`${name} and ${target} lie in one another: neither can stand beside the other`)
  const [axis, sign] = SIDE[side]
  const [own, other] = [space.around(names), space.around([target])]
  if (isNothing(own)) throw new Cannot(`${names.join(', ')} ${names.length === 1 ? 'has' : 'have'} no body: say to or by`)
  if (isNothing(other)) throw new Cannot(`${target} has no body to stand beside`)
  const words = align.toLowerCase().replace('centre', 'center').split(/[\s,]+/).filter(Boolean) // prettier-ignore
  const strange = words.filter((word) => word !== 'center' && word !== 'keep' && !SIDE[word])
  if (strange.length) throw new Cannot(`align takes center, keep, or sides such as "left" or "back left", not ${strange.join(' ')}`)
  const by = [0, 1, 2].map((k) => {
    if (k === axis) return sign > 0 ? other.max[k] - own.min[k] : other.min[k] - own.max[k]
    if (words.includes('keep')) return 0
    const edge = words.map((word) => SIDE[word]).find((one) => one?.[0] === k)?.[1] ?? 0
    const at = ({ min, max }) => (edge < 0 ? min[k] : edge > 0 ? max[k] : (min[k] + max[k]) / 2)
    return at(other) - at(own)
  })
  const [goes, stands] = [space.skins(names, by), space.skins([target])]
  const far = goes && stands ? until(goes, stands, axis, sign < 0) : 0
  const met = far !== Infinity
  by[axis] += sign * (gap - (met ? far : 0))
  return { by, met }
}

export const goBy = (scene, names, by) => names.reduce((out, name) => shift(out, name, matrixOf(by, STILL, [1, 1, 1])), scene)

// turnBy turns objects together about a place of the scene, by degrees about its axes.
export function turnBy(scene, names, angles, about) {
  const turn = product(matrixOf(about, turnOf(angles), [1, 1, 1]), matrixOf(mul(about, -1), STILL, [1, 1, 1]))
  return names.reduce((out, name) => shift(out, name, turn), scene)
}

// pointOf is a place of a box by a word: its middle, or the middle of one of its sides; "bottom" is its foot.
export function pointOf(box, word = 'center') {
  const out = boxCentre(box)
  for (const one of word.toLowerCase().split(/[\s,]+/)) {
    if (one === 'center' || one === 'centre' || !one) continue
    if (!SIDE[one]) throw new Cannot(`point takes center, bottom, top, left, right, front or back, not ${one}`)
    const [axis, sign] = SIDE[one]
    out[axis] = sign < 0 ? box.min[axis] : box.max[axis]
  }
  return out
}
