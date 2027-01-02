// @vitest-environment node
// Model's textures, by their numbers: a body that is laid flat has no two faces in one place and is hardly stretched; the
// same layers always give the same pictures; masks are where they say; nothing breaks off where a piece of a body ends;
// and what comes out of it is a .glb that Khronos's own checker finds nothing to say of.
import { deflateSync, inflateSync } from 'node:zlib'
import validator from 'gltf-validator'
import { beforeAll, describe, expect, it, vi } from 'vitest'
import { filled } from '../../../extensions/model/doc/fields.js'
import { MATERIAL, READY } from '../../../extensions/model/doc/looks.js'
import { readScene } from '../../../extensions/model/doc/scene.js'
import { finish, pack, weld } from '../../../extensions/model/geo/body.js'
import { CHANGES, step } from '../../../extensions/model/geo/change.js'
import { trianglesOf } from '../../../extensions/model/geo/ops/unwrap.js'
import { SHAPES, shaped } from '../../../extensions/model/geo/shapes.js'
import { unpack as apartOf } from '../../../extensions/model/in/apart.js'
import { Shelf } from '../../../extensions/model/in/files.js'
import { frozenOf, glbOf, looksOf } from '../../../extensions/model/out/glb.js'
import { Brush } from '../../../extensions/model/paint/brush.js'
import { Coats, Sheet } from '../../../extensions/model/paint/coats.js'
import { readPaint } from '../../../extensions/model/paint/fields.js'
import { pngOf, readPicture } from '../../../extensions/model/paint/png.js'
import { TEXTURED } from '../../../extensions/model/paint/ready.js'
import { rowsOf } from '../../../extensions/model/paint/stack.js'
import { MeshStandardMaterial } from '../../../extensions/model/vendor/three.js'
import { Painter } from '../../../extensions/model/view/painter.js'
import { built, sceneOf } from './model-kit.js'
import { UNDER, bodyOf, change, painted, seenAt } from './model-paint-kit.js'

// ---- laid flat -----------------------------------------------------------------------------------------------

// flatness tells of the places of a body's faces on the square: how much of it two of them share, how many lie on their
// back, how much longer one way than the other they are, on the mean, and how much denser the densest is.
function flatness(of, size = 1024) {
  const { tris, corners } = trianglesOf(of, of.faces.map((_, f) => f))
  const place = (i) => [of.uvs[corners[i][0]][corners[i][1] * 2], of.uvs[corners[i][0]][corners[i][1] * 2 + 1]]
  const seen = new Uint8Array(size * size)
  const out = { twice: 0, full: 0, turned: 0, outside: 0 }
  let [sum, whole] = [0, 0]
  const dense = []
  for (let t = 0; t < tris.length; t += 3) {
    const [p, q, r] = [0, 1, 2].map((k) => [...of.points.slice(tris[t + k] * 3, tris[t + k] * 3 + 3)])
    const [a, b, c] = [place(t), place(t + 1), place(t + 2)]
    if ([...a, ...b, ...c].some((n) => n < -1e-6 || n > 1 + 1e-6)) out.outside++
    const [e, f] = [q.map((n, k) => n - p[k]), r.map((n, k) => n - p[k])]
    const x1 = Math.hypot(...e)
    const x2 = e.reduce((s, n, k) => s + n * f[k], 0) / x1
    const y2 = Math.sqrt(Math.max(0, Math.hypot(...f) ** 2 - x2 * x2))
    const area = (x1 * y2) / 2
    if (!(area > 1e-14)) continue
    // How the square lies on the triangle, as two lengths across one another.
    const [m, n] = [(b[0] - a[0]) / x1, (b[1] - a[1]) / x1]
    const [o, s] = [(c[0] - a[0] - m * x2) / y2, (c[1] - a[1] - n * x2) / y2]
    if (m * s - n * o <= 0) out.turned++
    const [g, h] = [Math.hypot((m + s) / 2, (n - o) / 2), Math.hypot((m - s) / 2, (n + o) / 2)]
    sum += ((g + h) / Math.max(Math.abs(g - h), 1e-9)) * area
    whole += area
    dense.push([Math.sqrt(Math.abs(m * s - n * o)), area])
    const [ax, ay, bx, by, cx, cy] = [...a, ...b, ...c].map((one) => one * size)
    const det = (bx - ax) * (cy - ay) - (cx - ax) * (by - ay)
    for (let y = Math.floor(Math.min(ay, by, cy)); y <= Math.min(size - 1, Math.max(ay, by, cy)); y++) {
      for (let x = Math.floor(Math.min(ax, bx, cx)); x <= Math.min(size - 1, Math.max(ax, bx, cx)); x++) {
        const u = ((x + 0.5 - ax) * (cy - ay) - (y + 0.5 - ay) * (cx - ax)) / det
        const v = ((bx - ax) * (y + 0.5 - ay) - (by - ay) * (x + 0.5 - ax)) / det
        if (!(u > 1e-7 && v > 1e-7 && u + v < 1 - 1e-7)) continue
        out[seen[y * size + x] ? 'twice' : 'full']++
        seen[y * size + x] = 1
      }
    }
  }
  dense.sort((a, b) => a[0] - b[0])
  const at = (part) => {
    let left = whole * part
    return dense.find(([, area]) => (left -= area) <= 0)?.[0] ?? dense.at(-1)[0]
  }
  return { ...out, full: out.full / size / size, stretch: sum / whole, uneven: at(0.99) / at(0.01) }
}

