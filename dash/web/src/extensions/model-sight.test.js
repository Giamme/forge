// What an AI sees of a model and is told of it: that a dot of a picture is the place that it shows, what is at a place of
// a body, what a choice means, how a body is cut open and how heavy it is, each set against sums done by hand; how far a
// model is from the picture it is made after; and what the check finds wrong with a mesh, once where it is so and not
// where it only nearly is. How it looks is for the pass in a browser: here the painter is a stand-in.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { besideOf, boundsOf, laidOn, maskOf, setAgainst } from '../../../extensions/model/ai/beside.js'
import { deskOf } from '../../../extensions/model/ai/desk.js'
import { bared, nearer, tileFor, widthOf } from '../../../extensions/model/ai/look.js'
import { onto, placesSeen, rayOf, rulersFor } from '../../../extensions/model/ai/notes.js'
import { toolsOf } from '../../../extensions/model/ai/tools.js'
import { check, fresh } from '../../../extensions/model/doc/check.js'
import { Steps, before } from '../../../extensions/model/doc/steps.js'
import { turnedOut } from '../../../extensions/model/geo/body.js'
import { bodyIn, placed } from '../../../extensions/model/geo/build.js'
import { CHANGES } from '../../../extensions/model/geo/change.js'
import { facesOf } from '../../../extensions/model/geo/select.js'
import { layOf } from '../../../extensions/model/geo/faults.js'
import { cutFace, left } from '../../../extensions/model/geo/section.js'
import { Reach, aboutMeant, bendAt, massOf, meant, placeAt, standing, surfaceOf, wallsOf } from '../../../extensions/model/geo/reach.js'
import { determinant, matrixOf, moved, turnOf } from '../../../extensions/model/geo/vec.js'
import { Eye, START } from '../../../extensions/model/view/eye.js'
import { cutOpen, litUp } from '../../../extensions/model/view/opened.js'
import { SHOWN, seamsOf, shownIn } from '../../../extensions/model/view/shown.js'
import { MODES, World } from '../../../extensions/model/view/world.js'
import { Maker } from '../../../extensions/model/geo/make.js'
import { Brush } from '../../../extensions/model/paint/brush.js'
import { built, one, project, sceneOf, serve, worker } from './model-kit.js'

const { drew, Painter } = vi.hoisted(() => {
  const drew = [] // what each picture was taken of
  class Painter {
    colours = { back: '#112233' }
    soft = false
    patch() {}
    dispose() {}
    picture(world, eye, { width, height }) {
      eye.frame(width / height)
      const meshes = []
      world.root.traverseVisible((mesh) => void (mesh.isMesh && !mesh.userData.over && meshes.push(mesh.userData.name)))
      const over = []
      world.root.traverseVisible((mesh) => void (mesh.userData.over && over.push(mesh)))
      drew.push({ mode: world.mode, bones: Boolean(world.boned?.mesh.parent), weights: world.weights ?? null, scene: world.scene, eye: eye.state, size: [width, height], meshes, over: over.length })
      return document.createElement('canvas')
    }
    // Its outline is a box of 100 by 200 in the middle.
    shoot(_, __, { width, height }) {
      const data = new Uint8ClampedArray(width * height * 4)
      for (let y = 0; y < height; y++) for (let x = 0; x < width; x++) if (Math.abs(x + 0.5 - width / 2) < 50 && Math.abs(y + 0.5 - height / 2) < 100) data[(y * width + x) * 4 + 3] = 255
      return { width, height, data }
    }
  }
  return { drew, Painter }
})
vi.mock('../../../extensions/model/view/painter.js', () => ({ Painter, SAMPLES: 96 }))

const box = (name, more = {}) => ({ name, shape: 'box', ...more })
const reachOf = async (objects, plane) => {
  const scene = sceneOf(objects)
  const builder = await built(scene)
  return new Reach(placed(scene, builder), plane)
}
const round = (list, places = 5) => list.map((n) => Number(n.toFixed(places)) + 0)

describe('a dot of a picture', () => {
  const size = { w: 640, h: 480 }
  const looks = { 'from a corner': {}, 'from above': { lift: 90, turn: 20 }, 'without a vanishing point': { flat: true }, 'from below, near': { lift: -40, far: 0.02, target: [1, 2, 3] } }

  it.each(Object.entries(looks))('is a ray that goes through what is drawn there: %s', (_, more) => {
    const state = { ...START, ...more }
    const camera = new Eye(state).frame(size.w / size.h)
    for (const p of [[0, 0, 0], [0.1, 0.05, -0.2], [-0.15, 0.1, 0.1]].map((q) => q.map((n, k) => state.target[k] + n * state.far * 0.5))) {
      const at = onto(camera, p, size)
      const { from, way } = rayOf(camera, at.x, at.y, size)
      const far = p.reduce((sum, n, k) => sum + (n - from[k]) * way[k], 0)
      expect(Math.hypot(...p.map((n, k) => from[k] + way[k] * far - n)) / state.far).toBeLessThan(1e-6)
    }
  })

  it('says how wide a picture is where the eye looks, from wherever that is', () => {
    const shape = 4 / 3
    const state = nearer({ ...START, target: [0, 1, 0] }, { wide: 0.05 }, shape)
    expect(widthOf(state, shape)).toBeCloseTo(0.05, 9)
    const camera = new Eye(state).frame(shape)
    const [a, b] = [0, 640].map((x) => rayOf(camera, x, 240, size))
    expect(Math.hypot(...[0, 1, 2].map((k) => a.from[k] + (a.way[k] - b.way[k]) * 0 - b.from[k])) * 100).toBeCloseTo(0.05, 3) // the near side of what it sees is a hundredth of the way
    const from = nearer({ ...START, target: [0, 0, 0] }, { from: [3, 4, 0] }, shape)
    expect([from.turn, from.far]).toEqual([90, 5])
    expect(from.lift).toBeCloseTo(53.13, 2)
    expect(round(Eye.at(from))).toEqual([3, 4, 0])
  })

  it('has numbers spread over what is seen, none of them twice in one place', async () => {
    const reach = await reachOf([{ name: 'Ball', shape: 'sphere', radius: 0.5 }])
    const camera = new Eye({ ...START, target: [0, 0, 0], far: 2.5 }).frame(size.w / size.h)
    const places = placesSeen(reach, camera, size, 16)
    expect(places).toHaveLength(16)
    for (const { x, y, hit } of places) {
      expect(Math.hypot(...hit.at)).toBeGreaterThan(0.49)
      const back = onto(camera, hit.at, size)
      expect(Math.hypot(back.x - x, back.y - y)).toBeLessThan(0.01)
    }
    const nearest = Math.min(...places.flatMap((a, i) => places.slice(i + 1).map((b) => Math.hypot(a.x - b.x, a.y - b.y))))
    expect(nearest).toBeGreaterThan(40)
    expect(placesSeen(reach, new Eye({ ...START, target: [9, 0, 0], turn: -90, lift: 0, far: 1 }).frame(1), size, 16)).toHaveLength(0)
  })

  it('has rulers beside a box that say its sizes, and none for what is seen end on', () => {
    const [min, max] = [[-1, 0, -0.5], [1, 0.5, 0.5]]
    const front = new Eye({ ...START, turn: 0, lift: 0, target: [0, 0.25, 0], far: 6, flat: true }).frame(4 / 3)
    expect(rulersFor(front, { min, max }, size).map((one) => one.text)).toEqual(['2 m', '0.5 m'])
    const corner = new Eye({ ...START, target: [0, 0.25, 0], far: 6 }).frame(4 / 3)
    expect(rulersFor(corner, { min, max }, size).map((one) => one.text)).toEqual(['2 m', '0.5 m', '1 m'])
  })
})

