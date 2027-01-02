// Something living to begin from: heads, figures, hands and feet, what lies in them, and the names of their places.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { deskOf } from '../../../extensions/model/ai/desk.js'
import { Space } from '../../../extensions/model/ai/place.js'
import { toolsOf } from '../../../extensions/model/ai/tools.js'
import { filled, read } from '../../../extensions/model/doc/fields.js'
import { take } from '../../../extensions/model/doc/take.js'
import { wantsOf } from '../../../extensions/model/doc/wants.js'
import { netOf } from '../../../extensions/model/geo/net.js'
import { DOES, FORMS, formed, human, person, placesOf } from '../../../extensions/model/geo/person.js'
import { SHAPES } from '../../../extensions/model/geo/shapes.js'
import { Shelf } from '../../../extensions/model/in/files.js'
import { anewOf } from '../../../extensions/model/geo/anew.js'
import { check } from '../../../extensions/model/doc/check.js'
import { apart } from '../../../extensions/model/in/apart.js'
import { glbOf } from '../../../extensions/model/out/glb.js'
import { addPerson } from '../../../extensions/model/view/add.js'
import { Inspector } from '../../../extensions/model/view/inspector.js'
import { opened } from './model-hand-kit.js'
import { built, one, project, sceneOf, serve, worker } from './model-kit.js'

const { fields } = SHAPES.person
const all = (more = {}) => filled(fields, { detail: 0, uneven: 0, ...more })
const made = async (more) => (await human(), person(all(more)))
const sizeOf = ({ points }) => [0, 1, 2].map((k) => { let [low, high] = [Infinity, -Infinity]; for (let i = k; i < points.length; i += 3) ((low = Math.min(low, points[i])), (high = Math.max(high, points[i]))); return high - low }) // prettier-ignore
// downOf is how far the feet of a body lie below where its forms are made: it stands on them.
const downOf = (fields) => { const { skin } = formed(fields); const { points } = person(fields); let [a, b] = [-Infinity, -Infinity]; for (let i = 1; i < skin.length; i += 3) a = Math.max(a, skin[i]); for (let i = 1; i < points.length; i += 3) b = Math.max(b, points[i]); return a - b } // prettier-ignore
const pointsOf = ({ points }) => Array.from(points, (n) => Math.round(n * 1e6))
const ends = (body) => netOf(body).odd()

// sheetsOf says of each face of a body of which piece of its picture it is.
function sheetsOf({ faces, uvs }) {
  const whose = new Map()
  const join = faces.map((_, f) => f)
  const root = (f) => (join[f] === f ? f : root(join[f]))
  faces.forEach((face, f) => face.forEach((i, k) => {
    const n = (k + 1) % face.length
    const key = [[i, k], [face[n], n]].map(([one, c]) => [one, uvs[f][c * 2].toFixed(5), uvs[f][c * 2 + 1].toFixed(5)].join()).sort().join(' ')
    if (whose.has(key)) join[root(f)] = root(whose.get(key))
    else whose.set(key, f)
  }))
  return faces.map((_, f) => root(f))
} // prettier-ignore
const areaOn = (uv) => uv.reduce((sum, _, i) => (i % 2 ? sum : sum + uv[i] * uv[(i + 3) % uv.length] - uv[(i + 2) % uv.length] * uv[i + 1]), 0) / 2

afterEach(() => vi.unstubAllGlobals())