describe('a body laid flat', () => {
  const BODIES = {
    'a box': () => bodyOf('box'),
    'a box with round edges': () => bodyOf('box', { bevel: 0.1 }),
    'a cylinder': () => bodyOf('cylinder', { radius: 0.2, height: 1 }),
    'a cone': () => bodyOf('cylinder', { top: 0 }),
    'a sphere': () => bodyOf('sphere'),
    'a torus': () => bodyOf('torus'),
    'a twisted box': () => bodyOf('box', {}, ['subdivide', { times: 2 }], ['twist', { angle: 180 }]),
    'a noisy ball': () => bodyOf('sphere', { detail: 'high' }, ['noise', { amount: 0.15, size: 0.3 }]),
  }
  it.each(Object.keys(BODIES))('%s has no two faces in one place, none on its back, and is hardly stretched', (name) => {
    const of = BODIES[name]()
    const flat = change(of, 'unwrap')
    const { twice, turned, outside, full, stretch, uneven } = flatness(flat)
    expect({ twice, turned, outside }).toEqual({ twice: 0, turned: 0, outside: 0 })
    expect(stretch).toBeLessThan(1.1)
    expect(uneven).toBeLessThan(2)
    expect(full).toBeGreaterThan(0.25)
    // It is the same body, with other places alone.
    expect(flat.faces).toBe(of.faces)
    expect([...flat.points]).toEqual([...of.points])
  })

  it('a join, whose mesh is of many small triangles, too', async () => {
    const scene = sceneOf([{ name: 'Mug', join: 'subtract', blend: 0.02, children: [{ name: 'A', shape: 'cylinder', radius: 0.3, height: 0.8 }, { name: 'B', shape: 'cylinder', radius: 0.25, height: 0.8, position: [0, 0.1, 0] }], modifiers: [{ kind: 'unwrap' }] }])
    const { mesh } = (await built(scene)).of(scene.objects[0], scene)
    const { twice, turned, stretch } = flatness(weld(mesh))
    expect(turned).toBe(0)
    expect(twice).toBeLessThan(5)
    expect(stretch).toBeLessThan(1.15)
  })

  it('is laid the same each time, and filled by one picture from a side where somebody says so', () => {
    const one = bodyOf('torus', {}, ['unwrap'])
    expect(bodyOf('torus', {}, ['unwrap']).uvs).toEqual(one.uvs)
    const plane = bodyOf('box', { size: [2, 1, 1] }, ['unwrap', { how: 'plane', from: 'front', select: { facing: 'front' } }])
    const front = plane.faces.findIndex((face) => face.every((i) => plane.points[i * 3 + 2] > 0.49))
    const [us, vs] = [0, 1].map((k) => plane.uvs[front].filter((_, i) => i % 2 === k))
    expect([Math.min(...us), Math.max(...us), Math.min(...vs), Math.max(...vs)]).toEqual([0, 1, 0, 1]) // a picture fills it
    // The other faces keep the places they had.
    const other = plane.faces.findIndex((_, f) => f !== front)
    expect(plane.uvs[other]).toEqual(bodyOf('box', { size: [2, 1, 1] }).uvs[other])
  })

  it('says what is wrong with a choice that finds nothing', () => {
    expect(() => bodyOf('box', {}, ['unwrap', { select: { tag: 'lid' } }])).toThrow('unwrap: select means no face of this body')
  })
})

// ---- pictures ------------------------------------------------------------------------------------------------

const RED = { kind: 'fill', color: '#ff0000' }

