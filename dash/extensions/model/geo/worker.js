// worker.js: joins bodies in a thread of its own, so that the page stays quick. It is told { id, tree, colours } and
// answers { id, mesh } or { id, wrong }.
import Module from '../vendor/manifold.js'
import { joined } from './join.js'

const ready = Module().then((kit) => {
  kit.setup()
  return kit
})

addEventListener('message', async ({ data: { id, tree, colours } }) => {
  try {
    const mesh = joined(await ready, tree, (material) => colours[material] ?? colours[''])
    const { positions, normals, uvs, index } = mesh
    postMessage({ id, mesh }, [...new Set([positions, normals, uvs, index, mesh.colours].filter(Boolean).map((one) => one.buffer))])
  } catch (error) {
    postMessage({ id, wrong: String(error?.message ?? error) })
  }
})
