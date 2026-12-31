// figure.js: a skeleton as somebody sees it who has it move: with what is its front and what its left, its limbs by what
// they are, how thick its body is and where its soles are. Turns are told about the figure's own axes as it stands at rest
// (x to its left, y up, z to its front), whatever way its bones are turned themselves: so the same walk is right for a
// skeleton of ours and for one that another program made.
import { find, kindOf, walk } from '../doc/scene.js'
import { STILL, add, cross, distance, dot, inverse, length, moved, mul, partsOf, spin, sub, turnBack, turnOf, turnOfAxes, turned, unit } from '../geo/vec.js'
import { REGIONS, rolesIn } from '../rig/kinds.js'
import { bent, hingeOf, stood } from '../rig/limb.js'
import { placesIn, restOf, under } from '../rig/rest.js'

const LOOKED = 6000 // corners of its bodies that are looked at

// rootOf is the innermost bone of the skeleton that a name means: a bone of it, a body that it bends, or a group that has it
// in it. It is null where there is none.
export function rootOf(scene, name) {
  const places = placesIn(scene)
  let found = null
  const { object } = places.get(name) ?? {}
  if (!object) return null
  if (object.skin) return rootOf(scene, object.skin.bones[0])
  for (let one = places.get(name); one; one = places.get(one.up)) if (kindOf(one.object) === 'bone') found = one.object.name
  if (found) return found
  walk({ objects: [object] }, (one) => void (found ??= kindOf(one) === 'bone' ? one.name : one.skin ? rootOf(scene, one.skin.bones[0]) : null))
  return found
}

export class Figure {
  // parts are the bodies of the scene at rest (placed in geo/build.js), to know how thick the figure is.
  constructor(scene, root, parts = []) {
    this.scene = scene
    this.root = root
    this.names = under(scene, [root])
    this.places = placesIn(scene)
    this.rest = restOf(scene)
    Object.assign(this, rolesIn(this.names))
    this.frame = this.axes()
    this.at = new Map(this.names.map((name) => [name, this.own(this.rest.of(name).slice(12, 15))]))
    this.up = new Map(this.names.map((name) => [name, this.over(name)]))
    this.held = this.skins(parts)
  }

  // over is the bone that another hangs on.
  over(name) {
    for (let { up } = this.places.get(name); up; { up } = this.places.get(up)) if (kindOf(this.places.get(up).object) === 'bone') return up
    return null
  }

  // axes finds what is the front of it, and what is up.
  axes() {
    const { bones } = this
    const place = (role) => (bones.has(role) ? this.rest.of(bones.get(role)).slice(12, 15) : null)
    const pair = [['left upper leg', 'right upper leg'], ['left upper arm', 'right upper arm'], ['left back upper leg', 'right back upper leg'], ['left upper wing', 'right upper wing']].map(([a, b]) => [place(a), place(b)]).find(([a, b]) => a && b && distance(a, b) > 1e-6)
    if (!pair) return STILL
    let x = unit(sub(...pair))
    const beast = bones.has('left back upper leg')
    const [low, high] = [place('hips'), place('neck') ?? place('head') ?? place('chest')]
    // Of an animal the back goes to the front, and up is what is square to that and to its side.
    let y = beast && low && high ? cross(unit(sub(high, low)), x) : low && high ? unit(sub(high, low)) : [0, 1, 0]
    y = unit(sub(y, mul(x, dot(x, y))))
    // What nearly stands along the scene's axes does so.
    const even = (v) => {
      const k = v.findIndex((n) => Math.abs(n) > 0.97)
      return k < 0 ? v : [0, 0, 0].with(k, Math.sign(v[k]))
    }
    if (even(y) !== y) {
      y = even(y)
      x = unit(sub(x, mul(y, dot(x, y))))
    }
    x = even(x)
    return turnOfAxes(x, y, cross(x, y))
  }

  own = (p) => spin(turnBack(this.frame), p)
  scened = (p) => spin(this.frame, p)

  has = (...roles) => roles.every((role) => this.bones.has(role))
  place = (role) => this.at.get(this.bones.get(role))
  tip = (role) => {
    const name = this.bones.get(role)
    return this.own(moved(this.rest.of(name), this.places.get(name).object.bone))
  }

  // skins are the corners of its bodies that each bone holds the most of, in the figure's axes.
  skins(parts) {
    const held = new Map(this.names.map((name) => [name, []]))
    const own = parts.filter(({ made }) => made?.mesh.index.length)
    const count = own.reduce((sum, { made }) => sum + made.mesh.positions.length / 3, 0)
    const step = Math.max(1, Math.floor(count / LOOKED))
    for (const { object, matrix, made } of own) {
      const { positions } = made.mesh
      const bones = made.skin?.bones
      const holder = bones ? null : held.has(object.name) ? object.name : this.over(object.name)
      if (!bones && !held.has(holder)) continue
      for (let i = 0; i < positions.length / 3; i += positions.length > 300 ? step : 1) {
        held.get(bones ? bones[made.skin.joints[i * 4]] : holder)?.push(this.own(moved(matrix, [positions[i * 3], positions[i * 3 + 1], positions[i * 3 + 2]])))
      }
    }
    return held
  }