describe('the pictures of a texture', () => {
  it('are the same byte for byte each time, and others with another seed', () => {
    const layers = [{ kind: 'wood', knots: 0.5 }, { kind: 'rust', mask: [{ by: 'edges', ragged: 0.8 }, { by: 'noise', how: 'plus' }] }, { kind: 'scratches' }]
    const [one, two] = [0, 1].map(() => painted(bodyOf('box', { bevel: 0.05 }), layers, { occlusion: 0.5 }).maps)
    for (const key of ['colour', 'normal', 'rough']) expect(Buffer.compare(Buffer.from(one[key]), Buffer.from(two[key])), key).toBe(0)
    const other = painted(bodyOf('box', { bevel: 0.05 }), [{ ...layers[0], seed: 2 }, ...layers.slice(1)], { occlusion: 0.5 }).maps
    expect(Buffer.compare(Buffer.from(one.colour), Buffer.from(other.colour))).not.toBe(0)
  })

  it('what says the same everywhere is no picture, but a number', () => {
    const { maps } = painted(bodyOf('box'), [{ ...RED, roughness: 0.25, metalness: 1 }])
    expect([maps.colour, maps.normal, maps.rough, maps.glow]).toEqual([null, null, null, null])
    expect(maps.plain.colour).toEqual([1, 0, 0, 1])
    expect(maps.plain.rough[1]).toBeCloseTo(0.25, 2)
    expect(maps.plain.rough[2]).toBe(1)
  })

  it('a mask by edges is on the edges of a box and not on its sides, and by facing only on top', () => {
    const edges = painted(bodyOf('box'), [{ ...RED, mask: { by: 'edges', ragged: 0 } }], { size: 512 })
    expect(seenAt(edges, 'colour', [0.499, 0, 0.5], [0, 0, 1])[1]).toBeLessThan(0.1)
    for (const p of [[0, 0, 0.5], [0.3, 0.3, 0.5], [-0.4, 0, 0.5]]) expect(seenAt(edges, 'colour', p, [0, 0, 1])[1]).toBeCloseTo(0.8, 1)
    expect(edges.maps.covers[0][0]).toBeGreaterThan(0.02)
    expect(edges.maps.covers[0][0]).toBeLessThan(0.2)
    const top = painted(bodyOf('box'), [{ ...RED, mask: { by: 'facing', ragged: 0 } }])
    expect(top.maps.covers[0][0]).toBeCloseTo(1 / 6, 2)
    expect(seenAt(top, 'colour', [0.2, 0.5, 0.1], [0, 1, 0])[1]).toBeLessThan(0.02)
    expect(seenAt(top, 'colour', [0.5, 0.2, 0.1], [1, 0, 0])[1]).toBeCloseTo(0.8, 2)
    expect(painted(bodyOf('box'), [{ ...RED, mask: { by: 'facing', ragged: 0, invert: true } }]).maps.covers[0][0]).toBeCloseTo(5 / 6, 2)
  })

  it('a mask by hollows is where two bodies meet, and by height runs from the foot to the top', async () => {
    const scene = sceneOf([{ name: 'Step', join: 'union', children: [{ name: 'A', shape: 'box', size: [2, 0.2, 2] }, { name: 'B', shape: 'box', size: [0.6, 1, 0.6], position: [0, 0.6, 0] }] }])
    const of = weld((await built(scene)).of(scene.objects[0], scene).mesh)
    const dirt = painted(of, [{ ...RED, mask: { by: 'hollows', ragged: 0 } }], { size: 512 })
    const green = (p, look) => seenAt(dirt, 'colour', p, look)[1]
    expect(green([0.31, 0.1, 0], [0, 1, 0])).toBeLessThan(0.4)
    expect(green([0.95, 0.1, 0.9], [0, 1, 0])).toBeCloseTo(0.8, 1)
    expect(green([0, 1.1, 0], [0, 1, 0])).toBeCloseTo(0.8, 1)
    const { maps, mesh } = painted(bodyOf('box'), [{ ...RED, mask: { by: 'height', from: 0, to: 1, ragged: 0 } }])
    const at = [-0.4, 0, 0.4].map((y) => seenAt({ maps, mesh }, 'colour', [0, y, 0.5], [0, 0, 1])[1])
    expect(at[0]).toBeGreaterThan(at[1])
    expect(at[1]).toBeGreaterThan(at[2])
  })

  it('a mask by a tag, a mark and a choice is where those are', () => {
    const of = bodyOf('box', {}, ['subdivide', { times: 2 }], ['tag', { select: { facing: 'right' }, name: 'side' }], ['mark', { select: { facing: 'up' }, name: 'wet' }])
    const share = (mask) => painted(of, [{ ...RED, mask }]).maps.covers[0][0]
    expect(share({ by: 'tag', name: 'side' })).toBeCloseTo(1 / 6, 2)
    expect(share({ by: 'select', select: { facing: 'front' } })).toBeCloseTo(1 / 6, 2)
    expect(share({ by: 'mark', name: 'wet' })).toBeGreaterThan(1 / 6)
    expect(() => share({ by: 'tag', name: 'lid' })).toThrow('no face of the body is called lid: there are side')
    expect(() => share({ by: 'mark', name: 'dry' })).toThrow('the body has no mark called dry: there are wet')
  })

  it('go on across the borders of the pieces: both sides of a seam say the same', () => {
    const of = bodyOf('sphere', { detail: 'high' }, ['noise', { amount: 0.08, size: 0.3 }], ['unwrap'])
    const { maps, mesh } = painted(of, [{ kind: 'marble', scale: 0.3 }, { kind: 'fill', color: '#203010', mask: { by: 'hollows' } }], { size: 1024 })
    // Corners of the mesh that are in one place on the body, look the same way, and are in several on the square.
    const { positions, normals, uvs } = mesh
    const places = new Map()
    for (let i = 0; i < positions.length / 3; i++) {
      const key = [0, 1, 2].flatMap((k) => [Math.round(positions[i * 3 + k] * 1e5), Math.round(normals[i * 3 + k] * 1e3)]).join()
      places.set(key, [...(places.get(key) ?? []), i])
    }
    const read = (i, k) => {
      const [x, y] = [uvs[i * 2] * maps.size - 0.5, uvs[i * 2 + 1] * maps.size - 0.5]
      const [x0, y0] = [Math.floor(x), Math.floor(y)]
      const at = (a, b) => maps.colour[(b * maps.size + a) * 4 + k]
      return (at(x0, y0) * (x0 + 1 - x) + at(x0 + 1, y0) * (x - x0)) * (y0 + 1 - y) + (at(x0, y0 + 1) * (x0 + 1 - x) + at(x0 + 1, y0 + 1) * (x - x0)) * (y - y0)
    }
    const off = [...places.values()].filter((all) => all.length > 1).map(([a, b]) => Math.abs(read(a, 1) - read(b, 1)))
    expect(off.length).toBeGreaterThan(100)
    expect(off.reduce((sum, n) => sum + n, 0) / off.length).toBeLessThan(3) // of 255
  })

  it('a square with tile goes on into itself on all sides', () => {
    const coat = { under: UNDER, layers: readPaint([{ kind: 'noise', style: 'cracks', scale: 0.1, color: '#000000' }, { kind: 'brick', opacity: 0.5 }]).layers }
    const { maps } = new Brush().make({ key: 'x', square: 1, coat, size: 256 })
    const step = (a, b) => [0, 1, 2].reduce((sum, k) => sum + Math.abs(maps.colour[a * 4 + k] - maps.colour[b * 4 + k]), 0)
    let [within, across] = [0, 0]
    for (let n = 0; n < 256; n++) {
      across += step(n * 256 + 255, n * 256) + step(255 * 256 + n, n)
      within += step(n * 256 + 127, n * 256 + 128) + step(127 * 256 + n, 128 * 256 + n)
    }
    expect(across).toBeLessThan(within * 2)
  })

  it('bumps lean away from what stands out, to the side where it falls', () => {
    // A stroke along the middle of the front that stands out: left of it the normal leans left, right of it right.
    const bump = painted(bodyOf('box'), [{ kind: 'stroke', points: [[0, -0.4, 0.5], [0, 0.4, 0.5]], radius: 0.2, soft: 1, height: 0.1 }], { size: 512 })
    const { mesh, maps } = bump
    const lean = (x) => {
      const [r] = seenAt(bump, 'normal', [x, 0, 0.5], [0, 0, 1])
      return r * 2 - 1
    }
    // Which way right is on the front of the picture.
    const front = [...mesh.index.keys()].filter((i) => i % 3 === 0 && mesh.normals[mesh.index[i] * 3 + 2] > 0.9)[0]
    const [a, b, c] = [0, 1, 2].map((k) => mesh.index[front + k])
    const [du, dv, eu, ev] = [mesh.uvs[b * 2] - mesh.uvs[a * 2], mesh.uvs[b * 2 + 1] - mesh.uvs[a * 2 + 1], mesh.uvs[c * 2] - mesh.uvs[a * 2], mesh.uvs[c * 2 + 1] - mesh.uvs[a * 2 + 1]]
    const right = ((mesh.positions[b * 3] - mesh.positions[a * 3]) * ev - (mesh.positions[c * 3] - mesh.positions[a * 3]) * dv) / (du * ev - eu * dv)
    expect(maps.normal).not.toBeNull()
    expect(lean(0.1) * Math.sign(right)).toBeGreaterThan(0.2)
    expect(lean(-0.1) * Math.sign(right)).toBeLessThan(-0.2)
    expect(Math.abs(lean(0.4))).toBeLessThan(0.02)
  })

  it('strokes, words and decals are where somebody put them, also mirrored, and not on the other side of a thin body', () => {
    const thin = bodyOf('box', { size: [1, 1, 0.02] })
    const put = painted(thin, [{ kind: 'stroke', points: [[0.3, 0, 0.01]], radius: 0.1, soft: 0, color: '#ff0000', mirror: 'x' }], { size: 512 })
    const green = (p, look) => seenAt(put, 'colour', p, look)[1]
    expect(green([0.3, 0, 0.01], [0, 0, 1])).toBeLessThan(0.05)
    expect(green([-0.3, 0, 0.01], [0, 0, 1])).toBeLessThan(0.05)
    expect(green([0, 0, 0.01], [0, 0, 1])).toBeCloseTo(0.8, 1)
    expect(green([0.3, 0, -0.01], [0, 0, -1])).toBeCloseTo(0.8, 1)
    const words = painted(thin, [{ kind: 'text', text: 'I', at: [0, 0, 0.01], size: 0.4, color: '#000000' }], { size: 512 })
    expect(seenAt(words, 'colour', [0, 0, 0.01], [0, 0, 1])[0]).toBeLessThan(0.1)
    expect(seenAt(words, 'colour', [0.15, 0, 0.01], [0, 0, 1])[0]).toBeCloseTo(0.8, 1)
    expect(words.maps.covers[0][0]).toBeGreaterThan(0.005)
  })

  it('a picture lies as it is, not in a mirror: its left is on the left of who looks at it', () => {
    const picture = { width: 2, height: 1, data: Uint8Array.from([255, 0, 0, 255, 0, 0, 255, 255]) }
    const mesh = finish(bodyOf('box'))
    const layers = readPaint([{ kind: 'decal', file: 'a.png', at: [0, 0, 0.5], size: 0.8 }]).layers
    const { maps, mesh: laid } = new Brush().make({ key: 'x', mesh, shift: [0, 0, 0], body: null, coats: mesh.runs.map(() => ({ under: UNDER, layers, occlusion: 0 })), size: 256, pictures: { 'a.png': picture } })
    const at = (x) => seenAt({ maps, mesh: laid ?? mesh }, 'colour', [x, 0, 0.5], [0, 0, 1])
    expect(at(-0.35)[0]).toBeGreaterThan(0.9)
    expect(at(0.35)[2]).toBeGreaterThan(0.9)
  })

  it('five layers of 1024 by 1024 take the processor a moment', () => {
    const layers = [{ kind: 'noise' }, { kind: 'wood' }, { kind: 'fill', color: '#224466', mask: { by: 'edges' } }, { kind: 'rust', mask: { by: 'hollows', from: 0 } }, { kind: 'scratches' }]
    const from = process.cpuUsage()
    painted(bodyOf('sphere', { detail: 'high' }), layers, { size: 1024 })
    const { user, system } = process.cpuUsage(from)
    expect((user + system) / 1e6).toBeLessThan(30) // about 1.5 on a desk that has nothing else to do, and 8 where CI runs
  })
})

