// What Model finds out about a model without a picture: how far bodies are from one another and where one meets the
// other, set against sums done by hand; each thing that the check tells, once where it is so and not where it only
// nearly is; and the starters, of which it has nothing to say.
import { readFileSync, readdirSync } from 'node:fs'
import { join } from 'node:path'
import { describe, expect, it } from 'vitest'
import { bodies, check, fresh } from '../../../extensions/model/doc/check.js'
import { readScene } from '../../../extensions/model/doc/scene.js'
import { placed } from '../../../extensions/model/geo/build.js'
import { Skin, gapOf, until } from '../../../extensions/model/geo/near.js'
import { built, sceneOf } from './model-kit.js'

// skins are those of all bodies of a scene, by their names.
async function skins(objects) {
  const scene = sceneOf(objects)
  const builder = await built(scene)
  return Object.fromEntries(placed(scene, builder).map(({ object, matrix, made }) => [object.name, new Skin(made.mesh, matrix)]))
}
const box = (name, position, size = [1, 1, 1], more = {}) => ({ name, shape: 'box', size, position, ...more })
const ball = (name, position, radius = 0.5, more = {}) => ({ name, shape: 'sphere', radius, position, detail: 'high', ...more })

describe('how bodies stand to one another', () => {
  it('the gap is that between their nearest places, whichever of their parts those are', async () => {
    const s = await skins([box('A', [0, 0, 0]), box('Face', [2, 0.3, 0]), box('Corner', [2, 2, 2]), box('Edge', [0, 1.5, 1.5]), ball('Ball', [0, 0, 3]), box('Tip', [0, 3, 0], [1, 1, 1], { rotation: [45, 0, 45] })])
    expect(gapOf(s.A, s.Face).far).toBeCloseTo(1, 9)
    const corner = gapOf(s.A, s.Corner)
    expect(corner.far).toBeCloseTo(Math.sqrt(3), 9)
    expect([corner.from, corner.to]).toEqual([[0.5, 0.5, 0.5], [1.5, 1.5, 1.5]])
    expect(gapOf(s.A, s.Edge).far).toBeCloseTo(Math.SQRT1_2, 9)
    expect(gapOf(s.A, s.Ball).far).toBeCloseTo(2, 2)
    // Of what is round and far apart it is good enough to know it about.
    const [far, about] = [gapOf(s.Ball, s.Corner), gapOf(s.Ball, s.Corner, { looks: 100 })].map((gap) => gap.far)
    expect(about).toBeGreaterThanOrEqual(far)
    expect(about).toBeLessThan(far * 1.031)
    // The lowest corner of a cube that is turned about two of its sides.
    expect(gapOf(s.A, s.Tip).far).toBeCloseTo(3 - 0.5 * (Math.SQRT1_2 + 1) - 0.5, 9)
  })

  it('is nothing where they touch or run into one another, and is not looked for past what matters', async () => {
    const s = await skins([box('A', [0, 0, 0]), box('On', [0, 1, 0]), box('Through', [0.7, 0.2, 0.1], [1, 0.1, 0.1]), box('Off', [3, 0, 0])])
    expect(gapOf(s.A, s.On).far).toBe(0)
    expect(gapOf(s.A, s.Through).far).toBe(0)
    expect(gapOf(s.A, s.Off, { most: 1.9 })).toBeNull()
    expect(gapOf(s.A, s.Off, { most: 2.1 }).far).toBeCloseTo(2, 9)
  })

  it('a point is in a body or not, also in a ring and in a cup', async () => {
    const s = await skins([ball('Ball', [0, 0, 0]), { name: 'Ring', shape: 'torus', radius: 1, tube: 0.2 }, { name: 'Cup', shape: 'lathe', profile: [[0, 0], [0.5, 0], [0.5, 1]], wall: 0.1 }])
    expect([[0, 0, 0], [0.4, 0, 0], [0.51, 0, 0], [0.45, 0.45, 0]].map((at) => s.Ball.holds(at))).toEqual([true, true, false, false])
    expect([[0, 0, 0], [1, 0, 0], [0, 0, -1.1], [1.21, 0, 0]].map((at) => s.Ring.holds(at))).toEqual([false, true, true, false])
    expect([[0, 0.5, 0], [0.45, 0.5, 0], [0, 0.05, 0]].map((at) => s.Cup.holds(at))).toEqual([false, true, true])
  })

  it('one goes until it meets the other, by a corner, an edge or the round of it', async () => {
    const s = await skins([box('Floor', [0, 0, 0], [4, 1, 4]), box('Cube', [0, 3, 0]), ball('Ball', [0, 3, 0]), box('Tip', [0, 3, 0], [1, 1, 1], { rotation: [45, 0, 0] }), box('Rail', [0, 3, 0], [0.02, 0.02, 3], { rotation: [0, 90, 45] }), box('Ridge', [0, 0, 0], [0.02, 0.02, 3]), box('Aside', [5, 3, 0])])
    expect(until([s.Cube], [s.Floor], 1, false)).toBeCloseTo(2, 6)
    expect(until([s.Ball], [s.Floor], 1, false)).toBeCloseTo(2, 3)
    expect(until([s.Tip], [s.Floor], 1, false)).toBeCloseTo(2.5 - Math.SQRT1_2, 4)
    expect(until([s.Rail], [s.Ridge], 1, false)).toBeCloseTo(2.97, 1)
    expect(until([s.Aside], [s.Floor], 1, false)).toBe(Infinity)
    expect(until([s.Floor], [s.Cube, s.Ball], 1, true)).toBeCloseTo(2, 6)
  })
})

