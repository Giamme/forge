// @vitest-environment node
// What bodies of very many faces stand on: numbers for their edges, a mesh that is finer than the body was drawn, what a brush
// leaves of them, how the view points at one and follows a brush, and what is kept. What smaller bodies come to is as it was
// before. A whole million is in model-million.test.js, and how long all of it takes in a browser in e2e/million.mjs.
import { createHash } from 'node:crypto'
import { describe, expect, it, vi } from 'vitest'
import { filled } from '../../../extensions/model/doc/fields.js'
import { areaOf, areaVector, closed, cut, finish, pack, unpack, volumeOf, weld } from '../../../extensions/model/geo/body.js'
import { begin, bodyOf, dab, start, stroke } from '../../../extensions/model/geo/brush.js'
import { CHANGES, step } from '../../../extensions/model/geo/change.js'
import { crossingOf } from '../../../extensions/model/geo/faults.js'
import { Links, Places } from '../../../extensions/model/geo/links.js'
import { Maker } from '../../../extensions/model/geo/make.js'
import { solidOf } from '../../../extensions/model/geo/remesh.js'
import { rounded } from '../../../extensions/model/geo/rounded.js'
import { SHAPES, shaped } from '../../../extensions/model/geo/shapes.js'
import { Tree } from '../../../extensions/model/geo/tree.js'
import { HAIR, Volume, facesIn } from '../../../extensions/model/geo/volume.js'
import { BufferAttribute, BufferGeometry, Mesh, MeshBasicMaterial, Raycaster, Vector3 } from '../../../extensions/model/vendor/three.js'
import { Live } from '../../../extensions/model/view/live.js'
import { meets } from '../../../extensions/model/view/met.js'

vi.setConfig({ testTimeout: 60_000 }) // a machine may be slow or busy

const make = (kind, fields = {}) => shaped(kind, filled(SHAPES[kind].fields, fields))
const said = (kind, fields) => ({ kind, ...filled(CHANGES[kind].fields, fields) })
const then = (of, ...list) => list.reduce((body, [kind, fields]) => step(body, said(kind, fields)), of)
const digest = ({ faces }) => createHash('sha1').update(JSON.stringify(faces)).digest('hex').slice(0, 8)
// spread is how far its points lie apart along x, y and z. The last bit of a sine is another one from machine to machine, and where two
// places are as near a point may go to either: by some hundredths of a millimetre.
const spread = ({ points }) => [0, 1, 2].map((k) => points.reduce((sum, n, i) => sum + (i % 3 === k ? n * n : 0), 0) / points.length)
const noise = ['noise', { amount: 0.05, size: 0.4 }]
const share = ({ faces }) => faces.filter((face) => face.length === 4).length / faces.length
const [volume, area] = [(of) => volumeOf(finish(of)), (of) => areaOf(finish(of))]
const cosine = (a, b) => (a[0] * b[0] + a[1] * b[1] + a[2] * b[2]) / (Math.hypot(...a) * Math.hypot(...b) || 1)

// walls are how many faces of a mesh look more than 60 degrees away from the body that lies there.
function walls(mesh, of) {
  const { faces, points } = cut(of)
  const tree = new Tree(Float64Array.from(points), Uint32Array.from(faces.flat()))
  return mesh.faces.filter((face) => {
    tree.nearest(...[0, 1, 2].map((k) => face.reduce((sum, i) => sum + mesh.points[i * 3 + k], 0) / face.length))
    return cosine(areaVector(mesh.points, face), areaVector(points, faces[tree.found])) < 0.5
  }).length
}

// roundOf is a coarse body as the round one that its normals describe.
const roundOf = (of) => rounded(solidOf(of), 1e-4)