describe('a layer', () => {
  it('reads from one alone and from a name, and says which of many is wrong, and how', () => {
    expect(readPaint({ kind: 'rust' }).layers).toEqual([{ kind: 'rust' }])
    expect(readPaint(['rust', { kind: 'wood', mask: 'edges' }]).layers).toEqual([{ kind: 'rust' }, { kind: 'wood', mask: [{ by: 'edges' }] }])
    expect(() => readPaint(['rust', { kind: 'velvet' }])).toThrow(/2\. of the list: .*and not velvet/)
    expect(() => readPaint([{ kind: 'wood', scale: -1 }])).toThrow(/wood: .*scale/)
    expect(() => readPaint([{ kind: 'wood', mask: { by: 'edges', from: 3 } }])).toThrow(/edges: .*from/)
    expect(() => readPaint([{ kind: 'stroke' }])).toThrow(/points/)
  })

  it('a scene leaves out a wrong one of a material, and says so', () => {
    const { scene, problems } = readScene(JSON.stringify({ forge_model: 1, objects: [], materials: { M: { color: '#ff0000', layers: [{ kind: 'nix' }] } } }))
    expect(scene.materials.M).toEqual({ color: '#ff0000' })
    expect(problems[0].message).toContain('nix')
  })
})

describe('a .png', () => {
  it('is written and read back as it was, also where it is clear', async () => {
    const data = Uint8Array.from({ length: 16 * 16 * 4 }, (_, i) => (i % 4 === 3 ? (i > 500 ? 255 : 90) : (i * 37) % 256))
    const read = await readPicture({ bytes: await pngOf(data, 16) })
    // Ours begins at the foot, and a file at the top.
    const turned = Uint8Array.from(data, (_, i) => data[(15 - Math.floor(i / 64)) * 64 + (i % 64)])
    expect([read.width, read.height]).toEqual([16, 16])
    expect([...read.data]).toEqual([...turned])
  })

  it('is unpacked no further than its picture goes', async () => {
    const data = Uint8Array.from({ length: 16 * 16 * 4 }, (_, i) => (i % 4 === 3 ? 255 : i % 256))
    const good = await pngOf(data, 16)
    const view = new DataView(good.buffer, good.byteOffset)
    const at = 8 + 12 + view.getUint32(8) // where its picture begins, behind what it says of itself
    const rows = inflateSync(good.subarray(at + 8, at + 8 + view.getUint32(at)))
    const file = (packed) => {
      const chunk = new Uint8Array(12 + packed.length)
      new DataView(chunk.buffer).setUint32(0, packed.length)
      chunk.set([73, 68, 65, 84], 4)
      chunk.set(packed, 8)
      return Uint8Array.from([...good.subarray(0, at), ...chunk, ...good.subarray(at + 12 + view.getUint32(at))])
    }
    let unpacked = 0
    const Own = globalThis.DecompressionStream
    vi.stubGlobal('DecompressionStream', class {
      constructor(kind) {
        const own = new Own(kind)
        this.writable = own.writable
        this.readable = own.readable.pipeThrough(new TransformStream({ transform: (part, into) => ((unpacked += part.length), into.enqueue(part)) }))
      }
    })
    const read = await readPicture({ bytes: file(deflateSync(Buffer.concat([rows, Buffer.alloc(80e6)]))) })
    vi.stubGlobal('DecompressionStream', Own)
    expect([...read.data]).toEqual([...(await readPicture({ bytes: good })).data])
    expect(unpacked).toBeLessThan(40e6)
    // One that ends too early is no .png that we can read: a browser is asked, which there is none of here.
    await expect(readPicture({ bytes: file(deflateSync(rows.subarray(0, 100))) })).rejects.toThrow()
  })
})

// three.js reads the pictures of a file with what a browser has.
beforeAll(() => {
  vi.stubGlobal('self', globalThis)
  vi.stubGlobal('createImageBitmap', async () => ({ width: 4, height: 4, close() {} }))
})

// ---- on the objects of a scene -------------------------------------------------------------------------------

async function coated(objects, more, bytesOf = async () => null) {
  const scene = sceneOf(objects, more)
  const builder = await built(scene)
  const make = vi.fn(async (_, order) => brush.make(order))
  const brush = new Brush()
  const coats = new Coats(builder, { bytesOf, make })
  await coats.ready(scene)
  const of = (i, s = scene) => coats.of(s.objects[i], builder.of(s.objects[i], s), s.objects[i].material, s)
  return { scene, builder, coats, make, brush, of }
}
const RUSTY = { color: '#8f9296', metalness: 1, layers: [{ kind: 'rust', scale: 0.2 }] }