describe('what is at a place', () => {
  it('of a body is its surface there, in the scene and in the body’s own place, on a copy as well', async () => {
    const reach = await reachOf([{ name: 'Group', position: [0, 1, 0], children: [box('A', { size: [1, 1, 1], position: [2, 0, 0], rotation: [0, 0, 90], origin: 'bottom', mirror: 'x' })] }])
    const hit = reach.meet([9, 1.2, 0.1], [-1, 0, 0])
    expect([hit.part.name, hit.part.copy, hit.far, round(hit.at), round(hit.looks)]).toEqual(['A', 0, 7, [2, 1.2, 0.1], [1, 0, 0]])
    // It lies on its side: its bottom, at -0.5 of its own, is where its origin is.
    expect(round(hit.body)).toEqual([0.2, -0.5, 0.1])
    const other = reach.meet([-9, 1.2, 0.1], [1, 0, 0])
    expect([other.part.copy, round(other.at), round(other.looks), round(other.body)]).toEqual([1, [-2, 1.2, 0.1], [-1, 0, 0], [0.2, -0.5, 0.1]])
    expect(reach.meet([9, 5, 0], [-1, 0, 0])).toBeNull()
    const near = reach.nearest([5, 1, 0])
    expect([near.part.copy, near.far, round(near.at)]).toEqual([0, 3, [2, 1, 0]])
  })

  it('is on the cut where a body is cut open, and not on what was taken away', async () => {
    const plane = { at: [0, 0, 0], way: [0, 0, 1] }
    const reach = await reachOf([{ name: 'Cup', shape: 'lathe', profile: [[0, 0], [0.5, 0], [0.5, 1]], wall: 0.1, sides: 64 }], plane)
    const [wall, hollow] = [reach.meet([0.45, 0.5, 5], [0, 0, -1]), reach.meet([0, 0.5, 5], [0, 0, -1])]
    expect([wall.cut, round(wall.at), wall.looks]).toEqual([true, [0.45, 0.5, 0], [0, 0, 1]])
    expect([hollow.cut, hollow.at[2] < -0.39]).toEqual([undefined, true])
  })

  it('has a thickness, a nearest edge and a place in a picture', async () => {
    const { made } = await one(box('A', { size: [2, 0.2, 1] }))
    const surface = surfaceOf(made)
    const hit = { ...surface.skin.near([0.9, 5, 0.1]) }
    const at = { triangle: surface.skin.order[hit.triangle], face: surface.faceOf[surface.skin.order[hit.triangle]], body: hit.at }
    const told = placeAt(surface, at)
    expect(round(told.looks)).toEqual([0, 1, 0])
    expect(told.thick).toBeCloseTo(0.2, 6)
    expect([told.edge.far, told.edge.turn].map((n) => Number(n.toFixed(4)))).toEqual([0.1, 90])
    expect(round(told.uv)).toEqual([0.95, 0.4])
    expect(told.bend.kind).toBe('flat')
  })

  it('bends as the shape does: a ball, a rod, the inside of a bowl, a saddle', async () => {
    const at = async (object, from, way) => {
      const { made } = await one({ name: 'A', ...object })
      const surface = surfaceOf(made)
      let best = null
      surface.skin.hits(from, way, (far, t) => ((best = { far, t }), far))
      const triangle = surface.skin.order[best.t]
      return bendAt(surface.body, surface.faceOf[triangle], from.map((n, k) => n + way[k] * best.far))
    }
    const ball = await at({ shape: 'sphere', radius: 0.3, detail: 'high' }, [5, 0.05, 0.02], [-1, 0, 0])
    expect([ball.kind, Math.abs(ball.radius - 0.3) < 0.02]).toEqual(['ball', true])
    const rod = await at({ shape: 'cylinder', radius: 0.2, height: 1, detail: 'high' }, [5, 0.05, 0.02], [-1, 0, 0])
    expect([rod.kind, Math.abs(rod.radius - 0.2) < 0.015, Math.abs(rod.along[1]).toFixed(3)]).toEqual(['ridge', true, '1.000'])
    const bowl = await at({ shape: 'torus', radius: 1, tube: 0.2, detail: 'high' }, [0.02, 0.05, 0.01], [1, 0, 0])
    const lid = await at({ shape: 'box', size: [1, 0.6, 1], bevel: 0.05 }, [0.1, 5, 0.2], [0, -1, 0])
    expect(lid.kind).toBe('flat')
    expect([bowl.kind, Math.abs(bowl.radius - 0.2) < 0.02]).toEqual(['saddle', true]) // the inside of a ring
  })
})

describe('what a choice means', () => {
  it('is told in numbers, as it lies in the scene', async () => {
    const { made } = await one(box('A', { size: [2, 1, 1] }))
    const body = bodyIn(made)
    const top = meant(body, { facing: 'up' })
    expect([top.as, top.faces.length, top.edges.length, top.points.filter((n) => n > 0).length]).toEqual(['faces', 1, 4, 4])
    const about = aboutMeant(body, top, matrixOf([0, 1, 0], turnOf([0, 0, 90]), [1, 1, 1]))
    expect([round([about.area]), round(about.looks), round(about.centre), about.pieces, about.rim]).toEqual([[2], [-1, 0, 0], [-0.5, 1, 0], 1, false])
    expect(about.loops.map(({ points, closed }) => [points.length, closed])).toEqual([[4, true]])
    // Two sides that face one another are two pieces, and look nowhere on the whole.
    const both = aboutMeant(body, meant(body, { any: [{ facing: 'up' }, { facing: 'down' }] }))
    expect([both.pieces, both.looks, both.loops.length]).toEqual([2, null, 2])
    const loop = meant(body, { sharp: 80 })
    expect([loop.as, loop.edges.length]).toEqual(['edges', 12])
    expect(meant(body, { near: [1, 0.5, 0.5], radius: 0.1, soft: 1.5 }).as).toBe('points')
  })

  it('touches an open edge where the body ends', async () => {
    const { made } = await one({ name: 'A', shape: 'plane', size: [1, 1] })
    const body = bodyIn(made)
    expect(aboutMeant(body, meant(body, { all: true })).rim).toBe(true)
  })
})

describe('a body cut open', () => {
  const cutOf = async (object, plane) => {
    const { made } = await one({ name: 'A', ...object })
    const { body, corners } = surfaceOf(made)
    return { made, face: cutFace(body.points, corners, plane) }
  }

  it('has the face that the plane makes, with its holes', async () => {
    const straight = await cutOf({ shape: 'box', size: [2, 1, 0.5] }, { at: [0.3, 0, 0], way: [1, 0, 0] })
    expect([straight.face.area, straight.face.loops.length]).toEqual([0.5, 1])
    const pipe = await cutOf({ shape: 'torus', radius: 1, tube: 0.2, sides: 96, detail: 'high' }, { at: [0, 0, 0], way: [0, 1, 0] })
    expect(pipe.face.loops.map((one) => one.closed)).toEqual([true, true])
    expect(Math.abs(pipe.face.area - Math.PI * (1.2 ** 2 - 0.8 ** 2)) / pipe.face.area).toBeLessThan(0.01)
    // It looks the way of what was taken away.
    const [a, b, c] = pipe.face.triangles
    expect((b[2] - a[2]) * (c[0] - a[0]) - (b[0] - a[0]) * (c[2] - a[2])).toBeGreaterThan(0)
    const open = await cutOf({ shape: 'plane', size: [1, 1] }, { at: [0, 0, 0], way: [1, 0, 0] })
    expect([open.face.loops.map((one) => one.closed), open.face.area]).toEqual([[false], 0])
  })

  it('is closed again by it, and holds what is left', async () => {
    const plane = { at: [0, 0.2, 0], way: [0.3, 0.9, 0.1].map((n) => n / Math.hypot(0.3, 0.9, 0.1)) }
    const [whole, rest] = await Promise.all([plane, { ...plane, way: plane.way.map((n) => -n) }].map(async (own) => {
      const { made, face } = await cutOf({ shape: 'sphere', radius: 0.5 }, own)
      const kept = left({ lists: [{ list: made.mesh.positions, wide: 3 }, { list: made.mesh.uvs, wide: 2 }], index: made.mesh.index }, own)
      expect(kept.lists[1].list.length / 2).toBe(kept.lists[0].list.length / 3)
      const positions = [...kept.lists[0].list, ...face.triangles.flat()]
      const from = kept.lists[0].list.length / 3
      return { part: massOf({ positions, index: [...kept.index, ...face.triangles.map((_, i) => from + i)] }).volume, all: massOf(made.mesh).volume }
    })) // prettier-ignore
    expect(whole.part + rest.part).toBeCloseTo(whole.all, 5)
    expect(whole.part).toBeGreaterThan(rest.part)
  })
})

