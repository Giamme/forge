// light.js: the tool that makes the light version of a high-poly body in one go, or makes it anew (out/lightened.js).
import { hiding, withLight } from '../doc/pair.js'
import { find } from '../doc/scene.js'
import { boxSize } from '../geo/vec.js'
import { lightened, toldOf } from '../out/lightened.js'
import { bakedSay } from './paint.js'
import { count, listed, plain, point } from './words.js'

const HOW = { fewer: 'faces were taken from the sculpt itself, which keeps its edges', soft: 'what is finer than its faces was left out of its form, and is in the bumps', even: 'an even mesh of four-cornered faces' }

// formSay tells how a light body came out. size is how much larger it is in the scene than in its own place.
function formSay(name, high, made, size) {
  const triangles = count(made.mesh.index.length / 3, 'triangle')
  const told = toldOf(made)
  if (!told) return `${name} has ${triangles}.`
  const mm = (n) => `${plain(n * size * 1000)} mm`
  return `${name} has ${triangles} for the ${told.of} of ${high}: ${HOW[told.how]} (${told.how}). It lies ${mm(told.off)} from the sculpt in the mean${told.at ? `, and ${mm(told.most)} at most, at ${point(told.at)} in its own place` : ''}. ${told.loose ? `${count(told.loose, 'loose part')} no longer than a face of it ${told.loose === 1 ? 'is' : 'are'} not in its form, only in its bumps: loose says from which length on. ` : ''}On its picture it is of ${count(told.islands, 'piece')}.`
}

export const lightTools = ({ desk, known, nothing, tell }, { must, given }) => ({
  light({ model, object, triangles, name, how, flow, bake, size, occlusion, reach, for: whom, look = true }, call) {
    return desk.on(call, async (bench) => {
      if (how && flow) throw new Error('how and flow are two ways to make it: say one of them')
      if (bake === false && [size, occlusion, reach, whom].some((one) => one !== undefined)) throw new Error('size, occlusion, reach and for are about the pictures: leave out bake, or those')
      const doc = await bench.doc(model)
      const [high] = known(doc.scene, [object])
      const want = { triangles, name, how, flow, bake, size, occlusion, reach }
      const { name: own, isNew } = withLight(doc.scene, high, want)
      const files = []
      let got = null
      const ready = async (scene) => {
        await bench.seen(scene)
        must(bench, [own, high])
      }
      const done = await bench.change(doc, `${isNew ? 'Make' : 'Renew'} ${own}, the light version of ${high}`, async (scene) => {
        const made = await lightened({ builder: bench.builder, coats: bench.coats, ready }, scene, high, want, doc.folder)
        files.push(...made.files)
        got = made.got
        return made.scene
      }, { names: () => [own], files }) // prettier-ignore
      if (!done) return nothing
      const { scene } = doc
      await bench.seen(scene)
      const { object: light } = find(scene, own)
      const made = bench.builder.of(light, scene)
      const larger = Math.max(...boxSize(bench.space(doc).around([own]))) / Math.max(...boxSize(made.box))
      const head = [
        `${own} is the light version of ${listed(light.looksOf)} now: it stands in the same place, and ${light.looksOf.length === 1 ? 'that one is' : 'those are'} hidden and marked as high-poly.`,
        formSay(own, high, made, larger),
        ...(got ? (files.length ? [`It is made of ${light.material}. ${bakedSay(own, light.looksOf, got)[0]}`, ...bakedSay(own, light.looksOf, got).slice(1)] : [`Nothing was put on a picture: ${high} is smooth, and of one colour.`]) : [`Nothing was baked: bake ${own} does it.`]),
        `When ${high} is another, bake ${own} brings its looks up to it; light with other numbers makes it anew.`,
        ...(find(doc.scene, high).object.forms ? [`${high} has forms, and those are not in ${own}: say them there anew.`] : []),
        ...(whom ? ['', ...(await given(bench, doc, [own], { whom, size, occlusion, onto: done.step }))] : []),
      ]
      if (!look || !bench.painter) return tell(bench, doc, done, { head, look })
      const { both, shots } = shotsOf(scene, own, light.looksOf)
      await bench.seen(both)
      return tell(bench, doc, done, { head, shots })
    })
  },
})

// shotsOf are the pictures of a sculpt, of its light body, and of the edges of that over the sculpt, all from one side, in a scene
// that has both.
const shotsOf = (scene, name, of) => {
  const both = hiding(scene, [name, ...of], false)
  const view = { turn: 34, lift: 18 }
  return { both, shots: [{ caption: `${listed(of)}, the sculpt`, view, scene: both, alone: of, fit: of }, { caption: `${name}, the light version`, view, scene: both, alone: [name], fit: of }, { caption: 'the edges of the one over the other', view, scene: both, alone: [name, ...of], fit: of }] }
}
