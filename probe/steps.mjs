// The steps of look.m in the app, second round: does the view itself show in a Mac's web view, where does the time of the
// small pictures go, does a model play under the pointer, and are the keys told. steps.mjs FILE [few]
import { writeFileSync } from 'node:fs'

const [file, few] = process.argv.slice(2)
const till = async (look, most = 20000) => {
  for (const end = performance.now() + most; ; ) {
    const got = await look()
    if (got) return got
    if (performance.now() > end) return null
    await new Promise((done) => setTimeout(done, 50))
  }
}
// strip puts a row of small canvases at the top of a page, each made another way and drawn once in a colour of its own.
const strip = (left) => {
  const kinds = [
    ['2d', null, [0.85, 0.1, 0.1]],
    ['webgl2', {}, [0.1, 0.6, 0.2]],
    ['webgl2', { alpha: true, antialias: true, premultipliedAlpha: false, powerPreference: 'high-performance' }, [0.1, 0.3, 0.9]],
    ['webgl2', { alpha: true, antialias: false, premultipliedAlpha: false }, [0.9, 0.5, 0]],
    ['webgl2', { alpha: false, antialias: false }, [0.55, 0.15, 0.75]],
    ['webgl2', { preserveDrawingBuffer: true }, [0, 0.6, 0.65]],
  ]
  document.getElementById('strip')?.remove()
  const row = Object.assign(document.createElement('div'), { id: 'strip' })
  row.style.cssText = `position:fixed;left:${left}px;top:70px;z-index:99999;display:flex;gap:4px;padding:4px;background:#fff`
  const said = []
  for (const [kind, how, colour] of kinds) {
    const canvas = Object.assign(document.createElement('canvas'), { width: 60, height: 40 })
    row.append(canvas)
    if (kind === '2d') {
      const at = canvas.getContext('2d')
      at.fillStyle = `rgb(${colour.map((n) => n * 255)})`
      at.fillRect(0, 0, 60, 40)
      continue
    }
    const gl = canvas.getContext('webgl2', how)
    if (!gl) {
      said.push('none')
      continue
    }
    gl.clearColor(...colour, 1)
    gl.clear(gl.COLOR_BUFFER_BIT)
    said.push(gl.getError())
  }
  document.body.append(row)
  return said.join(' ')
}
// copied puts what the view's canvas holds, right after it was drawn, on a 2D canvas over the view.
const copied = () => {
  const { stage } = window.model
  stage.draw()
  const { canvas } = stage
  const small = Object.assign(document.createElement('canvas'), { width: 260, height: Math.round((260 * canvas.height) / canvas.width) })
  small.id = 'copy'
  small.style.cssText = 'position:absolute;left:8px;bottom:8px;z-index:9;border:1px solid red'
  small.getContext('2d').drawImage(canvas, 0, 0, small.width, small.height)
  document.getElementById('copy')?.remove()
  stage.el.append(small)
  const { data } = small.getContext('2d').getImageData(0, 0, small.width, small.height)
  const all = new Set()
  for (let i = 0; i < data.length; i += 4) all.add((data[i] >> 4) * 256 + (data[i + 1] >> 4) * 16 + (data[i + 2] >> 4))
  return all.size
}
// again has the view drawn by another painter, whose context is made another way.
const again = (how) => {
  const { stage, studio } = window.model
  const was = HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext = function (kind, given) {
    return was.call(this, kind, kind === 'webgl2' ? { ...given, ...how } : given)
  }
  const canvas = document.createElement('canvas')
  const painter = new stage.painter.constructor(canvas)
  HTMLCanvasElement.prototype.getContext = was
  stage.canvas.replaceWith(canvas)
  Object.assign(stage, { canvas, painter })
  const World = stage.world.constructor
  stage.world = new World(studio.builder, { patch: painter.patch, picture: (map) => stage.pictures.texture(map) })
  stage.dress()
  stage.update()
  return JSON.stringify(painter.renderer.getContext().getContextAttributes())
}
const steps = []
const step = (name, how, run) => steps.push({ name, ...how, js: `const till = ${till}; const strip = ${strip}; const copied = ${copied}; const again = ${again}; const wait = (ms) => new Promise((done) => setTimeout(done, ms)); return await (${run})()` })
const M = { in: '/ext/model/' }