describe('a world as a picture shows it', () => {
  const worldOf = async (objects, mode) => {
    const scene = sceneOf(objects)
    const world = new World(await built(scene))
    world.show(scene, { mode })
    return world
  }
  const meshes = (world) => {
    const out = []
    world.root.traverse((mesh) => void (mesh.isMesh && out.push(mesh)))
    return out
  }
  // What the bodies and the cut faces in it hold, all as one mesh in the scene.
  const volume = (world) => {
    const [positions, index] = [[], []]
    for (const { geometry, matrixWorld, userData } of meshes(world)) {
      if (userData.over) continue
      const from = positions.length / 3
      const { array } = geometry.attributes.position
      const turned = determinant(matrixWorld.elements) < 0
      for (let i = 0; i < array.length; i += 3) positions.push(...moved(matrixWorld.elements, array.slice(i, i + 3)))
      for (let i = 0; i < geometry.index.count; i += 3) index.push(...(turned ? [0, 2, 1] : [0, 1, 2]).map((k) => from + geometry.index.array[i + k]))
    }
    return massOf({ positions, index }).volume
  }

  it('has the edges of a body as its faces were made, and its rims apart from them', async () => {
    const world = await worldOf([box('A'), { name: 'P', shape: 'plane', position: [2, 0, 0], repeat: { count: 2, offset: [2, 0, 0] } }], 'mesh')
    const lines = meshes(world).filter((mesh) => mesh.userData.over).map((mesh) => mesh.userData.over.groups.map(({ list }) => list.length / 6))
    expect(lines).toEqual([[12, 0], [0, 4], [0, 4]])
    // They are none of the bodies: nothing counts them, picks them, or sees them.
    expect(world.count()).toEqual({ objects: 2, triangles: 16 })
    expect(world.meshesOf(['A'])).toHaveLength(1)
    world.show(world.scene, { mode: 'clay' })
    expect(meshes(world)).toHaveLength(3)
    expect(world.drawn.size).toBe(0)
  })

  it('shows inside-out faces, seams and colours in ways of their own', async () => {
    const looks = async (mode) => (await worldOf([box('A', { material: 'red' })], mode)).meshesOf(['A'])[0].material
    const [normals, flat, material] = [await looks('normals'), await looks('flat'), await looks('material')]
    expect([normals.userData.shown, normals.side, flat.userData.shown, material.userData.shown]).toEqual(['normals', 2, 'flat', undefined])
    expect([flat.color.getHex(), material.side]).toEqual([material.color.getHex(), 0])
    const [seams] = seamsOf((await one({ name: 'A', shape: 'cylinder', sides: 8 })).made)
    expect(seams.list.length / 6).toBe(8 * 2 + 1) // round each end, and once down its side
    for (const [mode, { shown }] of Object.entries(MODES)) if (shown) expect(shownIn('void main() {\n#include <opaque_fragment>\n}', shown), mode).toContain(SHOWN[shown])
  })

  it('is cut open in every copy, closed where it was, and whole again afterwards', async () => {
    const world = await worldOf([{ name: 'Row', shape: 'sphere', radius: 0.5, scale: [1, 1, 2], rotation: [0, 0, 30], repeat: { count: 3, offset: [2, 0, 0] }, mirror: 'x' }, { name: 'Sheet', shape: 'plane' }], 'mesh')
    const [all, before] = [volume(world), meshes(world).length]
    const undo = cutOpen(world, { at: [0, 0, 0], way: [0, 0, 1] })
    expect(volume(world)).toBeCloseTo(all / 2, 4)
    expect(world.boxOf().max[2]).toBeCloseTo(0, 6)
    undo()
    expect([volume(world), meshes(world).length]).toEqual([all, before])
  })

  it('is cut where a body is now, when it has turned into another form', async () => {
    const tall = { value: 0, modifiers: [{ kind: 'move', select: { facing: 'up' }, by: [0, 1, 0] }] }
    const world = await worldOf([box('A', { forms: { tall } })], 'mesh')
    const whole = volume(world)
    world.pose({ A: { 'form tall': 1 } })
    cutOpen(world, { at: [0, 0.75, 0], way: [0, 1, 0] })
    expect([whole, volume(world)].map((n) => Math.round(n * 1e5) / 1e5)).toEqual([1, 1.25])
  })

  it('is cut where a body is now, when its bones have it stand otherwise, and lights up what is chosen there', async () => {
    const world = await worldOf([{ name: 'Bone', bone: [0, 0.4, 0] }, box('A', { skin: { bones: ['Bone'] } })], 'mesh')
    world.pose({ Bone: { scale: [1, 2, 1] } })
    const [mesh] = world.meshesOf(['A'])
    // The lines between its faces go along.
    expect(Math.max(...mesh.children[0].geometry.attributes.position.array.filter((_, i) => i % 3 === 1))).toBeCloseTo(1, 5)
    const { made } = mesh.flesh
    const undo = litUp(world, 'A', meant(bodyIn(made), { facing: 'up' }), '#ff0000')
    expect(Math.min(...mesh.children[1].geometry.attributes.position.array.filter((_, i) => i % 3 === 1))).toBeCloseTo(1, 5)
    undo()
    cutOpen(world, { at: [0, 0.75, 0], way: [0, 1, 0] })
    expect(volume(world)).toBeCloseTo(1.75, 5)
  })
})

describe('how heavy and how thick', () => {
  it('a body is, wherever it stands and however it is turned', async () => {
    const { made } = await one(box('A', { size: [2, 1, 0.5] }))
    const told = massOf(made.mesh, matrixOf([100, 5, 0], turnOf([20, 30, 40]), [2, 1, -1]))
    expect([told.volume, ...told.middle].map((n) => Number(n.toFixed(5)))).toEqual([2, 100, 5, 0])
    expect(massOf(made.mesh).area).toBeCloseTo(7, 6)
  })

  it('its walls are: the thinnest is found, and an edge is no thin wall', async () => {
    const cup = await one({ name: 'Cup', shape: 'lathe', profile: [[0.4, 0], [0.4, 1]], wall: 0.05, sides: 48 })
    const walls = wallsOf(cup.made)
    expect(walls.usual).toBeCloseTo(0.05, 2)
    const wedge = await one({ name: 'W', shape: 'extrude', path: [[0, 0], [1, 0], [0, 1]], depth: 0.4 })
    expect(wallsOf(wedge.made).least).toBeCloseTo(0.4, 3)
    expect(wallsOf((await one({ name: 'P', shape: 'plane' })).made)).toBeNull()
  })

  it('it stands when its middle is over its foot', async () => {
    const stands = async (object) => {
      const scene = sceneOf([{ name: 'A', ...object }])
      const parts = placed(scene, await built(scene))
      return standing(parts, massOf(parts[0].made.mesh, parts[0].matrix).middle)
    }
    expect((await stands({ shape: 'box' })).within).toBeCloseTo(0.5, 6)
    const leans = await stands({ shape: 'extrude', path: [[0, 0], [0.2, 0], [1.2, 1], [1, 1]], depth: 0.4 })
    expect([leans.within < 0, round(leans.to)]).toEqual([true, [1, 0, 0]])
    expect((await stands({ shape: 'box', rotation: [45, 0, 45] })).within).toBeLessThanOrEqual(1e-6)
  })
})

describe('beside what it is made after', () => {
  // drawing is a picture of a few boxes, [x, y, w, h], on a ground that is clear or of one colour.
  const drawing = (w, h, boxes, { ground = null, colour = [200, 30, 30], grain = 0 } = {}) => {
    const data = new Uint8ClampedArray(w * h * 4)
    for (let y = 0; y < h; y++) {
      for (let x = 0; x < w; x++) {
        const inside = boxes.some(([a, b, c, d]) => x >= a && x < a + c && y >= b && y < b + d)
        const noise = grain * (((x * 7919 + y * 104729) % 17) / 8 - 1)
        data.set(inside ? [...colour, 255] : ground ? [...ground.map((n) => n + noise), 255] : [0, 0, 0, 0], (y * w + x) * 4)
      }
    }
    return { width: w, height: h, data }
  }

  it('finds the thing on a clear ground and on a plain one, and says when it cannot', () => {
    const thing = [[30, 20, 40, 60]]
    for (const more of [{}, { ground: [250, 250, 248] }, { ground: [90, 120, 90], grain: 6 }]) {
      const mask = maskOf(drawing(100, 100, thing, more))
      expect([mask.how, boundsOf(mask)]).toEqual([more.ground ? 'plain' : 'clear', { x: 30, y: 20, w: 40, h: 60, area: 2400 }])
    }
    const photo = drawing(100, 100, [[0, 0, 100, 50]], { ground: [20, 60, 200] })
    expect(maskOf(photo).how).toBeNull()
    expect(maskOf(drawing(100, 100, [], { ground: [9, 9, 9] })).how).toBeNull()
  })

  it('lays the one on the other whatever their sizes, and counts what they share', () => {
    const [a, b] = [maskOf(drawing(100, 100, [[30, 20, 40, 60]])), maskOf(drawing(180, 120, [[100, 10, 60, 90]]))]
    const to = laidOn(a, b)
    expect(to.overlap).toBeGreaterThan(0.97)
    expect(to.size).toBeCloseTo(1.5, 1)
    expect(setAgainst(a, b)).toMatchObject({ tall: [1.5, 1.5], mirrored: null })
  })

  it('says where most is missing and where there is too much', () => {
    // A body with an arm to the right and a hat; the model has no arm, and is fatter at its foot.
    const wanted = maskOf(drawing(120, 120, [[40, 20, 30, 90], [70, 50, 40, 12]]))
    const is = maskOf(drawing(120, 120, [[40, 20, 30, 90], [22, 92, 18, 18]]))
    const told = setAgainst(wanted, is)
    expect([told.missing.where, told.much.where]).toEqual(['right', 'bottom left'])
    expect(told.missing.share).toBeCloseTo(480 / 3180, 1)
    expect(told.overlap).toBeLessThan(0.85)
    // Seen from the other side its arm is to the left.
    const other = maskOf(drawing(120, 120, [[50, 20, 30, 90], [10, 50, 40, 12]]))
    expect(setAgainst(wanted, other).mirrored).toBeGreaterThan(0.95)
  })

  it('draws the picture as large as the model', () => {
    const put = []
    const dots = drawing(50, 50, [[10, 10, 20, 40]])
    const outline = drawing(400, 400, [[150, 100, 100, 200]])
    const beside = besideOf({ image: 'it', width: 100, height: 100, dots }, outline)
    beside.draw({ fillRect() {}, drawImage: (...of) => put.push(of) }, { back: '#fff' })
    const [, x, y, w, h] = put[0]
    // The thing is 40 by 80 of 100 dots, and 100 by 200 in the model's picture.
    expect([w, h].map((n) => Math.round(n / 5) * 5)).toEqual([250, 250])
    expect([x + w * 0.2, y + h * 0.2].map((n) => Math.round(n / 4))).toEqual([150 / 4, 100 / 4].map(Math.round))
  })
})