describe('the objects of a scene', () => {
  it('that are alike share one texture, and another colour does not reckon the body again', async () => {
    const { scene, builder, coats, make, brush, of } = await coated([{ name: 'A', shape: 'box', material: 'R' }, { name: 'B', shape: 'box', position: [2, 0, 0], material: 'R' }, { name: 'C', shape: 'box', size: [2, 1, 1], material: 'R' }], { materials: { R: { ...RUSTY, size: 256 } } })
    expect(make).toHaveBeenCalledTimes(2)
    expect(of(0).worn[0].look.baked.colour).toBe(of(1).worn[0].look.baked.colour)
    expect(of(0).worn[0].look.baked.colour).toBeInstanceOf(Sheet)
    const ground = [...brush.grounds.values()]
    const next = { ...scene, materials: { R: { ...scene.materials.R, layers: [{ kind: 'rust', scale: 0.2, color: '#00ff00' }] } } }
    await builder.ready(next)
    await coats.ready(next)
    expect(make).toHaveBeenCalledTimes(4)
    expect([...brush.grounds.values()].every((one) => ground.includes(one))).toBe(true)
    // The same as before is at hand.
    await coats.ready(scene)
    expect(make).toHaveBeenCalledTimes(4)
  })

  it('without layers and paint are as the builder has them, and one whose picture is lost says so', async () => {
    const lost = async () => {
      throw Object.assign(new Error('no'), { kind: 'unavailable' })
    }
    const { scene, builder, coats, of } = await coated([{ name: 'Plain', shape: 'box' }, { name: 'Sign', shape: 'box', paint: { layers: [{ kind: 'decal', file: 'art/a.png', at: [0, 0, 0.5] }] } }], {}, lost)
    expect(of(0)).toBe(builder.of(scene.objects[0], scene))
    expect(coats.missing(scene)).toEqual([{ name: 'Sign', why: 'art/a.png is not there' }])
  })

  it('in the live view first show in the colour they will have, then a small texture, then the whole one', async () => {
    const scene = sceneOf([{ name: 'A', shape: 'box', material: 'R' }], { materials: { R: { layers: [{ kind: 'fill', color: '#ff0000' }, { kind: 'speckle' }] } } })
    const builder = await built(scene)
    const brush = new Brush()
    const sizes = []
    const waits = []
    const make = (_, order) => new Promise((done) => waits.push(() => (sizes.push(order.size), done(brush.make(order)))))
    const changed = vi.fn()
    const coats = new Coats(builder, { bytesOf: null, make, changed, quick: true })
    const now = () => coats.of(scene.objects[0], builder.of(scene.objects[0], scene), 'R', scene).worn[0].look
    expect(now()).toEqual({ color: '#ff0000' })
    await vi.waitFor(() => expect(waits.length).toBe(2))
    waits[0]()
    await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(1))
    expect(now().baked.colour.size).toBe(256)
    waits[1]()
    await vi.waitFor(() => expect(changed).toHaveBeenCalledTimes(2))
    expect(now().baked.colour.size).toBe(1024)
    expect(sizes).toEqual([256, 1024])
    // While the next one is made, the one before shows.
    const next = { ...scene, objects: [{ ...scene.objects[0], paint: readPaint('rust') }] }
    expect(coats.of(next.objects[0], builder.of(next.objects[0], next), 'R', next).worn[0].look.baked.colour.size).toBe(1024)
  })

  it('have their forms and what holds on to bones for each corner that the texture needs', async () => {
    const leg = { name: 'Leg', shape: 'cylinder', radius: 0.2, height: 1, forms: { bent: { modifiers: [{ kind: 'noise', amount: 0.05, size: 0.4, seed: 2 }] } }, paint: { size: 256, layers: [{ kind: 'wood' }] }, modifiers: [{ kind: 'subdivide', times: 1 }, { kind: 'noise', amount: 0.02, size: 0.2 }] }
    const scene = sceneOf([leg])
    const builder = await built(scene)
    const bare = builder.of(scene.objects[0], scene)
    const many = bare.mesh.positions.length / 3
    // Each corner says its number, as what it holds on to.
    bare.skin = { bones: ['Hip'], joints: Uint16Array.from({ length: many * 4 }, (_, i) => Math.floor(i / 4)), weights: new Float32Array(many * 4).fill(0.25) }
    const brush = new Brush()
    const coats = new Coats(builder, { bytesOf: async () => null, make: async (_, order) => brush.make(order) })
    await coats.ready(scene)
    const { mesh, forms, skin } = coats.of(scene.objects[0], bare, null, scene)
    const count = mesh.positions.length / 3
    expect(count).toBeGreaterThan(many)
    expect([forms.bent.positions.length, forms.bent.normals.length, skin.joints.length, skin.weights.length]).toEqual([count * 3, count * 3, count * 4, count * 4])
    for (const i of [0, count >> 1, count - 1]) {
      const was = skin.joints[i * 4]
      expect([...mesh.positions.subarray(i * 3, i * 3 + 3)]).toEqual([...bare.mesh.positions.subarray(was * 3, was * 3 + 3)])
      expect([...forms.bent.positions.subarray(i * 3, i * 3 + 3)]).toEqual([...bare.forms.bent.positions.subarray(was * 3, was * 3 + 3)])
    }
  })

  it('paints all round a line, and on both sides, with a mask by near', () => {
    // A rod of 2 m that lies along x: round its axis from 0.2 to 0.6 is a fifth of it, with the other side two fifths.
    const rod = bodyOf('cylinder', { radius: 0.1, height: 2 }, ['move', { select: { all: true }, turn: [0, 0, 90] }])
    const share = (mask) => painted(rod, [{ ...RED, mask: { by: 'near', radius: 0.12, soft: 0, ...mask } }]).maps.covers[0][0]
    const [one, both] = [share({ points: [[0.2, 0, 0], [0.6, 0, 0]] }), share({ points: [[0.2, 0, 0], [0.6, 0, 0]], mirror: ['x'] })]
    expect(one).toBeGreaterThan(0.2)
    expect(one).toBeLessThan(0.28)
    expect(both / one).toBeCloseTo(2, 1)
    expect(share({ at: [0.4, 0, 0] })).toBeLessThan(one / 3)
  })

  it('sews a seam: stitches with gaps between them', () => {
    const board = bodyOf('box', { size: [1, 0.1, 1] })
    const line = { kind: 'stroke', color: '#ff0000', points: [[-0.4, 0.05, 0], [0.4, 0.05, 0]], radius: 0.03, soft: 0 }
    const [whole, sewn] = [line, { ...line, dash: 0.08 }].map((one) => painted(board, [one], { size: 512 }).maps.covers[0][0])
    expect(sewn / whole).toBeGreaterThan(0.55)
    expect(sewn / whole).toBeLessThan(0.72)
  })

  it('says of how much of the whole body a layer of its paint is, where the body is of several materials', async () => {
    // A tenth of the area is of another material, and painted wholly.
    const body = { name: 'Post', shape: 'box', size: [1, 2, 1], modifiers: [{ kind: 'dress', select: { facing: 'up' }, material: 'Gold' }], paint: { size: 256, layers: [{ kind: 'fill', color: '#ff0000', select: { facing: 'up' } }] } }
    const { coats, scene } = await coated([body], { materials: { Gold: { metalness: 1 } } })
    expect(coats.coversOf(scene.objects[0]).paint[0]).toBeCloseTo(0.1, 2)
  })

  it('all ready materials read', () => {
    for (const [name, look] of Object.entries(READY)) {
      const { scene, problems } = readScene(JSON.stringify({ forge_model: 1, objects: [], materials: { [name]: look } }))
      expect(problems, name).toEqual([])
      // One that somebody just took is what it is once the model was read again, to the last mask.
      expect(JSON.stringify(scene.materials[name]), name).toBe(JSON.stringify(look))
    }
    const names = Object.keys(TEXTURED.looks)
    expect(Object.values(TEXTURED.groups).flat().sort()).toEqual(names.toSorted())
    expect(READY.oak.layers).toBeUndefined() // one that was there before looks as it did
  })

  // In four parts, as all at once take a minute where the machine is slow.
  it.each([0, 1, 2, 3])('ready materials with a texture show each of their layers somewhere or are made for edges (part %i)', async (part) => {
    const names = Object.keys(TEXTURED.looks).filter((name, i) => i % 4 === part)
    // bareOn says which layers of some materials show nowhere on a box so wide.
    const bareOn = async (some, wide) => {
      // Skin goes by the places of a head, and teeth and gums by where one comes out of the other.
      const shape = (name) => {
        const look = JSON.stringify(TEXTURED.looks[name])
        if (look.includes('"name":"roots"')) return { shape: 'teeth', of: 'Who', detail: 1 }
        return look.includes('"by":"mark"') ? { shape: 'person', detail: 2, age: 75, moles: 20 } : { shape: 'box', size: [wide, wide, wide], bevel: wide / 25 }
      }
      const { coats, scene } = await coated([...some.map((name, i) => ({ name: `It ${i}`, ...shape(name), position: [i, 0, 0], material: name })), { name: 'Who', shape: 'person', detail: 0, position: [0, 0, 5] }], { materials: Object.fromEntries(some.map((name) => [name, { ...TEXTURED.looks[name], tile: 0, size: 256 }])) })
      expect([...coats.wrongs]).toEqual([])
      return new Map(some.map((name, i) => {
        const rows = rowsOf(TEXTURED.looks[name].layers, { up: true })
        return [name, coats.coversOf(scene.objects[i]).materials[name].flatMap((n, k) => (n > 0 ? [] : [`${rows[k].said} ${rows[k].layer.name ?? ''} by ${[rows[k].layer.mask].flat()[0]?.by}`]))]
      }))
    }
    const large = await bareOn(names, 0.5)
    // What is too fine for a texture so small on a large box shows on a small one. A box has no hollows.
    const small = await bareOn(names.filter((name) => large.get(name).length), 0.2)
    for (const [name, bare] of small) expect(bare.filter((one) => large.get(name).includes(one) && !one.endsWith('by hollows')), name).toEqual([])
  }, 60_000)
})

