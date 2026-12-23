// The steps of look.m in the app: Model's wall, every model of the project, one that is turned, a film, the wall under the
// pointer, the keys, the materials, and the dark theme. Each answers in a line.
import { writeFileSync } from 'node:fs'

const till = async (look, most = 20000) => {
  for (const end = performance.now() + most; ; ) {
    const got = await look()
    if (got) return got
    if (performance.now() > end) return null
    await new Promise((done) => setTimeout(done, 50))
  }
}
const steps = []
const step = (name, how, run) => steps.push({ name, ...how, js: `const till = ${till}; const wait = (ms) => new Promise((done) => setTimeout(done, ms)); return await (${run})()` })
const M = { in: '/ext/model/' }

step('the app', {}, async () => ((await till(() => document.querySelector('[data-slot=page-header]'))) ? `there after ${Math.round(performance.now())} ms, dots ${devicePixelRatio}, ${innerWidth} x ${innerHeight}` : `not there: ${document.body.innerText.slice(0, 300)}`))
step('to Model', {}, () => (location.hash = '#/extensions/model/studio'))
step('Model', M, async () => {
  await till(() => window.model?.studio.loaded)
  const { stage } = window.model
  const gl = document.createElement('canvas').getContext('webgl2')
  const card = gl?.getExtension('WEBGL_debug_renderer_info')
  return `loaded after ${Math.round(performance.now())} ms; ${navigator.userAgent}; ${navigator.platform}; card ${card && gl.getParameter(card.UNMASKED_RENDERER_WEBGL)}; soft ${stage.painter?.soft}, float ${stage.painter?.float}; problem ${stage.problem}; ratio ${stage.ratio}`
})
step('its pictures', { ...M, rest: 1, shot: 'wall' }, async () => {
  const began = performance.now()
  const cards = () => [...document.querySelectorAll('#wall .card, #wall .starter')]
  const got = await till(() => cards().length && cards().every((one) => one.querySelector('img')?.naturalWidth > 0 || one.querySelector('.wrong-look, fd-icon')) && cards().length, 60000)
  return `${got} after ${Math.round(performance.now() - began)} ms; ${[...new Set(cards().map((one) => one.querySelector('img')?.src.slice(0, 22)))].join(' ')}`
})
step('each model', M, async () => {
  const { studio, stage } = window.model
  const said = []
  for (const name of ['lamp', 'rocket', 'cup', 'island', 'robot']) {
    const began = performance.now()
    await studio.open(`models/${name}`)
    await till(() => stage.scene === studio.scene && !stage.fresh && !studio.builder.waiting.size)
    const wrong = []
    const walk = (list) => list.forEach((one) => (studio.builder.of(one, studio.scene)?.error && wrong.push(studio.builder.of(one, studio.scene).error), walk(one.children ?? [])))
    walk(studio.scene.objects)
    said.push(`${name} ${stage.world.count().triangles} in ${Math.round(performance.now() - began)} ms${wrong.length ? ` WRONG ${wrong.join('; ')}` : ''}`)
    await wait(1200)
  }
  return said.join(', ')
})
step('it is turned', M, async () => {
  const { stage } = window.model
  const gaps = []
  let last = performance.now()
  for (const end = last + 3000; last < end; ) {
    stage.turn(3, 0)
    await new Promise((done) => requestAnimationFrame(done))
    const now = performance.now()
    gaps.push(now - last)
    last = now
  }
  gaps.sort((a, b) => a - b)
  return `${gaps.length} pictures in 3 s, one in ${gaps[gaps.length >> 1].toFixed(1)} ms, at worst ${gaps.at(-1).toFixed(1)} ms; slow ${stage.slow}`
})
step('it rests', { ...M, rest: 1, shot: 'robot' }, async () => {
  const { stage } = window.model
  const began = performance.now()
  await till(() => stage.done >= 96 || (stage.painter.soft && stage.done >= 12), 6000)
  return `${stage.done} pictures in the mean after ${Math.round(performance.now() - began)} ms; ${stage.painter.pace?.many} at once, ${stage.painter.pace?.each.toFixed(1)} ms for one at least; heavy ${stage.heavy}`
})
step('a hand while it gets finer', M, async () => {
  const { stage } = window.model
  const gl = stage.painter.renderer.getContext()
  const said = []
  for (const ms of [150, 250, 400]) {
    stage.turn(5, 0)
    await wait(ms)
    const [done, from] = [stage.done, performance.now()]
    stage.turn(5, 0)
    await new Promise((next) => requestAnimationFrame(() => requestAnimationFrame(next)))
    gl.readPixels(0, 0, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, new Uint8Array(4))
    said.push(`${done} drawn, answered in ${Math.round(performance.now() - from)} ms`)
  }
  return `${said.join('; ')}; the card says error ${gl.getError()}`
})
step('the materials', { ...M, rest: 1, shot: 'materials' }, async () => {
  const key = [...document.querySelectorAll('#left button, #left [role=tab], #left [role=radio]')].find((one) => one.textContent.trim() === 'Materials')
  key?.click()
  await wait(1500)
  return `${!!key}, ${document.querySelectorAll('#left img').length} pictures of them`
})
step('the lamp', { ...M, rest: 2.5, shot: 'lamp' }, async () => {
  const { studio, stage } = window.model
  await studio.open('models/lamp')
  await till(() => stage.world.count().triangles > 0 && !stage.fresh)
  return Object.keys(studio.scene.clips).join()
})
step('the export menu', {}, async () => {
  const key = await till(() => [...document.querySelectorAll('button')].find((one) => one.getAttribute('aria-label') === 'Export the model'))
  if (!key) return 'no key'
  key.click()
  const line = await till(() => [...document.querySelectorAll('[role=menuitem]')].find((one) => one.textContent.trim() === 'Picture that moves'), 5000)
  if (!line) return 'no menu'
  const all = [...document.querySelectorAll('[role=menuitem]')].map((one) => one.textContent.trim()).join(', ')
  line.click()
  return all
})
step('a film', { ...M, rest: 1.5, shot: 'film' }, async () => {
  const began = performance.now()
  const img = await till(() => document.querySelector('dialog.filming img'), 50000)
  return `${img ? `made after ${Math.round(performance.now() - began)} ms` : 'none'}: ${document.querySelector('dialog.filming .facts')?.innerText.replace(/\s+/g, ' ')}`
})
step('back to the wall', { ...M, rest: 0.6, shot: 'plays' }, async () => {
  document.querySelector('dialog.filming')?.close()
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
step('in the dark', { ...M, dark: true, rest: 3, shot: 'dark' }, async () => {
  document.querySelector('dialog.help')?.close()
  const { studio, stage } = window.model
  await studio.open('models/rocket')
  await till(() => stage.scene === studio.scene && !stage.fresh && !studio.builder.waiting.size)
  return `behind it ${stage.painter.colours.back}, ${stage.world.count().triangles} triangles, ${matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light'}`
})
writeFileSync(process.argv[2], JSON.stringify(steps))