describe('a person', () => {
  it('is as large as people are in each of its parts, or as large as somebody says', async () => {
    for (const [part, [low, high]] of Object.entries({ head: [0.24, 0.32], bust: [0.35, 0.5], figure: [1.55, 1.8], hand: [0.17, 0.28], foot: [0.12, 0.25] })) {
      const high_ = sizeOf(await made({ part }))[1]
      expect(high_, part).toBeGreaterThan(low)
      expect(high_, part).toBeLessThan(high)
    }
    expect(sizeOf(await made({ size: 2 }))[1]).toBeCloseTo(2, 2)
  })

  it('has no hole but where its eyes are, and stands on y 0', async () => {
    for (const part of ['hand', 'foot']) expect(ends(await made({ part })), part).toHaveLength(0)
    for (const part of ['head', 'figure', 'hand']) {
      const { points } = await made({ part })
      let low = Infinity
      for (let i = 1; i < points.length; i += 3) low = Math.min(low, points[i])
      expect(Math.abs(low), part).toBeLessThan(0.006)
    }
  })

  it('is always the same for the same words, and another one for others', async () => {
    const words = { age: 70, folds: { smile: 1.5 }, moles: 5, uneven: 0.6, detail: 2 }
    expect(pointsOf(await made(words))).toEqual(pointsOf(await made(words)))
    expect(pointsOf(await made({ ...words, seed: 2 }))).not.toEqual(pointsOf(await made(words)))
  })

  it('holds its head upright, however uneven it is and however long its neck', async () => {
    await human()
    const tilt = (form) => { const { left, right } = formed(all({ uneven: 1, seed: 3, form })).eyes; return left.middle[1] - right.middle[1] } // prettier-ignore
    for (const form of [{ 'neck long': 1 }, { 'neck back': 1, 'neck long': 0.8 }, { 'head tall': 1 }, { 'body long': 1 }]) expect(Math.abs(tilt(form) - tilt(null)), Object.keys(form)[0]).toBeLessThan(5e-4)
  })

  it('is as its forms and its face say, also far beyond what people have', async () => {
    const plain = await made()
    for (const form of [{ 'nose long': 1 }, { 'ears drawn out': 2 }, { 'chin drawn out': 1 }, { 'skull long': 1 }]) expect(pointsOf(await made({ form })), Object.keys(form)[0]).not.toEqual(pointsOf(plain))
    expect(sizeOf(await made({ form: { 'ears drawn out': 2 } }))[0]).toBeGreaterThan(sizeOf(plain)[0] * 1.5)
    for (const face of Object.keys(DOES)) expect(pointsOf(await made({ face: { [face]: 1 } })), face).not.toEqual(pointsOf(plain))
  })

  it('a nose that is drawn out or down takes its nostrils along, but not as far as its tip', async () => {
    await human()
    const at = (form) => placesOf(all({ part: 'head', form }))
    const plain = at(null)
    for (const name of ['nose drawn out', 'nose drawn down']) {
      const drawn = at({ [name]: 1.5 })
      const far = (place) => Math.hypot(...drawn[place].at.map((n, k) => n - plain[place].at[k]))
      expect(far('tip of the nose'), name).toBeGreaterThan(0.025)
      expect(far('left nostril') / far('tip of the nose'), name).toBeGreaterThan(0.25)
      expect(far('left nostril') / far('tip of the nose'), name).toBeLessThan(0.75)
    }
  })

  it('has its folds and its moles as marks, which a skin paints', async () => {
    const { marks } = await made({ part: 'head', detail: 2, age: 80, moles: 12 })
    for (const name of ['folds', 'moles']) expect(marks[name].filter((n) => n > 0.5).length, name).toBeGreaterThan(20)
    expect((await made({ part: 'head', detail: 1, age: 80, moles: 12 })).marks.folds).toBeUndefined()
  })

  it('every form that it has moves something', async () => {
    await human()
    const moved = (more) => formed(all({ part: 'figure', ...more })).skin.reduce((sum, n, i) => sum + Math.abs(n - plain[i]), 0)
    const plain = formed(all({ part: 'figure' })).skin
    for (const form of Object.keys(FORMS)) expect(moved({ form: { [form]: 1 } }), form).toBeGreaterThan(0.001)
  })

  it('a figure wears a plain suit of another material, and a head has none', async () => {
    const taken = take(sceneOf([]), { objects: [{ name: 'Ann', shape: 'person', part: 'figure' }, { name: 'Bo', shape: 'person' }] }, { strict: true })
    expect(taken.scene.objects[0].pieces).toEqual({ suit: 'cloth' })
    expect(taken.scene.materials.cloth).toBeTruthy()
    expect(taken.scene.objects[1].pieces).toBeUndefined()
    const body = await made({ part: 'figure', detail: 1, pieces: { suit: 'cloth' } })
    const worn = body.looks.filter((name) => name === 'cloth').length / body.faces.length
    expect(worn).toBeGreaterThan(0.1)
    expect(worn).toBeLessThan(0.5)
    expect(body.uvs).toHaveLength(body.faces.length)
    expect(body.tags).toHaveLength(body.faces.length)
  })

  it('lies on a picture in few pieces, its face in one, and no face of it is turned or lies outside', async () => {
    for (const more of [{ part: 'head' }, { part: 'head', age: 85, form: { 'nose hooked': 1, 'ears drawn out': 1.6, 'chin drawn out': 0.6 }, face: { grin: 1 } }, { part: 'hand' }]) {
      const body = await made(more)
      const of = sheetsOf(body)
      expect(new Set(of).size, more.part).toBeLessThanOrEqual(24)
      expect(body.uvs.flat().every((n) => n >= 0 && n <= 1)).toBe(true)
      const areas = body.uvs.map(areaOn)
      expect(areas.filter((n) => n < -1e-9)).toHaveLength(0)
      expect(areas.reduce((sum, n) => sum + n, 0), more.part).toBeGreaterThan(0.4)
      if (more.part !== 'head') continue
      // What looks to the front between the eyes and the chin is of one piece.
      const { looks, middles } = netOf(body)
      const { left, right } = formed(all(more)).eyes
      const low = sizeOf(body)[1]
      const front = of.filter((_, f) => looks[f][2] > 0.75 && Math.abs(middles[f][0]) < (left.middle[0] - right.middle[0]) * 0.4 && middles[f][1] > low * 0.45 && middles[f][1] < low * 0.9 && middles[f][2] > 0)
      const most = Math.max(...[...new Set(front)].map((one) => front.filter((n) => n === one).length))
      expect(most / front.length).toBeGreaterThan(0.85)
    }
  })

  it('takes names as people write them, and says which are near where there is none', () => {
    const form = (value) => read(fields.form, value)
    expect(form({ 'Nose-Long': 0.5 })).toEqual({ 'nose long': 0.5 })
    expect(() => form({ 'nose longer': 0.5 })).toThrow(/nose longer is none of them: near to it are .*nose long/)
    expect(() => form({ 'nose long': 9 })).toThrow(/from -4 to 4/)
    expect(() => form('long')).toThrow(/an object such as/)
  })
})

