// light.js: the tool that makes the light version of a high-poly body in one go, or makes it anew (out/lightened.js).
import { hiding, withLight } from '../doc/pair.js'
import { saidIn } from '../doc/refs.js'
import { find, walk } from '../doc/scene.js'
import { localOf } from '../geo/build.js'
import { CHANGES } from '../geo/change.js'
import { PAINTS } from '../paint/fields.js'
import { boxSize, product } from '../geo/vec.js'
import { formsSay, lightened, looseSay, toldOf } from '../out/lightened.js'
import { flowSay, overlook } from './flow.js'
import { bakedSay } from './paint.js'
import { framed, tunedOf } from './within.js'
import { count, listed, plain, point } from './words.js'

const HOW = { parts: 'it was built anew out of the same parts, each with few faces', fewer: 'faces were taken from the sculpt itself, which keeps its edges', soft: 'what is finer than its faces was left out of its form, and is in the bumps', even: 'an even mesh of four-cornered faces' }

const FAR = 0.02 // of how long a light body is: further from the sculpt it has hardly its form any more

// formSay tells how a light body came out. size is how much larger one of it is in the scene than in its own place, and got what bakedFrom
// gave, null where nothing was baked.
function formSay(name, high, { made, size, got, triangles }) {
  const has = made.mesh.index.length / 3
  const told = toldOf(made)
  if (!told) return [`${name} has ${count(has, 'triangle')}.`]
  const mm = (n) => `${plain(n * size * 1000)} mm`
  const isFar = told.off > Math.max(...boxSize(made.box)) * FAR
  return [
    `${name} has ${count(has, 'triangle')} for the ${told.of} of ${high}: ${HOW[told.how]} (${told.how}). It lies ${mm(told.off)} from the sculpt in the mean${told.at ? `, and ${mm(told.most)} at most, at ${point(told.at)} in its own place` : ''}. On its picture it is of ${count(told.islands, 'piece')}.`,
    ...(told.least ? [`That is more than the ${triangles} it was asked for: with fewer the parts of ${high} fall apart. ${told.how === 'soft' ? '' : 'how soft makes one skin of all of them, and '}a larger loose leaves more of them out of the form.`] : []),
    ...(isFar ? [`So far off it has lost the form of ${high}: more triangles bring that back, and a plain thing is better built by hand of a few faces, with looksOf ["${high}"], and baked.`] : []),
    ...looseSay(told, got, size),
    ...(told.within ? [`${count(told.within, 'triangle')} that nobody sees from outside were left out. inside true keeps them, as for a room that one walks into.`] : []),
  ]
}

export const lightTools = ({ desk, known, nothing, tell }, { must, given }) => ({
  light({ model, object, triangles, name, how, flow, loose, inside, places = 'scene', bake, size, occlusion, reach, for: whom, look = true }, call) {
    return desk.on(call, async (bench) => {
      if (how && flow) throw new Error('how and flow are two ways to make it: say one of them')
      if (loose !== undefined && (flow || how === 'even')) throw new Error('loose is for how parts, fewer and soft: leave it out')
      if (inside !== undefined && flow) throw new Error('inside is for how, and not for flow: leave it out')
      if (bake === false && [size, occlusion, reach, whom].some((one) => one !== undefined)) throw new Error('size, occlusion, reach and for are about the pictures: leave out bake, or those')
      const doc = await bench.doc(model)
      const [high] = known(doc.scene, [object])
      const asked = { triangles, name, how, inside, bake, size, occlusion, reach }
      const { name: own, isNew } = withLight(doc.scene, high, asked)
      // Lines and lengths are told in the scene, and kept in the place of the light body: where its sculpt stands, when it is new.
      const frame = frameIn(bench.space(doc), isNew ? high : own)
      const want = { ...asked, ...(flow ? { flow: tunedOf(CHANGES.flow.fields, {}, flow, places === 'body' ? null : frame, 'flow') } : {}), ...(loose === undefined ? {} : { loose: places === 'body' ? loose : loose / frame.size }) }
      const files = []
      let got = null
      let forms = []
      const ready = async (scene) => {
        await bench.seen(scene)
        must(bench, [own, high])
      }
      const done = await bench.change(doc, `${isNew ? 'Make' : 'Renew'} ${own}, the light version of ${high}`, async (scene) => {
        const made = await lightened({ builder: bench.builder, coats: bench.coats, ready, signed: bench.library.signed }, scene, high, want, doc.folder)
        files.push(...made.files)
        got = made.got
        forms = made.forms
        return made.scene
      }, { names: () => [own], files }) // prettier-ignore
      if (!done) return nothing
      const { scene } = doc
      await bench.seen(scene)
      const { object: light } = find(scene, own)
      const made = bench.builder.of(light, scene)
      const its = got && files.length ? bakedSay(own, light.looksOf, got) : []
      const flowing = light.modifiers?.find(({ kind }) => kind === 'flow')
      const head = [
        `${own} is the light version of ${listed(light.looksOf)} now: it stands in the same place, and ${light.looksOf.length === 1 ? 'that one is' : 'those are'} hidden and marked as high-poly.`,
        ...(flowing ? [...flowSay(overlook(bench, doc, own, high, flowing), flowing), ...(made.mesh.index.length / 3 > light.budget ? [`So it has more triangles than the ${light.budget} that it was asked for.`] : []), 'The tool flow changes how its edges run.'] : formSay(own, high, { made, size: frame.size, got, triangles: light.budget })),
        ...(got ? (its.length ? [`It is made of ${light.material}. ${its[0]}`, ...its.slice(1)] : [`Nothing was put on a picture: ${high} is smooth, and of one colour.`]) : [`Nothing was baked: bake ${own} does it.`]),
        ...(got ? printSay(bench.space(doc), light.looksOf, made, light.baked?.size ?? 1024) : []),
        ...glassSay(scene, light.looksOf),
        `When ${high} is another, bake ${own} brings its looks up to it; light with other numbers makes it anew.`,
        ...formsSay(own, high, forms),
        ...(whom ? ['', ...(await given(bench, doc, [own], { whom, size, onto: done.step }))] : []),
      ]
      if (!look || !bench.painter) return tell(bench, doc, done, { head, look })
      const { both, shots } = shotsOf(scene, own, light.looksOf)
      await bench.seen(both)
      return tell(bench, doc, done, { head, shots })
    })
  },
})

