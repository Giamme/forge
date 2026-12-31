// worker.js: joins bodies, and makes those that take long, in a thread of its own, so that the page stays quick. It is
// told { id, tree, colours } or { id, order } and answers { id, mesh }, { id, made } or { id, wrong }.
import Module from '../vendor/manifold.js'
import { joined } from './join.js'
import { Maker, buffersOf } from './make.js'

const ready = Module().then((kit) => {
  kit.setup()
  return kit
})

const maker = new Maker()

addEventListener('message', async ({ data: { id, tree, colours, order } }) => {
  try {
    if (order) {
      const made = maker.make(order, await ready)
      return postMessage({ id, made }, buffersOf(made))
    }
    const mesh = joined(await ready, tree, (material) => colours[material] ?? colours[''])
    const { positions, normals, uvs, index } = mesh
    return postMessage({ id, mesh }, [...new Set([positions, normals, uvs, index, mesh.colours].filter(Boolean).map((one) => one.buffer))])
  } catch (error) {
    return postMessage({ id, wrong: String(error?.message ?? error) })
  }
})