describe('the places of a person', () => {
  it('are on its left where x is above 0, and where they are whatever its form is', async () => {
    await human()
    const plain = placesOf(all())
    expect(plain['left brow'].at[0]).toBeGreaterThan(0.01)
    expect(plain['right brow'].at[0]).toBeCloseTo(-plain['left brow'].at[0], 3)
    expect(plain['tip of the nose'].at[1]).toBeLessThan(plain['forehead'].at[1])
    expect(plain['tip of the nose'].out[2]).toBeGreaterThan(0.5)
    expect(placesOf(all({ form: { 'nose drawn out': 2 } }))['tip of the nose'].at[2]).toBeGreaterThan(plain['tip of the nose'].at[2] + 0.01)
    expect(plain['left palm']).toBeUndefined()
    expect(placesOf(all({ part: 'hand' }))['tip of the nose']).toBeUndefined()
  })

  it('are told in the scene, wherever the person stands and however it is turned', async () => {
    const scene = sceneOf([{ name: 'Stand', position: [1, 0, 0], rotation: [0, 90, 0], children: [{ name: 'Ann', shape: 'person', detail: 0, uneven: 0 }] }])
    const space = new Space(scene, await built(scene))
    const nose = space.spot('tip of the nose', 'Ann')
    expect(nose.at[0]).toBeGreaterThan(1.1) // it looks to the right now
    expect(nose.out[0]).toBeGreaterThan(0.5)
    expect(space.spot('Tip of Nose').at).toEqual(nose.at)
    expect(space.spot('the left eyebrow').at).toEqual(space.spot('left brow').at)
    expect(space.spot('inner corner of the left eye').at).toEqual(space.spot('left inner corner of the eye').at)
    expect(() => space.spot('brow')).toThrow(/near to it are .*left brow/)
  })

  it('are asked for by whose they are where there are several persons, and there are none on a box', async () => {
    const scene = sceneOf([{ name: 'Ann', shape: 'person', detail: 0 }, { name: 'Bo', shape: 'person', detail: 0, position: [1, 0, 0] }, { name: 'Box', shape: 'box' }]) // prettier-ignore
    const space = new Space(scene, await built(scene))
    expect(() => space.spot('chin')).toThrow(/Ann and Bo: say of which/)
    expect(space.spot('chin of Bo').at[0]).toBeCloseTo(1, 2)
    expect(space.spot('chin', 'Ann').at[0]).toBeCloseTo(0, 2)
    expect(() => space.spot('chin', 'Box')).toThrow(/only a person/)
  })
})

