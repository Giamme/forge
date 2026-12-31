// small.js: a model as a small picture, as it is seen when it is opened for the first time: for the wall, and for the
// app's own pages, which have no view of a model and bring a Brush.
import { Bench } from '../geo/bench.js'
import { Builder } from '../geo/build.js'
import { Heights } from '../geo/picture.js'
import { Shelf } from '../in/files.js'
import { Coats, Hands } from '../paint/coats.js'
import { START, Eye, fitting } from './eye.js'
import { Painter } from './painter.js'
import { Pictures } from './pictures.js'
import { coloursOf } from './room.js'
import { World } from './world.js'

export const WIDE = 480
export const HIGH = 330
const MANY = 200_000 // triangles from which on a slow machine draws no more pictures for the mean than it has time for
const SOON = 300 // ms

// staged has a scene stand before the eye: { world, eye, builder, pictures, end }. tools is { painter, bytes, join, load, make,
// paint }: what draws, what gives the bytes of a file, what a Builder needs, and what makes textures (Hands). shape is that of the picture, its width by its
// height. The pictures on its materials are its own, and end() lets go of them too: all those of a project may be more than
// there is room for.
export async function staged({ painter, bytes, join, load, make, paint }, scene, shape = WIDE / HIGH) {
  const builder = new Builder({ join, load, make, pictures: new Heights(bytes) })
  const pictures = new Pictures(bytes, () => {})
  const coats = new Coats(builder, { bytesOf: bytes, make: paint })
  await Promise.all([builder.ready(scene), pictures.ready(scene)])
  await coats.ready(scene)
  const world = new World(builder, { patch: painter.patch, picture: (...of) => pictures.texture(...of) })
  world.show(scene, { mode: 'material' })
  const eye = new Eye()
  eye.state = fitting({ ...START }, world.pointsOf(), shape, 0.12)
  await painter.prepared(world, eye)
  const end = () => {
    world.dispose({ pictures: true })
    pictures.clear()
    coats.clear()
  }
  return { world, eye, builder, pictures, end }
}

// small takes the picture: { canvas, count, clips, wrong, problems }, of a scene with so many objects and movements; wrong
// says why nothing of it can be seen, and problems which pictures on materials are not: [{ where, message }].
export async function small(tools, scene, { width = WIDE, height = HIGH, samples = tools.painter.soft ? 6 : 32 } = {}) {
  const { world, eye, builder, pictures, end } = await staged(tools, scene, width / height)
  try {
    const { objects, triangles } = world.count()
    const canvas = tools.painter.picture(world, eye, { width, height, samples, within: triangles > MANY ? SOON : Infinity })
    const wrong = scene.objects.map((object) => (object.shape ? builder.of(object, scene)?.error : null)).find(Boolean)
    const problems = pictures.missing(scene).map(({ name, why }) => ({ where: name, message: why }))
    return { canvas, count: objects, clips: Object.keys(scene.clips).length, wrong: wrong && !world.pointsOf().length ? wrong : null, problems }
  } finally {
    end()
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
    this.hands = new Hands(() => worker('./paint/worker.js', { name: 'paint' }))
    this.shelf = new Shelf((path) => library.bytes(path), () => worker('./in/worker.js', { name: 'files' }))
  }

  small(scene, how) {
    Object.assign(this.painter.colours, coloursOf(document.body))
    return small({ painter: this.painter, bytes: (path) => this.library.bytes(path), join: (tree, of) => this.joins.join(tree, of.materials), load: (...of) => this.shelf.load(...of), make: (name, order) => this.joins.make(name, order), paint: this.hands.make }, scene, how)
  }

  // forget has files read anew that are others now.
  forget(paths) {
    this.shelf.forget(paths)
  }
}
