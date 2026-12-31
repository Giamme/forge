// model-kit.js: what the tests of Model share: Manifold as the worker has it, a builder that joins with it at once,
// a scene read from a few words, and a project with models in memory.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { vi } from 'vitest'
import Module from '../../../extensions/model/vendor/manifold.js'
import { readScene } from '../../../extensions/model/doc/scene.js'
import { unpack } from '../../../extensions/model/geo/body.js'
import { Builder, colourIn } from '../../../extensions/model/geo/build.js'
import { measured } from '../../../extensions/model/geo/flow/measure.js'
import { joined } from '../../../extensions/model/geo/join.js'
import { denseIn } from '../../../extensions/model/geo/lay.js'
import { Maker } from '../../../extensions/model/geo/make.js'
import { Brush } from '../../../extensions/model/paint/brush.js'
import { Studio } from '../../../extensions/model/view/studio.js'
import { fakeBridge } from './fake-bridge.js'

// Whole bodies and textures are made in the tests that have this, which takes seconds where the machine is slow or busy.
vi.setConfig({ testTimeout: 60_000 })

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
  const maker = new Maker()
  const builder = new Builder({ join: async (tree) => joined(kit, tree, colourIn(scene)), load, make: async (_, order) => maker.make(order, kit) })
  await builder.ready(scene)
  return builder
}

// one is a single object of a scene with what it is made of.
export async function one(object, more) {
  const scene = sceneOf([object], more)
  const builder = await built(scene)
  return { scene, builder, made: builder.of(scene.objects[0], scene) }
}

// worker stands in for geo/worker.js: it joins, makes and measures in this thread. Of paint/worker.js as well: it paints.
export function worker(file) {
  if (file?.includes('paint/')) return painting()
  const maker = new Maker()
  const answer = async (id, does) => {
    try {
      const made = await does()
      own.onmessage({ data: { id, made: structuredClone(made) } })
    } catch (error) {
      own.onmessage({ data: { id, wrong: error.message } })
    }
  }
  const make = (id, order) => answer(id, async () => maker.make(structuredClone(order), await solids()))
  const own = {
    postMessage: ({ id, tree, colours, order, light, parts, mirror }) => void (light ? answer(id, () => measured(unpack(light), denseIn(structuredClone(parts)), mirror)) : order ? make(id, order) : solids().then((kit) => joined(kit, tree, (material) => colours[material] ?? colours[''])).then((mesh) => own.onmessage({ data: { id, mesh } }), (error) => own.onmessage({ data: { id, wrong: error.message } }))),
    terminate: () => {},
  }
  return own
}

function painting() {
  const brush = new Brush()
  const own = {
    postMessage: async ({ id, order }) => {
      try {
        const made = brush.make(structuredClone(order))
        queueMicrotask(() => own.onmessage({ data: { id, made } }))
      } catch (error) {
        queueMicrotask(() => own.onmessage({ data: { id, wrong: error.message } }))
      }
    },
    terminate: () => {},
  }
  return own
}

// project is a project in memory, with the folder models/ in it.
export function project(files = {}) {
  const lab = fakeBridge(files, { rooted: true })
  return { ...lab, scene: (name) => JSON.parse(lab.text(`models/${name}/scene.json`)) }
}

// slow has the app take too long to look through a project from now on: it lists no file outside of models/, and says so. What
// it answers ends that.
export function slow({ bridge: { files } }) {
  const { list } = files
  files.list = async (what) => (what.folder === '.' ? { entries: [], truncated: true, late: true } : list(what))
  return () => void (files.list = list)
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

// studioOf has a model of these objects open in a studio whose stage draws nothing.
export async function studioOf(objects) {
  const lab = project({ 'models/it/scene.json': JSON.stringify({ forge_model: 1, objects }) })
  serve(lab)
  const stage = Object.fromEntries(['begin', 'end', 'update', 'changed', 'bring', 'fit'].map((name) => [name, vi.fn()]))
  const studio = Object.assign(new Studio(lab.bridge), { stage: { ...stage, eye: { state: {} } } })
  await studio.start({ id: 'shop', name: 'Shop', root: '/' })
  await studio.open('models/it')
  return studio
}