describe('the .glb of what has a texture', () => {
  const objects = [
    { name: 'Crate', shape: 'box', bevel: 0.03, material: 'Worn', modifiers: [{ kind: 'dress', select: { facing: 'up' }, material: 'Gold' }] },
    { name: 'Again', shape: 'box', bevel: 0.03, material: 'Worn', position: [2, 0, 0], modifiers: [{ kind: 'dress', select: { facing: 'up' }, material: 'Gold' }] },
    { name: 'Floor', shape: 'box', size: [8, 0.1, 8], position: [0, -0.6, 0], material: 'Ground' },
    { name: 'Sign', shape: 'plane', position: [0, 2, 0], paint: { layers: [{ kind: 'text', text: 'Ça va?', at: [0, 0, 0] }] } },
    { name: 'Lens', shape: 'sphere', position: [4, 0, 0], material: 'Lens' },
    { name: 'Leaf', shape: 'plane', position: [6, 0, 0], material: 'Leaf' },
  ]
  const materials = {
    Worn: { ...RUSTY, occlusion: 0.5, clearcoat: 0.5, clearcoatRoughness: 0.4 },
    Gold: { color: '#f6cd7c', metalness: 1, roughness: 0.2 },
    Ground: { layers: [{ kind: 'noise', color: '#5b7a34', color2: '#3d5a26' }], tile: 2, size: 256 },
    Lens: { transmission: 1, thickness: 0.1, attenuationColor: '#ffaa00', attenuationDistance: 0.3, dispersion: 0.4, iridescence: 0.5, iridescenceThickness: 300, specularIntensity: 0.8, specularColor: '#ffeeee' },
    Leaf: { doubleSided: true, cutout: 0.4, sheen: 0.7, sheenColor: '#88ff88', sheenRoughness: 0.7, layers: [{ kind: 'dots', alpha: 0, scale: 0.1 }] },
  }

  it('has nothing in it that the Khronos checker would say a word about, each picture once, and is the same each time', async () => {
    const { scene, builder, coats } = await coated(objects, { materials })
    expect([...coats.wrongs]).toEqual([])
    await coats.packed(scene)
    const glb = glbOf(scene, builder)
    const { issues, info } = await validator.validateBytes(glb)
    expect(issues.messages).toEqual([])
    expect(info.hasTextures).toBe(true)
    const doc = jsonOf(glb)
    // Crate and Again have one body with one set of pictures.
    expect(doc.nodes.find((one) => one.name === 'Crate').mesh).toBe(doc.nodes.find((one) => one.name === 'Again').mesh)
    const worn = doc.materials.find((one) => one.name === 'Worn')
    expect(worn.occlusionTexture.index).toBe(worn.pbrMetallicRoughness.metallicRoughnessTexture.index)
    expect(worn.extensions.KHR_materials_clearcoat).toEqual({ clearcoatFactor: 0.5, clearcoatRoughnessFactor: 0.4 })
    expect(doc.materials.find((one) => one.name === 'Leaf')).toMatchObject({ alphaMode: 'MASK', alphaCutoff: 0.4, doubleSided: true })
    expect(Object.keys(doc.materials.find((one) => one.name === 'Lens').extensions).sort()).toEqual(['KHR_materials_dispersion', 'KHR_materials_iridescence', 'KHR_materials_specular', 'KHR_materials_transmission', 'KHR_materials_volume'])
    const second = await coated(objects, { materials })
    await second.coats.packed(second.scene)
    expect(Buffer.compare(Buffer.from(glb), Buffer.from(glbOf(second.scene, second.builder)))).toBe(0)
  })

  it('shows the back of what is open, and of what says so, but never of what says that it has none to show', async () => {
    const objects = ['plane', 'box'].flatMap((shape, i) => ['By itself', 'Front', 'Both'].map((material, k) => ({ name: `${shape} ${material}`, shape, material, position: [k * 2, i * 2, 0] })))
    const { scene, builder, coats } = await coated(objects, { materials: { 'By itself': { roughness: 0.4 }, Front: { roughness: 0.5, doubleSided: false }, Both: { roughness: 0.6, doubleSided: true } } })
    expect(scene.materials.Front.doubleSided).toBe(false) // it is kept, as it says something
    await coats.packed(scene)
    const doc = jsonOf(glbOf(scene, builder))
    const shows = (name) => doc.materials[doc.meshes[doc.nodes.find((one) => one.name === name).mesh].primitives[0].material].doubleSided === true
    expect(objects.filter((one) => shows(one.name)).map((one) => one.name)).toEqual(['plane By itself', 'plane Both', 'box Both'])
  })

  it('comes back with its materials and their pictures as those of the scene, and says the same when it is written again', async () => {
    const { scene, builder, coats } = await coated(objects, { materials })
    await coats.packed(scene)
    const glb = glbOf(scene, builder)
    const shelf = new Shelf(async () => glb)
    const holder = sceneOf([{ name: 'It', shape: 'file', file: 'a.glb' }])
    const { scene: next, files, looks } = await apartOf(shelf, holder, 'It', 'models/it')
    expect(looks).toEqual(expect.arrayContaining(['Lens', 'Leaf', 'Ground']))
    const { Lens, Leaf, Ground } = next.materials
    for (const [key, value] of Object.entries(materials.Lens)) expect(Lens[key], key).toEqual(value)
    expect(Leaf).toMatchObject({ cutout: 0.4, sheenRoughness: 0.7, map: 'models/it/textures/leaf-colour.png' })
    expect(Ground.map).toBe('models/it/textures/ground-colour.png')
    const paths = files.map(([path]) => path)
    expect(new Set(paths).size).toBe(paths.length)
    expect(paths).toEqual(expect.arrayContaining([Leaf.map, Ground.map, Ground.normalMap]))
    // The pictures are those of the file, to the byte.
    const [, bytes] = files.find(([path]) => path === Ground.map)
    const ground = coats.of(scene.objects[2], builder.of(scene.objects[2], scene), 'Ground', scene).worn[0].look.baked.colour
    expect(Buffer.compare(Buffer.from(bytes), Buffer.from(ground.bytes))).toBe(0)
  })

  it('pictures of a material that lie turned, moved and repeated are so in the file, and so again when it comes back', async () => {
    const picture = await pngOf(Uint8Array.from({ length: 64 }, (_, i) => (i % 4 === 3 ? 255 : i * 3)), 4)
    const look = { map: 'art/a.png', normalMap: 'art/b.png', roughnessMap: 'art/c.png', metalnessMap: 'art/c.png', occlusionMap: 'art/c.png', normalScale: 0.5, repeat: [3, 2], offset: [0.25, 0.1], turn: 30 }
    const scene = sceneOf([{ name: 'Box', shape: 'box', material: 'P' }], { materials: { P: look } })
    const builder = await built(scene)
    const glb = glbOf(scene, builder, { pictures: new Map(['a', 'b', 'c'].map((one) => [`art/${one}.png`, { bytes: picture, mime: 'image/png' }])) })
    expect((await validator.validateBytes(glb)).issues.messages).toEqual([])
    expect(jsonOf(glb).images.map((one) => one.name)).toEqual(['a', 'b', 'c'])
    const { scene: next } = await apartOf(new Shelf(async () => glb), sceneOf([{ name: 'It', children: [] }, { name: 'File', shape: 'file', file: 'a.glb' }]), 'File', 'models/it').catch((error) => ({ scene: error.message }))
    // One thing alone is not taken apart: it is dressed when a model is made of it.
    expect(next).toContain('one piece')
    const { modelFrom } = await import('../../../extensions/model/in/apart.js')
    const { scene: model } = await modelFrom(new Shelf(async () => glb), 'a.glb', 'models/new')
    expect(model.materials.P).toMatchObject({ map: 'models/new/textures/a.png', normalMap: 'models/new/textures/b.png', metalnessMap: 'models/new/textures/c.png', normalScale: 0.5, repeat: [3, 2], offset: [0.25, 0.1], turn: 30 })
  })
})