describe('the check of a mesh', () => {
  const says = async (objects, more) => {
    const scene = sceneOf(objects, more)
    return check(scene, await built(scene))
  }
  const CORNERS = [[-1, 0, -1], [1, 0, -1], [1, 2, -1], [-1, 2, -1], [-1, 0, 1], [1, 0, 1], [1, 2, 1], [-1, 2, 1]]
  const SIDES = [[3, 2, 1, 0], [4, 5, 6, 7], [0, 1, 5, 4], [1, 2, 6, 5], [2, 3, 7, 6], [3, 0, 4, 7]]
  const mesh = (points, faces, more = {}) => ({ name: 'Crate', shape: 'mesh', points, faces, ...more })
  const only = async (kind, objects, more) => (await says(objects, more)).filter((found) => found.kind === kind)

  it('has nothing to say of a mesh that is as it should be, nor of one that is open and meant to be', async () => {
    expect(await says([mesh(CORNERS, SIDES)])).toEqual([])
    expect(await says([mesh(CORNERS, SIDES.filter((_, i) => i !== 4))])).toEqual([]) // a crate without a lid
    expect(await says([{ name: 'Sheet', shape: 'plane', size: [1, 1], modifiers: [{ kind: 'noise', amount: 0.01 }] }], { world: { ground: 'none' } })).toEqual([])
    expect(await says([{ name: 'Cone', shape: 'cylinder', radius: 0.5, height: 1, origin: 'bottom', modifiers: [{ kind: 'taper', to: 0 }] }])).toEqual([])
  })

  it('finds what a change opened, how large the hole is and where', async () => {
    CHANGES.lid = { label: 'Lid', group: 'mesh', fields: {}, make: (of) => ({ ...of, faces: of.faces.filter((_, f) => f !== facesOf(of, { facing: 'up' })[0]), uvs: null }) }
    try {
      const [found, ...more] = await says([box('Cup', { position: [3, 0.5, 0], modifiers: [{ kind: 'lid' }] })])
      expect(more).toEqual([])
      expect(found).toMatchObject({ kind: 'holes', names: ['Cup'] })
      expect(found.say).toContain('Cup is not closed any more: it has 1 hole, with 4 edges, at [3, 1, 0].')
      // One that was open before anybody touched it is as it was made.
      expect(await says([{ name: 'Sheet', shape: 'plane', modifiers: [{ kind: 'lid' }] }, box('Floor', { position: [0, 0.5, 2] })])).not.toContainEqual(expect.objectContaining({ kind: 'holes' }))
    } finally {
      delete CHANGES.lid
    }
  })

  it('finds faces the wrong way round, all of them or some', async () => {
    CHANGES.out = { label: 'Out', group: 'mesh', fields: {}, make: turnedOut }
    try {
      const [all] = await only('turned', [mesh(CORNERS, SIDES, { modifiers: [{ kind: 'out' }] })])
      expect(all.say).toContain('Crate is inside out')
    } finally {
      delete CHANGES.out
    }
    const [some] = await only('turned', [mesh(CORNERS, SIDES.map((face, i) => (i === 4 ? face.toReversed() : face)))])
    expect(some.say).toContain('1 face of Crate looks the other way than those beside it, such as at [0, 2, 0]')
  })

  it('finds edges of three faces, faces of no area, and seams that only look joined', async () => {
    const [fork] = await only('forks', [mesh([...CORNERS, [-1, 1, 0], [1, 1, 0]], [...SIDES, [0, 1, 9, 8]])])
    expect(fork.say).toMatch(/^1 edge of Crate has more than two faces, such as at \[0, 0, -1\]/)
    const [flat] = await only('flat', [mesh([...CORNERS, [0, 2, 1]], [...SIDES.slice(1), [3, 2, 1, 0], [7, 6, 8]])])
    expect(flat.say).toContain('1 face of Crate has no area')
    // Each side with corners of its own: it looks whole, and holds nothing.
    const [seam, ...more] = await says([mesh(SIDES.flatMap((face) => face.map((i) => CORNERS[i])), SIDES.map((_, i) => [0, 1, 2, 3].map((k) => i * 4 + k)))])
    expect([seam.kind, seam.say.includes('16 points of its open edges lie at the same place as others'), more]).toEqual(['seams', true, []])
  })

  it('finds parts that are to run into one another and do not reach', async () => {
    const head = (far) => [{ name: 'Head', join: 'union', blend: 0.02, children: [{ name: 'Skull', shape: 'sphere', radius: 0.5 }, { name: 'Ear', shape: 'sphere', radius: 0.1, position: [far, 0, 0] }] }]
    const [apart] = await only('apart', head(0.8))
    expect(apart.say).toMatch(/^Head joins its parts softly, and is of 2 pieces that do not hang together: the smallest is at \[0\.(799|8)/)
    expect((await says(head(0.55))).map(({ kind }) => kind)).not.toContain('apart')
  })

  it('finds bits that came off, and corners that are not flat', async () => {
    const bit = CORNERS.map((p) => [p[0] * 0.02 + 1.2, p[1] * 0.02 + 1, p[2] * 0.02])
    const [found] = await only('bits', [mesh([...CORNERS, ...bit], [...SIDES, ...SIDES.map((face) => face.map((i) => i + 8))])])
    expect(found.say).toMatch(/^A tiny piece of Crate hangs loose beside the rest, such as at \[1\.2, 1\.02, 0\]: delete it, chosen with part, unless it is meant, as bolts and letters are\.$/)
    // A light version has the small parts that its sculpt has.
    expect(await only('bits', [{ ...mesh([...CORNERS, ...bit], [...SIDES, ...SIDES.map((face) => face.map((i) => i + 8))]), looksOf: ['Other'] }, { name: 'Other', shape: 'box', hidden: true }])).toEqual([])
    // A lid of six corners, one of them up in the air; two halves of the crate are no bits.
    const six = [[1, 0, 0], [0.5, 0, 0.9], [-0.5, 0, 0.9], [-1, 0.5, 0], [-0.5, 0, -0.9], [0.5, 0, -0.9]]
    const [bent] = await only('bent', [mesh(six, [[0, 5, 4, 3, 2, 1]])])
    expect(bent.say).toMatch(/^A face of Crate with more than four corners is not flat, up to 0\.\d+ m off/)
    expect(await only('bits', [mesh([...CORNERS, ...CORNERS.map((p) => [p[0] * 0.5 + 4, p[1], p[2]])], [...SIDES, ...SIDES.map((face) => face.map((i) => i + 8))])])).toEqual([])
  })

  it('finds a surface that runs through itself, and not two bodies in one that stand in one another', async () => {
    // A strip of a tube, folded so that its end goes through its beginning.
    const ring = (x, y, turn) => [[0, -0.1, -0.1], [0, 0.1, -0.1], [0, 0.1, 0.1], [0, -0.1, 0.1]].map(([, b, c]) => [x - Math.sin(turn) * b, y + 1 + Math.cos(turn) * b, c])
    const way = [[-1, 0, 0], [0, 0, 0], [1, 0, 0], [1.6, 0.6, Math.PI / 2], [1, 1.2, Math.PI], [0.4, 0.6, Math.PI * 1.5], [0.4, -0.6, Math.PI * 1.5]]
    const points = way.flatMap(([x, y, turn]) => ring(x, y, turn))
    const faces = [[3, 2, 1, 0], ...way.slice(1).flatMap((_, i) => [0, 1, 2, 3].map((k) => [i * 4 + k, i * 4 + ((k + 1) % 4), i * 4 + 4 + ((k + 1) % 4), i * 4 + 4 + k])), [24, 25, 26, 27]]
    const [found] = await only('through', [mesh(points, faces)])
    expect(found.say).toMatch(/^The surface of Crate runs through itself at \[0\.\d+, [01](\.\d+)?, /)
    expect(await only('through', [mesh(points.slice(0, 24), [...faces.slice(0, 21), [20, 21, 22, 23]])])).toEqual([])
    // Goes on to a second loop, and both places are named.
    const further = [...way, [0.4, -1.4, Math.PI * 1.5], [1, -2, 0], [4, -2, 0], [5, -2, 0], [5.6, -1.4, Math.PI / 2], [5, -0.8, Math.PI], [4.4, -1.4, Math.PI * 1.5], [4.4, -2.6, Math.PI * 1.5]]
    const last = (further.length - 1) * 4
    const long = [[3, 2, 1, 0], ...further.slice(1).flatMap((_, i) => [0, 1, 2, 3].map((k) => [i * 4 + k, i * 4 + ((k + 1) % 4), i * 4 + 4 + ((k + 1) % 4), i * 4 + 4 + k])), [last, last + 1, last + 2, last + 3]]
    const [both] = await only('through', [mesh(further.flatMap(([x, y, turn]) => ring(x, y, turn)), long)])
    expect(both.say).toMatch(/runs through itself at \[[^\]]+\] and \[[^\]]+\]: from outside/)
    const at = both.say.match(/\[[^\]]+\]/g).map((place) => JSON.parse(place)[0]).sort((a, b) => a - b)
    expect(at[0]).toBeLessThan(1)
    expect(at[1]).toBeGreaterThan(4)
    const twice = [...CORNERS, ...CORNERS.map((p) => p.map((n) => n + 0.7))]
    expect(await only('through', [mesh(twice, [...SIDES, ...SIDES.map((face) => face.map((i) => i + 8))])])).toEqual([])
  })

  it('finds a picture that lies stretched, or has no place to lie', async () => {
    const materials = { Wood: { map: 'wood.png' } }
    const scene = { materials }
    const long = await only('lay', [box('Plank', { size: [4, 0.2, 0.2], position: [0, 0.1, 0], material: 'Wood' })], scene)
    expect(long[0].say).toMatch(/^The picture on Plank is stretched more than six times as far one way as the other on 98 % of it/)
    expect(await only('lay', [box('Cube', { position: [0, 0.5, 0], material: 'Wood' })], scene)).toEqual([])
    expect((await only('lay', [mesh(CORNERS, SIDES, { material: 'Wood' })], scene)).map((one) => /wears a picture but has no places for it/.test(one.say))).toEqual([true])
  })

  it('knows that a picture which goes on a plank more often along its length is not stretched', async () => {
    const { made } = await one(box('Plank', { size: [4, 0.2, 0.2] }))
    expect(layOf(made).stretched).toBeGreaterThan(0.9)
    expect(layOf(made, undefined, () => [20, 1]).stretched).toBeLessThan(0.05)
  })

  it('says the same thing once, though its numbers change', async () => {
    const at = (x) => [{ kind: 'holes', names: ['Cup'], say: `at ${x}` }]
    expect(fresh(at(1), at(2))).toEqual([])
  })
})

