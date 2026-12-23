// forge-ui's 3D engine (iso.js) with a stand-in for the graphics card: its blocks and its labels, which a map of
// 300 tasks has hundreds of. The stand-in keeps the one rule of a real card that a label can break: a texture has
// the size that it was made with until it is disposed of.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { createEngine } from '@forge-ui-static/iso.js'
import { execution, runDetail, task } from '@/test/runs'
import { createStage } from './load'

const drawn = vi.hoisted(() => ({ frame: () => {} }))

vi.mock('three', async (importOriginal) => ({
  ...(await importOriginal()),
  WebGLRenderer: class {
    domElement = document.createElement('canvas')
    setPixelRatio() {}
    getPixelRatio() {
      return 1
    }
    setSize() {}
    getDrawingBufferSize(out) {
      return out.set(800, 600)
    }
    dispose() {}
  },
}))
vi.mock('three/addons/postprocessing/EffectComposer.js', () => ({
  EffectComposer: class {
    addPass() {}
    setSize() {}
    render() {
      drawn.frame()
    }
  },
}))

// what is on the card: each texture's size and the version sent
const card = new Map()
function send(tex) {
  const kept = card.get(tex), size = `${tex.image.width}x${tex.image.height}`
  if (!tex.version || kept?.version === tex.version) return
  if (kept && kept.size !== size) throw new Error(`a texture of ${kept.size} cannot take ${size}`)
  if (!kept) {
    const gone = () => {
      card.delete(tex)
      tex.removeEventListener('dispose', gone)
    }
    tex.addEventListener('dispose', gone)
  }
  card.set(tex, { size, version: tex.version })
  tex.onUpdate(tex)
}

let engine, host, clock, frames
const context = HTMLCanvasElement.prototype.getContext
const nothing = new Proxy({}, { get: () => () => ({ width: 0 }), set: () => true })

// nextFrames lets the engine draw until it asks for no frame more, and says how many it drew.
function nextFrames() {
  let count = 0
  for (; frames.length && count < 200; count++) {
    clock += 16
    frames.splice(0).forEach((frame) => frame(clock))
  }
  return count
}
// label puts one on the scene: its drawing takes `ms`, and `at` notes how finely it was drawn, each time.
function label(ms = 0) {
  const at = []
  const t = engine.tplane(100, 20, 4, (_, s) => {
    at.push(s)
    clock += ms
  }, engine.scene)
  return { t, at }
}
const render = (labels) => () =>
  labels.forEach(({ t }) => {
    t.mesh.updateWorldMatrix(true, false)
    t.mesh.onBeforeRender()
    send(t.tex)
  })
const from = (distance) => {
  engine.camera.position.set(0, 0, distance)
  engine.camera.updateMatrixWorld()
}

beforeEach(async () => {
  clock = 1000
  frames = []
  vi.spyOn(performance, 'now').mockImplementation(() => clock)
  vi.stubGlobal('requestAnimationFrame', (frame) => frames.push(frame))
  vi.stubGlobal('cancelAnimationFrame', () => {})
  HTMLCanvasElement.prototype.getContext = () => nothing
  host = document.createElement('div')
  host.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600 })
  engine = await createEngine(host)
})

afterEach(() => {
  drawn.frame = () => {}
  engine.dispose()
  card.clear()
  HTMLCanvasElement.prototype.getContext = context
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
})

describe("a label's sharpness", () => {
  it('is drawn when it is first seen, as finely as it is seen, and finer when one comes closer', () => {
    const one = label()
    expect(one.at).toEqual([])
    from(20)
    render([one])()
    expect(one.at).toEqual([1])
    render([one])()
    from(2)
    render([one])()
    expect(one.at).toEqual([1, 4])
    from(20)
    render([one])()
    expect(one.at).toEqual([1, 4])
    expect(card.get(one.t.tex).size).toBe('400x80')
  })

  it('never costs a frame its time: the labels that are left come in the next frames, each of them', () => {
    const labels = Array.from({ length: 30 }, () => label(5))
    from(20)
    drawn.frame = render(labels)
    engine.invalidate()
    clock += 16
    frames.splice(0).forEach((frame) => frame(clock))
    const first = labels.filter(({ at }) => at.length).length
    expect(first).toBeGreaterThan(0)
    expect(first).toBeLessThan(5)
    // one that waits is not on the card yet
    expect(card.size).toBe(first)
    expect(nextFrames()).toBeLessThan(30)
    expect(labels.every(({ at }) => at.length === 1)).toBe(true)
    expect([...card.values()].every(({ size }) => size === '100x20')).toBe(true)
  })

  it('is drawn again in a block that was closed and is opened', () => {
    const labels = Array.from({ length: 12 }, () => label(5))
    from(20)
    drawn.frame = render(labels)
    engine.invalidate()
    nextFrames()
    engine.release(engine.scene)
    expect(card.size).toBe(0)
    engine.invalidate()
    nextFrames()
    expect(labels.every(({ at }) => at.length === 2)).toBe(true)
    expect([...card.values()].map(({ size }) => size)).toEqual(Array(12).fill('100x20'))
  })
})