describe('numbers for edges and places', () => {
  it('are the same from both ends, one after the other, also at the tip of a cone', () => {
    const links = new Links(500, 4)
    const tip = Array.from({ length: 400 }, (_, i) => links.of(0, i + 1))
    expect(tip).toEqual(tip.map((_, i) => i))
    expect(links.of(300, 0)).toBe(299)
    expect(links.find(17, 0)).toBe(16)
    expect(links.find(17, 18)).toBe(-1)
    expect(links.of(18, 17)).toBe(400)
    expect(Array.from(links.ends.slice(800, 802))).toEqual([17, 18])
    expect(links.many).toBe(401)
  })

  it('tell places apart that lie side by side, on both sides of nothing', () => {
    const places = new Places(4)
    const all = []
    for (let x = -6; x < 6; x++) for (let y = -6; y < 6; y++) for (let z = -6; z < 6; z++) all.push([x, y, z])
    expect(all.map((one) => places.of(...one))).toEqual(all.map((_, i) => i))
    expect(all.every((one, i) => places.find(...one) === i)).toBe(true)
    expect(places.find(6, 0, 0)).toBe(-1)
    expect(places.of(-0, 0, 0)).toBe(places.find(0, 0, 0))
  })
})

// These come of the code as it was when a body had 250000 faces at the most, but for the sculpt: a stroke with detail makes another mesh
// since the fitting looks at each edge once, and the smoothing brush goes from where the surface was before its stroke.
it.each([
  ['an even mesh of a noisy ball', () => then(make('sphere'), noise, ['remesh', { faces: 30_000 }]), 29_806, 'bdc1cf22', [0.0285531, 0.0271189, 0.0286643]],
  ['one of a coarse body with hard edges', () => then(make('cylinder', { sides: 12 }), ['remesh', { faces: 40_000 }]), 40_664, '9c4a6e8a', [0.0343786, 0.0429228, 0.0344012]],
  ['one that nobody said a number for', () => then(make('torus'), ['remesh', {}]), 5160, 'fce8961e', [0.0304191, 0.0023213, 0.0304191]],
  ['a sculpt of four strokes', () => then(make('sphere'), ['remesh', { faces: 20_000 }], ['sculpt', { strokes: [{ brush: 'draw', at: [0, 0.5, 0], radius: 0.2 }, { brush: 'crease', path: [[0.2, 0.2, 0.4], [-0.2, 0.2, 0.4]], radius: 0.1, detail: 0.01 }, { brush: 'smooth', at: [0, 0.5, 0], radius: 0.2 }, { brush: 'grab', at: [0.45, 0, 0], radius: 0.2, by: [0.1, 0.05, 0] }] }]), 23_512, '8223b5e3', [0.0270933, 0.0273516, 0.0294079]],
  ['fewer faces', () => then(make('sphere'), noise, ['remesh', { faces: 20_000 }], ['fewer', { to: 2000 }]), 2000, '94e94c6f', [0.0281807, 0.0277098, 0.0292982]],
])('%s comes out as it did before', (_, work, count, known, lies) => {
  const of = work()
  expect(of.faces).toHaveLength(count)
  expect(digest(of)).toBe(known)
  spread(of).forEach((n, k) => expect(n).toBeCloseTo(lies[k], 5))
})

it('a body that has more faces than a remesh gives by itself still gets so many, and not half of what it may have', () => {
  const { make: remesh } = CHANGES.remesh
  const of = make('sphere', { sides: 256 })
  const { faces } = then(of, ['subdivide', { times: 2 }])
  expect(faces.length).toBeGreaterThan(200_000)
  expect(Math.abs(remesh(then(of, ['subdivide', { times: 2 }]), said('remesh', {})).faces.length / 125_000 - 1)).toBeLessThan(0.03)
})