describe('the tools', () => {
  const HOUSE = { forge_model: 1, objects: [box('Wall', { size: [2, 1, 0.2], position: [0, 0.5, 0] }), { name: 'Knob', shape: 'sphere', radius: 0.1, position: [0.6, 0.5, 0.1], mirror: 'x', material: 'red' }, { name: 'Lid', shape: 'plane', size: [0.4, 0.4], position: [0, 1.5, 0] }] } // prettier-ignore
  const desk = (scene = HOUSE, files = {}) => {
    const lab = project({ 'models/house/scene.json': JSON.stringify(scene), ...files })
    serve(lab)
    const tools = toolsOf(deskOf({ worker }), { picture: async () => 'a picture', starter: null, shown: async () => false })
    const call = async (name, input = {}, as = 'Claude Code') => {
      const told = await tools[name]({ model: 'house', ...input }, { ...lab.bridge, by: as })
      return typeof told === 'string' ? told : told.content[0]
    }
    return { ...lab, call }
  }
  // What a canvas is told to write; it draws nothing.
  const wrote = []
  beforeEach(() => {
    drew.length = 0
    wrote.length = 0
    const paper = new Proxy({}, { get: (own, key) => own[key] ?? (key === 'measureText' ? () => ({ width: 20 }) : key === 'createImageData' || key === 'getImageData' ? (...of) => ({ data: new Uint8ClampedArray(of.at(-2) * of.at(-1) * 4) }) : key === 'fillText' ? (text) => wrote.push(text) : () => {}) })
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(() => paper)
  })
  afterEach(() => (vi.restoreAllMocks(), vi.unstubAllGlobals()))
  const views = (told) => [...told.matchAll(/view (\{.*\})/g)].map(([, json]) => JSON.parse(json))

  it('look says of each picture where it is and from where it was taken, and probe finds its dots again', async () => {
    const { call } = desk()
    const told = await call('look', { marks: 24, views: ['front', 'corner', 'right', 'top'] })
    expect(told).toContain('- corner: x 646 to 1285, y 0 to 479; view {"turn":34,"lift":22,')
    const marks = [...told.matchAll(/^ {2}(\d+): (\w+) at (\[.*?\]), looks (\[.*?\]).*; dot (\d+), (\d+)$/gm)].map(([, n, name, at, looks, x, y]) => ({ n: Number(n), name, at: JSON.parse(at), looks: JSON.parse(looks), x: Number(x), y: Number(y) }))
    expect(marks.length).toBeGreaterThan(15)
    expect(wrote).toEqual(expect.arrayContaining(marks.map(({ n }) => String(n))))
    const answer = await call('probe', { asks: marks.map(({ x, y }) => ({ x, y })) })
    const lines = answer.split('\n').filter((line) => /^\d+\. the dot/.test(line))
    expect(lines).toHaveLength(marks.length)
    lines.forEach((line, i) => {
      const [, name, at] = line.match(/\): (\w+), at (\[.*?\]), looking/)
      expect(name).toBe(marks[i].name)
      expect(Math.hypot(...JSON.parse(at).map((n, k) => n - marks[i].at[k])), line).toBeLessThan(0.02) // a dot is so wide
    })
    // The same view, told again, needs no picture; and another AI has none.
    const [front] = views(told)
    const [{ x, y, name }] = marks
    expect(await call('probe', { asks: [{ x, y }], view: front }, 'Codex')).toContain(`in that view): ${name}, at`)
    await expect(call('probe', { asks: [{ x, y }] }, 'Codex')).rejects.toThrow('You have no picture of house yet that a dot could be in: look first, or say the view.')
    await expect(call('probe', { asks: [{ x: 5000, y: 1 }] })).rejects.toThrow('The dot 5000, 1 is in none of the last pictures: front is x 0 to 639, y 0 to 479;')
    await expect(call('probe', { asks: [{ x: 2, y: 2 }] })).rejects.toThrow('At the dot 2, 2 (front) there is nothing but what is behind.')
  })

  it('look comes near a place, from where one likes, and shows it straight on when nobody says from where', async () => {
    const { call } = desk()
    await call('look', { at: [0.3, 0.5, 0.1], wide: 0.2 })
    expect(drew.map(({ eye }) => [eye.target, Math.abs(eye.turn) < 60, widthOf(eye, 640 / 560).toFixed(6)])).toEqual([[[0.3, 0.5, 0.1], true, '0.200000'], [[0.3, 0.5, 0.1], true, '0.200000']])
    await call('look', { from: [0, 0.5, 5], at: [0, 0.5, 0] })
    expect(drew.at(-1).eye).toMatchObject({ turn: 0, lift: 0, far: 5, target: [0, 0.5, 0] })
  })

  it('look lights up a choice by itself, and tells what it means', async () => {
    const { call } = desk()
    const told = await call('look', { choose: { object: 'Wall', select: { facing: 'front' } } })
    expect(told).toContain('Wall, {"facing":"front"}: 1 face, 4 edges or 4 points, by what a change takes; shown and told as faces.')
    expect(told).toContain('2 m², looking [0, 0, 1] on the whole; one piece; bounded by 1 line of 4 edges, closed; no open edge')
    expect(drew[0]).toMatchObject({ mode: 'mesh', meshes: ['Wall'] })
    expect(drew[0].over).toBe(3) // the lines of its mesh, the face, and the line round that
    await expect(call('look', { choose: { object: 'Wall', select: { tag: 'door' } } })).rejects.toThrow('{"tag":"door"} means nothing of Wall. It has 6 faces, x -1 to 1, y 0 to 1, z -0.1 to 0.1.')
    await expect(call('look', { choose: { object: 'Wall', select: { near: [0, 3, 0], radius: 0.1 } } })).rejects.toThrow('Its surface is nearest to that place at [0, 1, 0], 2 m away.')
    await expect(call('look', { choose: { object: 'Wall', select: { up: 1 } } })).rejects.toThrow('select takes a choice of all, facing')
  })

  it('look cuts a model open, and a dot of the cut is the inside of it', async () => {
    const { call } = desk()
    const told = await call('look', { inside: { at: [0, 0, 0], way: 'front' }, views: ['front'] })
    expect(told).toContain('Cut open at [0, 0, 0]: what lies to [0, 0, 1] of that is taken away')
    const [view] = views(told)
    const camera = new Eye(nearer({ ...START, ...view, target: view.at }, view, view.size[0] / view.size[1])).frame(view.size[0] / view.size[1])
    const at = onto(camera, [0.2, 0.3, 0], { w: view.size[0], h: view.size[1] })
    const answer = await call('probe', { asks: [{ x: Math.round(at.x), y: Math.round(at.y) }] })
    const [, x, y, z] = answer.match(/Wall, inside of it, where it is cut open, at \[(.*), (.*), (.*)\], looking \[0, 0, 1\]/)
    expect([Math.abs(x - 0.2) < 0.006, Math.abs(y - 0.3) < 0.006, z]).toEqual([true, true, '0'])
  })

  it('look sets a model beside a picture of the project', async () => {
    const { call } = desk(HOUSE, { 'art/house.png': new Uint8Array([1]), 'notes.txt': 'x' })
    const outline = new Painter().shoot(null, null, { width: 480, height: 460 })
    vi.stubGlobal('createImageBitmap', async () => ({ width: 480, height: 460 }))
    HTMLCanvasElement.prototype.getContext().getImageData = () => outline
    const told = await call('look', { beside: 'art/house.png' })
    expect(told).toContain('Against art/house.png, front: the outlines share 100 %, where the same would be 100. Hardly anything differs.')
    expect(told).toContain('- the model, front: x 486 to 965, y 0 to 459; view {"turn":0')
    await expect(call('look', { beside: 'notes.txt' })).rejects.toThrow('There is no file notes.txt')
  })

  it('look has the model as it was some steps ago beside it', async () => {
    const { call } = desk()
    await expect(call('look', { before: 1 })).rejects.toThrow('There is no step before this one in house that could be shown.')
    for (const y of [2, 3]) await call('change', { objects: [{ name: 'Lid', position: [0, y, 0] }], look: false })
    drew.length = 0
    const told = await call('look', { before: 2, views: ['corner'] })
    expect(told).toContain('Before: as it was ahead of “Change Lid”, “Change Lid”.')
    expect(drew.map(({ scene }) => scene.objects[2].position[1])).toEqual([1.5, 3])
    expect(drew[0].eye).toEqual(drew[1].eye)
    expect(await call('look', { before: 9, views: ['corner'] })).toContain('There are only 2 steps')
  })

  // A sculpt is hidden once it has a light version, which stands in the same place, and is worked on after that as well.
  const PAIR = { forge_model: 1, materials: { Clay: { color: '#998877' } }, objects: [
    { name: 'Rock high', shape: 'icosphere', radius: 0.5, detail: 4, material: 'Clay', high: true, hidden: true },
    { name: 'Rock', shape: 'icosphere', radius: 0.5, detail: 1, looksOf: ['Rock high'] },
    box('Post', { position: [2, 0, 0] }),
  ] } // prettier-ignore

  it('what a tool works on is in its pictures also where the model has it hidden, by itself, and that is said', async () => {
    const { call, scene } = desk(PAIR)
    const spot = [0, 0, 0.5]
    const calls = [
      ['sculpt', { object: 'Rock high', strokes: [{ brush: 'draw', at: spot, radius: 0.2, height: 0.05, detail: 0.05 }] }],
      ['sculpt', { object: 'Rock high', without: 0.05 }],
      ['mesh', { object: 'Rock high', ops: [{ kind: 'displace', height: 0.01, detail: 0 }] }],
      ['mesh', { object: 'Rock high', form: 'Tall', ops: [{ kind: 'move', select: { facing: 'up' }, by: [0, 0.2, 0] }] }],
      ['texture', { material: 'Clay', layers: ['wood'], set: { size: 256 } }],
      ['texture', { material: 'Rust', base: 'rusty iron', objects: ['Rock high'], set: { size: 256 } }],
      ['mask', { material: 'Rust', layer: 1, mask: 'facing' }],
      ['paint', { object: 'Rock high', size: 256, add: [{ kind: 'fill', opacity: 0.5 }] }],
      ['brush', { object: 'Rock high', strokes: [[spot]], radius: 0.1 }],
      ['material', { name: 'Rust', set: { roughness: 0.3 } }],
      ['look', { objects: ['Rock high'] }],
      ['look', { choose: { object: 'Rock high', select: { facing: 'up' } } }],
      ['bake', { object: 'Rock high', what: 'form' }],
    ]
    for (const [tool, input] of calls) {
      drew.length = 0
      const told = await call(tool, input)
      expect(told, tool).toContain('Rock high is hidden in the model: the pictures show it all the same, by itself.')
      expect(drew.length, tool).toBeGreaterThan(0)
      for (const { meshes } of drew) expect(meshes, tool).toEqual(['Rock high'])
    }
    expect(scene('house').objects[0].hidden).toBe(true)
    // With others that were asked for, or among all else; and what only changes it says that it is not there.
    drew.length = 0
    expect(await call('look', { objects: ['Rock high', 'Post'] })).toContain('all the same, with nothing but what was asked for.')
    expect(drew[0].meshes).toEqual(['Rock high', 'Post'])
    await call('look', { objects: ['Rock high'], only: false })
    expect(drew.at(-1).meshes).toEqual(['Rock high', 'Rock', 'Post'])
    expect(await call('change', { objects: [{ name: 'Rock high', position: [0, 0.1, 0] }] })).toContain('Rock high is hidden, so the pictures do not have it: look with objects shows it.')
    expect(drew.at(-1).meshes).toEqual(['Rock', 'Post'])
  })

  it('a form that is sculpted or changed is seen wholly there, beside the body at rest, and no body is made for that', async () => {
    const { call, scene } = desk({ forge_model: 1, objects: [{ name: 'Face', shape: 'sphere', radius: 0.5, modifiers: [{ kind: 'remesh', edge: 0.06 }], forms: { blink: { value: 0.2, modifiers: [{ kind: 'move', select: { facing: 'up' }, by: [0, -0.1, 0] }] } } }] })
    const made = vi.spyOn(Maker.prototype, 'make')
    const values = () => drew.map(({ scene: { objects } }) => Object.entries(objects[0].forms).map(([name, { value = 0 }]) => `${name} ${value}`).join())
    const stroke = { brush: 'draw', at: [0, -0.1, 0.49], radius: 0.15, height: 0.03 }
    const told = await call('sculpt', { object: 'Face', form: 'smile', strokes: [stroke] })
    expect(told).toContain('At rest there is none of it: a value under forms brings it, or "form smile" in a clip.')
    expect(told).toContain('The pictures have the form smile wholly there, and the last one the body at rest.')
    expect(told).toMatch(/In the picture: all of it, with smile is x 0 .*; nearer, where the strokes were, with smile is x .*; the same at rest is x /)
    expect(values()).toEqual(['blink 0.2,smile 1', 'blink 0.2,smile 1', 'blink 0.2,smile 0'])
    expect(drew[1].eye).toEqual(drew[2].eye)
    // The model is opened, its form is tried and it is written: none of that is for the pictures.
    const before = made.mock.calls.length
    await call('look', {})
    expect(made.mock.calls.length).toBe(before)
    drew.length = 0
    expect(await call('mesh', { object: 'Face', form: 'blink', ops: [{ kind: 'move', select: { facing: 'down' }, by: [0, 0.05, 0] }] })).toContain('The pictures have the form blink wholly there')
    expect(values()).toEqual(['blink 1,smile 0', 'blink 1,smile 0', 'blink 0.2,smile 0'])
    // Also where no stroke says from which side.
    drew.length = 0
    await call('sculpt', { object: 'Face', form: 'smile', back: 1, strokes: [{ ...stroke, height: 0.04 }] })
    await call('sculpt', { object: 'Face', form: 'smile', back: 1 })
    expect(drew).toHaveLength(6)
    expect(scene('house').objects[0].forms.blink.value).toBe(0.2)
  })

  it('what a mesh change did is looked at from where it is seen, and what a form moves, not what was new before', async () => {
    // A shelf that is open to the front: what is done to its floor is under its roof.
    const shelf = { name: 'Shelf', join: 'union', children: [box('Roof', { size: [1, 0.2, 1], position: [0, 0.5, 0] }), box('Back', { size: [1, 1, 0.2], position: [0, 0, -0.4] }), box('Floor', { size: [1, 0.2, 1], position: [0, -0.5, 0] })] }
    const block = box('Block', { modifiers: [{ kind: 'extrude', select: { facing: 'up' }, by: 0.1 }], forms: { sags: { modifiers: [{ kind: 'move', select: { facing: 'down' }, by: [0, -0.1, 0] }] } } })
    const { call } = desk({ forge_model: 1, objects: [shelf, { ...block, position: [3, 0, 0] }] })
    drew.length = 0
    expect(await call('mesh', { object: 'Shelf', ops: [{ kind: 'inset', select: { near: [0, -0.4, 0.1], radius: 0.05, facing: 'up' }, by: 0.1 }] })).toContain('nearer: what changed of Shelf')
    const [x, y, z] = Eye.at(drew[1].eye)
    const part = (0.4 - -0.4) / (y - -0.4) // of the way from the middle of the floor to the eye, where the roof begins
    expect(part > 1 || part < 0 || Math.abs(x * part) > 0.5 || 0.1 + (z - 0.1) * part > 0.5).toBe(true)
    drew.length = 0
    await call('mesh', { object: 'Block', form: 'sags', ops: [{ kind: 'move', select: { facing: 'down' }, by: [0, -0.05, 0] }] })
    expect(drew[1].eye.lift).toBeLessThan(0)
  })

  it('a picture of a form alone does not wait for paint, and what is done to the form of a large painted body is seen in clay', async () => {
    const layers = [{ kind: 'noise', color: '#884422' }]
    const { call } = desk({ forge_model: 1, materials: { Skin: { size: 64, layers } }, objects: [{ name: 'Head', shape: 'sphere', radius: 0.5, material: 'Skin', modifiers: [{ kind: 'remesh', faces: 51000 }] }, { name: 'Cap', shape: 'box', size: [0.4, 0.1, 0.4], position: [0, 0.6, 0], material: 'Skin' }] })
    const painted = vi.spyOn(Brush.prototype, 'make')
    const keys = () => painted.mock.calls.splice(0).map(([{ coats, mesh }]) => coats && mesh.index.length / 3).filter(Boolean)
    for (const mode of ['clay', 'mesh', 'silhouette']) await call('look', { mode })
    expect(keys()).toEqual([])
    const stroke = { brush: 'draw', at: [0, 0, 0.5], radius: 0.1, height: 0.02 }
    drew.length = 0
    expect(await call('sculpt', { object: 'Head', strokes: [stroke] })).toContain('The pictures are in clay, as the paint of Head takes long to be made anew on so many faces: look shows it painted.')
    expect(await call('mesh', { object: 'Head', ops: [{ kind: 'displace', height: 0.005, detail: 0 }] })).toContain('The pictures are in clay')
    expect(drew.map(({ mode }) => mode)).toEqual(['clay', 'clay', 'clay', 'clay'])
    // Whoever only asks for a place is told all but its colour.
    const asks = [{ at: [0, 0, 0.5], object: 'Head' }]
    expect(await call('probe', { asks })).toContain('its texture there is not told: that of Head has still to be made, which takes long on so many faces.')
    expect(keys()).toEqual([12])
    // A small one is painted at once, and the large one when somebody wants to see it so.
    expect(await call('mesh', { object: 'Cap', ops: [{ kind: 'move', select: { facing: 'up' }, by: [0, 0.05, 0] }], look: false })).not.toContain('clay')
    await call('look', {})
    expect(keys().sort((a, b) => a - b)).toEqual([12, expect.any(Number)])
    expect(await call('probe', { asks })).toContain('its texture there: colour #')
    expect(keys().filter((n) => n > 12)).toEqual([expect.any(Number), expect.any(Number)].slice(0, 1))
  }, 60_000)

  it('sculpt shows all of a stroke from a side from which it is seen, also of one that winds round a body or lies within it', async () => {
    const round = (r, foot, top, turns) => Array.from({ length: 41 }, (_, i) => [r * Math.cos((i / 40) * turns * 2 * Math.PI), foot + ((top - foot) * i) / 40, r * Math.sin((i / 40) * turns * 2 * Math.PI)])
    const { call } = desk({ forge_model: 1, objects: [
      { name: 'Staff', shape: 'cylinder', radius: 0.1, height: 3, modifiers: [{ kind: 'remesh', edge: 0.03 }] },
      { name: 'Bowl', shape: 'lathe', profile: [[0, 0], [0.4, 0], [0.4, 0.6], [0.36, 0.6], [0.36, 0.04], [0, 0.04]], position: [0, 0, 0], modifiers: [{ kind: 'remesh', edge: 0.03 }] },
    ] }) // prettier-ignore
    const [w, h] = [640, 560]
    for (const [object, path] of [['Staff', round(0.1, 0.9, 1.4, 4)], ['Bowl', round(0.36, 0.2, 0.2, 1)]]) {
      drew.length = 0
      expect(await call('sculpt', { object, strokes: [{ brush: 'draw', path, radius: 0.1, height: 0.01 }] })).toContain('nearer, where the strokes were')
      const { eye } = drew[1]
      const camera = new Eye(eye).frame(w / h)
      expect(path.map((at) => onto(camera, at, { w, h })).every((dot) => dot && dot.x > 0 && dot.x < w && dot.y > 0 && dot.y < h), object).toBe(true)
      const [x, , z] = Eye.at(eye)
      // From beside it half of what winds round a staff is seen; what lies within a bowl only from above.
      if (object === 'Staff') expect(path.filter((at) => at[0] * (x - at[0]) + at[2] * (z - at[2]) > 0).length).toBeGreaterThan(path.length * 0.35)
      else expect(eye.lift).toBeGreaterThan(45)
    }
  })

  it('look shows the textures of a group as they lie on the square: those of the bodies in it', async () => {
    const { call } = desk({ forge_model: 1, materials: { Rust: { size: 256, layers: [{ kind: 'rust' }] } }, objects: [{ name: 'Crate high', high: true, hidden: true, children: [box('Boards', { material: 'Rust' }), box('Nail', { position: [0, 1, 0] })] }, box('Other', { position: [3, 0, 0], material: 'Rust' })] })
    const told = await call('look', { objects: ['Crate high'], flat: true })
    expect(told).toContain('- Boards: colour, 256 pixels: ')
    expect(told).toContain('Nail has no texture of its own: nothing on it has layers')
    expect(told).not.toContain('Other')
  })

  it('tells how much of a hidden body each layer is on, and finds a dot of its picture again', async () => {
    const { call } = desk(PAIR)
    const said = await call('texture', { material: 'Clay', layers: ['wood', { kind: 'fill', mask: 'facing' }], set: { size: 256 } })
    expect(said).toMatch(/1\. wood: as it comes; on all of it\n {2}2\. fill: .*; on \d+ %/)
    expect(said).not.toContain('Nothing is made of it yet')
    await expect(call('texture', { material: 'Clay', add: [{ kind: 'fill', mask: 'hollows' }], objects: ['Rock high'] })).rejects.toThrow('would show nowhere on Rock high')
    await call('look', { objects: ['Rock high'], views: ['front'] })
    const told = await call('probe', { asks: [{ x: 512, y: 384 }] })
    expect(told).toMatch(/^1\. the dot 512, 384 \(front\): Rock high, at/)
    expect(told).not.toContain('the model was changed since')
    expect(told).toContain('its texture there: colour')
    // What lies in a join has no body of its own, and stays as it is: the join would be another one with it.
    const parts = sceneOf([{ name: 'Set', hidden: true, children: [{ name: 'Cup', join: 'subtract', children: [box('Cut', { hidden: true }), box('Body')] }] }])
    expect(bared(parts, ['Cut', 'None']).hid).toEqual(['Cut'])
    expect(bared(parts, ['Cut']).scene.objects[0]).toEqual({ ...parts.objects[0], hidden: undefined })
  })

  it('look shows bones and whose a skin is, and a movement from each side that is asked for', async () => {
    const bent = { forge_model: 1, objects: [{ name: 'Bone', bone: [0, 0.4, 0] }, box('A', { skin: { bones: ['Bone'] } })], clips: { nod: { length: 1, tracks: { Bone: { rotation: [[0, [0, 0, 0]], [1, [30, 0, 0]]] } } } } }
    const { call } = desk(bent)
    await call('look', { views: ['front'] })
    await call('look', { views: ['front'], bones: true, weights: 'Bone' })
    expect(drew.map(({ bones, weights }) => [bones, weights])).toEqual([[false, null], [true, 'Bone']])
    const told = await call('look', { clip: 'nod', views: ['front', 'right'], times: [0, 0.5] })
    expect(told.match(/^- .*?:/gm)).toEqual(['- front, 0 s:', '- front, 0.5 s:', '- right, 0 s:', '- right, 0.5 s:'])
    await expect(call('look', { clip: 'nod', views: ['front', 'right', 'top'], times: [0, 0.2, 0.4, 0.6, 0.8] })).rejects.toThrow('15 pictures, and a sheet has 12 at most')
    await expect(call('look', { weights: 'A' })).rejects.toThrow('weights takes "all" or the name of a bone, not A')
    await expect(desk().call('look', { bones: true })).rejects.toThrow('house has no bones to show')
  })

  it('probe answers several questions at once, and what one of them has not', async () => {
    const { call } = desk()
    const told = await call('probe', { asks: [{ from: [0.9, 0.2, 5], way: 'back' }, { at: [0, 0.5, 0] }, { from: [0, 5, 5], way: 'up' }, { select: { facing: 'up' }, object: 'Wall' }, { select: 'all' }] })
    const [ray, place, none, choice, whose] = told.split(/\n(?=\d\. )/)
    expect(ray).toMatch(/^1\. the ray from \[0\.9, 0\.2, 5\] along \[0, 0, -1\]: Wall, at \[0\.9, 0\.2, 0\.1\], looking \[0, 0, 1\]\n {2}it goes 4\.9 m until there\n {2}face \d of 6, 4 corners: /)
    expect(ray).toContain('0.2 m thick, straight through; flat there')
    expect(ray).toContain('its faces turn by 90°')
    expect(place).toContain('the place itself is 0.1 m inside it, below its surface')
    expect(none).toBe('3. The ray from [0, 5, 5] along [0, 1, 0] meets nothing.')
    expect(choice).toContain('0.4 m², looking [0, 1, 0]')
    expect(choice).toContain('to pass on: {"object":"Wall","select":{"facing":"up"}}')
    expect(whose).toBe('5. Say of which object: a choice is about one body.')
    await expect(call('probe', { asks: [{}] })).rejects.toThrow('Ask with x and y (a dot of a picture), with at (a place), with from and way (a ray), or with select (a choice).')
  })

  it('probe tells through which places the lines of chosen edges go, as a path for a tube or a stroke', async () => {
    const { call } = desk()
    const told = await call('probe', { asks: [{ select: { facing: 'up', outline: true }, as: 'edges', object: 'Wall' }] })
    const [, long, path] = told.match(/way 1, ([\d.]+) m, closed, goes through (\[.*\])/)
    expect(Number(long)).toBeCloseTo(4.4, 2)
    const places = JSON.parse(path)
    expect(places.length).toBeGreaterThanOrEqual(4)
    for (const [, y] of places) expect(y).toBeCloseTo(1, 6)
  })

  it('probe is short about each of many places', async () => {
    const { call } = desk()
    const asks = Array.from({ length: 8 }, (_, i) => ({ from: [0.1 * i, 0.5, 5], way: 'back', object: 'Wall' }))
    const told = await call('probe', { asks })
    expect(told.split('\n').length).toBeLessThan(8 * 3 + 2)
    expect(told).toContain('8. the ray from [0.7, 0.5, 5] along [0, 0, -1]: Wall, at [0.7, 0.5, 0.1]')
    expect(told).toContain('0.2 m thick')
    expect(told).toContain('Of more than 6 questions each has only its place')
    expect(told).not.toContain('to pass on: {')
  })

  it('probe gives what a change can be told, on the first of several copies', async () => {
    const { call } = desk()
    const pass = (told) => JSON.parse(told.match(/to pass on: (.*)$/m)[1])
    const [first, second] = [await call('probe', { asks: [{ from: [0.6, 0.5, 5], way: 'back' }] }), await call('probe', { asks: [{ from: [-0.62, 0.53, 5], way: 'back' }] })]
    expect(pass(first)).toMatchObject({ object: 'Knob', select: { near: [0.6, 0.5, 0.2] } })
    expect(second).toContain('on a copy: a change is made on the first one')
    const { places, select } = pass(second)
    expect([places, select.near.slice(0, 2)]).toEqual(['body', [0.02, 0.03]])
    // It finds the same faces again.
    const back = await call('probe', { asks: [{ select, object: 'Knob' }], places })
    expect(back).not.toContain('means no')
  })

  it('probe asks of a moment of a movement', async () => {
    const { call } = desk({ ...HOUSE, clips: { rise: { length: 1, play: 'once', tracks: { Wall: { position: [[0, [0, 0.5, 0], 'linear'], [1, [0, 4.5, 0]]] } } } } })
    const ask = { asks: [{ from: [0.9, 9, 0], way: 'down' }] }
    expect(await call('probe', ask)).toContain('Wall, at [0.9, 1, 0]')
    expect(await call('probe', { ...ask, clip: 'rise', time: 0.5 })).toContain('Wall, at [0.9, 3, 0]')
  })

  it('measure says what a body holds, and when it is asked how it stands and how thick it is', async () => {
    const { call } = desk()
    const told = await call('measure', { objects: ['Wall', 'Knob', 'Lid'] })
    expect(told).toContain('  closed, holds 0.4 m³; surface 5.2 m²; 6 faces (of four corners), 8 points, 12 triangles')
    expect(told).toMatch(/2 bodies, those that run into one another counted twice; closed, holds 8\.\d+ litres/)
    expect(told).toContain('  not closed; surface 0.16 m²; 1 face')
    expect(told).not.toContain('stands')
    const more = await call('measure', { objects: ['Wall'], more: true, density: 700 })
    expect(more).toContain('at 700 kg/m³ it weighs 280 kg')
    expect(more).toContain('the middle of its mass is [0, 0.5, 0]: by itself it stands, 0.1 m from tipping over')
    expect(more).toMatch(/it is (0\.2|1|2) m thick for the most, and at the thinnest, \[.*\], 0\.2 m/)
  })
})

it('what a file said some steps ago goes back as far as its steps do', async () => {
  const { bridge } = project({ 'models/a/scene.json': 'one\n', 'models/b/scene.json': 'x\n' })
  const steps = await Steps.open(bridge)
  const path = 'models/a/scene.json'
  for (const [title, text] of [['Two', 'one\ntwo\n'], ['Three', 'one\ntwo\nthree\n']]) await steps.run({ title, by: 'You' }, (work) => work.write(path, text))
  await steps.run({ title: 'Other', by: 'You' }, (work) => work.write('models/b/scene.json', 'y\n'))
  const said = (count, text = 'one\ntwo\nthree\n') => before(steps, path, text, count)
  expect([said(1).text, said(1).steps.map((one) => one.title)]).toEqual(['one\ntwo\n', ['Three']])
  expect(said(9).text).toBe('one\n')
  expect(before(steps, 'models/c/scene.json', '', 1)).toBeNull()
  // What somebody wrote over it since cannot be taken back.
  expect(said(1, 'all else\n')).toBeNull()
})

it('a sheet has room for as many pictures as are asked for', () => {
  expect([1, 2, 5, 12].map((n) => tileFor(n)[0])).toEqual([1, 2, 6, 12])
})
