// @vitest-environment node
// A body of a million faces, the most that one may have: made of a coarse one, changed, made light for a game, and frozen and
// opened again for a brush to go on. How long that takes in a browser is measured by e2e/million.mjs.
import { describe, expect, it, vi } from 'vitest'
import { filled } from '../../../extensions/model/doc/fields.js'
import { areaOf, closed, cut, finish, pack, volumeOf, weld } from '../../../extensions/model/geo/body.js'
import { begin, bodyOf, stroke } from '../../../extensions/model/geo/brush.js'
import { CHANGES, LARGEST, step } from '../../../extensions/model/geo/change.js'
import { crossingOf, faultsOf } from '../../../extensions/model/geo/faults.js'
import { solidOf } from '../../../extensions/model/geo/remesh.js'
import { rounded } from '../../../extensions/model/geo/rounded.js'
import { SHAPES, shaped } from '../../../extensions/model/geo/shapes.js'
import { meshOf, readFile } from '../../../extensions/model/in/files.js'
import { frozenOf } from '../../../extensions/model/out/glb.js'
import { sceneOf } from './model-kit.js'

vi.setConfig({ testTimeout: 120_000 }) // a machine may be slow or busy

const make = (kind, fields = {}) => shaped(kind, filled(SHAPES[kind].fields, fields))
const said = (kind, fields) => ({ kind, ...filled(CHANGES[kind].fields, fields) })
const then = (of, ...list) => list.reduce((body, [kind, fields]) => step(body, said(kind, fields)), of)
const share = ({ faces }) => faces.filter((face) => face.length === 4).length / faces.length
const [volume, area] = [(of) => volumeOf(finish(of)), (of) => areaOf(finish(of))]
// roundOf is a coarse body as the round one that its normals describe.
const roundOf = (of) => rounded(solidOf(of), 1e-4)

describe('a body of a million faces', () => {
  const coarse = then(make('sphere', { radius: 0.5 }), ['noise', { amount: 0.05, size: 0.4 }])
  let kept
  const million = () => (kept ??= then(coarse, ['remesh', { faces: LARGEST }]))

  it('is made of a coarse one: closed, all of four corners, as large as it was, with no fault', () => {
    const of = million()
    expect(of.faces.length).toBeLessThanOrEqual(LARGEST)
    expect(of.faces.length).toBeGreaterThan(LARGEST * 0.97)
    expect(share(of)).toBe(1)
    expect(closed(of)).toBe(true)
    expect(volume(of) / volume(roundOf(coarse))).toBeCloseTo(1, 2)
    expect(area(of) / area(roundOf(coarse))).toBeCloseTo(1, 2)
    const made = { mesh: finish(of), packed: pack(of) }
    expect(faultsOf(made)).toEqual({ rims: [], forks: null, turned: null, none: null, twice: null, bits: null, apart: null, bent: null })
    expect(crossingOf(made)).toBe(null)
  })

  it.each([
    ['twist', { angle: 90 }],
    ['noise', { amount: 0.01, size: 0.1 }],
  ])('takes a change that would make it finer, as it is fine enough: %s', (kind, fields) => {
    const of = million()
    const out = then(of, [kind, fields])
    expect(out.faces.length).toBeLessThanOrEqual(LARGEST)
    let far = 0
    for (let i = 0; i < of.points.length; i++) far = Math.max(far, Math.abs(out.points[i] - of.points[i]))
    expect(far).toBeGreaterThan(0.003)
  })

  it('has as few as a game needs, closed and as large', () => {
    const few = then(million(), ['fewer', { to: 10_000 }])
    expect(cut(few).faces.length).toBeLessThanOrEqual(10_000)
    expect(closed(few)).toBe(true)
    expect(volume(few) / volume(million())).toBeCloseTo(1, 2)
  })

  it('goes through a file and comes back with its faces, for a brush to go on', async () => {
    const of = million()
    const scene = sceneOf([{ name: 'Rock', shape: 'sphere' }])
    const { bytes } = frozenOf(scene, 'Rock', { mesh: finish(of), packed: pack(of), looks: null })
    expect(bytes.length).toBeLessThan(60_000_000)
    const mesh = meshOf(await readFile(bytes, 'rock.glb', () => null, null))
    const back = weld(mesh)
    expect(back.faces.length).toBe(of.faces.length)
    expect(share(back)).toBe(1)
    expect(back.uvs).toBe(null)
    expect(closed(back)).toBe(true)
    const state = begin(back)
    const top = state.nearest([0, 1, 0]).at
    const { moved } = stroke(state, { brush: 'draw', at: top, radius: 0.05 })
    expect(moved.far).toBeGreaterThan(0.01)
    expect(bodyOf(state).faces.length).toBe(of.faces.length)
  })
})