describe('eyes and teeth', () => {
  const ANN = { name: 'Ann', shape: 'person', detail: 0, uneven: 0 }
  it('lie in the head of their person, and go where it goes', async () => {
    const scene = sceneOf([{ ...ANN, position: [2, 1, 0] }, { name: 'Eyes', shape: 'eyes', of: 'Ann', detail: 0 }, { name: 'Teeth', shape: 'teeth', of: 'Ann', detail: 0 }]) // prettier-ignore
    const space = new Space(scene, await built(scene))
    const [head, eyes, teeth] = ['Ann', 'Eyes', 'Teeth'].map((name) => space.around([name]))
    for (const inner of [eyes, teeth]) for (const k of [0, 1, 2]) expect(inner.min[k] > head.min[k] && inner.max[k] < head.max[k]).toBe(true) // prettier-ignore
    expect(eyes.min[1]).toBeGreaterThan(teeth.max[1])
    expect((eyes.min[0] + eyes.max[0]) / 2).toBeCloseTo(2, 3)
  })

  it('say so where the person is none, and one eye alone needs nobody', async () => {
    const scene = sceneOf([{ name: 'Box', shape: 'box' }, { name: 'Eyes', shape: 'eyes', of: 'Box' }])
    const builder = await built(scene)
    expect(builder.of(scene.objects[1], scene).error).toMatch(/Box is no person/)
    const { made: eye } = await one({ name: 'Eye', shape: 'eyes', size: 0.1, detail: 0 })
    expect(eye.box.max[0] - eye.box.min[0]).toBeCloseTo(0.1, 2)
  })

  it('the rows of teeth are as narrow as hollow cheeks leave them room, or as somebody says', async () => {
    await human()
    const wide = (person, more) => Math.max(...SHAPES.teeth.make({ ...filled(SHAPES.teeth.fields, { detail: 0, ...more }), person: all(person) }).points.filter((_, i) => i % 3 === 0))
    const gaunt = { form: { 'mouth wide': 1.9, 'jaw bones': 1, 'cheeks full': -0.8, 'head wide': 0.6, 'mouth high': -1.2 }, face: { grin: 0.8 }, weight: -0.6 }
    expect(wide({})).toBeCloseTo(0.0379, 3)
    expect(wide(gaunt)).toBeLessThan(wide(gaunt, { wide: 1.3 }) * 0.8)
  })

  it('an eye lies in the shadow of its lids and has wet rims, and one alone has neither', async () => {
    await human()
    const eyes = (more) => SHAPES.eyes.make({ ...filled(SHAPES.eyes.fields, { detail: 1 }), person: all(more) })
    const has = ({ faces, tags }, tag) => [...new Set(faces.filter((_, f) => tags[f][0] === tag).flat())]
    const light = ({ colours }, i) => colours[i * 3 + 1]
    const open = eyes({})
    const alone = SHAPES.eyes.make(filled(SHAPES.eyes.fields, { detail: 1 }))
    expect(has(alone, 'rims')).toEqual([])
    const [{ left }, down] = [formed(all()).eyes, downOf(all())]
    // The rims touch the eye, or stand out of it by a tenth of it at the most.
    for (const i of has(open, 'rims').filter((i) => open.points[i * 3] > 0)) {
      const far = Math.hypot(...[0, 1, 2].map((k) => open.points[i * 3 + k] - (left.middle[k] - (k === 1 ? down : 0)))) / left.radius
      expect(far).toBeGreaterThan(0.98)
      expect(far).toBeLessThan(1.15)
    }
    // Of the iris, what lies right under the upper lid is darker than what lies low in the opening.
    const iris = has(open, 'iris').filter((i) => open.points[i * 3] > 0).sort((a, b) => open.points[a * 3 + 1] - open.points[b * 3 + 1])
    const mean = (list) => list.reduce((sum, i) => sum + light(open, i), 0) / list.length
    const [low, high] = [iris.slice(iris.length * 0.2, iris.length * 0.45), iris.slice(-iris.length * 0.25)]
    expect(mean(high)).toBeLessThan(mean(low) * 0.5)
    for (const i of has(open, 'pupil')) expect(light(open, i)).toBeLessThan(0.15)
    // One that is shut has no opening, and is made all the same.
    expect(has(eyes({ face: { 'eyes shut': 1 } }), 'white').length).toBeGreaterThan(100)
  })

  it('pointed teeth end in a point, and are not one like another', async () => {
    await human()
    const [rows, round] = [7, 14] // of a tooth, with detail 1
    const { points } = SHAPES.teeth.make({ ...filled(SHAPES.teeth.fields, { detail: 1, pointed: 1, uneven: 0.7, missing: 0, tongue: false }), person: all() })
    const many = (rows + 1) * round + 1
    const at = (n) => [0, 1, 2].map((k) => points[n * 3 + k])
    const far = (a, b) => Math.hypot(...a.map((n, k) => n - b[k]))
    const teeth = Array.from({ length: 14 }, (_, n) => {
      const ring = (row) => far(at(n * many + row * round), at(n * many + row * round + round / 2))
      return { tip: ring(rows) / ring(2), long: far(at(n * many), at((n + 1) * many - 1)) }
    })
    for (const { tip } of teeth) expect(tip).toBeLessThan(0.15)
    const long = teeth.map((one) => one.long).sort((a, b) => a - b)
    expect(long.at(-1) / long[0]).toBeGreaterThan(1.5)
  })

  it('teeth and gums know where one comes out of the other, so that what settles there is painted there alone', async () => {
    await human()
    const { points, marks: { roots }, faces, tags } = SHAPES.teeth.make({ ...filled(SHAPES.teeth.fields, { detail: 1, missing: 0, tongue: true }), person: all() }) // prettier-ignore
    expect(roots.length).toBe(points.length / 3)
    const of = (tag) => [...new Set(faces.filter((_, i) => tags[i][0] === tag).flat())].map((n) => roots[n])
    for (const tag of ['teeth', 'gums']) expect([Math.min(...of(tag)), Math.max(...of(tag)) > 0.9], tag).toEqual([0, true])
    expect(Math.max(...of('tongue'))).toBe(0)
  })

  it('the check says what does nothing for them, and where teeth stick out of a face', async () => {
    const said = async (more) => {
      const scene = sceneOf([{ ...ANN, face: { 'mouth open': 1 } }, { name: 'Teeth', shape: 'teeth', of: 'Ann', detail: 0, ...more }])
      return check(scene, await built(scene)).filter(({ kind }) => kind === 'inside').map(({ say }) => say).join(' ')
    }
    expect(await said({})).toBe('')
    expect(await said({ scale: 0.8 })).toMatch(/The scale of Teeth does nothing: .* wide says how wide the rows are/)
    expect(await said({ modifiers: [{ kind: 'move', select: 'all', size: [1.8, 1, 1] }] })).toMatch(/Teeth stick out through the cheeks of Ann, at \[.*say wide 0\.\d+/)
  })

  it('the check names gums that came through a lip, and no gums that only show in an open mouth', async () => {
    const said = async (ann, more = {}) => {
      const scene = sceneOf([{ ...ANN, detail: 1, ...ann }, { name: 'Teeth', shape: 'teeth', of: 'Ann', detail: 0, ...more }])
      return check(scene, await built(scene)).filter(({ kind }) => kind === 'inside').map(({ say }) => say).join(' ')
    }
    for (const face of [{ 'mouth open': 1 }, { grin: 1 }, { 'lips apart': 1, sneer: 1 }, {}]) expect(await said({ face }), JSON.stringify(face)).toBe('')
    // Under thin lips the rows go back, as far as they can.
    const thin = { 'mouth wide': 2, 'upper lip full': -0.8, 'cheeks full': -0.9 }
    expect(await said({ form: thin, face: { grin: 0.8, sneer: 0.3, 'lips apart': 0.4 } })).toBe('')
    expect(await said({ form: thin, face: { 'mouth open': 1 } }, { detail: 1 })).toMatch(/Teeth stick out through a lip of Ann, at \[/)
    expect(await said({}, { position: [0, 0, 0.01] })).toMatch(/The position of Teeth does nothing/)
  })

  it('the list of what a model wants names a head without eyes, and an open mouth without teeth', async () => {
    const wants = async (objects) => {
      const scene = sceneOf(objects)
      return wantsOf(scene, await built(scene)).filter(({ kind }) => kind === 'living').map(({ say }) => say).join('\n')
    }
    const form = { 'nose long': 1, 'chin out': 1, 'ears large': 1 }
    const open = await wants([{ ...ANN, form, face: { 'mouth open': 1 } }])
    expect(open).toMatch(/no eyes behind its lids/)
    expect(open).toMatch(/open and empty/)
    expect(await wants([{ ...ANN, form }, { name: 'Eyes', shape: 'eyes', of: 'Ann', detail: 0 }])).toBe('')
    expect(await wants([{ ...ANN, form: { 'nose long': 1 } }])).toMatch(/features of nobody/)
  })

  it('nothing is said of bevels, seams or bolts where all there is is somebody', async () => {
    const scene = sceneOf([{ ...ANN, form: { 'nose long': 1, 'chin out': 1, 'ears large': 1 } }, { name: 'Eyes', shape: 'eyes', of: 'Ann', detail: 0 }])
    const said = wantsOf(scene, await built(scene))
    expect(said.filter(({ kind }) => kind === 'knife' || kind === 'coarse').map(({ say }) => say)).toEqual([])
  })
})

describe('a person in a game', () => {
  it('has a light version with its own places, and no more triangles than were asked for', async () => {
    const high = { name: 'Ann high', shape: 'person', form: { 'ears drawn out': 1.5 }, hidden: true, high: true }
    const scene = sceneOf([high, { name: 'Ann', shape: 'mesh', modifiers: [{ kind: 'lighter', over: 'Ann high', triangles: 3000 }] }])
    const made = (await built(scene)).of(scene.objects[1], scene)
    expect(made.error).toBeUndefined()
    const count = made.mesh.index.length / 3
    expect(count).toBeLessThanOrEqual(3000)
    expect(count).toBeGreaterThan(1500)
    const full = (await one({ ...high, hidden: undefined })).made.box
    for (const k of [0, 1, 2]) expect(Math.abs(made.box.max[k] - full.max[k])).toBeLessThan(0.004)
  })

  it('has what was sculpted in its light version, in the rows of faces that the head begins with and with the same few pieces on its picture', async () => {
    const brow = [0.03, 0.2, 0.14]
    const strokes = [{ brush: 'clay', at: brow, radius: 0.03, height: 0.01, mirror: ['x'] }, { brush: 'crease', path: [[0, 0.24, 0.1], [0, 0.22, 0.13]], radius: 0.012, detail: 0.002 }]
    const high = { name: 'Ann high', shape: 'person', detail: 1, hidden: true, high: true, modifiers: [{ kind: 'sculpt', strokes }] }
    const scene = sceneOf([high, { name: 'Ann', shape: 'mesh', modifiers: [{ kind: 'lighter', over: 'Ann high', triangles: 9200 }] }])
    const light = (await built(scene)).of(scene.objects[1], scene)
    expect(light.error).toBeUndefined()
    const told = light.packed.told.find((one) => one.how)
    expect(told.how).toBe('parts')
    expect(told.islands).toBeLessThanOrEqual(24)
    // As many rows as a plain one has, whatever the strokes cut finer, and no point of the clay, which is 10 mm high, is missed by it.
    expect(light.mesh.index.length / 3).toBe((await made()).faces.reduce((sum, face) => sum + face.length - 2, 0))
    expect(told.most).toBeLessThan(0.006)
  })

  it('is thinned as anything else where it was cut, as the plain head has no such faces', () => {
    const level = (modifiers) => anewOf({ name: 'Ann', shape: 'person', detail: 2, modifiers }, { level: 1, sizeOf: () => 0.3, long: 0.3 })
    expect(level([{ kind: 'sculpt', strokes: [] }, { kind: 'tag', name: 'Ear', select: 'all' }])).toMatchObject({ lies: true })
    expect(level([{ kind: 'boolean', with: 'Knife' }]).lies).toBeUndefined()
    expect(level([{ kind: 'delete', select: 'all' }]).lies).toBeUndefined()
  })

  it('is red in its mouth up to the lips, whose own red ends a little way behind them', async () => {
    const { points, marks: { mouth, lips }, faces } = await made({ part: 'head', detail: 1 })
    const wide = Math.max(...Array.from(lips, (n, i) => (n > 0.5 ? points[i * 3] : 0)))
    const beside = faces.flatMap((face) => face.flatMap((i, k) => [[i, face[(k + 1) % face.length]], [face[(k + 1) % face.length], i]]))
    const out = beside.filter(([i, j]) => mouth[i] > 0.5 && mouth[j] <= 0.5 && Math.abs(points[j * 3]) < wide * 0.6)
    expect(out.length).toBeGreaterThan(10)
    expect(out.filter(([, j]) => lips[j] < 0.5)).toEqual([])
    expect(Array.from(mouth).filter((n, i) => n > 0.9 && lips[i] > 0.9)).toEqual([])
  })

  it('keeps in its .glb what light does in its skin, and has it again when it comes back in', async () => {
    const scene = sceneOf([{ name: 'Ann', shape: 'person', detail: 0, material: 'skin' }], { materials: { skin: { color: '#d9a07e', roughness: 0.5, scattering: 0.6, scatterColor: '#4aa832' } } })
    const file = glbOf(scene, await built(scene))
    const { materials, extensionsUsed, extensionsRequired = [] } = JSON.parse(new TextDecoder().decode(file.subarray(20, 20 + new DataView(file.buffer).getUint32(12, true))))
    expect(materials[0].extensions.KHR_materials_diffuse_transmission.diffuseTransmissionFactor).toBeCloseTo(0.21, 3)
    expect(extensionsUsed).toContain('KHR_materials_diffuse_transmission')
    expect(extensionsRequired).not.toContain('KHR_materials_diffuse_transmission')
    const shelf = new Shelf(async () => file)
    const { materials: back } = apart(await shelf.open('assets/ann.glb'), 'assets/ann.glb', { dress: true })
    expect(Object.values(back)).toMatchObject([{ scattering: 0.6, scatterColor: '#4aa832' }])
  })
})

describe('a person by hand', () => {
  it('comes with eyes, beside what is there, and as one step', async () => {
    const { studio, rest } = await opened([{ name: 'Box', shape: 'box', size: [1, 1, 1] }])
    for (let i = 0; i < 2; i++) {
      addPerson(studio, 'head')
      await studio.builder.ready(studio.scene)
      studio.stage.flight = null // it goes by the clock of the page, and the pictures of a test have one of their own
      await rest()
    }
    const [box, first, eyes, second, others] = studio.scene.objects
    expect([box.name, first.name, eyes.of, second.name, others.of]).toEqual(['Box', 'Head', 'Head', 'Head 2', 'Head 2'])
    expect(first.position[0]).toBeGreaterThan(0.55)
    expect(second.position[0]).toBeGreaterThan(first.position[0] + 0.15)
    for (const own of [eyes, others]) expect(studio.builder.of(own, studio.scene).error).toBeUndefined()
    await studio.back()
    expect(studio.scene.objects.map(({ name }) => name)).toEqual(['Box', 'Head', 'Eyes of head'])
  })

  it('has a slider for each form that it has, and a menu of no more than a hundred for another', async () => {
    const { studio, bridge } = await opened([{ name: 'Ann', shape: 'person', detail: 0, form: { 'nose long': 0.4 } }])
    studio.pick(['Ann'])
    const el = document.createElement('div')
    document.body.append(el)
    const inspector = new Inspector(studio, el, { of: () => '' }, { more() {}, rename() {} })
    studio.draw = () => inspector.draw()
    studio.draw()
    const button = (name) => [...el.querySelectorAll('button')].find((one_) => (one_.getAttribute('aria-label') ?? one_.textContent).trim() === name)
    expect(button('Without nose long')).toBeTruthy()
    const menus = []
    bridge.menu = (_, list) => void menus.push(list)
    button('Add to form').click()
    for (const { run } of menus[0]) run()
    expect(menus.every((list) => list.length <= 100)).toBe(true)
    expect(menus.slice(1).flat()).toHaveLength(Object.keys(FORMS).length - 1)
    menus.slice(1).flat().find(({ title }) => title === 'Chin out').run() // prettier-ignore
    expect(studio.scene.objects[0].form).toEqual({ 'nose long': 0.4, 'chin out': 0.5 })
    studio.draw()
    button('Without nose long').click()
    expect(studio.scene.objects[0].form).toEqual({ 'chin out': 0.5 })
  })
})

describe('the tools on a person', () => {
  const files = { 'models/ann/scene.json': JSON.stringify({ forge_model: 1, objects: [{ name: 'Ann', shape: 'person', detail: 1, uneven: 0 }, { name: 'Ring', shape: 'torus', radius: 0.01, tube: 0.002 }] }) } // prettier-ignore
  const lab = () => {
    const own = project(files)
    serve(own)
    const tools = toolsOf(deskOf({ worker }), { picture: vi.fn(), starter: vi.fn(), shown: vi.fn() })
    return { ...own, call: (name, input) => tools[name]({ model: 'ann', look: false, ...input }, { ...own.bridge, by: 'Claude Code' }) }
  }

  it('a change of some of its forms leaves the others, its face and its folds too, and null takes one away', async () => {
    const { call, scene } = lab()
    const ann = () => scene('ann').objects[0]
    await call('change', { objects: [{ name: 'Ann', form: { 'nose long': 1, 'ears large': 0.5 }, face: { smile: 0.6 }, folds: { forehead: 1 } }] })
    await call('change', { objects: [{ name: 'Ann', form: { 'nose long': 0.4, 'chin tall': 0.2 }, face: { sneer: 0.3 }, folds: { smile: 2 } }] })
    expect(ann()).toMatchObject({ form: { 'nose long': 0.4, 'ears large': 0.5, 'chin tall': 0.2 }, face: { smile: 0.6, sneer: 0.3 }, folds: { forehead: 1, smile: 2 } })
    await call('change', { objects: [{ name: 'Ann', form: { 'ears large': null }, face: { smile: null, sneer: null }, folds: null }] })
    expect(ann().form).toEqual({ 'nose long': 0.4, 'chin tall': 0.2 })
    expect(ann()).not.toHaveProperty('face')
    expect(ann()).not.toHaveProperty('folds')
  })

  it('a change of some of its pieces leaves the others, and null takes one away', async () => {
    const { call, scene } = lab()
    await call('add', { objects: [{ name: 'Eyes', shape: 'eyes', of: 'Ann', detail: 0, pieces: { iris: 'Gold', white: 'Ivory' } }], materials: { Gold: { color: '#ffcc00' }, Ivory: { color: '#eeeecc' } } })
    await call('change', { objects: [{ name: 'Eyes', pieces: { pupil: 'Gold' } }] })
    expect(scene('ann').objects.at(-1).pieces).toMatchObject({ iris: 'Gold', white: 'Ivory', pupil: 'Gold' })
    await call('change', { objects: [{ name: 'Eyes', pieces: { white: null } }] })
    expect(scene('ann').objects.at(-1).pieces).not.toHaveProperty('white')
  })

  it('take the name of a place, and write down where it is', async () => {
    const { call, scene } = lab()
    await call('sculpt', { object: 'Ann', strokes: [{ brush: 'clay', path: ['left inner brow', 'left brow', 'left outer brow'], radius: 0.012, mirror: ['x'] }] })
    const [{ strokes }] = scene('ann').objects[0].modifiers
    expect(strokes[0].path).toHaveLength(3)
    for (const place of strokes[0].path) expect(place.every(Number.isFinite) && place[0] > 0).toBe(true)
    expect(await call('probe', { object: 'Ann', asks: [{ at: 'left cheekbone' }] })).toMatch(/near its left cheekbone/)
    await call('attach', { objects: ['Ring'], onto: 'Ann', at: 'left lobe of the ear' })
    expect(scene('ann').objects[1].position[0]).toBeGreaterThan(0.05)
    await expect(call('sculpt', { object: 'Ann', strokes: [{ brush: 'clay', at: 'left wheel', radius: 0.01 }] })).rejects.toThrow(/left wheel is none of them/)
  })
})
