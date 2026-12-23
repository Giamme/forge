// model-kit.js: what the tests of Model share: Manifold as the worker has it, a builder that joins with it at once,
// a scene read from a few words, and a project with models in memory.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { vi } from 'vitest'
import Module from '../../../extensions/model/vendor/manifold.js'
import { readScene } from '../../../extensions/model/doc/scene.js'
import { Builder, colourIn } from '../../../extensions/model/geo/build.js'
import { joined } from '../../../extensions/model/geo/join.js'
import { fakeBridge } from './fake-bridge.js'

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

// worker stands in for geo/worker.js: it joins in this thread.
export function worker() {
  const own = {
    postMessage: ({ id, tree, colours }) => void solids().then((kit) => joined(kit, tree, (material) => colours[material] ?? colours[''])).then((mesh) => own.onmessage({ data: { id, mesh } }), (error) => own.onmessage({ data: { id, wrong: error.message } })),
    terminate: () => {},
  }
  return own
}

// project is a project in memory, whose folder models/ is given out as the app does it: by paths within.
export function project(files = {}) {
  const lab = fakeBridge(files)
  const { files: disk } = lab.bridge
  const within = (work) => ({ folder, path = '', to, ...rest }) => (folder === '.' ? work({ folder, path, to, ...rest }) : work({ folder, path: [folder, path].filter(Boolean).join('/'), to: to && `${folder}/${to}`, ...rest }))
  const list = within(disk.list)
  const own = {
    ...Object.fromEntries(Object.entries(disk).map(([name, work]) => [name, within(work)])),
    list: async (what) => {
      const told = await list(what)
      if (what.folder === '.') return told
      return { ...told, entries: told.entries.map(({ href, ...one }) => ({ ...one, path: one.path.slice(what.folder.length + 1) })) }
    },
  }
  return { ...lab, bridge: { ...lab.bridge, files: own }, scene: (name) => JSON.parse(lab.text(`models/${name}/scene.json`)) }
}

// serve answers what the extension fetches: its own files from the disk, and those of a project from memory.
export function serve(lab) {
  vi.stubGlobal('fetch', async (url) => {
    const { protocol, pathname } = new URL(url, 'http://localhost')
    if (protocol === 'file:') return new Response(readFileSync(fileURLToPath(`file://${pathname.replace(/^\/@fs(?=\/)/, '')}`)))
    const { text, data } = await lab.bridge.files.read({ folder: '.', path: decodeURIComponent(pathname.slice(1)) })
    return new Response(text ?? data)
  })
}