describe('a block', () => {
  // the shape as three.js makes it, one at a time
  function extruded(x, y, z, w, d, h, r) {
    const shape = new THREE.Shape()
    engine.roundRect(shape, x, -(y + d), w, d, r)
    const g = new THREE.ExtrudeGeometry(shape, { depth: h, bevelEnabled: false, curveSegments: r > 3 ? 10 : 4 })
    g.rotateX(-Math.PI / 2)
    g.translate(0, z, 0)
    g.scale(engine.TS, engine.TS, engine.TS)
    return g
  }
  // the strokes (or the corners) of one that the other lacks, a hundred thousandth of a step apart at most
  const split = (at, size) => Array.from({ length: at.length / size }, (_, i) => Array.from(at.slice(i * size, (i + 1) * size)))
  const near = (a, b) => a.every((n, i) => Math.abs(n - b[i]) < 1e-5)
  const turned = (a) => (a.length === 6 ? [...a.slice(3), ...a.slice(0, 3)] : a)
  const lacks = (one, other, size) => {
    const has = split(other, size)
    return split(one, size).filter((a) => !has.some((b) => near(a, b) || near(turned(a), b)))
  }
  const alike = (one, other, size) => expect([lacks(one, other, size), lacks(other, one, size)]).toEqual([[], []])
  function volume(at) {
    let sum = 0
    for (let i = 0; i < at.length; i += 9) {
      const [a, b, c] = [0, 3, 6].map((k) => new THREE.Vector3(at[i + k], at[i + k + 1], at[i + k + 2]))
      sum += a.dot(b.cross(c)) / 6
    }
    return sum
  }
  const lines = (line) => {
    const { instanceStart: start, instanceEnd: end } = line.geometry.attributes
    return Array.from({ length: start.count }, (_, i) => [start.getX(i), start.getY(i), start.getZ(i), end.getX(i), end.getY(i), end.getZ(i)]).flat()
  }

  it.each([
    ['of a task', [120, -40, 6, 150, 96, 24, 5]],
    ['of a short attempt', [-3, 12, 0, 8, 30, 12, 3]],
    ['with round ends', [0, 0, 2, 10, 60, 8, 4.5]],
  ])('%s has the faces and the lines that it had one at a time', (_, box) => {
    const before = extruded(...box)
    const M = { body: new THREE.MeshBasicMaterial(), out: new THREE.MeshBasicMaterial(), line: new THREE.Material(), major: new THREE.Material() }
    const mesh = engine.solid(...box, M, engine.scene)
    const at = mesh.geometry.attributes.position.array
    alike(at, before.attributes.position.array, 3)
    expect(volume(at)).toBeCloseTo(volume(before.attributes.position.array), 6)
    // every face looks outwards, as its light needs
    const n = mesh.geometry.attributes.normal
    for (let i = 0; i < n.count; i += 3) {
      const [a, b, c] = [0, 1, 2].map((k) => new THREE.Vector3().fromBufferAttribute(mesh.geometry.attributes.position, i + k))
      const face = b.sub(a).cross(c.sub(a))
      if (face.length() > 1e-9) expect(face.normalize().dot(new THREE.Vector3().fromBufferAttribute(n, i))).toBeGreaterThan(0.9)
    }
    const [, line, major] = mesh.children
    for (const [drawnNow, angle] of [
      [lines(line), 30],
      [lines(major), 60],
    ]) {
      const then = engine.creaseLines(before, angle)
      expect(drawnNow.length).toBe(then.length)
      alike(drawnNow, then, 6)
    }
  })
})

describe("a run's time axis", () => {
  const T0 = 1_765_900_000
  const attempts = (...ends) => ends.map((ended, i) => execution({ id: `task-${i}`, role: 'task', attempt: i + 1, started: ended - 100, ended }))
  const run = (...ends) => runDetail({ tasks: [task({ executions: attempts(...ends) })] })
  const axis = (stage) => stage.debug().nodes.filter(({ id }) => id.startsWith('x:')).map(({ status }) => status)

  it('is built when it is first shown, for the run as it is then', async () => {
    const stage = await createStage(host, {})
    stage.showRun(run(T0 + 100), { mode: 'plan', sel: null })
    expect(stage.debug().nodes.length).toBeGreaterThan(0)
    expect(axis(stage)).toEqual([])
    stage.showRun(run(T0 + 100, T0 + 300, T0 + 500), { mode: 'plan', sel: null })
    expect(axis(stage)).toEqual([])
    stage.setMode('exec')
    expect(axis(stage)).toHaveLength(3)
    stage.dispose()
  })

  it('shows the moment of a replay when it is first shown in one', async () => {
    const stage = await createStage(host, {})
    stage.showRun(run(T0 + 100, T0 + 300, T0 + 500), { mode: 'plan', sel: null })
    stage.setReplay(T0 + 250)
    stage.setMode('exec')
    expect(axis(stage).slice(1)).toEqual(['RUNNING', 'PENDING'])
    stage.dispose()
  })
})