  skinOf = (...roles) => roles.flatMap((role) => this.held.get(this.bones.get(role)) ?? [])

  // thick is how far the skin of a limb is from its bone.
  thick(role) {
    const [a, b] = [this.place(role), this.tip(role)]
    const way = unit(sub(b, a))
    const far = this.skinOf(role).map((p) => length(sub(sub(p, a), mul(way, dot(sub(p, a), way))))).toSorted((x, y) => x - y)
    return far[far.length >> 1] ?? distance(a, b) * 0.15
  }

  // chosen are the bones that somebody means by a word ("upper body"), or by a list of names and words.
  chosen(said) {
    const out = new Set()
    for (const one of [said].flat()) {
      const word = String(one).trim().toLowerCase()
      const names = REGIONS[word] ? this.names.filter((name) => REGIONS[word].includes(this.roles.get(name))) : this.names.filter((name) => name.toLowerCase() === word || this.roles.get(name) === word)
      if (!names.length) throw new Error(`the skeleton has no bones that are ${one}: say ${Object.keys(REGIONS).join(', ')}, or bones by their names`)
      for (const name of names) out.add(name)
    }
    return out
  }

  // told is a turn about the figure's axes as the bone's own field has it: how it is turned in its group.
  told(name, turn) {
    const rest = partsOf(this.rest.of(name)).turn
    const own = turnOf(this.places.get(name).object.rotation ?? [0, 0, 0])
    const by = turned(turned(this.frame, turn), turnBack(this.frame))
    return turned(own, turned(turned(turnBack(rest), by), rest))
  }

  // gone is a way in the figure's axes as the place of its innermost bone has it.
  gone(way) {
    const { object, up } = this.places.get(this.root)
    const back = inverse(this.rest.of(up))
    const [from, to] = [moved(back, [0, 0, 0]), moved(back, this.scened(way))]
    return add(object.position ?? [0, 0, 0], sub(to, from))
  }
}

// Stance is a pose of a figure that is being put together: how each bone is turned against the one it hangs on, and how far
// the whole of it went.
export class Stance {
  constructor(figure) {
    this.figure = figure
    this.turns = new Map()
    this.shift = [0, 0, 0]
    this.known = new Map()
  }

  name = (role) => this.figure.bones.get(role) ?? null

  // turn adds a turn to a bone, against the bone it hangs on; what the figure does not have is passed over.
  turn(role, by) {
    const name = this.name(role)
    if (name) this.put(name, turned(by, this.turns.get(name) ?? STILL))
    return this
  }

  put(name, turn) {
    this.turns.set(name, turn)
    this.known.clear()
  }

  // whole is how a bone is turned against how it stood at rest, with all that it hangs on; face sets that.
  whole(name) {
    if (!name) return STILL
    if (!this.known.has(name)) this.known.set(name, turned(this.whole(this.figure.up.get(name)), this.turns.get(name) ?? STILL))
    return this.known.get(name)
  }

  face(role, turn) {
    const name = this.name(role)
    if (name) this.set(name, turn)
    return this
  }

  set(name, turn) {
    this.put(name, turned(turnBack(this.whole(this.figure.up.get(name))), turn))
  }

  // place is where a bone stands now.
  place(name) {
    const { up, at } = this.figure
    const over = up.get(name)
    if (!over) return add(at.get(name), this.shift)
    return add(this.place(over), spin(this.whole(over), sub(at.get(name), at.get(over))))
  }

  // reach has two bones of a limb stand so that the one after them comes to a place. out is the way that the joint between
  // them goes.
  reach(roles, to, out) {
    const { at } = this.figure
    const [upper, lower, end] = roles.map((role) => this.name(role))
    const [a, b, c] = [upper, lower, end].map((name) => at.get(name))
    const rest = hingeOf(a, b, c, out)
    const from = this.place(upper)
    const way = unit(sub(to, from), [0, -1, 0])
    const { middle, end: there, axis } = bent(from, distance(a, b), distance(b, c), to, cross(way, out))
    this.face(roles[0], stood(sub(middle, from), axis, unit(sub(b, a)), rest))
    this.face(roles[1], stood(sub(there, middle), axis, unit(sub(c, b)), rest))
    return distance(there, to)
  }
}

// figureIn is the figure that an object means, or null.
export function figureIn(scene, name, parts) {
  const root = find(scene, name) && rootOf(scene, name)
  return root ? new Figure(scene, root, parts) : null
}

