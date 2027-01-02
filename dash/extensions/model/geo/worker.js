// worker.js: joins bodies, makes those that take long, and says how far a light mesh lies from its sculpt, in a thread of its
// own, so that the page stays quick. It is told { id, tree, colours }, { id, order } or { id, light, parts, mirror } and answers
// { id, mesh }, { id, made } or { id, wrong }.
import Module from '../vendor/manifold.js'
import { unpack } from './body.js'
import { measured } from './flow/measure.js'
import { joined } from './join.js'
import { denseIn } from './lay.js'
import { Maker, buffersOf, readied } from './make.js'
import { letGo } from './net.js'

const ready = Module().then((kit) => {
  kit.setup()
  return kit
})

const LARGE = 50_000 // triangles of a body whose net is not kept for the next order

const maker = new Maker()

addEventListener('message', async ({ data: { id, tree, colours, order, light, parts, mirror } }) => {
  try {
    if (light) return postMessage({ id, made: measured(unpack(light), denseIn(parts), mirror) })
    if (order) {
      await readied(order)
      const made = maker.make(order, await ready)
      if (made.mesh.index.length / 3 > LARGE) letGo()
      return postMessage({ id, made }, buffersOf(made))
    }
    const mesh = joined(await ready, tree, (material) => colours[material] ?? colours[''])
    const { positions, normals, uvs, index } = mesh
    return postMessage({ id, mesh }, [...new Set([positions, normals, uvs, index, mesh.colours].filter(Boolean).map((one) => one.buffer))])
  } catch (error) {
    return postMessage({ id, wrong: String(error?.message ?? error) })
  }
})