describe('a mesh that is finer than the body was drawn', () => {
  it.each([
    ['a ring of few sides', () => make('torus', { detail: 'low' })],
    ['a cylinder of few sides, whose rims are sharp', () => make('cylinder', { detail: 'low' })],
  ])('has no walls on %s, is closed and as large as the round body', (_, body) => {
    const of = body()
    const mesh = then(of, ['remesh', { faces: 300_000 }])
    const round = roundOf(of)
    expect(Math.abs(mesh.faces.length / 300_000 - 1)).toBeLessThan(0.03)
    expect(share(mesh)).toBe(1)
    expect(closed(mesh)).toBe(true)
    expect(walls(mesh, round)).toBe(0)
    expect(volume(mesh) / volume(round)).toBeCloseTo(1, 2)
    expect(area(mesh) / area(round)).toBeCloseTo(1, 2)
    expect(volume(round)).toBeGreaterThan(volume(of) * 1.005)
  })

  it('is the same each time', () => {
    const [one, other] = [1, 2].map(() => then(make('cylinder', { detail: 'low' }), ['remesh', { faces: 251_000 }]))
    expect(other).toEqual(one)
  })

  it('goes through a round body that hangs together over its sharp edges, and leaves one of flat sides alone', () => {
    const of = make('cylinder', { detail: 'low' })
    const round = roundOf(of)
    expect(closed(round)).toBe(true)
    // Its rim is a circle now, for the side as for the lid: those edges are between a face of each.
    const rimOf = ({ points }) => Array.from({ length: points.length / 3 }, (_, i) => points.slice(i * 3, i * 3 + 3)).flatMap(([x, y, z]) => (y > 0.4999 && Math.hypot(x, z) > 0.47 ? [Math.hypot(x, z)] : []))
    expect(rimOf(round).length).toBeGreaterThan(rimOf(of).length * 3)
    const flat = 0.5 * Math.cos(Math.PI / rimOf(of).length) // the middle of an edge as it was
    const least = Math.min(...rimOf(round).filter((far) => far > flat - 1e-3))
    expect(0.5 - least).toBeLessThan((0.5 - flat) * 0.1)
    expect(Math.max(...rimOf(round))).toBeLessThan(0.5 + (0.5 - flat) * 0.1)
    expect(roundOf(make('box'))).toBe(null)
  })

  it('misses no layer where a line of the grid runs along the edges of a body', () => {
    // Points at each quarter of its height, and a grid that has places at just those heights.
    const rows = [-0.5, -0.25, 0, 0.25, 0.5]
    const at = (row, j) => row * 12 + (j % 12)
    const points = rows.flatMap((y) => Array.from({ length: 12 }, (_, j) => [0.5 * Math.sin((j / 6) * Math.PI), y, 0.5 * Math.cos((j / 6) * Math.PI)])).flat()
    const sides = rows.slice(1).flatMap((_, row) => Array.from({ length: 12 }, (__, j) => [at(row, j), at(row, j + 1), at(row + 1, j + 1), at(row + 1, j)]))
    const lids = [Array.from({ length: 12 }, (_, j) => 11 - j), Array.from({ length: 12 }, (_, j) => 48 + j)]
    const tube = cut({ points, faces: [...sides, ...lids], uvs: null, crease: 40 })
    const index = Uint32Array.from(tube.faces.flat())
    const inside = (hair) => {
      const grid = new Volume(points, index, 0.5 / 93, 1, hair)
      const faces = facesIn(grid)
      let places = 0
      for (let n = 0; n < grid.rows.turns.length; n += 2) places += grid.rows.turns[n + 1] - grid.rows.turns[n]
      return { faces, volume: places * grid.step[0] * grid.step[1] * grid.step[2] }
    }
    const whole = volume(tube)
    expect(inside(HAIR).volume / whole).toBeCloseTo(1, 2)
    expect(inside(HAIR).faces).toBe(190_416)
    expect(inside(0).faces).toBe(241_704) // as smaller meshes have it, which stay as they are
  })
})

