// light.js: the tool that makes the light version of a high-poly body in one go, or makes it anew (out/lightened.js).
import { hiding, withLight } from '../doc/pair.js'
import { find } from '../doc/scene.js'
import { localOf } from '../geo/build.js'
import { CHANGES } from '../geo/change.js'
import { boxSize, product } from '../geo/vec.js'
import { formsSay, lightened, looseSay, toldOf } from '../out/lightened.js'
import { flowSay, overlook } from './flow.js'
import { bakedSay } from './paint.js'
import { framed, tunedOf } from './within.js'
import { count, listed, plain, point } from './words.js'

const HOW = { fewer: 'faces were taken from the sculpt itself, which keeps its edges', soft: 'what is finer than its faces was left out of its form, and is in the bumps', even: 'an even mesh of four-cornered faces' }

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
  ]
}

export const lightTools = ({ desk, known, nothing, tell }, { must, given }) => ({
  light({ model, object, triangles, name, how, flow, loose, places = 'scene', bake, size, occlusion, reach, for: whom, look = true }, call) {
    return desk.on(call, async (bench) => {
      if (how && flow) throw new Error('how and flow are two ways to make it: say one of them')
      if (loose !== undefined && (flow || how === 'even')) throw new Error('loose is for how fewer and soft: leave it out')
      if (bake === false && [size, occlusion, reach, whom].some((one) => one !== undefined)) throw new Error('size, occlusion, reach and for are about the pictures: leave out bake, or those')
      const doc = await bench.doc(model)
      const [high] = known(doc.scene, [object])
      const asked = { triangles, name, how, bake, size, occlusion, reach }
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
        `When ${high} is another, bake ${own} brings its looks up to it; light with other numbers makes it anew.`,
        ...formsSay(own, high, forms),
        ...(whom ? ['', ...(await given(bench, doc, [own], { whom, size, occlusion, onto: done.step }))] : []),
      ]
      if (!look || !bench.painter) return tell(bench, doc, done, { head, look })
      const { both, shots } = shotsOf(scene, own, light.looksOf)
      await bench.seen(both)
      return tell(bench, doc, done, { head, shots })
    })
  },
})

// frameIn is how one of an object lies in the scene (within.js), also where it is a group, or hidden.
function frameIn(space, name) {
  const { object, path } = find(space.scene, name)
  return framed(product(space.base(path), localOf(object)), name)
}

// shotsOf are the pictures of a sculpt, of its light body, and of the edges of that over the sculpt, all from one side, in a scene
// that has both.
const shotsOf = (scene, name, of) => {
  const both = hiding(scene, [name, ...of], false)
  const view = { turn: 34, lift: 18 }
  return { both, shots: [{ caption: `${listed(of)}, the sculpt`, view, scene: both, alone: of, fit: of }, { caption: `${name}, the light version`, view, scene: both, alone: [name], fit: of }, { caption: 'the edges of the one over the other', view, scene: both, alone: [name, ...of], fit: of }] }
}
