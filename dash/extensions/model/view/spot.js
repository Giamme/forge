// spot.js: where something new goes: where somebody points, or where the view looks. It stands on what is there, or on the
// ground, and beside what would be in its way.
import { EMPTY } from '../doc/scene.js'
import { boxAround, placed } from '../geo/build.js'
import { roomFor } from '../geo/room.js'
import { boxCentre, isNothing, rounded } from '../geo/vec.js'
import { Eye } from './eye.js'

// newSize is how large something new is, in metres: a round number that fits what the view shows. One after another are
// of one size, also when the view drew back a little for the last.
const sizes = new WeakMap() // of a model, the last
export function newSize({ stage, doc }) {
  if (stage.fresh) stage.bring()
  const wide = stage.goal.far / 3
  const last = sizes.get(doc)
  if (last && last < wide * 1.3 && last > wide / 3.2) return last
  const ten = 10 ** Math.floor(Math.log10(wide))
  const size = [5, 2, 1].map((n) => n * ten).find((n) => n <= wide * 1.3) ?? ten
  sizes.set(doc, size)
  return size
}

// pointed is what lies under a place of the view: { at, out }. out is the way a wall there looks, where it is a wall: on
// the ground and on whatever is flat, something new stands right there. It is null where there is only the sky.
export function pointed(stage, x, y) {
  const hit = stage.hit(x, y, { locked: true })
  if (hit) return hit.normal[1] > 0.7 ? { at: hit.point } : { at: [hit.point[0], 0, hit.point[2]], out: hit.normal }
  const { from, to } = stage.ray(x, y)
  const at = from.map((n, k) => n - (to[k] * from[1]) / to[1])
  const { target, far } = stage.eye.state
  return from[1] * to[1] < 0 && Math.hypot(at[0] - target[0], at[2] - target[2]) < far * 4 ? { at: [at[0], 0, at[2]] } : null
}

// standing is where an object stands that says no place of its own, as [x, y, z] of its pivot. spot is where somebody
// points (see pointed), taken where the one before it stands there already; without a spot it is where the view looks.
export function standing(studio, object, spot = null) {
  const { stage, builder, doc } = studio
  stage.bring()
  const box = boxAround(placed({ ...EMPTY, objects: [object] }, builder))
  const middle = stage.middle()
  if (isNothing(box)) return rounded(spot?.at ?? middle, 5)
  // Told from its foot. What lies far from its own pivot comes with its middle.
  const centre = boxCentre(box)
  const foot = [0, 1, 2].map((k) => (k === 1 ? box.min[1] : box.min[k] <= 0 && box.max[k] >= 0 ? 0 : centre[k]))
  const own = { min: box.min.map((n, k) => n - foot[k]), max: box.max.map((n, k) => n - foot[k]) }
  const even = (n, by) => Math.round(n / by) * by
  let at = middle
  if (spot) {
    // Before a wall it goes as far from it as it is deep.
    const out = spot.out ?? [0, 0, 0]
    at = spot.at.map((n, k) => (k === 1 ? n : even(n + (out[k] > 0 ? out[k] * -own.min[k] : out[k] * own.max[k]) * 1.05, stage.step)))
    if (!spot.out && !spot.taken) return rounded(at.map((n, k) => n - foot[k]), 5)
  }
  const { goal } = stage
  const eye = Eye.at(goal)
  const things = placed(doc.scene, builder)
    .filter(({ made }) => made && !isNothing(made.box))
    .map((one) => ({ name: one.object.name, box: boxAround([one]) }))
  const { world } = stage
  // Beside what was let go of on a table is still the table, and after its edge the ground.
  const floorAt = spot?.taken ? (x, z) => world.under([x, at[1] + stage.step / 10, z]) ?? 0 : (x, z, floors) => (floors.size ? world.under([x, eye[1], z], floors) : null)
  at = roomFor(own, at, things, { square: stage.step * 10, toward: [eye[0] - goal.target[0], eye[2] - goal.target[2]], floorAt })
  return rounded(at.map((n, k) => n - foot[k]), 5)
}
