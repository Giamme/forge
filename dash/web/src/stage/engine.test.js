// forge-ui's 3D engine (iso.js) with a stand-in for the graphics card: its blocks and its labels, which a map of
// 300 tasks has hundreds of. The stand-in keeps the one rule of a real card that a label can break: a texture has
// the size that it was made with until it is disposed of.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as THREE from 'three'
import { createEngine } from '@forge-ui-static/iso.js'
import { execution, runDetail, runSummary, task } from '@/test/runs'
import { BUILT_IN, colours } from '@/theme/palettes'
import { createStage } from './load'

const drawn = vi.hoisted(() => ({ frame: () => {}, points: 1, passes: 1 }))

vi.mock('three', async (importOriginal) => ({
  ...(await importOriginal()),
  WebGLRenderer: class {
    domElement = document.createElement('canvas')
    info = { render: { calls: 0 } }
    setPixelRatio(points) {
      drawn.points = points
    }
    getPixelRatio() {
      return drawn.points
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
    setPixelRatio(points) {
      drawn.passes = points
    }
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
  vi.useRealTimers()
})

describe('a window that is carried to another screen', () => {
  it('is drawn with the points of that one, its labels of a constant size too, which keep their size', async () => {
    const screens = []
    vi.stubGlobal('matchMedia', (query) => {
      const one = { query, matches: false, heard: [], addEventListener: (_, heard) => one.heard.push(heard), removeEventListener: (_, heard) => (one.heard = one.heard.filter((it) => it !== heard)) }
      if (query.includes('resolution')) screens.push(one)
      return one
    })
    engine.dispose()
    drawn.passes = 1
    engine = await createEngine(host)
    const at = []
    const name = engine.sprite(100, 20, 4, (_, s) => at.push(s), { screen: true, px: 14 })
    send(name.tex)
    const { px } = name
    expect([at, card.get(name.tex).size]).toEqual([[0.7], '70x14'])

    vi.stubGlobal('devicePixelRatio', 2)
    expect(screens.at(-1).query).toBe('(resolution: 1dppx)')
    screens.at(-1).heard.forEach((heard) => heard())
    expect([drawn.points, drawn.passes]).toEqual([2, 2])
    name.mesh.onBeforeRender()
    send(name.tex) // it would throw where the texture kept its size
    expect([at, card.get(name.tex).size, name.px]).toEqual([[0.7, 1.4], '140x28', px])

    // and it goes on listening there, but not once it is gone
    expect(screens.at(-1).query).toBe('(resolution: 2dppx)')
    expect(screens.map(({ heard }) => heard.length)).toEqual([...screens.slice(1).map(() => 0), 1])
    engine.dispose()
    expect(screens.at(-1).heard).toEqual([])
  })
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

describe("a label's print", () => {
  // pen is a canvas that notes what is written on it, each letter 7 wide at a size of 12
  function pen() {
    const written = []
    const x = new Proxy({}, {
      get: (own, name) => {
        if (name === 'measureText') return (text) => ({ width: (text.length * 7 * parseFloat(own.font.split(' ')[1])) / 12 })
        if (name === 'fillText') return (text) => written.push([text, own.font, own.letterSpacing])
        return own[name] ?? (() => {})
      },
    })
    return { x, written }
  }

  it("is in the page's own faces, a name as it is written", async () => {
    const { x, written } = pen()
    HTMLCanvasElement.prototype.getContext = () => x
    document.body.append(host) // a style is read of what is on a page
    host.style.setProperty('--stage-words', 'Inter')
    host.style.setProperty('--stage-mono', 'JetBrains')
    const own = await createEngine(host)
    const name = own.heading('payments-api', 600)
    expect(name.em).toBeCloseTo((12 * 7) / 12)
    name.draw(x, 2, 12, 0, 0, 'red')
    own.lines(x, 1, own.fitWords('Split the webhook handler', 300, 40, 12, 2, 9), 0, 0, 'red', 300)
    own.lines(x, 1, own.fit('login', 300, 40, 12, 2, 9), 0, 0, 'red', 300)
    expect(written).toEqual([
      ['payments-api', '600 24.00px Inter', '0.00px'],
      ['Split the webhook handler', '400 12.00px Inter', '0px'],
      ['login', '400 12.00px JetBrains', '0px'],
    ])
    own.dispose()
    host.remove()
  })

  it('is in monospace capitals, set wide, where the page names no face', () => {
    const { x, written } = pen()
    const name = engine.heading('payments-api', 600, 0.1)
    expect(name.em).toBeCloseTo(12 * (engine.CW + 0.1))
    name.draw(x, 1, 12, 0, 0, 'red')
    expect(written).toEqual([['PAYMENTS-API', expect.stringMatching(/^600 12\.00px ui-monospace/), '1.20px']])
  })
})

describe('the colours of the page', () => {
  // pen is a canvas that notes how a lamp is drawn: a disc is filled, a ring is only its line
  function pen() {
    const drawn = []
    const x = new Proxy({}, { get: (own, name) => own[name] ?? (() => ['fill', 'stroke'].includes(name) && drawn.push([name, own[`${name}Style`]])) })
    return { x, drawn }
  }
  let sheet
  beforeEach(() => {
    sheet = document.head.appendChild(document.createElement('style'))
    sheet.textContent = '.st-pass { --st: lime } .st-waiting { --st: red; --st-fill: transparent }'
    document.body.append(host)
  })
  afterEach(() => {
    sheet.remove()
    host.remove()
  })
  const lamps = (own) =>
    ['PASS', 'waiting'].map((state) => {
      const { x, drawn } = pen()
      own.lamp(x, 1, 0, 0, 3, state)
      return drawn
    })
  const hex = (name) => `#${new THREE.Color(name).getHexString()}`

  it('make a state hollow in 3D whose lamp is, where the page asks for it', async () => {
    const asIs = await createEngine(host)
    expect(['PASS', 'waiting'].map(asIs.isHollow)).toEqual([false, false])
    expect(lamps(asIs)).toEqual([[['fill', hex('lime')]], [['fill', hex('red')]]])
    asIs.dispose()

    host.style.setProperty('--stage-hollow', '1')
    const own = await createEngine(host)
    expect(['PASS', 'waiting'].map(own.isHollow)).toEqual([false, true])
    expect(lamps(own)).toEqual([[['fill', hex('lime')]], [['stroke', hex('red')]]])
    own.dispose()
  })

  it('give what is picked an edge of its own; without one it has the accent', async () => {
    host.style.setProperty('--stage-accent', 'orange')
    const asIs = await createEngine(host)
    expect([asIs.PALC.acc, asIs.PALC.pick]).toEqual([hex('orange'), hex('orange')])
    asIs.dispose()

    host.style.setProperty('--stage-picked', 'navy')
    const own = await createEngine(host)
    expect([own.PALC.acc, own.PALC.pick]).toEqual([hex('orange'), hex('navy')])
    own.dispose()
  })
})

describe("a label of the screen's size", () => {
  // where the label stands on the canvas of 800 by 600: its left edge and its foot, in pixels
  function edges({ mesh }) {
    mesh.updateWorldMatrix(true, false)
    mesh.onBeforeRender()
    const at = new THREE.Vector3().setFromMatrixPosition(mesh.matrixWorld).project(engine.camera)
    const unit = (2 * Math.tan(THREE.MathUtils.degToRad(engine.camera.fov / 2))) / 600
    return [((at.x + 1) / 2) * 800 - (mesh.center.x * mesh.scale.x) / unit, ((at.y + 1) / 2) * 600 - (mesh.center.y * mesh.scale.y) / unit]
  }
  // a tag of 81 by 22 shown 20 pixels high, hung over the point (x, y) of the page's middle
  function tag(x, y) {
    const t = engine.sprite(81, 22, 3, () => {}, { screen: true, px: 20 })
    t.mesh.center.set(0.5, -0.2)
    t.mesh.position.set(x, y, 0)
    engine.scene.add(t.mesh)
    return t
  }

  it("has a point for each of the screen's and stands on whole ones, wherever the view is", () => {
    const t = tag(0.123, 0.456)
    for (const distance of [9.7, 14.3, 20]) {
      from(distance)
      for (const edge of edges(t)) expect(edge).toBeCloseTo(Math.round(edge), 6)
    }
    send(t.tex)
    expect(card.get(t.tex).size).toBe('74x20')
  })

  it('stays inside the edges while what it names is in view, and goes with it when that is gone', () => {
    from(20)
    const [left] = edges(tag(-6.4, 0))
    expect(left).toBe(6)
    const [right, top] = edges(tag(6.4, 4.9))
    expect([right, top]).toEqual([800 - 74 - 6, 600 - 20 - 6])
    expect(edges(tag(-9, 0))[0]).toBeLessThan(-74)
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

describe('the wheel', () => {
  const far = () => engine.camera.position.distanceTo(engine.controls.target)
  const turn = (init) => engine.canvas.dispatchEvent(new WheelEvent('wheel', { bubbles: true, cancelable: true, clientX: 400, clientY: 300, ...init }))
  // two fingers on a trackpad, so many times as far apart as they were
  const pinch = (times, init) => turn({ deltaY: -100 * Math.log(times), ctrlKey: true, ...init })
  const press = (type) => engine.canvas.dispatchEvent(Object.assign(new MouseEvent(type, { bubbles: true, button: 0, clientX: 400, clientY: 300 }), { pointerId: 1, pointerType: 'mouse' }))
  beforeEach(() => {
    engine.canvas.getBoundingClientRect = () => ({ left: 0, top: 0, width: 800, height: 600 })
    Object.assign(engine.canvas, { setPointerCapture: () => {}, releasePointerCapture: () => {} })
    nextFrames()
  })

  it('goes as much nearer as two fingers go apart, whether the stage was pressed or not', () => {
    const before = far()
    expect(pinch(1.25)).toBe(false)
    expect(far()).toBeCloseTo(before / 1.25)
    pinch(1.25)
    pinch(1 / 1.5)
    nextFrames()
    expect(far()).toBeCloseTo((before / 1.25 / 1.25) * 1.5)
  })

  it('is the page’s until the stage is pressed, and the stage’s from the start where nothing lies behind it', async () => {
    const before = far()
    expect(turn({ deltaY: -100 })).toBe(true)
    expect(far()).toBeCloseTo(before)
    press('pointerdown')
    press('pointerup')
    expect(turn({ deltaY: -100 })).toBe(false)
    expect(far()).toBeCloseTo(before * Math.exp(-0.16))
    engine.dispose()
    engine = await createEngine(host, { alone: true })
    expect(turn({ deltaY: -100 })).toBe(false)
    expect(far()).toBeCloseTo(before * Math.exp(-0.16))
  })

  it('goes as far on a sharp screen, and where the browser shows the page smaller than it is', () => {
    const before = far()
    press('pointerdown')
    press('pointerup')
    for (const dense of [2, 0.9]) {
      vi.stubGlobal('devicePixelRatio', dense)
      turn({ deltaY: -100 })
      nextFrames()
    }
    turn({ deltaY: 3, deltaMode: 1 }) // Firefox counts a mouse's in lines
    expect(far()).toBeCloseTo(before * Math.exp(-0.32 + 0.048 * 1.6))
  })

  it('leaves what is under the pointer where it is, where the view is free', () => {
    engine.setProfile('free')
    engine.camera.updateMatrixWorld()
    const under = () => {
      const at = engine.rayAt(600, 200).ray
      return at.intersectPlane(new THREE.Plane().setFromNormalAndCoplanarPoint(engine.camera.getWorldDirection(new THREE.Vector3()), engine.controls.target), new THREE.Vector3())
    }
    for (const seen of ['in perspective', 'without it']) {
      const [here, before] = [under(), far()]
      expect(engine.isOrtho()).toBe(seen === 'without it')
      pinch(1.5, { clientX: 600, clientY: 200 })
      nextFrames()
      expect(under().distanceTo(here), seen).toBeLessThan(1e-6)
      if (seen === 'in perspective') expect(far()).toBeCloseTo(before / 1.5)
      engine.setOrtho(true)
      nextFrames()
    }
  })
})

describe('what lies over the stage', () => {
  const at = (left, top, width, height) => ({ left, top, width, height, right: left + width, bottom: top + height })
  const over = (...rect) => {
    const lies = document.body.appendChild(document.createElement('div'))
    lies.dataset.overlay = ''
    lies.getBoundingClientRect = () => at(...rect)
  }
  afterEach(() => document.body.replaceChildren())

  it('leaves its room to what is framed: a column of keys a side, however high the stage is', () => {
    host.getBoundingClientRect = () => at(100, 50, 300, 900)
    over(366, 350, 26, 290)
    expect(engine.overlayInset()).toEqual({ l: 0, r: 34, t: 0, b: 0 })
    over(100, 50, 300, 40) // and a bar the top
    expect(engine.overlayInset()).toEqual({ l: 0, r: 34, t: 40, b: 0 })
  })

  it('may lie in a corner: what is framed stands beside it or above it, where it is larger', () => {
    const wide = [-400, -50, 0, 400, 50, 20]
    const framed = (inset) => {
      engine.frameBox(wide, 0, 26, null, inset)
      return engine.camera.position.distanceTo(engine.controls.target)
    }
    const [beside, above] = [{ l: 0, r: 400, t: 0, b: 0 }, { l: 0, r: 0, t: 0, b: 200 }]
    expect(framed(above)).toBeLessThan(framed(beside))
    expect(framed([beside, above])).toBe(framed(above))
    expect(framed([above, beside])).toBe(framed(above))
  })

  it('is the column of the stage’s own keys', async () => {
    const stage = await createStage(host, {})
    expect(host.querySelector('.stage-ctl')).toHaveAttribute('data-overlay')
    stage.dispose()
  })
})

// seenAgain has what tells the engine that its tab is in front again.
function seenAgain() {
  let seen
  vi.stubGlobal(
    'IntersectionObserver',
    class {
      constructor(then) {
        seen = then
      }
      observe() {}
      disconnect() {}
    },
  )
  return () => seen([{ isIntersecting: true }])
}

describe('a block of a run', () => {
  const run = (...statuses) => runDetail({ tasks: statuses.map((status, i) => task({ id: `t${i}`, status })) })
  const drawnIn = (stage) => stage.debug().nodes.flatMap(({ id, col }) => (id.startsWith('t:') ? [col] : []))

  it('has the colour of a state that it came to while its tab was behind another', async () => {
    const { 'lit-green': green, 'lit-amber': amber } = colours(BUILT_IN[0], 'light')
    const lamps = { 'st-merged': green, 'st-running': amber }
    // Only what is in the page has a colour there.
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el) => {
      const color = (el.isConnected && lamps[el.className.split(' ').at(-1)]) || ''
      return { color, getPropertyValue: () => color }
    })
    const seen = seenAgain()
    document.body.append(host)
    const stage = await createStage(host, {})
    stage.showRun(run('MERGED', 'PENDING'))
    host.remove()
    stage.showRun(run('MERGED', 'RUNNING'))
    document.body.append(host)
    seen()
    expect(drawnIn(stage)).toEqual([green, amber])
    stage.dispose()
    host.remove()
  })

  it('is hollow by the same rule, when its state was first asked for there', async () => {
    vi.spyOn(window, 'getComputedStyle').mockImplementation((el) => ({ color: '', getPropertyValue: (name) => (el.isConnected ? ({ '--stage-hollow': '1', '--st-fill': 'transparent' }[name] ?? '') : '') }))
    const seen = seenAgain()
    document.body.append(host)
    const engine = await createEngine(host)
    host.remove()
    expect(engine.isHollow('waiting')).toBe(false)
    document.body.append(host)
    seen()
    expect(engine.isHollow('waiting')).toBe(true)
    engine.dispose()
    host.remove()
  })
})

describe('the names over the blocks of a run', () => {
  const wide = (many) => runDetail({ tasks: Array.from({ length: many }, (_, i) => task({ id: `t${i}`, deps: i % 3 ? [] : [`t${i - 3}`].filter(() => i > 2) })) })

  it('are there once a new stage shows it, with nobody moving anything', async () => {
    const stage = await createStage(host, {})
    stage.showRun(wide(9), { mode: 'plan', sel: null })
    nextFrames()
    expect(stage.debug().named()).toContain('t:t0')
    stage.dispose()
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

describe('the cloud of runs', () => {
  const REPOS = ['payments-api', 'search-indexer', 'catalog-service', 'web-dashboard']
  const RUNS = REPOS.flatMap((repo, r) =>
    Array.from({ length: 9 }, (_, i) =>
      runSummary({ key: `${r}${i}`.padEnd(12, '0'), repo: `/src/${repo}`, repo_root: `/src/${repo}`, created: 1_765_900_000 + (r * 9 + i) * 40_000, task_count: 3 + i, counts: { MERGED: 3 + i }, task_statuses: [] }),
    ),
  )
  async function clouded(calls) {
    ;(await createStage(host, {})).dispose() // which loads the models that the cloud reads
    const { createCloud } = await import('@forge-ui-static/cloud3d.js')
    const cloud = createCloud(engine, host, calls)
    cloud.show(RUNS, { layout: 'helix', shape: 'blocks' })
    cloud.debug().settle()
    return cloud
  }
  // what every name on the stage covers, from the names themselves as they are drawn
  function covered() {
    const found = []
    engine.camera.updateMatrixWorld()
    engine.scene.traverse((one) => {
      if (!one.isSprite || !one.visible) return
      one.updateWorldMatrix(true, false)
      one.onBeforeRender()
      const [w, h] = one.userData.tp.px
      const at = one.getWorldPosition(new THREE.Vector3()).project(engine.camera)
      const [l, t] = [((at.x + 1) / 2) * 800 - w * one.center.x, ((1 - at.y) / 2) * 600 - h * (1 - one.center.y)]
      found.push({ of: one.userData.project ? 'repository' : 'run', l, t, r: l + w, b: t + h })
    })
    return found
  }

  const over = (names) => names.filter((a) => names.some((b) => a !== b && a.l < b.r && a.r > b.l && a.t < b.b && a.b > b.t))

  it('has the names of repositories and of runs beside each other, never one over the other', async () => {
    const cloud = await clouded()
    for (const run of RUNS.slice(0, 9)) {
      cloud.focusRun(run.key)
      cloud.debug().settle()
      const names = covered()
      expect(names.filter((one) => one.of === 'run').length).toBeGreaterThan(0)
      expect(over(names)).toEqual([])
    }
  })

  it.each(['helix', 'sphere', 'galaxy', 'timeline', 'constellation'])('names every repository as it opens as a %s, with a run picked too', async (layout) => {
    const cloud = await clouded()
    cloud.setLayout(layout)
    for (const run of [null, ...RUNS.filter((_, i) => i % 4 === 0)]) {
      cloud.select(run?.key ?? null)
      cloud.debug().settle()
      expect(cloud.debug().names).toHaveLength(REPOS.length)
      expect(over(covered())).toEqual([])
    }
  })

  it('leaves out every second day of the timeline until the others have room', async () => {
    vi.setSystemTime(new Date('2026-06-01T12:00:00')) // a day of another year has its year too, and takes more room
    const drawn = vi.spyOn(engine, 'line')
    const cloud = await clouded()
    const days = async () => {
      cloud.debug().settle()
      return covered().filter((one) => one.of === 'run' && one.b - one.t < 25)
    }
    cloud.setLayout('timeline')
    const all = drawn.mock.calls.filter(([, , size]) => size === 11).length
    const wide = (await days()).length
    host.getBoundingClientRect = () => ({ left: 0, top: 0, width: 360, height: 600 })
    cloud.resetView()
    const narrow = (await days()).length
    expect(all).toBeGreaterThanOrEqual(wide)
    expect(wide).toBeGreaterThan(narrow)
    expect(narrow).toBeGreaterThan(1)
  })

  it('says how a run stands in the words of the page around it, and in its own where that has none', async () => {
    const line = vi.spyOn(engine, 'line')
    const says = () => line.mock.lastCall[3]
    await clouded()
    expect(says()).toMatch(/^\d+ tasks · all done · 2026/)
    const standing = vi.fn(() => ['FAIL', 'failed'])
    await clouded({ standing })
    expect(says()).toMatch(/^\d+ tasks · failed · 2026/)
    expect(standing).toHaveBeenCalledWith(RUNS[0])
  })
})
