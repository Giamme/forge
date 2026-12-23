// model-kit.js: what the tests of Model share: Manifold as the worker has it, a builder that joins with it at once,
// and a scene read from a few words.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import Module from '../../../extensions/model/vendor/manifold.js'
import { readScene } from '../../../extensions/model/doc/scene.js'
import { Builder, colourIn } from '../../../extensions/model/geo/build.js'
import { joined } from '../../../extensions/model/geo/join.js'

let ready
export function solids() {
  ready ??= Module({ wasmBinary: readFileSync(join(import.meta.dirname, '../../../extensions/model/vendor/manifold.wasm')) }).then((kit) => {
    kit.setup()
    return kit
  })
  return ready
}

export function sceneOf(objects, more = {}) {
  const { scene, problems } = readScene(JSON.stringify({ forge_model: 1, objects, ...more }))
  if (problems.length) throw new Error(problems.map((one) => `${one.where}: ${one.message}`).join('\n'))
  return scene
}

export async function built(scene, load) {
  const kit = await solids()
  const builder = new Builder({ join: async (tree) => joined(kit, tree, colourIn(scene)), load })
  await builder.ready(scene)
  return builder
}

// one is a single object of a scene with what it is made of.
export async function one(object, more) {
  const scene = sceneOf([object], more)
  const builder = await built(scene)
  return { scene, builder, made: builder.of(scene.objects[0], scene) }
}
