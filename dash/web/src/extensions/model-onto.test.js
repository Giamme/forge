// What is set on the surface of a body: on which side, in which pattern, and how it sits on what is round or folded.
import { describe, expect, it } from 'vitest'
import { liftOnto, setAll, setOnto } from '../../../extensions/model/ai/onto.js'
import { take } from '../../../extensions/model/doc/take.js'
import { built, sceneOf } from './model-kit.js'

const near = (list, others, digits = 3) => list.forEach((n, i) => expect(n, `${list} and ${others}`).toBeCloseTo(others[i], digits))
const at = (scene, name) => {
  const go = (list) => list.reduce((found, one) => found ?? (one.name === name ? one : go(one.children ?? [])), undefined)
  return go(scene.objects)
}
const WALL = { name: 'Wall', shape: 'box', size: [1, 0.6, 0.2], position: [0, 0.3, 0] }
const PLATE = { name: 'Plate', shape: 'box', size: [0.1, 0.06, 0.01] }
async function set(objects, names, how) {
  const scene = sceneOf(objects)
  return setOnto(scene, await built(scene), names, how)
}

describe('on a surface', () => {
  it('a thing stands in the middle of a side, turned the way that it looks', async () => {
    const { scene, notes } = await set([WALL, PLATE], ['Plate'], { object: 'Wall', foot: 'back' })
    near(at(scene, 'Plate').position, [0, 0.3, 0.105])
    near(at(scene, 'Plate').rotation ?? [0, 0, 0], [0, 0, 0])
    expect(notes).toEqual(['Plate: one place on the front of Wall.'])
    const other = await set([WALL, PLATE], ['Plate'], { object: 'Wall', side: 'right', foot: 'back' })
    near(at(other.scene, 'Plate').position, [0.505, 0.3, 0])
    near(at(other.scene, 'Plate').rotation, [0, 90, 0])
  })

  it('one goes to every place of a pattern, as copies, and several are dealt out', async () => {
    const { scene } = await set([WALL, PLATE], ['Plate'], { object: 'Wall', pattern: 'corners', inset: 0.1, foot: 'back' })
    const { position, repeat } = at(scene, 'Plate')
    expect(repeat.places).toHaveLength(4)
    near([Math.abs(position[0]), position[2]], [0.4, 0.105])
    const row = await set([WALL, PLATE, { ...PLATE, name: 'Other' }], ['Plate', 'Other'], { object: 'Wall', pattern: 'row', inset: 0.2, foot: 'back' })
    near([at(row.scene, 'Plate').position[0], at(row.scene, 'Other').position[0]], [-0.3, 0.3])
  })

  it('stands on a rib beside which it lies as flat as on the wall, and says where it has nothing under it', async () => {
    const wall = [WALL, { name: 'Rib', shape: 'box', size: [0.02, 0.6, 0.02], position: [0.03, 0.3, 0.11] }]
    const { scene } = await set([{ name: 'All', children: wall }, PLATE], ['Plate'], { object: 'All', at: [[0, 0]], foot: 'back' })
    near(at(scene, 'Plate').rotation ?? [0, 0, 0], [0, 0, 0])
    const edge = await set([WALL, PLATE], ['Plate'], { object: 'Wall', at: [[0.48, 0]], foot: 'back' })
    expect(edge.notes.join(' ')).toContain('over an edge or a step')
  })

  it('lies on the flat face beside a rounded edge, where somebody meets the edge', async () => {
    const wall = [{ ...WALL, bevel: 0.01, bevelSteps: 3 }]
    for (const [y, z, turn] of [[0.5955, 0.0955, 0], [0.5995, 0.092, -90]]) { // prettier-ignore
      const { scene } = await set([...wall, PLATE], ['Plate'], { object: 'Wall', at: [[0.1, y, z]], foot: 'back' })
      near(at(scene, 'Plate').rotation ?? [0, 0, 0], [turn, 0, 0], 1)
      near([at(scene, 'Plate').position[turn ? 1 : 2]], [turn ? 0.605 : 0.105])
    }
  })

  it('takes the mean way of a folded side, and not that of the one spot that it meets', async () => {
    // A sheet in waves of 4 cm: in the middle of a slope it looks 30 degrees and more to the side.
    const line = Array.from({ length: 81 }, (_, i) => [-0.4 + i * 0.01, 0.05 + Math.sin(((-0.4 + i * 0.01) / 0.04) * 2 * Math.PI) * 0.004])
    const waves = { name: 'Waves', shape: 'extrude', points: [[-0.4, -0.05], [0.4, -0.05], ...line.toReversed()], depth: 0.4 }
    const { scene } = await set([waves, PLATE], ['Plate'], { object: 'Waves', side: 'top', foot: 'back' })
    const [x, y, z] = at(scene, 'Plate').rotation
    near([Math.abs(x), Math.hypot(y, z) < 6 ? 0 : Math.hypot(y, z)], [90, 0], 0)
  })

  it('is said on the thing itself as well, by what it is called', async () => {
    const { objects, sets } = liftOnto([{ ...PLATE, onto: { object: 'Wall', side: 'back' } }])
    const made = take(sceneOf([WALL]), { objects })
    const { scene } = setAll(made.scene, await built(made.scene), made, sets)
    near(at(scene, 'Plate').position.slice(1), [0.3, -0.105])
  })

  it('fails with what is wrong', async () => {
    await expect(set([WALL, PLATE], ['Plate'], { object: 'Wal' })).rejects.toThrow(/Wal/)
    await expect(set([WALL, PLATE], ['Wall'], { object: 'Wall' })).rejects.toThrow('cannot stand on Wall')
    await expect(set([WALL, PLATE], ['Plate'], { object: 'Wall', side: 'front', pattern: 'corners', inset: 0.5 })).rejects.toThrow('leaves nothing of a side')
  })
}) // prettier-ignore
