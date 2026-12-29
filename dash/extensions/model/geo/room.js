// room.js: where something new has room: where it is wanted, or beside what stands there, on the ground or on a floor.
import { boxSize } from './vec.js'

const WIDE = 3 // times as wide and deep as the new thing: that is a floor to it, and in nobody's way
const RINGS = 6 // how far round the place it looks, in sizes of the new thing
const TOUCH = 0.01 // a part of its size: two that lie no deeper in one another only touch

// roomFor answers where the middle of the foot of something new stands: [x, y, z]. box is its box as told from there, at
// is where it is wanted, and things are what is there already, each { name, box }. Places lie on a grid of `square`;
// toward is the way [x, z] to the eye, and floorAt(x, z, floors) says how high it stands there, or null for as high as at:
// floors has the names of what is so wide that something new stands on it.
export function roomFor(box, at, things, { square, toward = [0, 1], floorAt = () => null }) {
  const size = boxSize(box)
  const wide = Math.max(size[0], size[2])
  const floors = new Set()
  const others = []
  for (const one of things) {
    const [across, , along] = boxSize(one.box)
    if (Math.min(across, along) >= wide * WIDE) floors.add(one.name)
    else others.push(one.box)
  }
  const cell = Math.max(1, Math.ceil((wide * 1.1) / square - 1e-6)) * square
  for (const [right, front] of STEPS) {
    const [i, k] = onScreen(right, front, toward)
    const [x, z] = [at[0] + i * cell, at[2] + k * cell]
    const y = floorAt(x, z, floors) ?? at[1]
    if (!others.some((other) => cross(box, [x, y, z], other, size))) return [x, y, z]
  }
  return at
}

// STEPS are the places of the grid round its middle, [to the right, to the front], the nearest first; of two as near, the
// one at the side before the one in front. Behind, where things would hide it, it goes only when the rest is full.
const BEHIND = 6
const STEPS = Array.from({ length: (2 * RINGS + 1) ** 2 }, (_, i) => [(i % (2 * RINGS + 1)) - RINGS, Math.floor(i / (2 * RINGS + 1)) - RINGS])
  .map(([a, b]) => ({ step: [a, b], far: a * a + b * b + (b < 0 ? BEHIND : 0), last: (b ? 2 : 0) + (a < 0 ? 1 : 0) }))
  .sort((a, b) => a.far - b.far || a.last - b.last)
  .map(({ step }) => step)

// onScreen turns a step to the right and to the front, as the eye sees it, into the scene's own x and z.
function onScreen(right, front, [x, z]) {
  const ahead = Math.abs(x) > Math.abs(z) ? [Math.sign(x), 0] : [0, Math.sign(z) || 1]
  return [right * ahead[1] + front * ahead[0], front * ahead[1] - right * ahead[0]]
}

// cross says whether something of this box would stand in another, or a sheet right on it.
function cross(box, at, other, size) {
  return [0, 1, 2].every((i) => {
    const [from, to] = [box.min[i] + at[i], box.max[i] + at[i]]
    const both = Math.min(to, other.max[i]) - Math.max(from, other.min[i])
    if (size[i] < 1e-9) return both > -1e-6
    const touch = size[i] * TOUCH
    return both > touch || (other.max[i] - other.min[i] < 1e-9 && other.min[i] > from + touch && other.max[i] < to - touch)
  })
}