// changed is a .glb whose document was changed, as another program or a hand may have done.
function changed(bytes, how) {
  const json = jsonOf(bytes)
  how(json)
  const text = new TextEncoder().encode(JSON.stringify(json))
  const long = Math.ceil(text.length / 4) * 4
  const rest = bytes.subarray(20 + new DataView(bytes.buffer, bytes.byteOffset).getUint32(12, true))
  const out = new Uint8Array(20 + long + rest.length).fill(32)
  out.set(bytes.subarray(0, 20))
  out.set(text, 20)
  out.set(rest, 20 + long)
  new DataView(out.buffer).setUint32(8, out.length, true)
  new DataView(out.buffer).setUint32(12, long, true)
  return out
}

it('the bumps of a file are lit from the same side whether or not it says how they lie, and each picture is the right way up', async () => {
  const bytes = await pngOf(Uint8Array.from({ length: 64 }, (_, i) => (i % 4 === 3 ? 255 : i * 3)), 4)
  const scene = sceneOf([{ name: 'A', shape: 'box', material: 'M' }], { materials: { M: { normalMap: 'n.png', normalScale: 0.5, clearcoat: 1 } } })
  const own = glbOf(scene, await built(scene), { pictures: new Map([['n.png', { bytes, mime: 'image/png' }]]) })
  const [{ primitives: [{ attributes }] }] = jsonOf(own).meshes // prettier-ignore
  expect(attributes).toHaveProperty('TANGENT')
  const coat = (json) => (json.materials[0].extensions.KHR_materials_clearcoat.clearcoatTexture = json.materials[0].extensions.KHR_materials_clearcoat.clearcoatNormalTexture = { index: 0 })
  const bare = (json) => (coat(json), delete json.meshes[0].primitives[0].attributes.TANGENT)
  for (const file of [changed(own, coat), changed(own, bare)]) {
    const shelf = new Shelf(async () => file)
    for (const part of [null, 'A']) {
      const { looks } = await shelf.load('a.glb', part)
      const { three } = Object.values(looks)[0]
      expect([three.normalScale.x, three.normalScale.y, three.clearcoatNormalScale.y]).toEqual([0.5, -0.5, -1])
      expect([three.normalMap, three.clearcoatMap, three.clearcoatNormalMap].map(({ repeat, offset }) => [repeat.y, offset.y])).toEqual([[-1, 1], [-1, 1], [-1, 1]])
    }
  }
})