describe('a brush on many faces', () => {
  const fine = () => then(make('sphere'), noise, ['remesh', { faces: 130_000 }])

  it('leaves a surface that is as one made anew of its body, though it looked only where it moved', () => {
    const state = begin(fine())
    for (const one of [{ brush: 'draw', at: [0, 0.5, 0], radius: 0.2 }, { brush: 'grab', at: [0.45, 0, 0], radius: 0.2, by: [0.3, 0.05, 0] }, { brush: 'crease', path: [[0.2, 0.2, 0.4], [-0.2, 0.2, 0.4]], radius: 0.05 }, { brush: 'draw', at: [0.1, -0.4, 0.2], radius: 0.05, detail: 0.002 }, { brush: 'smooth', at: [0.6, 0, 0], radius: 0.2 }]) {
      stroke(state, one)
      const anew = begin(bodyOf(state))
      expect([state.area, state.edge, state.count, state.faces]).toEqual([anew.area, anew.edge, anew.count, anew.faces])
      expect(state.normals.slice(0, state.count * 3)).toEqual(anew.normals.slice(0, anew.count * 3))
      for (let i = 0; i < 200; i++) {
        const place = [Math.sin(i), Math.sin(i * 1.7), Math.sin(i * 2.9)].map((n) => n * 0.52)
        expect(state.nearest(place)).toEqual(anew.nearest(place))
      }
    }
  })

  it('keeps every field of its surface: one that is deleted makes all that reads it three times as slow', () => {
    const state = begin(fine())
    const known = Object.keys(state)
    const live = new Live(state, { mesh: finish(state.of) })
    live.follow({ points: live.soften(), faces: null })
    const own = start(state, { brush: 'draw', radius: 0.1 })
    live.follow(dab(own, [0, 0.5, 0]))
    live.done(own)
    expect(Object.keys(state)).toEqual(known)
  })

  it('keeps the texture that it wears, where a stroke cuts its mesh finer and over an edge where the picture is cut', () => {
    const state = begin(make('box', { size: [1, 0.2, 1] }))
    const mesh = finish(state.of)
    // Each of its six sides has a piece of the picture of its own, as far apart as they can be told by.
    const uvs = mesh.uvs.map((_, n) => {
      const i = n >> 1
      const [x, y, z] = mesh.positions.slice(i * 3, i * 3 + 3)
      const [nx, ny, nz] = mesh.normals.slice(i * 3, i * 3 + 3).map(Math.round)
      const flat = ny ? [x + 10 * ny, z] : nx ? [y + 30 * nx, z] : [y + 50 * nz, x]
      return flat[n & 1]
    })
    const live = new Live(state, { mesh: { ...mesh, uvs }, worn: [{ look: {} }] })
    live.follow({ points: live.soften(), faces: null })
    for (const places of [[[-0.2, 0.1, 0], [-0.1, 0.1, 0], [0, 0.1, 0.05]], [[0.1, 0.1, 0.5], [0.2, 0.1, 0.49]]]) {
      const own = start(state, { brush: 'draw', radius: 0.12, strength: 0.3, detail: 0.02 })
      for (const place of places) live.follow(dab(own, place))
      live.done(own)
    }
    expect(state.faces).toBeGreaterThan(300)
    let [torn, off] = [0, 0]
    for (let t = 0; t < live.used; t += 3) {
      const all = [0, 1, 2].map((k) => live.index[t + k])
      if (all[0] === all[1]) continue
      const at = all.map((i) => [live.lists.uv[i * 2], live.lists.uv[i * 2 + 1]])
      torn = Math.max(torn, ...[0, 1, 2].map((k) => Math.hypot(at[k][0] - at[(k + 1) % 3][0], at[k][1] - at[(k + 1) % 3][1])))
      // On its top the picture lies as it lay, as a brush only lifts that.
      if (at.every(([u]) => u > 9 && u < 11)) all.forEach((i, k) => (off = Math.max(off, Math.hypot(at[k][0] - 10 - live.lists.position[i * 3], at[k][1] - live.lists.position[i * 3 + 2]))))
    }
    expect(torn).toBeLessThan(1.5) // no longer than a side is from corner to corner
    expect(off).toBeLessThan(0.02)
    live.dispose()
    expect([state.piece, [...state.layers.keys()]]).toEqual([null, []])
  })

  it('is drawn on a frozen body as finish makes it, though a file has only triangles', () => {
    const of = then(make('sphere'), ['remesh', { faces: 20_000 }])
    const { from, faces, ...rest } = finish(of)
    const quads = [[0, faces.length]]
    expect([from.length, share(of)]).toEqual([rest.positions.length / 3, 1])
    const mesh = { ...rest, quads }
    const state = begin(weld(mesh))
    const live = new Live(state, { mesh })
    expect(live.at.some((corner) => corner < 0)).toBe(false)
    live.follow({ points: live.soften(), faces: null })
    const own = start(state, { brush: 'draw', radius: 0.1 })
    for (const place of [[0, 0.5, 0], [0.05, 0.49, 0], [0.1, 0.48, 0]]) live.follow(dab(own, place))
    live.done(own)
    const want = finish(bodyOf(state))
    expect(live.used).toBe(want.index.length)
    let off = 0
    for (let i = 0; i < want.index.length; i++) {
      for (const [name, list] of [['position', want.positions], ['normal', want.normals]]) for (let k = 0; k < 3; k++) off = Math.max(off, Math.abs(live.lists[name][live.index[i] * 3 + k] - list[want.index[i] * 3 + k]))
    }
    expect(off).toBeLessThan(1e-5)
  })
})

