// film.js: a model that moves as a file that everybody can see: one turn of a clip, or the eye once round it. It is the
// page's own painter that takes the pictures, one after the other, and out/film.js that makes a file of them.
import { placeIn } from '../anim/clip.js'
import { poseOf } from '../anim/pose.js'
import { filled } from '../doc/fields.js'
import { CAMERA } from '../doc/scene.js'
import { clamp } from '../geo/vec.js'
import { Film } from '../out/film.js'
import { Eye, START, around, fitting, seenBy } from './eye.js'
import { World } from './world.js'

const PACE = 25 // pictures a second
const MOST = 120 // pictures of one file: a long movement has fewer a second
const ROUND = 5 // seconds of the way round a model
const STEPS = 75 // and its pictures
const HOLDS = 1.2 // seconds for which the end of a movement that plays once is seen
const TASTED = 8 // pictures that the colours are taken from

// momentsOf are the pictures of a clip, or of the way round a model where there is none: [{ time, turn, long }], with the
// time in the clip, the degrees round the model, and for how many hundredths of a second each is seen. The last goes on
// to the first. Of one that goes there and back, seconds is how long it has gone on: what swings does not swing the same way
// on the way back.
export function momentsOf(clip) {
  const { length, play = 'loop' } = clip ?? { length: ROUND }
  const whole = play === 'swing' ? length * 2 : length
  const count = clip ? clamp(Math.round(whole * PACE), 2, MOST) : STEPS
  const at = (i) => Math.round((100 * whole * i) / count)
  return Array.from({ length: count }, (_, i) => {
    const long = Math.max(2, at(i + 1) - at(i))
    if (!clip) return { time: 0, turn: (360 * i) / count, long }
    if (play === 'once') return { time: (length * i) / (count - 1), turn: 0, long: i === count - 1 ? HOLDS * 100 : long }
    return { time: placeIn(clip, (whole * i) / count), seconds: (whole * i) / count, turn: 0, long }
  })
}

export const secondsOf = (moments) => moments.reduce((sum, { long }) => sum + long, 0) / 100

// The page answers between two pictures, also while nobody looks at it.
const breath = () =>
  new Promise((done) => {
    const { port1, port2 } = new MessageChannel()
    port1.onmessage = () => (port1.close(), done())
    port2.postMessage(0)
  })

// filmed makes the file: { kind, data }, kind being gif, or png with nothing behind the model; or null when it was told to
// stop. tools is { painter, builder, pictures }, with all ready for the scene. clip is the name of a movement, null for
// the way round. from is where the eye is: as a state of it, as { turn, lift } from where all is seen, or as the name of
// a camera, which may move as well. drawn(picture, done, count) is told of every picture, and stops it with false.
export async function filmed({ painter, builder, pictures }, scene, { clip = null, from = {}, width, height, clear = false, mode = 'material', room = null, samples = painter.soft ? 5 : 24, drawn = () => true }) {
  const moves = clip === null ? null : scene.clips[clip]
  const moments = momentsOf(moves)
  const world = new World(builder, { patch: painter.patch, picture: (...of) => pictures.texture(...of) })
  const eye = new Eye()
  const pose = (time) => world.pose(poseOf(scene, moves, time))
  try {
    world.show(scene, { mode })
    const state = standing(world, { moves, from, shape: width / height, pose })
    const take = ({ time, seconds = time, turn }) => {
      pose(seconds)
      eye.state = state(turn)
      const worn = { ...painter.colours }
      Object.assign(painter.colours, room)
      try {
        return painter.shoot(world, eye, { width, height, samples, clear })
      } finally {
        Object.assign(painter.colours, worn)
      }
    }
    // The pictures that the colours are taken from come first.
    const first = new Map()
    let done = 0
    const next = async (i) => {
      const picture = take(moments[i])
      if (drawn(picture, ++done, moments.length) === false) return null
      await breath()
      return picture.data
    }
    for (let k = 0; k < Math.min(TASTED, moments.length); k++) {
      const i = Math.floor((k * moments.length) / TASTED)
      if (first.has(i)) continue
      first.set(i, await next(i))
      if (!first.get(i)) return null
    }
    const film = new Film({ width, height, clear }, [...first.values()])
    for (const [i, { long }] of moments.entries()) {
      const picture = first.get(i) ?? (await next(i))
      if (!picture) return null
      film.add(picture, long)
      first.delete(i)
    }
    return { kind: film.kind, data: await film.end() }
  } finally {
    world.dispose()
  }
}

// standing says where the eye is for a picture: (turn) => a state.
function standing(world, { moves, from, shape, pose }) {
  if (typeof from === 'string') return () => seenBy(world.matrixOf(from), filled(CAMERA, world.objectOf(from)), 1)
  const state = { ...START, ...from }
  if (moves && from.target) return () => state
  // It holds the model as it is at every moment of the movement.
  const times = moves ? Array.from({ length: 12 }, (_, i) => (moves.length * i) / 11) : [0]
  const points = times.flatMap((time) => (pose(time), world.pointsOf()))
  if (moves) {
    const fits = fitting(state, points, shape, 0.12)
    return () => fits
  }
  const wide = around(state, points, shape)
  return (turn) => ({ ...wide, turn: wide.turn + turn })
}