describe('a body that was frozen', () => {
  it('leaves out what its file says of its faces that cannot be so, and keeps the rest', async () => {
    const scene = sceneOf([{ name: 'Box', shape: 'box', modifiers: [{ kind: 'subdivide', times: 1 }, { kind: 'tag', select: { facing: 'up' }, name: 'lid' }] }])
    const made = (await built(scene)).of(scene.objects[0], scene)
    const { bytes } = frozenOf(scene, 'Box', made)
    const read = async (how) => {
      const file = changed(bytes, (json) => how([...json.nodes, ...json.meshes].find(({ extras }) => extras?.triangles).extras))
      const mesh = await new Shelf(async () => file).load('b.glb')
      const { faces, tags } = weld(mesh)
      return [faces.filter((face) => face.length === 4).length, tags?.filter((names) => names?.includes('lid')).length ?? 0]
    }
    const [fours, lid] = await read(() => {})
    expect([fours, lid]).toEqual([24, 4])
    for (const wrong of [5, null, 'x', [0.5, 9], [-2, 8], [0, 1e15], [0], ['0', '4']]) {
      expect(await read((held) => (held.quads = [wrong])), JSON.stringify(wrong)).toEqual([0, lid * 2])
      expect(await read((held) => (held.quads = [...held.quads, wrong]))).toEqual([fours, lid])
      expect(await read((held) => held.tags.lid.push(wrong))).toEqual([fours, lid])
      expect(await read((held) => (held.tags = { lid: wrong, other: [wrong] }))).toEqual([fours, 0])
    }
    for (const wrong of [5, null, 'x', {}]) expect(await read((held) => Object.assign(held, { quads: wrong, tags: wrong }))).toEqual([0, 0])
  })

  it('keeps its marks, the names of its faces, and which material of the scene is where', async () => {
    const box = { name: 'Box', shape: 'box', material: 'A', modifiers: [{ kind: 'subdivide', times: 1 }, { kind: 'tag', select: { facing: 'up' }, name: 'lid' }, { kind: 'mark', select: { facing: 'right' }, name: 'wet' }, { kind: 'dress', select: { tag: 'lid' }, material: 'B' }] }
    const scene = sceneOf([box], { materials: { A: { color: '#ff0000' }, B: { color: '#00ff00' }, C: { color: '#0000ff' } } })
    const builder = await built(scene)
    const made = builder.of(scene.objects[0], scene)
    const { bytes: glb, dressed } = frozenOf(scene, 'Box', made)
    expect(dressed).toEqual(['B'])
    expect((await validator.validateBytes(glb)).issues.messages.filter(({ severity }) => severity < 2)).toEqual([])
    const lid = { kind: 'dress', select: { tag: 'made of B' }, material: 'B' }
    const file = { shape: 'file', file: 'b.glb' }
    const after = sceneOf([{ name: 'Box', ...file, material: 'C', modifiers: [lid] }, { name: 'Bare', ...file }, { name: 'Wet', ...file, modifiers: [{ kind: 'dress', select: { mark: 'wet' }, material: 'A' }] }, { name: 'Lid', ...file, modifiers: [{ kind: 'dress', select: { tag: 'lid' }, material: 'A' }] }], { materials: scene.materials })
    const shelf = new Shelf(async () => glb)
    const own = await built(after, (...of) => shelf.load(...of))
    const triangles = (i) => {
      const object = after.objects[i]
      const of = own.of(object, after)
      expect(of.error).toBeUndefined()
      const out = {}
      looksOf(after, object, of, object.material).forEach(({ name }, r) => (out[name] = (out[name] ?? 0) + of.mesh.runs[r].count / 3))
      return out
    }
    const all = made.mesh.index.length / 3
    const top = triangles(0).B
    // What had a material for itself keeps it; the rest has that of the object, whatever that is now.
    expect(triangles(0)).toEqual({ B: top, C: all - top })
    expect(triangles(1)).toEqual({ null: all })
    expect(triangles(3)).toEqual({ A: top, null: all - top })
    expect(triangles(2).A).toBeGreaterThan(0)
  })
})

it('what a picture says of a material glows about it, and not all of the material', () => {
  let drawn
  const [dark, screen] = [{}, {}]
  const own = { dark, rig: { children: [] }, painted: (_, __, ___, by) => (drawn = by) }
  Painter.prototype.glowing.call(own)
  const lit = new MeshStandardMaterial({ emissive: '#ffffff', emissiveIntensity: 3, emissiveMap: screen })
  expect(drawn({ material: lit })).toMatchObject({ map: screen, color: { r: 3, g: 3, b: 3 } })
  // Without one all of it does, and what is no brighter than 1 does not.
  lit.emissiveMap = null
  expect(drawn({ material: [lit, new MeshStandardMaterial({ emissive: '#ffffff' })] })).toEqual([expect.objectContaining({ map: null }), dark])
})

function jsonOf(bytes) {
  const long = new DataView(bytes.buffer, bytes.byteOffset).getUint32(12, true)
  return JSON.parse(new TextDecoder().decode(bytes.subarray(20, 20 + long)))
}

it('every field of a material has a word about it, and is as a model without it was', () => {
  for (const [key, { about, of }] of Object.entries(MATERIAL)) {
    expect(about, key).toBeTruthy()
    expect(of, key).not.toBeUndefined()
  }
})
