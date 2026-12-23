// small.js: a model as a small picture, as it is seen when it is opened for the first time: for the wall, and for the
// app's own pages, which have no view of a model and bring a Brush.
import { Bench } from '../geo/bench.js'
import { Builder } from '../geo/build.js'
import { Shelf } from '../in/files.js'
import { START, Eye, fitting } from './eye.js'
import { Painter } from './painter.js'
import { Pictures } from './pictures.js'
import { coloursOf } from './room.js'
import { World } from './world.js'

export const WIDE = 480
export const HIGH = 330
const MANY = 200_000 // triangles from which on a slow machine draws no more pictures for the mean than it has time for
const SOON = 300 // ms

// staged has a scene stand before the eye: { world, eye, builder }. tools is { painter, pictures, join, load }: what draws,
// its pictures for materials, and what a Builder needs. shape is that of the picture, its width by its height.
export async function staged({ painter, pictures, join, load }, scene, shape = WIDE / HIGH) {
  const builder = new Builder({ join, load })
  await Promise.all([builder.ready(scene), pictures.ready(scene)])
  const world = new World(builder, { patch: painter.patch, picture: (map) => pictures.texture(map) })
  world.show(scene, { mode: 'material' })
  const eye = new Eye()
  eye.state = fitting({ ...START }, world.pointsOf(), shape, 0.12)
  await painter.prepared(world, eye)
  return { world, eye, builder }
}

// small takes the picture: { canvas, count, clips, wrong }, of a scene with so many objects and movements; wrong says why
// nothing of it can be seen.
export async function small(tools, scene, { width = WIDE, height = HIGH, samples = tools.painter.soft ? 6 : 32 } = {}) {
  const { world, eye, builder } = await staged(tools, scene, width / height)
  try {
    const { objects, triangles } = world.count()
    const canvas = tools.painter.picture(world, eye, { width, height, samples, within: triangles > MANY ? SOON : Infinity })
    const wrong = scene.objects.map((object) => (object.shape ? builder.of(object, scene)?.error : null)).find(Boolean)
    return { canvas, count: objects, clips: Object.keys(scene.clips).length, wrong: wrong && !world.pointsOf().length ? wrong : null }
  } finally {
    world.dispose()
  }
}

// Brush draws them where there is no view of a model. It throws where the window has no WebGL.
export class Brush {
  // worker starts a worker of the extension's (forge.worker); library is where the project's files are read.
  constructor(library, { worker }) {
    this.library = library
    this.worker = worker
    this.painter = new Painter()
    this.joins = new Bench(() => worker('./geo/worker.js', { name: 'joins' }))
    this.forget()
  }

  small(scene, how) {
    Object.assign(this.painter.colours, coloursOf(document.body))
    return small({ painter: this.painter, pictures: this.pictures, join: (tree, of) => this.joins.join(tree, of.materials), load: (...of) => this.shelf.load(...of) }, scene, how)
  }

  // forget has files read anew: some of the project are others now.
  forget() {
    this.pictures?.forget()
    this.pictures = new Pictures((path) => this.library.bytes(path), () => {})
    this.shelf = new Shelf((path) => this.library.bytes(path), () => this.worker('./in/worker.js', { name: 'files' }))
  }
}
