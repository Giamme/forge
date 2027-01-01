// The programs that a graphics card has for Model's pictures: they stay for the next picture, and not for ever. three.js is the
// real one here, as Model brings it. Only the card is a stand-in, which knows what it draws with.
import { afterEach, expect, it, vi } from 'vitest'
import { BufferAttribute, BufferGeometry, Mesh, MeshBasicMaterial, PerspectiveCamera, Scene, WebGLRenderer } from '../../../extensions/model/vendor/three.js'
import { Programs } from '../../../extensions/model/view/programs.js'

afterEach(() => vi.useRealTimers())

// cardOf is a graphics card for three.js. drawn has for each thing that it drew whether there was a program for it, and gone
// how many programs were taken off it.
function cardOf() {
  const seen = { drawn: [], gone: 0 }
  const numbers = new Map()
  const names = new Map()
  const numberOf = (name) => {
    if (!numbers.has(name)) {
      numbers.set(name, numbers.size + 1)
      names.set(numbers.size, name)
    }
    return numbers.get(name)
  }
  let now = null
  const says = {
    getContextAttributes: () => ({ alpha: true, antialias: true, depth: true, stencil: false }),
    getExtension: () => null,
    getShaderPrecisionFormat: () => ({ precision: 23, rangeMin: 127, rangeMax: 127 }),
    getParameter: (what) => {
      const name = names.get(what) ?? ''
      if (name === 'VERSION') return 'WebGL 2.0'
      if (name === 'SHADING_LANGUAGE_VERSION') return 'WebGL GLSL ES 3.00'
      return /BOX|VIEWPORT/.test(name) ? [0, 0, 8, 8] : 4096
    },
    getProgramParameter: (_, what) => (/ACTIVE/.test(names.get(what)) ? 0 : true),
    getShaderParameter: () => true,
    getProgramInfoLog: () => '',
    getShaderInfoLog: () => '',
    createProgram: () => ({ on: true }),
    useProgram: (one) => (now = one),
    deleteProgram: (one) => {
      one.on = false
      seen.gone++
    },
    drawArrays: () => seen.drawn.push(Boolean(now?.on)),
  }
  const gl = new Proxy({}, {
    get: (_, name) => says[name] ?? (/^[A-Z0-9_]+$/.test(name) ? numberOf(name) : /^create/.test(name) ? () => ({}) : () => null),
    has: () => true,
  })
  const canvas = Object.assign(document.createElement('canvas'), { width: 8, height: 8 })
  const renderer = new WebGLRenderer({ canvas, context: gl })
  const form = new BufferGeometry().setAttribute('position', new BufferAttribute(new Float32Array(9), 3))
  // body has a material that needs a program of its own.
  const body = (word) => Object.assign(new Mesh(form, Object.assign(new MeshBasicMaterial(), { defines: { [word]: '' } })), { frustumCulled: false })
  const eye = new PerspectiveCamera()
  // picture draws bodies of materials that need these, and lets go of them. It says for each whether it was drawn.
  const picture = (programs, words, most) => {
    const bodies = words.map(body)
    const before = seen.drawn.length
    renderer.render(new Scene().add(...bodies), eye)
    programs.keep(most)
    for (const { material } of bodies) material.dispose()
    return seen.drawn.slice(before)
  }
  const there = () => renderer.info.programs.map((one) => one.cacheKey.match(/LIGHT\d+|GROUND|SOLID|GLASS/)?.[0]).filter(Boolean).sort()
  return { renderer, seen, body, eye, picture, there }
}

it('has a small picture use what was made for the one before it', () => {
  const { renderer, seen, picture, there } = cardOf()
  const programs = new Programs(renderer)
  picture(programs, ['GROUND', 'SOLID'])
  picture(programs, ['GROUND', 'SOLID', 'GLASS'])
  expect(picture(programs, ['GROUND', 'SOLID'])).toEqual([true, true])
  expect(there()).toEqual(['GLASS', 'GROUND', 'SOLID'])
  expect([programs.made, seen.gone]).toEqual([3, 0])
  expect(renderer.info.programs.map((one) => one.usedTimes)).toEqual([1, 1, 1])
})

it('lets go of what was not needed for longest once there are many, and never of what a model still needs', () => {
  const { renderer, body, eye, picture, there } = cardOf()
  const programs = new Programs(renderer)
  const model = new Scene().add(body('GROUND'), body('SOLID')) // the open one
  renderer.render(model, eye)
  for (let i = 0; i < 6; i++) picture(programs, ['GROUND', `LIGHT${i}`], 4)
  expect(there()).toEqual(['GROUND', 'LIGHT4', 'LIGHT5', 'SOLID'])
  // What is needed again meanwhile stays, and another goes.
  picture(programs, ['LIGHT4'], 4)
  picture(programs, ['LIGHT6'], 4)
  expect(there()).toEqual(['GROUND', 'LIGHT4', 'LIGHT6', 'SOLID'])
  for (const { material } of model.children) material.dispose()
  picture(programs, ['LIGHT7', 'LIGHT8', 'LIGHT9'], 4)
  picture(programs, ['LIGHT7'], 4)
  expect(there()).toHaveLength(4)
})

it('draws what needs a program again that it had let go of', () => {
  const { renderer, seen, picture, there } = cardOf()
  const programs = new Programs(renderer)
  for (let i = 0; i < 8; i++) picture(programs, [`LIGHT${i}`], 3)
  expect(there()).toEqual(['LIGHT5', 'LIGHT6', 'LIGHT7'])
  expect(seen.gone).toBeGreaterThanOrEqual(5)
  const before = programs.made
  expect(picture(programs, ['LIGHT0', 'LIGHT1', 'LIGHT7'], 3)).toEqual([true, true, true])
  expect(there()).toEqual(['LIGHT0', 'LIGHT1', 'LIGHT7'])
  expect(programs.made - before).toBe(2)
  expect(seen.drawn.every(Boolean)).toBe(true)
})

it('waits for what the browser makes beside the page, and not for ever', async () => {
  vi.useFakeTimers()
  const programs = new Programs({ info: { programs: [] } })
  await programs.ready() // there is nothing to wait for
  let made = false
  programs.all.push({ isReady: () => true }, { isReady: () => made })
  const waited = vi.fn()
  const waiting = programs.ready().then(waited)
  await vi.advanceTimersByTimeAsync(300)
  expect(waited).not.toHaveBeenCalled()
  made = true
  await vi.advanceTimersByTimeAsync(20)
  expect(waited).toHaveBeenCalledOnce()
  made = false
  const lost = programs.ready().then(waited)
  await vi.advanceTimersByTimeAsync(5000)
  expect(waited).toHaveBeenCalledTimes(2)
  await Promise.all([waiting, lost])
})

it('begins anew when the card was taken away and is back', () => {
  const { renderer, seen, picture } = cardOf()
  const programs = new Programs(renderer)
  picture(programs, ['GROUND', 'SOLID'])
  renderer.domElement.dispatchEvent(new Event('webglcontextlost'))
  renderer.domElement.dispatchEvent(new Event('webglcontextrestored'))
  expect(picture(programs, ['GROUND', 'SOLID'])).toEqual([true, true])
  expect([programs.made, programs.kept.size, seen.gone]).toEqual([4, 2, 0])
})