it('a ray meets the same of a body of many triangles as when each of them is looked at', () => {
  const { positions, normals, index } = finish(then(make('torus'), ['remesh', { faces: 60_000 }]))
  const form = new BufferGeometry()
  form.setAttribute('position', new BufferAttribute(positions, 3))
  form.setAttribute('normal', new BufferAttribute(normals, 3))
  form.setIndex(new BufferAttribute(index, 1))
  const mesh = new Mesh(form, new MeshBasicMaterial())
  mesh.position.set(0.1, 0.2, 0.3)
  mesh.rotation.set(0.3, 0.2, 0.7)
  mesh.updateMatrixWorld()
  const told = (found) => found.map(({ distance, faceIndex, point }) => [distance, faceIndex, ...point])
  let met = 0
  const look = () => {
    for (let i = 0; i < 40; i++) {
      const from = new Vector3(Math.sin(i) * 3, Math.sin(i * 1.7) * 3, Math.sin(i * 2.9) * 3)
      const ray = new Raycaster(from, new Vector3(0.1 + Math.sin(i * 5) * 0.4, 0.2, 0.3 + Math.sin(i * 7) * 0.4).sub(from).normalize())
      const all = []
      Mesh.prototype.raycast.call(mesh, ray, all)
      const few = []
      meets.call(mesh, ray, few)
      expect(told(few)).toEqual(told(all))
      met += all.length
    }
  }
  look()
  expect(met).toBeGreaterThan(20)
  // Somebody writes into it: what it meets is where it is then.
  for (let i = 1; i < positions.length; i += 3) positions[i] *= 1.4
  form.attributes.position.needsUpdate = true
  form.computeBoundingSphere()
  form.computeBoundingBox()
  look()
})

it('bodies are kept by the room that they take: what strokes share counts once, and what took long goes last', () => {
  // Only how long the lists of a body are is asked for.
  const list = (length) => ({ length })
  const body = (faces = list(1_000_000)) => ({ points: list(3_000_000), faces })
  const maker = new Maker()
  const faces = list(1_000_000)
  maker.dear.add('remesh')
  maker.keep('remesh', body(faces))
  for (let i = 0; i < 12; i++) maker.keep(`stroke ${i}`, body(faces))
  expect(maker.kept.size).toBe(13)
  // Others of as many faces that are all their own take the place of the oldest, but not of the one that took long.
  for (let i = 0; i < 6; i++) maker.keep(`other ${i}`, body())
  expect([...maker.kept.keys()]).toContain('remesh')
  expect([...maker.kept.keys()].at(-1)).toBe('other 5')
  expect(maker.kept.size).toBeLessThan(9)
})

it('finds a body of many faces that goes through itself, and nothing on one that does not', () => {
  const rod = then(make('cylinder', { radius: 0.08, height: 2 }), ['remesh', { faces: 70_000 }])
  expect(cut(rod).faces.length).toBeGreaterThan(130_000)
  // It is bent to a ring; with more than a whole turn its ends stand in one another.
  const bent = (turns) => {
    const far = 2 / (turns * 2 * Math.PI)
    const points = rod.points.slice()
    for (let i = 0; i < points.length; i += 3) {
      const [x, y] = points.slice(i, i + 2)
      points[i] = (far + x) * Math.cos(y / far)
      points[i + 1] = (far + x) * Math.sin(y / far)
    }
    const of = { ...rod, points }
    return { at: crossingOf({ mesh: finish(of), packed: pack(of) }), far }
  }
  expect(bent(0.8).at).toBe(null)
  const { at: { at, count }, far } = bent(1.1) // prettier-ignore
  expect(count).toBeGreaterThan(20)
  // They do at the other side of where its middle is.
  expect(Math.hypot(at[0] + far, at[1])).toBeLessThan(0.25)
})

it('packs a body and unpacks it as it was', () => {
  const of = then(make('sphere'), ['remesh', { faces: 20_000 }])
  const back = unpack(structuredClone(pack(of)))
  expect(back.faces).toEqual(of.faces)
  expect(back.points).toEqual(of.points)
})