const READ = 9 // dots that a letter needs for somebody to read it from near

// printSay tells of words on a sculpt that are too small to be read on the pictures of its light body: how many dots high they come out.
function printSay(space, of, made, size) {
  const { uvs, index, positions } = made.mesh
  let [full, skin] = [0, 0]
  for (let i = 0; i < index.length; i += 3) {
    const [a, b, c] = [index[i], index[i + 1], index[i + 2]]
    full += Math.abs((uvs[b * 2] - uvs[a * 2]) * (uvs[c * 2 + 1] - uvs[a * 2 + 1]) - (uvs[c * 2] - uvs[a * 2]) * (uvs[b * 2 + 1] - uvs[a * 2 + 1])) / 2
    const [u, v] = [b, c].map((n) => [0, 1, 2].map((k) => positions[n * 3 + k] - positions[a * 3 + k]))
    skin += Math.hypot(u[1] * v[2] - u[2] * v[1], u[2] * v[0] - u[0] * v[2], u[0] * v[1] - u[1] * v[0]) / 2
  }
  const dots = size * Math.sqrt(full / (skin || 1)) // to a metre of the light body
  const poor = []
  const words = (object) => (object.paint?.layers ?? []).forEach((layer) => {
    const lines = layer.kind === 'text' ? [[layer.text, layer.size ?? PAINTS.text.fields.size.of]] : layer.kind === 'label' ? (layer.rows ?? []).filter((row) => row.text && row.high).map((row) => [row.text, row.high * (layer.size ?? PAINTS.label.fields.size.of)]) : []
    for (const [said, high] of lines) if (high * dots < READ) poor.push({ said, high, name: object.name })
  }) // prettier-ignore
  for (const name of of) {
    const found = find(space.scene, name)
    if (found) walk({ objects: [found.object] }, words)
  }
  if (!poor.length) return []
  const least = poor.reduce((a, b) => (b.high < a.high ? b : a))
  const many = Math.round(least.high * dots)
  const more = [2048, 4096].find((n) => n > size && (least.high * dots * n) / size >= READ)
  return [`${count(poor.length, 'line')} of words ${poor.length === 1 ? 'is' : 'are'} too small for its picture: ${JSON.stringify(String(least.said).split('\n')[0].slice(0, 30))} on ${least.name} comes out ${count(Math.max(many, 1), 'dot')} high, and takes ${READ} to be read. ${more ? `size ${more} does it; or ` : ''}${more ? 'put' : 'Put'} what has the words in a group of its own, and give that a light version of its own.`]
}

// glassSay tells of what one can look through on a sculpt, since its light version is of one solid stuff.
function glassSay(scene, of) {
  const clear = []
  for (const name of of) {
    const found = find(scene, name)
    if (found) walk({ objects: [found.object] }, (object) => {
      if ([...saidIn(object, 'material')].some((own) => scene.materials[own]?.transmission > 0.3 || scene.materials[own]?.opacity < 0.7)) clear.push(object.name)
    }) // prettier-ignore
  }
  return clear.length ? [`${listed(clear)} ${clear.length === 1 ? 'is' : 'are'} see-through, and solid on the light version: move ${clear.length === 1 ? 'it' : 'them'} out of ${listed(of)} first, each a body of few faces that stays as it is.`] : []
}

// frameIn is how one of an object lies in the scene (within.js), also where it is a group, or hidden.
function frameIn(space, name) {
  const { object, path } = find(space.scene, name)
  return framed(product(space.base(path), localOf(object)), name)
}

// shotsOf are the pictures of a sculpt, of its light body from there and from behind, and of the edges of that over the sculpt, in a
// scene that has both.
const shotsOf = (scene, name, of) => {
  const both = hiding(scene, [name, ...of], false)
  const view = { turn: 34, lift: 18 }
  return { both, shots: [{ caption: `${listed(of)}, the sculpt`, view, scene: both, alone: of, fit: of }, { caption: `${name}, the light version`, view, scene: both, alone: [name], fit: of }, { caption: `${name} from behind`, view: { turn: 214, lift: 18 }, scene: both, alone: [name], fit: of }, { caption: 'its edges over the sculpt', view, scene: both, alone: [name, ...of], fit: of }] }
}