step('the app comes', { rest: 2 }, async () => 'yes')
step('the app', {}, async () => ((await till(() => document.querySelector('[data-slot=page-header]'))) ? `there after ${Math.round(performance.now())} ms, dots ${devicePixelRatio}, ${innerWidth} x ${innerHeight}, screen ${screen.width} x ${screen.height}` : `not there: ${document.body.innerText.slice(0, 300)}`))
step('to Model', {}, () => (location.hash = '#/extensions/model/studio'))
step('Model', M, async () => {
  await till(() => window.model?.studio.loaded)
  const { stage } = window.model
  const gl = stage.painter.renderer.getContext()
  return `loaded after ${Math.round(performance.now())} ms; soft ${stage.painter.soft}; ratio ${stage.ratio}, dots ${devicePixelRatio}; ${innerWidth} x ${innerHeight}; little movement ${matchMedia('(prefers-reduced-motion: reduce)').matches}; ${JSON.stringify(gl.getContextAttributes())}`
})
step('its pictures', { ...M, ...(few ? { rest: 1, shot: 'wall' } : {}) }, async () => {
  const began = performance.now()
  const cards = () => [...document.querySelectorAll('#wall .card, #wall .starter')]
  const got = await till(() => cards().length && cards().every((one) => one.querySelector('img')?.naturalWidth > 0 || one.querySelector('.wrong-look, fd-icon')) && cards().length, 60000)
  return `${got} after ${Math.round(performance.now() - began)} ms`
})
if (!few) {
  step('where the time of a small picture goes', M, async () => {
    const { studio, stage, thumbs } = window.model
    const { painter } = stage
    const gl = painter.renderer.getContext()
    const count = { programs: 0, ms: {} }
    const link = gl.linkProgram.bind(gl)
    gl.linkProgram = (one) => (count.programs++, link(one))
    const timed = (of, name, what = name) => {
      const was = of[name]
      of[name] = function (...all) {
        const from = performance.now()
        const got = was.apply(this, all)
        const add = () => (count.ms[what] = (count.ms[what] ?? 0) + performance.now() - from)
        if (got?.then) return got.finally(add)
        add()
        return got
      }
      return () => (of[name] = was)
    }
    const back = [timed(painter, 'shoot'), timed(painter, 'read'), timed(painter, 'ready', 'light'), timed(stage.pictures, 'ready', 'pictures'), timed(HTMLCanvasElement.prototype, 'toDataURL', 'written')]
    const said = []
    for (const round of [1, 2]) {
      for (const one of studio.library.models) {
        Object.assign(count, { programs: 0, ms: {} })
        const { scene } = await studio.library.whole(one)
        const from = performance.now()
        await thumbs.picture(scene)
        said.push(`${round} ${one.name}: ${Math.round(performance.now() - from)} ms, ${count.programs} programs, ${Object.entries(count.ms).map(([name, ms]) => `${name} ${Math.round(ms)}`).join(' ')}`)
      }
    }
    for (const one of back) one()
    delete gl.linkProgram
    return `\n      ${said.join('\n      ')}\n      `
  })
}
step('the lamp', { ...M, rest: 2, shot: 'lamp' }, async () => {
  const { studio, stage } = window.model
  await studio.open('models/lamp')
  await till(() => stage.scene === studio.scene && !stage.fresh && !studio.builder.waiting.size)
  await wait(1500)
  return `${stage.world.count().triangles} triangles, ${stage.done} in the mean; canvas ${stage.canvas.width} x ${stage.canvas.height}, ${JSON.stringify(stage.canvas.getBoundingClientRect())}`
})
step('a copy of the view', { ...M, rest: 1, shot: 'copy', kinds: 'all' }, () => `${copied()} colours; canvases ${strip(300)}`)
step('canvases of the app', { rest: 1, shot: 'strip' }, () => strip(560))
if (!few) {
  step('without smooth edges', { ...M, rest: 1.5, shot: 'smooth' }, () => (document.getElementById('copy')?.remove(), again({ antialias: false })))
  step('nor seen through', { ...M, rest: 1.5, shot: 'solid' }, () => again({ antialias: false, alpha: false, premultipliedAlpha: true }))
  step('kept', { ...M, rest: 1.5, shot: 'kept' }, () => again({ preserveDrawingBuffer: true }))
  step('any card', { ...M, rest: 1.5, shot: 'any' }, () => again({ powerPreference: 'default', premultipliedAlpha: true }))
}
step('the whole size', { rest: 2, shot: 'size' }, () => {
  document.getElementById('strip')?.remove()
  document.documentElement.style.setProperty('--fd-zoom', '1')
  return getComputedStyle(document.documentElement).zoom + ' ' + getComputedStyle(document.body).zoom
})
if (!few) {
  step('back to the wall', { ...M, rest: 0.6, shot: 'plays' }, async () => {
    const was = window.matchMedia
    window.matchMedia = (words) => (words.includes('reduced-motion') ? { matches: false, addEventListener() {} } : was.call(window, words))
    window.model.studio.go('wall')
    const card = await till(() => document.querySelector('#wall [data-path="models/robot"]'))
    await wait(800)
    card.dispatchEvent(new PointerEvent('pointerover', { bubbles: true, pointerType: 'mouse' }))
    const began = performance.now()
    return (await till(() => document.querySelector('canvas.plays'), 8000)) ? `${card.dataset.path} plays after ${Math.round(performance.now() - began)} ms` : 'nothing plays'
  })
  step('the keys', { ...M, rest: 0.6, shot: 'keys' }, async () => {
    window.model.studio.openHelp()
    await wait(300)
    return [...document.querySelectorAll('dialog.help dt')].map((one) => one.innerText.replace(/\s+/g, ' ')).join(' | ')
  })
}
writeFileSync(file, JSON.stringify(steps))
