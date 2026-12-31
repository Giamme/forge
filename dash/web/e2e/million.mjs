// Model with a body of a million faces, in a real browser: how long each thing takes that a person or an agent does to one, and
// whether it comes out right. It runs the extension's own modules, its workers and its view, over a project that lies in
// memory: the app is not needed. What is done with a tool comes first, then what a hand does in the view:
//
//   made      an even mesh of a million faces, in the worker; looked at, checked, sculpted, made of fewer faces
//   frozen    written as a file, read again, and drawn for the first time
//   by hand   strokes in the view, a dab after the other, the end of one, and one taken back
//
// It fails when something comes out wrong, or takes longer than it may (MAY, in ms). A busy computer is slower: with
// FORGE_DASH_MILLION_SLACK=3 all may take three times as long.
//
//   node e2e/million.mjs [--headed] [--faces 1000000] [--only tools|hand] [--shots <folder>]
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:http'
import { dirname, extname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const args = process.argv.slice(2)
const said = (name) => (args.includes(name) ? args[args.indexOf(name) + 1] : null)
const FACES = Number(said('--faces') ?? 1_000_000)
const only = said('--only')
const shots = said('--shots')
const SLACK = Number(process.env.FORGE_DASH_MILLION_SLACK || 1)
const MAY = { remesh: 25_000, fewer: 20_000, 'first picture': 5000, 'a dab, in the middle': 16 }

const web = resolve(dirname(fileURLToPath(import.meta.url)), '..')
const ext = process.env.FORGE_DASH_MILLION_EXT || join(web, '../extensions/model')
const kit = join(web, '../internal/extensions/kit')

// ---- the page: the extension's files, the kit's, and a bridge in memory

const MIME = { '.js': 'text/javascript', '.mjs': 'text/javascript', '.json': 'application/json', '.wasm': 'application/wasm', '.html': 'text/html', '.css': 'text/css' }
const PAGE = '<!doctype html><meta charset="utf-8"><title>A million faces</title><style>body{margin:0}#view{width:1100px;height:800px;position:relative}canvas{width:100%;height:100%}</style><body><div id="view"></div></body>'
const server = createServer((req, res) => {
  const path = decodeURIComponent(new URL(req.url, 'http://x').pathname)
  // With these two a page may measure its memory, that of its workers with it.
  const send = (body, type) => (res.writeHead(200, { 'content-type': type, 'cache-control': 'no-store', 'cross-origin-opener-policy': 'same-origin', 'cross-origin-embedder-policy': 'require-corp' }), res.end(body))
  if (path === '/ext/million.html') return send(PAGE, 'text/html')
  try {
    if (path === '/ext/fake-bridge.js') return send(readFileSync(join(web, 'src/extensions/fake-bridge.js'), 'utf8').replace(/^import .*$/gm, '').replace(/^export const serveFiles.*$/m, ''), MIME['.js'])
    const own = path.match(/^\/ext\/~kit\/(.*)$/)
    const file = own ? join(kit, own[1]) : join(ext, path.replace(/^\/ext\//, ''))
    return send(readFileSync(file), MIME[extname(file)] ?? 'application/octet-stream')
  } catch {
    res.writeHead(404)
    return res.end()
  }
})
await new Promise((done) => server.listen(0, '127.0.0.1', done))
const address = `http://127.0.0.1:${server.address().port}/ext/million.html`

const browser = await chromium.launch({
  headless: !args.includes('--headed'),
  ...(process.env.FORGE_DASH_E2E_CHROME ? { executablePath: process.env.FORGE_DASH_E2E_CHROME } : { channel: 'chrome' }),
  args: ['--use-angle=metal', '--enable-gpu', '--ignore-gpu-blocklist', '--enable-precise-memory-info', '--enable-blink-features=ForceEagerMeasureMemory'],
})
const page = await browser.newPage({ viewport: { width: 1100, height: 800 } })
page.setDefaultTimeout(280_000)
// What never comes to an end is wrong as well.
const longest = setTimeout(() => {
  console.error('  FAIL it takes more than five minutes')
  browser.close().then(() => process.exit(1))
}, 300_000)
page.on('pageerror', (error) => console.error('page:', error.stack ?? error.message))
page.on('console', (message) => message.type() === 'error' && console.error('page says:', message.text()))
await page.goto(address)

const failures = []
const fail = (text) => {
  failures.push(text)
  console.error(`  FAIL ${text}`)
}
const told = (name, ms, more = '') => {
  const may = MAY[name]
  console.log(`${name.padEnd(28)} ${`${ms < 100 ? ms.toFixed(1) : Math.round(ms)} ms`.padStart(10)}${may ? `  of ${may}` : ''}${more ? `  ${more}` : ''}`)
  if (may && ms > may * SLACK) fail(`${name} takes ${Math.round(ms)} ms, more than ${may * SLACK}`)
}
const memory = async (when) => {
  // A browser may take its time to count: it is asked for no longer than some seconds.
  const { bytes, own } = await page.evaluate(async () => {
    const counted = performance.measureUserAgentSpecificMemory?.().then(({ bytes }) => bytes, () => 0)
    return { bytes: await Promise.race([counted, new Promise((done) => setTimeout(done, 8000, 0))]), own: performance.memory?.usedJSHeapSize ?? 0 }
  })
  console.log(`${`memory ${when}`.padEnd(28)} ${bytes ? `${Math.round(bytes / 1e6)} MB`.padStart(10) : '         ?'}  with the workers; the page itself ${Math.round(own / 1e6)} MB`)
}

// The scene: a ball of a metre with some form to it, which a remesh gives all its faces.
const STROKES = [
  { brush: 'draw', path: [[0.1, 0.4, 0.28], [0.2, 0.3, 0.34], [0.3, 0.1, 0.38]], radius: 0.12 },
  { brush: 'crease', path: [[-0.3, 0.2, 0.34], [-0.1, 0.1, 0.48]], radius: 0.05 },
]
const objects = (faces) => [{ name: 'Rock', shape: 'sphere', radius: 0.5, position: [0, 0.5, 0], modifiers: [{ kind: 'noise', amount: 0.05, size: 0.4 }, { kind: 'remesh', faces }] }]
const sceneSaid = JSON.stringify({ forge_model: 1, objects: objects(FACES) }, null, 2)

await page.evaluate(async (scene) => {
  const { fakeBridge } = await import('/ext/fake-bridge.js')
  const lab = (window.lab = fakeBridge({ 'models/rock/scene.json': scene }, { rooted: true }))
  const files = new Map()
  const { put } = lab.bridge.files
  lab.bridge.files.put = async (what) => (files.set(`${what.folder}/${what.path}`.replace(/^\.\//, ''), what.data), put(what))
  // What the project has is asked for by its address.
  const { fetch } = window
  window.fetch = async (url, ...more) => {
    const path = decodeURIComponent(new URL(url, location.href).pathname).replace(/^\/ext\//, '')
    const data = [...files].find(([name]) => path.endsWith(name))?.[1]
    return data ? new Response(data) : fetch(url, ...more)
  }
  window.worker = (path) => new Worker(new URL(path, `${location.origin}/ext/`), { type: 'module' })
}, sceneSaid)

// ---- with the tools

const tool = (name, input = {}) =>
  page.evaluate(
    async ({ name, input }) => {
      const from = performance.now()
      const answer = await window.tools[name]({ model: 'rock', ...input }, { ...window.lab.bridge, by: 'Million' })
      return { ms: performance.now() - from, text: typeof answer === 'string' ? answer : answer.content.filter((one) => typeof one === 'string').join('\n') }
    },
    { name, input },
  )
// facts are what there is of a body, by its mesh: whether it is closed, how many faces it has, what it holds and how large it is.
const facts = (name = 'Rock') =>
  page.evaluate(async (name) => {
    const [{ closed, volumeOf, areaOf }, { bodyIn }] = await Promise.all([import('/ext/geo/body.js'), import('/ext/geo/build.js')])
    const made = window.desk.made(name)
    const body = bodyIn(made)
    return { faces: body.faces.length, four: body.faces.filter((face) => face.length === 4).length / body.faces.length, triangles: made.mesh.index.length / 3, closed: closed(body), volume: volumeOf(made.mesh), area: areaOf(made.mesh) }
  }, name)

if (only !== 'hand') {
  await page.evaluate(async () => {
    const [{ deskOf }, { toolsOf }] = await Promise.all([import('/ext/ai/desk.js'), import('/ext/ai/tools.js')])
    window.shots = []
    const desk = deskOf({ worker: window.worker })
    window.tools = toolsOf(desk, { picture: async (canvas) => (window.shots.push(canvas), { type: 'image' }), starter: async () => null, shown: async () => false })
    window.desk = { made: (name) => [...desk.places.values()][0].had.builder.last.get(name) }
  })
  const picture = async (name) => {
    if (!shots) return
    mkdirSync(shots, { recursive: true })
    const all = await page.evaluate(() => window.shots.splice(0).map((canvas) => canvas.toDataURL('image/png')))
    all.forEach((one, i) => writeFileSync(join(shots, `${name}-${i + 1}.png`), Buffer.from(one.slice(one.indexOf(',') + 1), 'base64')))
  }

  told('remesh', (await tool('check')).ms, 'made and checked')
  const first = await facts()
  console.log(`  ${first.faces} faces, ${(first.four * 100).toFixed(1)} % with four corners, ${first.closed ? 'closed' : 'OPEN'}, ${first.volume.toFixed(4)} m³, ${first.area.toFixed(3)} m²`)
  if (!first.closed) fail('the even mesh is open')
  if (Math.abs(first.faces / FACES - 1) > 0.05) fail(`it was to have ${FACES} faces`)
  told('look', (await tool('look')).ms)
  await picture('look')
  told('look at its mesh', (await tool('look', { mode: 'mesh' })).ms)
  await picture('mesh')
  const strokes = await tool('sculpt', { object: 'Rock', strokes: STROKES })
  told('two strokes with a tool', strokes.ms)
  await picture('sculpt')
  await memory('with a sculpted body')
  told('measure', (await tool('measure', { objects: ['Rock'] })).ms)
  const less = await tool('mesh', { object: 'Rock', ops: [{ kind: 'fewer', to: 10_000 }], look: false })
  told('fewer', less.ms)
  const few = await facts()
  console.log(`  ${few.triangles} triangles, ${few.closed ? 'closed' : 'OPEN'}, ${few.volume.toFixed(4)} m³`)
  if (!few.closed || Math.abs(few.volume / first.volume - 1) > 0.02) fail('fewer gives another form')
  await tool('undo')
  told('freeze', (await tool('bake', { object: 'Rock', what: 'form', look: false })).ms)
  const frozen = await facts()
  console.log(`  ${frozen.faces} faces, ${frozen.closed ? 'closed' : 'OPEN'}, ${frozen.volume.toFixed(4)} m³`)
  if (!frozen.closed) fail('the frozen body is open')
  told('a stroke on the frozen body', (await tool('sculpt', { object: 'Rock', strokes: [{ brush: 'inflate', at: [0, 1, 0], radius: 0.1 }], look: false })).ms)
  await memory('after the tools')
}

// ---- by hand, in the view

if (only !== 'tools') {
  // The body is one that was frozen: such a file is what somebody opens who goes on with a sculpt.
  const opened = await page.evaluate(async (faces) => {
    const [{ Studio }, { Stage }, { Ways }] = await Promise.all(['studio', 'stage', 'ways'].map((one) => import(`/ext/view/${one}.js`)))
    const { lab } = window
    const path = 'models/rock/scene.json'
    const said = JSON.parse(lab.text(path))
    if (said.objects[0].shape !== 'file') {
      // Without the tools before it, it is made here and frozen.
      const [{ Maker }, { frozenOf }, { readScene }, { saidOf }, { filled }, { SHAPES }] = await Promise.all(['geo/make', 'out/glb', 'doc/scene', 'geo/build', 'doc/fields', 'geo/shapes'].map((one) => import(`/ext/${one}.js`)))
      const { scene } = readScene(lab.text(path))
      const [rock] = scene.objects
      const made = new Maker().make({ key: 'rock', shape: rock.shape, fields: filled(SHAPES.sphere.fields, rock), changes: saidOf([{ kind: 'noise', amount: 0.05, size: 0.4 }, { kind: 'remesh', faces }]) })
      const { bytes } = frozenOf(scene, 'Rock', made)
      await lab.bridge.files.put({ folder: 'models', path: 'rock/baked/rock.glb', data: bytes })
      said.objects = [{ name: 'Rock', shape: 'file', file: 'models/rock/baked/rock.glb', position: [0, 0.5, 0] }]
      await lab.bridge.files.write({ folder: 'models', path: 'rock/scene.json', text: JSON.stringify(said, null, 2) })
    }
    lab.bridge.worker = window.worker
    lab.bridge.ui.toast = async ({ title, description }) => void console.error([title, description].filter(Boolean).join('. '))
    const studio = new Studio(lab.bridge)
    const stage = new Stage(studio, document.getElementById('view'))
    studio.stage = stage
    studio.ways = new Ways(studio)
    window.studio = studio
    await studio.start({ id: 'shop', name: 'Shop', root: '/home/ada/shop' })
    const from = performance.now()
    await studio.open('models/rock')
    // The first picture is there when the card has drawn all of it.
    while (!stage.world.count().triangles) await new Promise(requestAnimationFrame)
    const gl = stage.painter.renderer?.getContext() ?? stage.canvas.getContext('webgl2')
    gl.finish()
    return { ms: performance.now() - from, triangles: stage.world.count().triangles }
  }, FACES)
  told('first picture', opened.ms, `${opened.triangles} triangles`)

  // What a pointer does in the view: from place to place, one a picture. Each picture tells how long the brush had for it, and
  // how long it took in all.
  const brushed = (brush, size, places) =>
    page.evaluate(
      async ({ brush, size, places }) => {
        const { studio } = window
        const { ways, stage } = studio
        Object.assign(ways.set.sculpt, { brush, size, detail: null })
        const event = { pointerType: 'mouse', pressure: 0.5, shiftKey: false, ctrlKey: false, metaKey: false, altKey: false }
        const next = () => new Promise(requestAnimationFrame)
        const took = async (work) => {
          const from = performance.now()
          await work()
          return performance.now() - from
        }
        const { hand } = ways
        const press = await took(() => ways.press({ x: places[0][0], y: places[0][1] }, event, 0))
        if (!hand.stroke) throw new Error(ways.told ?? 'the brush is not down')
        const [dabs, pictures] = [[], []]
        // Not each place that a pointer comes to is one where the brush works: only those count.
        const [work, dabbed] = [hand.work.bind(hand), ways.held.dabbed.bind(ways.held)]
        let did = false
        ways.held.dabbed = (done) => {
          did ||= done.length > 0
          dabbed(done)
        }
        hand.work = (all) => {
          const from = performance.now()
          did = false
          work(all)
          if (did) dabs.push(performance.now() - from)
        }
        let last = performance.now()
        for (const [x, y] of places.slice(1)) {
          ways.move(null, event, () => ({ x, y }))
          await next()
          pictures.push(performance.now() - last)
          last = performance.now()
        }
        const end = await took(() => ways.release(false))
        delete hand.work
        delete ways.held.dabbed
        const after = await took(async () => {
          while (studio.builder.waiting.size || stage.world.holds) await next()
        })
        const strokes = studio.doc.scene.objects[0].modifiers.at(-1).strokes
        return { press, dabs, pictures, end, after, strokes: strokes.length }
      },
      { brush, size, places },
    )
  const middle = (list) => list.slice().sort((a, b) => a - b)[list.length >> 1] ?? 0
  const line = (from, to, many) => Array.from({ length: many }, (_, i) => from.map((n, k) => n + ((to[k] - n) * i) / (many - 1)))

  told('ready for a brush', await page.evaluate(async () => {
    const from = performance.now()
    window.studio.pick(['Rock'])
    window.studio.ways.go('sculpt')
    while (!window.studio.ways.held.touch) await new Promise(requestAnimationFrame)
    return performance.now() - from
  }))
  await memory('with the brush in hand')
  // One may be there of a tool.
  let strokes = await page.evaluate(() => window.studio.doc.scene.objects[0].modifiers?.at(-1).strokes?.length ?? 0)
  for (const [brush, size, from, to] of [['clay', 40, [420, 330], [660, 420]], ['draw', 60, [430, 480], [640, 520]], ['smooth', 50, [430, 330], [650, 420]], ['crease', 30, [450, 260], [650, 300]]]) {
    const stroke = await brushed(brush, size, line(from, to, 50))
    told('a dab, in the middle', middle(stroke.dabs), `${brush}; the longest ${Math.max(...stroke.dabs).toFixed(0)} ms, ${stroke.dabs.length} of them; a picture each ${middle(stroke.pictures).toFixed(0)} ms`)
    console.log(`  the brush comes down in ${stroke.press.toFixed(0)} ms and up in ${stroke.end.toFixed(0)} ms; the model has it after ${stroke.after.toFixed(0)} ms`)
    if (stroke.strokes !== ++strokes) fail(`there are ${stroke.strokes} strokes, and not ${strokes}`)
  }
  await memory('after four strokes')
  if (shots) await page.locator('#view').screenshot({ path: join(shots, 'by-hand.png') })
  const back = await page.evaluate(async (left) => {
    const { studio } = window
    const from = performance.now()
    await studio.back()
    studio.stage.update() // as the page has it do
    const isThere = () => studio.doc.scene.objects[0].modifiers.at(-1).strokes.length === left && !studio.builder.of(studio.doc.scene.objects[0], studio.doc.scene).waiting
    while (!isThere()) await new Promise(requestAnimationFrame)
    const seen = performance.now() - from
    // The next brush can come down once the hand has that body too.
    const { held } = studio.ways
    while (held.key !== held.now().key) await new Promise(requestAnimationFrame)
    return { seen, ready: performance.now() - from }
  }, strokes - 1)
  told('a stroke taken back', back.seen, `the next one can begin after ${back.ready.toFixed(0)} ms`)
  // What the view shows and what the file gives are one body.
  const same = await page.evaluate(async () => {
    const [{ bodyIn, saidOf }, { begin, bodyOf, stroke }] = await Promise.all([import('/ext/geo/build.js'), import('/ext/geo/brush.js')])
    const { studio } = window
    const [rock] = studio.doc.scene.objects
    const { modifiers, ...plain } = rock
    const base = studio.builder.of(plain, studio.doc.scene, 'Rock\n')
    const state = begin(bodyIn(base))
    for (const one of saidOf(modifiers).flatMap((one) => one.strokes)) stroke(state, one)
    const [a, b] = [bodyOf(state).points, bodyIn(studio.builder.of(rock, studio.doc.scene)).points]
    return a.length === b.length && a.every((n, i) => n === b[i])
  })
  if (!same) fail('what a hand made is not what the file gives')
}

console.log(failures.length ? `${failures.length} wrong` : 'all right')
clearTimeout(longest)
await browser.close()
server.close()
process.exit(failures.length ? 1 : 0)