describe('the check', () => {
  const says = async (objects, more = {}) => {
    const { scene } = readScene(JSON.stringify({ forge_model: 1, objects, ...more }))
    return check(scene, await built(scene))
  }
  const table = [box('Top', [0, 0.72, 0], [1, 0.04, 0.6]), box('Leg', [0.45, 0.35, 0.25], [0.04, 0.7, 0.04], { mirror: ['x', 'z'] })]

  it('has nothing to say of what holds together', async () => {
    expect(await says(table)).toEqual([])
    expect(await says([])).toEqual([])
  })

  it('finds a part that ends short, and says how far it is and from what', async () => {
    const found = await says([table[0], { ...table[1], position: [0.45, 0.34, 0.25], size: [0.04, 0.68, 0.04] }])
    expect(found).toEqual([{ kind: 'loose', names: ['Top'], say: 'Top touches nothing else: 0.02 m are between Top and Leg, which is nearest.' }])
    // One copy of four.
    const one = await says([box('Bar', [0, 0.5, 0], [1, 1, 0.1]), box('Knob', [0.45, 0.5, 0.06], [0.05, 0.05, 0.05], { repeat: { count: 3, offset: [-0.6, 0, 0.0] } })])
    expect(one.map(({ say }) => say)).toEqual(['1 of the 3 copies of Knob touches nothing else: 0.225 m are between Knob and Bar, which is nearest.'])
  })

  it('finds what is in the same place, what is shut in, and what flickers', async () => {
    const found = await says(
      [box('Body', [0, 0.5, 0]), box('Again', [0, 0.5, 0]), ball('Heart', [0, 0.5, 0], 0.1), box('Label', [0, 0.5, 0.45], [0.4, 0.4, 0.1], { material: 'Paper' })],
      { materials: { Paper: { color: '#ffffff' } } },
    )
    expect(found.map((one) => one.kind)).toEqual(['twins', 'hidden', 'flicker', 'flicker'])
    expect(found[0].say).toBe('Again is in the very same place as Body: move one of them, or take it away.')
    expect(found[1].say).toMatch(/^Heart lies wholly inside (Body|Again), where nobody sees it\.$/)
    expect(found[2].say).toContain('have a face in the same place, and it flickers between the two')
    // Glass shows what is in it, and a label a millimetre out does not flicker.
    expect(await says([box('Case', [0, 0.5, 0], [1, 1, 1], { material: 'glass' }), ball('Heart', [0, 0.5, 0], 0.1), box('Label', [0, 0.5, 0.451], [0.4, 0.4, 0.1])], { materials: { glass: { transmission: 1 } } })).toEqual([])
  })

  it('says of a light version that is seen with its sculpt that one of them has to hide, and not to move', async () => {
    const parts = { name: 'Frame high', children: [box('Post', [0, 0.5, 0], [0.2, 1, 0.2], { bevel: 0.01 })] }
    const light = box('Frame', [0, 0.5, 0], [0.2, 1, 0.2], { looksOf: ['Frame high'], material: 'Paper' })
    const only = async (more) => (await says([{ ...parts, ...more }, light], { materials: { Paper: { color: '#ffffff' } } })).filter(({ kind }) => kind === 'flicker')
    expect((await only({})).map(({ say }) => say)).toEqual(['Frame is the light version of Post, and both are seen, each in the place of the other: hide Post.'])
    expect(await only({ hidden: true })).toEqual([])
  })

  it('finds what stands in the ground or over it, and a size that nobody means', async () => {
    expect((await says([box('Crate', [0, 0, 0])])).map((one) => one.say)).toEqual(['Crate reaches into the ground, down to -0.5 m. The ground is at 0.'])
    expect((await says([box('Crate', [0, 0.7, 0])])).map((one) => one.say)).toEqual(['All of it hangs 0.2 m over the ground.'])
    expect(await says([box('Crate', [0, 0, 0])], { world: { ground: 'none' } })).toEqual([])
    // A stone is sunk in a little so that it lies well.
    expect(await says([ball('Stone', [0, 0.3, 0])])).toEqual([])
    expect((await says([ball('Stone', [0, 0, 0])])).map((one) => one.kind)).toEqual(['under'])
    expect((await says([box('Moon', [0, 2000, 0], [4000, 4000, 4000])])).map((one) => one.kind)).toEqual(['size'])
  })

  it('finds what is drawn far more finely than it needs', async () => {
    const spring = (more) => [box('Table', [0, -0.5, 0]), { name: 'Spring', shape: 'torus', radius: 0.0062, tube: 0.0014, ...more }]
    const heavy = async (more) => (await says(spring(more), { world: { ground: 'none' } })).filter((one) => one.kind === 'heavy')
    const [one, ...others] = await heavy({ repeat: { count: 16, offset: [0, 0.0028, 0] } })
    expect(one).toEqual({ kind: 'heavy', names: ['Spring'], say: 'Spring alone has 49 thousand triangles, 99 % of all. Where that does not show, detail "low", fewer sides or steps, or wider bumps make them fewer.' })
    expect(others).toEqual([])
    expect(await heavy({ repeat: { count: 16, offset: [0, 0.0028, 0] }, detail: 'low' })).toEqual([])
    const [much] = await heavy({ repeat: { count: 160, offset: [0, 0.0028, 0] } })
    expect(much.names).toEqual(['Spring', 'Table'])
    expect(much.say).toContain('It has 492 thousand triangles')
  }, 30_000)

  it('finds what cannot be made, a group with nothing in it, and a material that nothing has', async () => {
    const found = await says([box('Fine', [0, 0.5, 0]), { name: 'Bad', shape: 'extrude', path: 'M0 0L1 0' }, { name: 'Nothing', children: [] }], { materials: { Spare: { color: '#00ff00' } } })
    expect(found.map((one) => [one.kind, one.names])).toEqual([['broken', ['Bad']], ['empty', ['Nothing']], ['unused', []]])
    expect(found[2].say).toContain('No object is made of the material Spare')
  })

  it('finds a lamp in a body that lets no light out', async () => {
    const shut = [ball('Bulb', [0, 0.5, 0]), { name: 'Light', light: 'point', position: [0, 0.5, 0] }]
    expect((await says(shut)).map((one) => one.say)).toEqual(['Light stands inside Bulb, which lets no light out: move it out, or give Bulb a material that glows or lets light through.'])
    expect(await says([{ ...shut[0], material: 'Glow' }, shut[1]], { materials: { Glow: { color: '#ffffff', emissive: '#ffffff', emissiveIntensity: 2 } } })).toEqual([])
  })

  it('knows what flies from what hangs in the air by mistake', async () => {
    const puff = [...table, ball('Puff', [0, 2, 0], 0.1), { name: 'Bird', position: [0, 3, 0], children: [ball('Body', [0, 0, 0], 0.1), ball('Egg', [0, -0.4, 0], 0.05)] }]
    const go = { length: 1, tracks: { Puff: { scale: [[0, 0], [1, [1, 1, 1]]] }, Bird: { position: [[0, [0, 3, 0]], [0.5, [0, 3.1, 0]], [1, [0, 3, 0]]] } } }
    expect((await says(puff)).flatMap((one) => one.names)).toEqual(['Puff', 'Body', 'Egg'])
    expect(await says(puff, { clips: { go } })).toEqual([])
    expect((await says(puff, { clips: { go: { length: 1, tracks: { Puff: { rotation: [[0, [0, 0, 0]], [1, [0, 360, 0]]] } } } } })).flatMap((one) => one.names)).toEqual(['Puff', 'Body', 'Egg'])
  })

  it('finds a clip that jumps, that moves nothing, or moves what is hidden', async () => {
    const clip = (tracks, more = {}) => ({ clips: { go: { length: 1, tracks, ...more } } })
    const turn = (to) => ({ Top: { rotation: [[0, [0, 0, 0]], [1, [0, to, 0]]] } })
    expect((await says(table, clip(turn(90)))).map((one) => one.say)).toEqual(['Top jumps each time the clip go begins again: end as it began, or have it play once or swing.'])
    expect(await says(table, clip(turn(360)))).toEqual([])
    // One of thirty pictures a second ends one short of the whole turn, and goes on; one that has stopped there does not.
    const film = (to, stops = 1) => clip({ Top: { rotation: [[0, [0, 0, 0], 'linear'], [stops, [0, to, 0]]] } })
    expect(await says(table, film(348))).toEqual([])
    expect(await says(table, film(-348))).toEqual([])
    for (const other of [film(372), film(330), film(348, 0.9)]) expect((await says(table, other)).map((one) => one.kind)).toEqual(['jump'])
    expect(await says(table, clip(turn(90), { play: 'swing' }))).toEqual([])
    // What has gone at the end comes anew: a puff of smoke.
    expect(await says(table, clip({ Top: { position: [[0, [0, 0.72, 0]], [1, [0, 2, 0]]], scale: [[0, [1, 1, 1]], [1, [0, 0, 0]]] } }))).toEqual([])
    expect((await says(table, clip({}))).map((one) => one.say)).toEqual(['Nothing moves in the clip go.'])
    expect((await says([...table, box('Ghost', [0, 3, 0], [1, 1, 1], { hidden: true })], clip({ Ghost: { position: [[0, [0, 3, 0]], [1, [0, 3, 0]]] } }))).map((one) => one.kind)).toEqual(['unseen'])
  })

  it('tells four of a kind by name and the others in one line, and what is new by itself', async () => {
    const crates = Array.from({ length: 7 }, (_, i) => box(`Crate ${i + 1}`, [i * 2, 3, 0]))
    const found = await says([box('Floor', [6, 0.05, 0], [20, 0.1, 2]), ...crates])
    expect(found).toHaveLength(5)
    expect(found.at(-1).say).toBe('3 more parts touch nothing else: Crate 5, Crate 6, Crate 7.')
    const more = await says([box('Floor', [6, 0.05, 0], [20, 0.1, 2]), ...crates.slice(0, 2)])
    const less = await says([box('Floor', [6, 0.05, 0], [20, 0.1, 2]), crates[0]])
    // The first one hangs beside another now, and is still the same fault.
    expect(more[0].say).not.toBe(less[0].say)
    expect(fresh(more, less).flatMap((one) => one.names)).toEqual(['Crate 2'])
  })
})

const STARTERS = join(import.meta.dirname, '../../../extensions/model/starter')
describe('the starters', () => {
  it.each(readdirSync(STARTERS).filter((name) => name.endsWith('.json')))('%s reads without a fault, the check has nothing to say of it, and it is light', async (name) => {
    const { scene, problems } = readScene(readFileSync(join(STARTERS, name), 'utf8'))
    expect(problems).toEqual([])
    expect(Object.keys(scene.clips).length).toBeGreaterThan(0)
    const builder = await built(scene)
    expect(check(scene, builder)).toEqual([])
    // As light as the skill tells an AI to keep a model.
    expect(bodies(scene, builder).reduce((sum, { made }) => sum + made.mesh.index.length / 3, 0)).toBeLessThan(35_000)
  })
})
