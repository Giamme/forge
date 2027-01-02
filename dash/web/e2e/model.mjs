// Model's part of the extensions' end-to-end pass (extensions.mjs runs it): the 3D modeller, which comes from
// dash/extensions and not in the binary, over a small game's project. A person builds something by hand, from the first
// cylinder to a movement, and every step is a change of one file that can be taken back. An AI builds a lamp that nods from
// one sentence, and Khronos's own checker and a plain three.js viewer open the .glb of it. Files from outside come in, the
// app's own pages show the models and what a run did to them, and an app that may only look changes nothing.
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { crc32, deflateSync } from 'node:zlib'
import validator from 'gltf-validator'
import { rolldown } from 'rolldown'
import { attachFrom, caller, openIn, pageOf, projectAt, remove, serious, shown, toldInContrast, until, worksIn } from './asks.mjs'
import { drawn, pressOn, runFacts, still, tabThrough } from './hands.mjs'
import { pageTabs } from './page-tabs.mjs'

const PANEL = 'iframe[data-extension=model][title="Model"]'
const json = (value) => `${JSON.stringify(value, null, 2)}\n`
const near = (a, b, by = 1e-3) => Math.abs(a - b) <= by

// ---- the project: a small game about a harbour, with its models, and files that could become some

const scene = (title, objects, more = {}) => json({ forge_model: 1, title, objects, ...more })
const crane = (paint, reach) =>
  scene(
    'Crane',
    [
      { name: 'Foot', shape: 'box', size: [0.6, 0.12, 0.6], bevel: 0.02, position: [0, 0.06, 0], material: 'steel' },
      { name: 'Tower', shape: 'box', size: [0.16, 1.6, 0.16], position: [0, 0.92, 0], material: 'paint' },
      { name: 'Jib', position: [0, 1.72, 0], children: [{ name: 'Beam', shape: 'box', size: [reach, 0.1, 0.1], position: [reach / 2 - 0.3, 0, 0], material: 'paint' }, { name: 'Hook', shape: 'torus', radius: 0.05, tube: 0.012, position: [reach - 0.4, -0.5, 0], rotation: [90, 0, 0], material: 'steel' }] },
    ],
    { materials: { paint: { color: paint, roughness: 0.4 }, steel: { color: '#8a9099', metalness: 1, roughness: 0.35 } }, clips: { turn: { length: 4, play: 'swing', tracks: { Jib: { rotation: [[0, [0, -40, 0]], [4, [0, 40, 0]]] } } } } },
  )
const buoy = scene('Buoy', [{ name: 'Body', shape: 'sphere', radius: 0.3, position: [0, 0.2, 0], material: 'red' }, { name: 'Mast', shape: 'cylinder', radius: 0.02, height: 0.6, position: [0, 0.7, 0] }], { materials: { red: { color: '#c4312b', roughness: 0.5 } } })
const lighthouse = scene('Lighthouse', [{ name: 'Tower', shape: 'cylinder', radius: 0.5, top: 0.35, height: 2.4, position: [0, 1.2, 0] }, { name: 'Lantern', shape: 'cylinder', radius: 0.25, height: 0.4, position: [0, 2.6, 0], material: 'glow' }], { materials: { glow: { color: '#ffe9a8', emissive: '#ffd36b', glow: 3 } } })

// A crate, as another program writes one.
const CORNERS = [[-1, 0, -1], [1, 0, -1], [1, 2, -1], [-1, 2, -1], [-1, 0, 1], [1, 0, 1], [1, 2, 1], [-1, 2, 1]]
const SIDES = [[4, 3, 2, 1], [5, 6, 7, 8], [1, 2, 6, 5], [2, 3, 7, 6], [3, 4, 8, 7], [4, 1, 5, 8]]
const CRATE = `o crate\n${CORNERS.map((at) => `v ${at.map((n) => n * 0.25).join(' ')}`).join('\n')}\n${SIDES.map((side) => `f ${side.join(' ')}`).join('\n')}\n`
// PAINT is a picture of four colours: red and green over blue and yellow.
const PAINT = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAIAAAACCAIAAAD91JpzAAAAFklEQVR42mO45mrgtSCMQTvp5Kf9+gAl/wXCG+oDXAAAAABJRU5ErkJggg==', 'base64')
const PIXEL = 'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mNk+M9QDwADhgGAWjR9awAAAABJRU5ErkJggg=='
const ANCHOR = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 48 48"><path fill="#1b3a57" d="M22 14h4v22c5-1 9-4 10-9l3 3 3-5-9-3 1 4c-1 3-4 5-8 6V20h6v-4h-6v-2z"/><circle cx="24" cy="9" r="5" fill="#c4312b"/></svg>\n'

// RING is a picture of heights to stamp with: a light ring on a black ground, 96 dots wide, one byte for each.
const RING = (() => {
  const wide = 96
  const rows = Buffer.alloc((wide + 1) * wide) // each row begins with a 0: it is written as it is
  for (let y = 0; y < wide; y++) for (let x = 0; x < wide; x++) rows[y * (wide + 1) + x + 1] = Math.round(255 * Math.min(1, Math.max(0, 4 - Math.abs(Math.hypot(x - 47.5, y - 47.5) - 32) / 2)))
  const chunk = (kind, data) => {
    const body = Buffer.concat([Buffer.from(kind, 'latin1'), data])
    const [long, sum] = [Buffer.alloc(4), Buffer.alloc(4)]
    long.writeUInt32BE(data.length)
    sum.writeUInt32BE(crc32(body))
    return Buffer.concat([long, body, sum])
  }
  const head = Buffer.alloc(13)
  head.writeUInt32BE(wide, 0)
  head.writeUInt32BE(wide, 4)
  head[8] = 8 // bits
  return Buffer.concat([Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]), chunk('IHDR', head), chunk('IDAT', deflateSync(rows)), chunk('IEND', Buffer.alloc(0))])
})()

// PIECES are crates as other programs write them, in files that belong together: a .gltf with its numbers in a .bin, and an
// .obj with its colours in an .mtl. Either has PAINT on each of its sides.
const PIECES = (() => {
  const at = [0, 1, 2, 0, 2, 3] // of the four corners of a side those of its two triangles
  const corners = SIDES.flatMap((side) => at.flatMap((k) => CORNERS[side[k] - 1].map((n) => n * 0.25)))
  const paint = SIDES.flatMap(() => at.flatMap((k) => [[0, 1], [1, 1], [1, 0], [0, 0]][k]))
  const numbers = Buffer.from(Float32Array.from([...corners, ...paint]).buffer)
  const count = corners.length / 3
  const gltf = {
    asset: { version: '2.0' },
    scene: 0,
    scenes: [{ nodes: [0] }],
    nodes: [{ name: 'Crate', mesh: 0 }],
    meshes: [{ primitives: [{ attributes: { POSITION: 0, TEXCOORD_0: 1 }, material: 0 }] }],
    materials: [{ name: 'Paint', pbrMetallicRoughness: { baseColorTexture: { index: 0 }, metallicFactor: 0 } }],
    textures: [{ source: 0 }],
    images: [{ uri: 'textures/four%20colours.png' }],
    accessors: [{ bufferView: 0, componentType: 5126, count, type: 'VEC3', min: [-0.25, 0, -0.25], max: [0.25, 0.5, 0.25] }, { bufferView: 1, componentType: 5126, count, type: 'VEC2' }],
    bufferViews: [{ buffer: 0, byteLength: count * 12 }, { buffer: 0, byteOffset: count * 12, byteLength: count * 8 }],
    buffers: [{ uri: 'scene.bin', byteLength: numbers.length }],
  }
  const sides = SIDES.map((side) => `f ${side.map((corner, i) => `${corner}/${i + 1}`).join(' ')}`)
  const obj = ['mtllib box.mtl', ...CRATE.split('\n').filter((line) => line.startsWith('v ')), 'vt 0 0', 'vt 1 0', 'vt 1 1', 'vt 0 1', 'usemtl Paint', ...sides, '']
  return {
    'painted-crate/scene.gltf': json(gltf),
    'painted-crate/scene.bin': numbers,
    'painted-crate/textures/four colours.png': PAINT,
    'box/box.obj': obj.join('\n'),
    'box/box.mtl': 'newmtl Paint\nKd 0.8 0.8 0.8\nNs 40\nmap_Kd textures\\four colours.png\n',
    'box/textures/four colours.png': PAINT,
  }
})()

const FILES = {
  'package.json': json({ name: 'harbour-game', private: true }),
  'models/crane/scene.json': crane('#d9862b', 1.6),
  'models/buoy/scene.json': buoy,
  'models/old-boat/scene.json': scene('Old boat', [{ name: 'Hull', shape: 'capsule', radius: 0.3, height: 1.4, position: [0, 0.3, 0], rotation: [0, 0, 90] }]),
  'models/quay/scene.json': scene('Quay', [{ name: 'Wall', shape: 'bix' }, { name: 'Post', shape: 'cylinder', radius: 0.1, height: 0.5, position: [0, 0.25, 0] }]), // there is no such shape
  'models/broken/scene.json': '{ "forge_model": 1, "objects": [ { "name": "Wall" \n',
  'assets/crate.obj': CRATE,
}

// ---- the lamp that an AI builds from one sentence: what it calls, one after the other

const SENTENCE = 'A desk lamp that nods'
const LAMP = [
  { say: 'A foot, an arm, and a head that hangs from the end of the arm, so that it can nod.' },
  {
    tool: 'model__create',
    input: {
      name: 'Desk lamp',
      about: 'A small desk lamp. Its head nods in the movement nod.',
      materials: { enamel: { base: 'car paint', color: '#d9482b' }, brass: { base: 'brass' }, bulb: { base: 'warm light' } },
      objects: [
        { name: 'Foot', shape: 'cylinder', radius: 0.09, height: 0.02, bevel: 0.006, origin: 'bottom', material: 'enamel' },
        {
          name: 'Arm',
          position: [0, 0.02, 0],
          rotation: [-12, 0, 0],
          children: [
            { name: 'Rod', shape: 'capsule', radius: 0.007, height: 0.32, origin: 'bottom', material: 'brass' },
            {
              name: 'Head',
              position: [0, 0.32, 0],
              rotation: [62, 0, 0],
              children: [
                { name: 'Shade', shape: 'lathe', profile: [[0, 0.03], [0.022, 0.03], [0.03, 0.01], [0.07, -0.09]], wall: 0.002, material: 'enamel' },
                { name: 'Bulb', shape: 'sphere', radius: 0.022, position: [0, -0.04, 0], material: 'bulb' },
                { name: 'Light', light: 'spot', color: '#ffd9a0', intensity: 6, angle: 70, position: [0, -0.05, 0] },
              ],
            },
          ],
        },
      ],
    },
  },
  { tool: 'model__motion', input: { model: 'desk-lamp', objects: ['Head'], kind: 'nod', clip: 'nod', length: 2 } },
  { tool: 'model__look', input: { model: 'desk-lamp', clip: 'nod', times: [0, 0.5, 1] } },
  { tool: 'model__check', input: { model: 'desk-lamp' } },
  { tool: 'model__export', input: { model: 'desk-lamp', as: 'glb' } },
  { say: 'It nods, and the .glb of it is beside its scene.' },
]

// groundOf is a hilly ground as an .obj, with so many corners a side. The one in the middle is no number.
function groundOf(side) {
  const middle = (side / 2) * side + side / 2
  const lines = ['o Ground']
  for (let i = 0; i < side * side; i++) lines.push(i === middle ? 'v nan nan nan' : `v ${((i % side) / 10).toFixed(6)} ${Math.sin(i / 40).toFixed(6)} ${(Math.floor(i / side) / 10).toFixed(6)}`)
  for (let i = 1; i <= side * (side - 1); i++) if (i % side) lines.push(`f ${i} ${i + side} ${i + 1}`, `f ${i + 1} ${i + side} ${i + side + 1}`)
  return `${lines.join('\n')}\n`
}

// inViewer opens a .glb in a page that has nothing in it but three.js as npm has it, of another version than the one that
// Model draws with. It answers the names in it, its clips, its size, how many degrees the object called `name` has turned
// at each of the times, and how much of a picture of it is not the ground.
async function inViewer(page, bytes, name, times) {
  const code = "export * from 'three'; export { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js'"
  const bundle = await rolldown({ input: 'viewer', cwd: fileURLToPath(new URL('..', import.meta.url)), plugins: [{ name: 'viewer', resolveId: (id) => (id === 'viewer' ? id : null), load: (id) => (id === 'viewer' ? code : null) }] })
  const { output } = await bundle.generate({ format: 'iife', name: 'three' })
  const own = await page.context().newPage()
  try {
    await own.addScriptTag({ content: output[0].code })
    return await own.evaluate(
      async ([data, name, times]) => {
        const { AmbientLight, AnimationMixer, Box3, GLTFLoader, PerspectiveCamera, Quaternion, Scene, Vector3, WebGLRenderer } = window.three
        const { scene, animations } = await new GLTFLoader().parseAsync(Uint8Array.from(atob(data), (c) => c.charCodeAt(0)).buffer, '')
        const names = []
        scene.traverse((one) => one.name && names.push(one.name))
        const mixer = new AnimationMixer(scene)
        for (const clip of animations) mixer.clipAction(clip).play()
        const turnAt = (time) => {
          mixer.setTime(time)
          scene.updateMatrixWorld(true)
          return scene.getObjectByName(name).getWorldQuaternion(new Quaternion())
        }
        const rest = turnAt(0)
        const turned = times.map((time) => Math.round((rest.angleTo(turnAt(time)) * 180) / Math.PI))
        const box = new Box3().setFromObject(scene)
        const [size, middle] = [box.getSize(new Vector3()), box.getCenter(new Vector3())]
        const renderer = new WebGLRenderer({ antialias: true, preserveDrawingBuffer: true })
        renderer.setClearColor('#ffffff')
        renderer.setSize(320, 240)
        const camera = new PerspectiveCamera(35, 4 / 3, size.length() / 100, size.length() * 10)
        camera.position.copy(middle).add(new Vector3(0.8, 0.5, 1).multiplyScalar(size.length() * 1.4))
        camera.lookAt(middle)
        const room = new Scene()
        room.add(scene, new AmbientLight('#ffffff', 2))
        renderer.render(room, camera)
        const flat = Object.assign(document.createElement('canvas'), { width: 320, height: 240 })
        const context = flat.getContext('2d')
        context.drawImage(renderer.domElement, 0, 0)
        const { data: pixels } = context.getImageData(0, 0, 320, 240)
        let there = 0
        for (let i = 0; i < pixels.length; i += 4) if (Math.min(pixels[i], pixels[i + 1], pixels[i + 2]) < 235) there++
        return { names, clips: animations.map((one) => `${one.name} ${one.duration}`), size: size.toArray().map((n) => Math.round(n * 1000) / 1000), turned, there: there / (320 * 240), picture: flat.toDataURL() }
      },
      [bytes.toString('base64'), name, times],
    )
  } finally {
    await own.close()
    await page.bringToFront()
  }
}

// ---- the pass

// model runs the parts one after the other: all of them, or `only` those that somebody works on. The interface's size is
// 100 % while they run: a place in the frame is then the same place in the window, which Playwright's pointer needs too
// (extensions.mjs). What they set in the app is put back for the steps after them.
export async function model(given, only = Object.keys(PARTS)) {
  const { app, projectDir } = given
  await app('PUT', '/app/prefs/app.ui-scale', 100)
  const stand = await begin(given)
  if (!stand) return
  for (const name of only) await PARTS[name](stand)
  await app('POST', '/app/extensions/disable', { key: stand.key })
  const before = await projectAt(app, projectDir)
  if (before) await app('PUT', '/app/prefs/projects.picked', before.id)
  await app('PUT', '/app/prefs/app.ui-scale', 90)
}

// begin makes the project, adds the extension and opens it on its wall.
async function begin(given) {
  const { page, app, step, fail, shots, env, projectDir, runDir, install, openFromPalette } = given
  const dir = join(dirname(projectDir), 'dockyard')
  const picture = async (name) => shots && (await page.screenshot({ path: join(shots, `${name}.png`) }))
  const at = (path) => join(dir, ...path.split('/'))
  const read = (path) => readFileSync(at(path), 'utf8')
  const write = (path, content) => {
    mkdirSync(dirname(at(path)), { recursive: true })
    writeFileSync(at(path), content)
  }
  const git = (...args) => {
    const got = spawnSync('git', ['-c', 'user.name=Ada', '-c', 'user.email=ada@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, env, encoding: 'utf8', timeout: 60_000 })
    if (got.status !== 0) throw new Error(`git ${args.join(' ')}: ${got.stderr || got.error}`)
    return got.stdout.trim()
  }

  // ---- The project, and a run of forge that worked on its models in a branch of its own.
  mkdirSync(dir)
  for (const [path, text] of Object.entries(FILES)) write(path, text)
  git('init', '-q', '-b', 'main')
  git('config', 'core.autocrlf', 'false')
  git('add', '-A')
  git('commit', '-q', '-m', 'A place to start')
  const base = git('rev-parse', 'HEAD')
  const id = readFileSync(join(runDir, 'run_id'), 'utf8').trim()
  git('checkout', '-q', '-b', `forge/${id}-integration`)
  write('models/crane/scene.json', crane('#2b7bd9', 2.2))
  write('models/lighthouse/scene.json', lighthouse)
  remove(at('models/old-boat'))
  git('add', '-A')
  git('commit', '-q', '-m', 'forge: merge models')
  git('checkout', '-q', 'main')
  worksIn(runDir, dir, 'main')
  writeFileSync(join(runDir, 'integration.base'), `${base}\n`)
  const project = await until(() => projectAt(app, dir), 20)
  if (!project) return fail(`the project of the models is not listed: ${JSON.stringify((await app('GET', '/api/projects')).body?.projects?.map((one) => one.root))}`)
  // The project is newer than the app's list of them: its own page has the app read the list again.
  const goTo = (address) => page.evaluate((hash) => (location.hash = hash), address)
  await goTo(`#/projects/${encodeURIComponent(project.id)}`)
  await page.locator('[data-slot=project-strip]').getByRole('heading', { name: 'dockyard' }).waitFor({ timeout: 15_000 })
  await app('PUT', '/app/prefs/projects.picked', project.id)

  // ---- Added as a person adds an extension that does not come with the app: it is off until its card is accepted.
  install()
  const entry = await until(async () => ((await app('GET', '/app/extensions')).body?.extensions ?? []).find((one) => one.key === 'user:model'), 20)
  if (entry?.state !== 'consent' || entry.frame) return fail(`Model, just added: ${JSON.stringify(entry)}`)
  const warned = (entry.warnings ?? []).join()
  await app('POST', '/app/extensions/allow', { key: entry.key, digest: entry.digest })
  const element = page.locator(PANEL)
  await openFromPalette('Open Model', element)
  const frame = await pageOf(page, 'model', 'Model', () => window.model?.studio.loaded)
  const studio = (look, ...args) => frame.evaluate(look, ...args)
  const wall = frame.locator('#wall')
  const card = (name) => wall.getByRole('option', { name: new RegExp(`^${name} `) })

  // ---- The wall: the project's models with their pictures, one that does not read, and the 3D files it has.
  const pictured = await until(() => studio(() => [...document.querySelectorAll('#wall .card, #wall .starter')].every((one) => one.querySelector('img')?.naturalWidth > 0 || one.querySelector('.wrong-look, fd-icon'))), 60)
  const cards = await wall.locator('.card').evaluateAll((all) => all.map((one) => `${one.dataset.path}${one.querySelector('.wrong-look') ? ' (does not read)' : ''}${one.querySelector('.left') ? ' (not all of it reads)' : ''}${one.querySelector('.moves') ? ' (moves)' : ''}`).sort())
  await picture('model-wall')
  if (warned || !pictured || cards.join() !== 'assets/crate.obj,models/broken (does not read),models/buoy,models/crane (moves),models/old-boat,models/quay (not all of it reads)') fail(`the wall: ${JSON.stringify({ warned, pictured: !!pictured, cards })}`)
  else step('Model, added as a folder and allowed, shows the project’s models with their pictures, says which does not read, and offers the 3D file beside them')

  const keys = async (...all) => {
    for (const one of all) await page.keyboard.press(one)
  }
  // drag goes from a place in the window by so many pixels, and spot is the middle of something in the page there.
  const drag = async ([x, y], [dx, dy], steps = 8) => {
    await page.mouse.move(x, y)
    await page.mouse.down()
    for (let i = 1; i <= steps; i++) await page.mouse.move(x + (dx * i) / steps, y + (dy * i) / steps)
    await page.mouse.up()
  }
  const corner = async () => {
    const { x, y } = await element.boundingBox()
    return [x, y]
  }
  const spot = async (locator) => {
    const [x, y] = await corner()
    const inside = await locator.evaluate((el) => {
      const { left, top, width, height } = el.getBoundingClientRect()
      return [left + width / 2, top + height / 2]
    })
    return [x + inside[0], y + inside[1]]
  }
  return { ...given, key: entry.key, project, dir, at, read, write, picture, goTo, element, frame, studio, wall, card, view: frame.locator('#view'), keys, drag, corner, spot }
}

// byKeys goes about with the keyboard alone: a model gets another name in the app's own question and has it taken back, and
// menus open and close, on the wall and in a model. The keyboard is each time where it was, on the model or in the list.
async function byKeys({ page, step, fail, frame, studio, wall, view, keys }) {
  const here = (wanted) => until(() => frame.evaluate((wanted) => [document.activeElement.dataset.path, document.activeElement.getAttribute('aria-label')].includes(wanted), wanted))
  const menu = page.getByRole('menu')
  const opensAndCloses = async (line, wanted) => {
    await keys('Shift+F10')
    await menu.getByRole('menuitem', { name: line }).first().waitFor()
    await until(() => page.evaluate(() => !!document.activeElement?.closest('[role=menu]'))) // it shows a moment before it has the keyboard
    await keys('Escape')
    await menu.waitFor({ state: 'detached' })
    return here(wanted)
  }
  await wall.locator('[data-path="models/buoy"]').focus()
  await keys('Space', 'F2')
  await page.getByRole('alertdialog').filter({ hasText: 'Rename Buoy' }).getByRole('textbox').fill('Red buoy')
  await keys('Enter')
  const named = await here('models/red-buoy')
  const asked = await opensAndCloses(/^Rename/, 'models/red-buoy')
  await keys('Control+KeyZ')
  const back = await here('models/buoy')
  if (!named || !asked || !back) {
    const now = await studio(() => ({ inFront: document.hasFocus(), at: document.activeElement.dataset.path ?? document.activeElement.tagName, marked: [...window.model.studio.marked], models: window.model.studio.library.models.map((one) => one.path) }))
    fail(`by keyboard alone a model gets another name and has it taken back: ${JSON.stringify({ named: !!named, asked: !!asked, back: !!back, ...now })}`)
    await wall.locator('[data-path="models/buoy"]').focus()
  }
  await keys('Enter')
  await frame.waitForFunction(() => window.model.studio.doc?.name === 'buoy', null, { polling: 50 })
  await frame.getByRole('tree', { name: 'Objects', exact: true }).focus()
  await keys('ArrowDown', 'ArrowDown', 'Shift+ArrowUp') // one right after the other
  const picked = await until(() => studio(() => window.model.studio.picked.join() === 'Body,Mast'))
  const listed = await opensAndCloses(/^Duplicate/, 'Objects')
  await view.focus()
  const seen = await opensAndCloses(/^Duplicate/, 'The model')
  if (!picked || !listed || !seen) fail(`by keyboard alone in a model: ${JSON.stringify({ picked: !!picked, listed: !!listed, seen: !!seen })}`)
  else step('by keyboard alone a model gets another name and has it taken back, and menus open and close: the keyboard is each time where it was')
}

// byHand begins with an empty model: a cylinder, moved with the keys, turned by its ring, sized by its cube, given a
// material, in a group that moves. Each is a change of one file; undo takes all of them back, to the byte.
async function byHand({ page, step, fail, picture, at, read, frame, studio, view, keys, drag, corner, spot }) {
  await page.getByRole('button', { name: 'New model', exact: true }).click()
  await pressOn(page, page.getByRole('menuitem', { name: 'Empty', exact: true }))
  await frame.waitForFunction(() => window.model.studio.doc?.folder === 'models/untitled', null, { polling: 50 }) // another was open
  const mine = 'models/untitled/scene.json'
  const empty = await until(() => existsSync(at(mine)) && read(mine))
  const now = () => JSON.parse(read(mine))
  // settled is what the file holds once it fits.
  const settled = (fits) => until(() => {
    const got = now()
    return fits(got) && got
  })
  await view.focus()
  await keys('Shift+KeyA')
  await frame.locator('fd-popover.add').getByRole('button', { name: 'Box', exact: true }).waitFor()
  await keys('ArrowRight', 'Enter')
  const one = await settled((got) => got.objects?.length === 1)
  if (one?.objects[0].shape !== 'cylinder') return fail(`the first shape by hand: ${read(mine)}`)
  const { name, position: stood = [0, 0, 0] } = one.objects[0]
  // With the keys: G to move, X to hold it to one direction, a number for how far.
  await keys('KeyG', 'KeyX', 'Period', 'Digit3', 'Enter')
  const moved = await settled((got) => near((got.objects[0].position ?? [0])[0], stood[0] + 0.3))
  await picture('model-hand')
  if (!moved) fail(`moved with G X .3: from ${JSON.stringify(stood)} to ${read(mine)}`)
  // By the handles: a ring turns it, in steps of 15 degrees, and the upper cube makes it higher.
  const handle = (id) => view.locator(`[data-handle="${id}"]`)
  await frame.getByRole('button', { name: 'Turn', exact: true }).click()
  await handle('turn-1').waitFor()
  await drawn(frame)
  const [ringAt, along] = await handle('turn-1').locator('.bar').evaluate((path) => {
    const { left, top } = path.ownerSVGElement.getBoundingClientRect()
    const middle = path.getTotalLength() / 2
    const [a, b] = [path.getPointAtLength(middle), path.getPointAtLength(middle + 2)]
    return [[left + a.x, top + a.y], [b.x - a.x, b.y - a.y]]
  })
  const far = Math.hypot(...along) || 1
  const [x, y] = await corner()
  await drag([x + ringAt[0], y + ringAt[1]], along.map((by) => (by / far) * 60))
  const turned = await settled((got) => got.objects[0].rotation)
  const angle = turned?.objects[0].rotation
  if (!angle || angle[0] || angle[2] || !angle[1] || angle[1] % 15) fail(`turned by its ring: ${JSON.stringify(angle)}`)
  await frame.getByRole('button', { name: 'Size', exact: true }).click()
  await handle('size-1').waitFor()
  await drawn(frame)
  await picture('model-size')
  await drag(await spot(handle('size-1').locator('.tip')), [0, -60])
  const sized = await settled((got) => got.objects[0].height !== turned?.objects[0].height || got.objects[0].scale)
  if (!sized) fail(`sized by its cube: ${read(mine)}`)
  // A material from the pane, a second thing, the two as a group with a name, and a ready movement for it.
  const left = frame.locator('#left')
  await left.getByRole('radio', { name: 'Shelf', exact: true }).or(left.getByRole('button', { name: 'Shelf', exact: true })).first().click()
  await frame.locator('#materials').getByRole('button', { name: 'brass', exact: true }).click()
  const brass = await settled((got) => got.objects[0].material === 'brass' && got.materials?.brass)
  await picture('model-materials')
  await view.focus()
  await keys('Escape', 'Shift+KeyA', 'ArrowRight', 'ArrowRight', 'ArrowRight', 'Enter')
  const two = await settled((got) => got.objects.length === 2 && got.objects[1].shape === 'sphere')
  // Its colour from the picker, with the pointer: it has no material yet, and gets the one that shows under the hand.
  await pressOn(page, frame.locator('#right fd-color > .fd-chip').first())
  const hue = await frame.getByRole('slider', { name: 'Hue', exact: true }).boundingBox()
  await drag([hue.x + 6, hue.y + hue.height / 2], [hue.width * 0.6, 0])
  const colour = (it) => it.materials[it.objects[1].material]?.color
  const kept = await settled(colour)
  const shown = await studio(() => window.model.studio.scene).then(colour)
  if (!kept || colour(kept) !== shown) fail(`a colour from the picker for a thing without a material: ${shown} shows, ${kept && colour(kept)} is kept`)
  await page.keyboard.press('Escape')
  await view.focus()
  await keys('Control+KeyA', 'Control+KeyG') // one right after the other: the second goes on from what the first left
  const grouped = await settled((got) => got.objects.length === 1 && got.objects[0].children?.length === 2)
  await keys('F2')
  const called = frame.locator('#right').getByRole('textbox', { name: 'Name', exact: true })
  await called.fill('Buoy light')
  await called.press('Enter')
  const named = await settled((got) => got.objects[0].name === 'Buoy light')
  if (!brass || !two || !grouped || !named) fail(`brass ${!!brass}, a sphere ${!!two}, a group ${!!grouped}, its name ${!!named}: ${read(mine)}`)
  await frame.getByRole('button', { name: 'Have it move', exact: true }).click()
  await pressOn(page, page.getByRole('menuitem', { name: 'Bob', exact: true }))
  const moves = await settled((got) => Object.keys(got.clips ?? {}).length === 1)
  const playing = await until(() => studio(() => window.model.studio.playing))
  await drawn(frame)
  await picture('model-timeline')
  await view.focus()
  await keys('Space')
  // Its second key goes to another time with the pointer, on a step of 0.05 s.
  const key = frame.locator('#time .key').nth(1)
  const track = await frame.locator('#time .keys-row').first().boundingBox()
  const clipOf = (got) => Object.values(got.clips)[0]
  const times = (got) => Object.values(clipOf(got).tracks['Buoy light'])[0].map(([time]) => time)
  const was = moves && times(moves)
  if (was) await drag(await spot(key), [track.width * 0.1, 0])
  const later = was && (await settled((got) => times(got).join() !== was.join()))
  if (!moves || !playing || !later || times(later).length !== was.length) fail(`a movement: ${JSON.stringify({ moves: !!moves, playing, was, later: later && times(later) })}`)
  // All of it back, to the byte, and all of it again.
  const last = read(mine)
  let back = 0
  while (read(mine) !== empty && back < 20) {
    const text = read(mine)
    await keys('Control+KeyZ')
    if (!(await until(() => read(mine) !== text, 3))) break
    back++
  }
  const cleared = read(mine) === empty
  for (let i = 0; i < back; i++) {
    const text = read(mine)
    await keys('Control+Shift+KeyZ')
    await until(() => read(mine) !== text, 3)
  }
  if (!cleared || back !== 11 || read(mine) !== last) fail(`undo by hand: ${back} steps back, ${cleared ? 'empty again' : 'something is left'}, then again: ${read(mine) === last ? 'the same' : 'something else'}`)
  else step(`by hand: ${name} is added, moved with the keys, turned and sized by its handles, made of brass, grouped with a sphere of another colour, named, and it bobs; undo takes all ${back} steps back, to the byte, and brings them again`)
}

// onOneBody works on one thing in the three ways that are for that: on its mesh, with a brush, with paint. Each time the
// hand lets go there is one change more in the file, and undo takes all of them back, to the byte.
async function onOneBody({ page, step, fail, picture, read, frame, studio, view, keys, drag, corner }) {
  const file = 'models/buoy/scene.json'
  const before = read(file)
  await studio(() => window.model.studio.open('models/buoy'))
  await studio(() => window.model.studio.pick(['Body']))
  await view.focus()
  const body = () => JSON.parse(read(file)).objects.find((one) => one.name === 'Body')
  const settled = (fits) => until(() => fits(body()) && body(), 20)
  // ready is once a hand can work on what the body is made of now.
  const ready = (way) => frame.waitForFunction((way) => { const { ways, builder } = window.model.studio; return ways.way === way && !builder.waiting.size && ways.held?.ready(true) }, way, { polling: 50, timeout: 20_000 })
  const middle = async () => {
    const [x, y] = await corner()
    const [u, v] = await studio(() => {
      const { stage } = window.model
      const { left, top } = document.querySelector('#view').getBoundingClientRect()
      const [a, b] = stage.spot(stage.world.middleOf('Body'))
      return [left + a, top + b]
    })
    return [x + u, y + v]
  }
  await keys('Tab')
  await ready('mesh')
  await drawn(frame)
  const [x, y] = await middle()
  await page.mouse.click(x, y)
  const picked = await until(() => studio(() => window.model.studio.ways.hand.picked.size === 1))
  await picture('model-mesh')
  await keys('KeyE', 'Period', 'Digit0', 'Digit5', 'Enter')
  const pulled = await settled((one) => one.modifiers?.at(-1).kind === 'extrude')
  if (!picked || pulled?.modifiers[0].by !== 0.05) fail(`a face pulled out by hand: ${JSON.stringify({ picked: !!picked, modifiers: body().modifiers })}`)
  // Its mesh is too coarse for a brush: one key makes it finer.
  await keys('KeyC')
  await ready('sculpt')
  await keys('Shift+KeyR')
  const finer = await settled((one) => one.modifiers?.at(-1).kind === 'remesh')
  await ready('sculpt')
  await drag([x - 40, y - 10], [80, 30], 16)
  const brushed = await settled((one) => one.modifiers?.at(-1).kind === 'sculpt')
  await ready('sculpt')
  await drawn(frame)
  await picture('model-sculpt')
  const strokes = brushed?.modifiers.at(-1).strokes
  if (!finer || strokes?.length !== 1 || !strokes[0].path) fail(`a stroke of a brush: ${JSON.stringify(body().modifiers)}`)
  await keys('KeyP')
  await ready('paint')
  // The view has made room for the flat texture.
  await drawn(frame)
  const [u, v] = await middle()
  await drag([u - 20, v + 10], [40, -10], 16)
  const painted = await settled((one) => one.paint?.layers.length === 1)
  await until(() => studio(() => !window.model.studio.ways.hand.coats.length), 20) // the texture has it
  await drawn(frame)
  await picture('model-paint')
  if (painted?.paint.layers[0].strokes?.length !== 1) fail(`a stroke of paint: ${JSON.stringify(body().paint)}`)
  await keys('Escape')
  const out = await studio(() => window.model.studio.ways.way)
  await keys('Control+KeyZ', 'Control+KeyZ', 'Control+KeyZ', 'Control+KeyZ')
  const back = await until(() => read(file) === before, 20)
  if (out !== 'objects' || !back) fail(`after four steps back: ${out}, ${read(file)}`)
  else step('one body is worked on by hand: a face pulled out, a brush, paint, each one step that can be read and taken back')
}

// onItsTexture paints on a body and on its flat texture, and works with its layers as whoever knows a painting program would:
// the one shows at once what was done on the other, a mask is rubbed out by hand, layers go into a group, a material is
// dragged off the shelf between two of them. Undo takes all of it back, to the byte.
async function onItsTexture({ page, step, fail, picture, bin, env, read, dir, axe, frame, studio, view, keys, drag, corner }) {
  const file = 'models/buoy/scene.json'
  const before = read(file)
  await studio(() => window.model.studio.open('models/buoy'))
  await studio(() => window.model.studio.pick(['Body']))
  await view.focus()
  const paint = () => JSON.parse(read(file)).objects.find((one) => one.name === 'Body').paint
  const settled = (fits) => until(() => fits(paint()) && paint(), 20)
  const [x0, y0] = await corner()
  // on is a place of the page: over the body, or over the flat texture where that has the same place.
  const on = async (half) => {
    const [x, y] = await studio((half) => {
      const { stage, studio } = window.model
      const { left, top } = document.querySelector(half).getBoundingClientRect()
      const [a, b] = half === '#view' ? stage.spot(stage.world.middleOf('Body')) : studio.flat.spot(studio.flat.to([0, 0, 0.3]))
      return [left + a, top + b]
    }, half)
    return [x0 + x, y0 + y]
  }
  // ready is once the texture itself is under the brush, and the flat half knows the body.
  const ready = async (half = '#view') => {
    const [x, y] = await on(half)
    await page.mouse.move(x, y)
    await frame.waitForFunction(() => window.model.studio.ways.hand?.pads?.now?.pad, null, { polling: 50, timeout: 30_000 })
    return [x, y]
  }
  // greenAt says whether the flat texture shows the paint at a place of the body.
  const greenAt = (place) => studio((place) => {
    const { flat } = window.model.studio
    const { picture } = flat
    const [u, v] = flat.to(place)
    const [r, g] = picture.getContext('2d').getImageData(Math.floor(u * picture.width), Math.floor((1 - v) * picture.height), 1, 1).data
    return r < 60 && g > 120
  }, place)
  await keys('KeyP')
  await frame.waitForFunction(() => { const { studio } = window.model; return studio.ways.held?.ready(true) && studio.flat.flat }, null, { polling: 50, timeout: 20_000 })
  await studio(() => window.model.studio.ways.change({ color: '#1f9d55', sides: 'both' }))
  await drawn(frame)
  const [x, y] = await ready()
  await drag([x - 30, y], [60, 6], 14)
  const first = await settled((one) => one?.layers?.[0].strokes?.length === 1)
  const echoed = first && (await until(() => greenAt(first.layers[0].strokes[0].points[0]), 10))
  const [u, v] = await ready('#flat')
  await drag([u - 10, v - 24], [20, 0], 8)
  const second = await settled((one) => one.layers[0].strokes.length === 2)
  const near = second?.layers[0].strokes[1].points.every((p) => Math.abs(Math.hypot(...p) - 0.3) < 0.02)
  await drawn(frame)
  await picture('model-texture')
  if (!first || !echoed || !near) fail(`paint on both halves: ${JSON.stringify({ first: !!first, echoed: !!echoed, near, paint: paint() })}`)
  else step('paint on a body shows on its flat texture at once, and what is painted there lies on the body')

  // Its mask is rubbed out by hand, then the layer is copied and both go into a group.
  const tree = frame.getByRole('tree', { name: /^Layers of the texture/ })
  await tree.getByRole('treeitem', { name: /^Brush strokes/ }).click()
  await view.focus()
  await keys('KeyM', 'KeyE')
  await ready()
  await drag([x - 6, y - 30], [12, 60], 10)
  const masked = await settled((one) => one.layers[0].mask?.[0].strokes?.[0].erase)
  await keys('Control+KeyD', 'Control+KeyG')
  const grouped = await settled((one) => one.layers.length === 2 && one.layers[1].kind === 'group')
  const wood = frame.locator('#materials').getByRole('button', { name: 'oak wood', exact: true })
  await wood.scrollIntoViewIfNeeded()
  await wood.dragTo(tree.getByRole('treeitem', { name: /^Group/ }), { targetPosition: { x: 60, y: 3 } })
  const wooden = await settled((one) => one.layers.at(-1).name === 'oak wood')
  await frame.locator('#materials').getByRole('radio', { name: 'Masks' }).click()
  await frame.locator('#materials').getByRole('button', { name: 'worn edges', exact: true }).dragTo(tree.getByRole('treeitem', { name: /^oak wood/ }))
  const worn = await settled((one) => one.layers.at(-1).mask?.[0].from === 'worn edges')
  await drawn(frame)
  await picture('model-layers')
  if (!masked?.layers[0].mask[0].full || !grouped || !wooden || !worn) fail(`the layers of a texture: ${JSON.stringify({ masked: !!masked, grouped: !!grouped, wooden: !!wooden, worn: !!worn, paint: paint() })}`)
  else step('a mask is rubbed out by hand, layers are copied and grouped by keys, a material is dragged off the shelf over them, and a mask onto that')
  // The brush takes a tip and a stencil off the shelf; what it looks like then is kept there for all models of the project.
  await frame.getByRole('radio', { name: 'The layer', exact: true }).click() // and not its mask, which is picked since it came
  const shelf = frame.locator('#materials')
  for (const [kind, name] of [['Tips', 'chalk'], ['Stencils', 'dots']]) {
    await shelf.getByRole('radio', { name: kind }).click()
    await shelf.getByRole('button', { name, exact: true }).click()
  }
  await ready()
  await drag([x - 30, y + 14], [60, 6], 14)
  const printed = await settled((one) => one.layers.find((layer) => layer.stencil?.kind === 'dots')?.strokes[0].tip?.form === 'chalk')
  await shelf.getByRole('radio', { name: 'Materials' }).click()
  await tree.getByRole('treeitem', { name: /^red/ }).click()
  await shelf.getByRole('button', { name: 'Save to the shelf' }).click()
  await page.getByRole('menuitem', { name: /project’s shelf/ }).click()
  await page.getByRole('textbox', { name: 'Name' }).fill('buoy red')
  await keys('Enter')
  const kept = await until(() => existsSync(join(dir, 'models/shelf/materials/buoy-red.json')) && JSON.parse(read('models/shelf/materials/buoy-red.json')).material.color, 10)
  await shelf.getByRole('button', { name: 'Undo', exact: true }).click()
  const gone = await until(() => !existsSync(join(dir, 'models/shelf/materials/buoy-red.json')), 10)
  if (!printed || !kept || !gone) fail(`the shelf beside whoever paints: ${JSON.stringify({ printed: !!printed, kept: !!kept, gone: !!gone, paint: paint() })}`)
  else step('a tip and a stencil come off the shelf into the brush, and a material goes on it and off again')
  // Its looks go to another program as pictures that are called and packed as that wants them.
  await page.getByRole('button', { name: /^Export/ }).click()
  await page.getByRole('menuitem', { name: /^Textures for/ }).click()
  const dialog = frame.getByRole('dialog', { name: 'Textures for another program' })
  await dialog.getByRole('radio', { name: 'Unreal', exact: true }).click()
  const found = await serious(frame, axe)
  await dialog.getByRole('button', { name: 'Make them' }).click()
  await dialog.getByRole('button', { name: 'Done' }).waitFor({ timeout: 60_000 })
  await picture('model-textures')
  // The .glb has the body that is picked alone, and says so in its name.
  const unreal = ['T_Body_BaseColor.png', 'T_Body_ORM.png', 'buoy-body.glb'].filter((name) => !existsSync(join(dir, 'models/buoy/textures/unreal', name)))
  await dialog.getByRole('button', { name: 'Done' }).click()
  await view.focus()
  await keys('Control+KeyZ')
  const taken = await until(() => !existsSync(join(dir, 'models/buoy/textures/unreal/buoy-body.glb')), 20)
  if (unreal.length || found.length || !taken) fail(`textures for Unreal: not there ${unreal}; axe ${found}; undo takes them away ${!!taken}`)
  else step('its textures go to Unreal, packed as that wants them, with a .glb that has the places for them; undo takes all of it away')
  await studio(() => window.model.studio.showMap('roughness'))
  await drawn(frame)
  await picture('model-roughness')
  await studio(() => window.model.studio.showMap(null))
  await view.focus()
  await keys('Escape', ...Array(8).fill('Control+KeyZ'))
  if (!(await until(() => read(file) === before, 20))) fail(`after all steps back the buoy is ${read(file).slice(0, 600)}`)

  // An AI is in the same place: what it keeps on the shelf lies there at once, it opens a texture, and knows what is picked.
  const call = caller({ bin, env, projectDir: dir, extension: 'model' })
  await studio(() => window.model.studio.pick([]))
  const saved = await call('shelf', { do: 'save', kind: 'material', name: 'salty red', about: 'red paint with salt on its edges', thing: { color: '#c2402a', layers: [{ kind: 'fill', name: 'Salt', color: '#e9e6df', mask: { by: 'edges' } }] }, parameters: { Salt: { sets: 'Salt/opacity' } }, look: false })
  const brought = await call('show', { model: 'buoy', objects: ['Body'], material: 'red', map: 'roughness' })
  const row = await tree.locator('[aria-selected=true]').innerText({ timeout: 10_000 }).catch(() => '')
  const tile = await until(() => shelf.getByRole('button', { name: 'salty red', exact: true }).count(), 10)
  const told = await until(async () => /They are painting on Body/.test((await call('selection', {})).text), 10)
  const off = await call('shelf', { do: 'remove', kind: 'material', name: 'salty red' })
  const bare = await until(async () => !(await shelf.getByRole('button', { name: 'salty red', exact: true }).count()), 10)
  if ([saved, brought, off].some(({ code }) => code) || !/^red/.test(row) || !tile || !told || !bare || read(file) !== before) fail(`an AI beside whoever paints: ${JSON.stringify({ saved, brought, off, row, tile: !!tile, told: !!told, bare: !!bare })}`)
  else step('what an AI keeps on the shelf lies there at once, it opens the texture of a body on one map, and is told what is picked in it')
  await studio(() => (window.model.studio.showMap(null), window.model.studio.ways.go('objects')))
}

// intoAGame takes a fine sculpt to what a game can have, by hand: a picture is stamped into it, its form is moved and the stamp
// stays on top as it was; its light version is made in the dialog, with the bumps as pictures; and over another one the edges
// follow a ring that is drawn round the neck. An AI can go on with each, and undo takes all of it back.
async function intoAGame({ page, step, fail, picture, bin, env, dir, at, read, write, frame, studio, view, keys, drag, corner }) {
  const file = 'models/figurehead/scene.json'
  const parts = [{ name: 'Skull', shape: 'sphere', radius: 0.2, position: [0, 0.5, 0] }, { name: 'Neck', shape: 'capsule', radius: 0.08, height: 0.5, position: [0, 0.22, 0] }]
  write(file, scene('Figurehead', [{ name: 'Head high', high: true, join: 'union', blend: 0.05, children: parts, material: 'oak', modifiers: [{ kind: 'remesh', edge: 0.012 }] }], { materials: { oak: { color: '#8a6a45', roughness: 0.6 } } }))
  write('textures/ring.png', RING)
  const before = read(file)
  const all = () => JSON.parse(read(file)).objects
  const one = (name) => all().find((object) => object.name === name)
  const settled = (name, fits, seconds = 20) => until(() => one(name) && fits(one(name)) && one(name), seconds)
  await studio(() => window.model.studio.open('models/figurehead'))
  await studio(() => window.model.studio.pick(['Head high']))
  await view.focus()
  const ready = (way) => frame.waitForFunction((way) => { const { ways, builder } = window.model.studio; return ways.way === way && !builder.waiting.size && ways.held?.ready(true) }, way, { polling: 50, timeout: 30_000 })
  // spotOf is where a place of the scene is seen, as one of the page.
  const spotOf = async (place) => {
    const [x, y] = await corner()
    const [u, v] = await studio((place) => {
      const { left, top } = document.querySelector('#view').getBoundingClientRect()
      const [a, b] = window.model.stage.spot(place)
      return [left + a, top + b]
    }, place)
    return [x + u, y + v]
  }

  await keys('KeyC')
  await ready('sculpt')
  await frame.getByRole('button', { name: 'Stamp', exact: true }).click()
  await frame.getByRole('button', { name: /^(Choose a picture|Picture) to stamp/ }).click()
  await pressOn(page, page.locator('[role^=menuitem]').filter({ hasText: 'textures/ring.png' }))
  await until(() => studio(() => window.model.studio.ways.hand.picture), 20)
  await drawn(frame)
  await page.mouse.click(...(await spotOf([0, 0.5, 0])))
  const stamped = await settled('Head high', ({ modifiers }) => modifiers.at(-1).strokes?.at(-1).brush === 'stamp')
  await ready('sculpt')
  // Once up from all there is: a brush then works on the form beneath the ring.
  await frame.getByRole('button', { name: 'Grab', exact: true }).click()
  await view.focus()
  await keys('PageUp')
  await ready('sculpt')
  await drag(await spotOf([0, 0.5, 0]), [30, -12], 10)
  const moved = await settled('Head high', ({ modifiers }) => modifiers.at(-1).strokes?.at(-1).brush === 'grab')
  const [print, grab] = [stamped, moved].map((object) => object?.modifiers.at(-1).strokes.at(-1))
  await ready('sculpt')
  await drawn(frame)
  await picture('model-stamp')
  if (!print?.file?.endsWith('ring.png') || print.path || !(grab?.keep > 0)) fail(`a stamp, and the form beneath it moved: ${JSON.stringify(one('Head high').modifiers)}`)
  else step('a picture is stamped into a sculpt, and stays on top as it was while a brush moves the form beneath it')

  // Its light version, in the dialog: one step, of which the game gets the light body with its pictures.
  const sculpted = read(file)
  await view.focus()
  await keys('Escape')
  await frame.getByRole('button', { name: 'Make the light version…', exact: true }).click()
  const dialog = frame.getByRole('dialog', { name: 'The light version' })
  await dialog.getByRole('radio', { name: '1,500', exact: true }).click()
  await dialog.getByRole('button', { name: /^Make/ }).click()
  await dialog.waitFor({ state: 'detached', timeout: 120_000 })
  const light = one('Head')
  await studio(async () => { const { builder, pictures, scene } = window.model.studio; await builder.ready(scene); await pictures.ready(scene) })
  await drawn(frame)
  await picture('model-light')
  const call = caller({ bin, env, projectDir: dir, extension: 'model' })
  const heavy = await studio(() => { const { builder, scene } = window.model.studio; return ['Head', 'Head high'].map((name) => builder.of(scene.objects.find((object) => object.name === name), scene).mesh.index.length / 3) })
  const pictures = light?.baked && readdirSync(at('models/figurehead/textures')).filter((name) => name.endsWith('.png'))
  const out = await call('export', { model: 'figurehead' })
  if (light?.looksOf?.join() !== 'Head high' || !one('Head high').hidden || !(heavy[0] <= 1500) || !(heavy[1] > 10_000) || !(pictures?.length > 0) || !/Left out, as it is high-poly: Head high/.test(out.text)) {
    fail(`a light version by hand: ${JSON.stringify({ light, heavy, pictures, out: out.text.slice(0, 400) })}`)
  } else step(`its light version is made in the dialog: ${heavy[0]} triangles for ${heavy[1]}, with its bumps as pictures, and the game gets that one alone`)

  // The edges of another one follow what a hand draws.
  await view.focus()
  await keys('Control+KeyZ') // what was written out
  await until(() => !existsSync(at('models/figurehead/figurehead.glb')), 20)
  await keys('Control+KeyZ')
  const alone = await until(() => read(file) === sculpted, 20)
  await studio(() => window.model.studio.pick(['Head high']))
  await frame.getByRole('button', { name: 'Draw the edge flow…', exact: true }).click()
  const flowOf = (object) => object?.modifiers?.find(({ kind }) => kind === 'flow')
  const begun = await settled('Head', flowOf, 60)
  await ready('mesh')
  await view.focus()
  await keys('KeyO')
  const neck = await spotOf([0, 0.14, 0])
  await page.mouse.move(...neck)
  await drawn(frame)
  await page.mouse.click(...neck)
  const drawnOn = await settled('Head', (object) => flowOf(object)?.lines?.length === 1, 30)
  await ready('mesh')
  await studio(() => window.model.studio.builder.ready(window.model.studio.scene))
  await drawn(frame)
  await picture('model-flow')
  const told = await studio(() => window.model.studio.ways.hand.of.told.find(({ kind }) => kind === 'flow').flow)
  const [ring] = flowOf(drawnOn)?.lines ?? []
  const check = await call('check', { model: 'figurehead' })
  if (!alone || !begun || !(Math.abs(ring?.ring?.[1] - 0.17) < 0.1) || told.wrong?.length || !(told.lines?.[0] > 3) || check.code) fail(`edges along a ring that is drawn: ${JSON.stringify({ alone, begun: !!begun, ring, told, check: check.text.slice(0, 300) })}`)
  else step(`a light mesh of four-cornered faces lies over the sculpt, and ${told.lines[0]} of its edges follow the ring that is drawn round the neck`)
  await view.focus()
  await keys('Escape', 'Control+KeyZ', 'Control+KeyZ', 'Control+KeyZ', 'Control+KeyZ')
  if (!(await until(() => read(file) === before, 20))) fail(`after all steps back the figurehead is ${read(file).slice(0, 600)}`)
}

// fromWords has an AI build a lamp that nods: the person says it in one sentence on the wall, the app's chat has their AI
// (the stand-in claude, which calls the tools as the real one does) make it, and others open the .glb of it.
async function fromWords({ page, step, fail, shots, picture, harnessDir, at, read, frame, studio, wall, view, keys }) {
  writeFileSync(join(harnessDir, 'chat.json'), json(LAMP))
  await studio(() => window.model.studio.go('wall'))
  const say = wall.getByRole('textbox', { name: 'Say what to build', exact: true })
  await say.fill(SENTENCE)
  await say.press('Enter')
  // Five calls of the AI, each of which draws the lamp: without a graphics card that is one minute or more on a slow machine.
  const answered = await shown(page.locator('main'), /the \.glb of it is beside its scene/, 150)
  const [scene, glb] = ['models/desk-lamp/scene.json', 'models/desk-lamp/desk-lamp.glb']
  const made = await until(() => existsSync(at(glb)) && readFileSync(at(glb)), 20)
  const open = await until(() => studio(() => window.model.studio.doc?.name === 'desk-lamp' && window.model.studio.scene.clips.nod && window.model.studio.doc.name))
  await drawn(frame)
  await picture('model-words')
  if (!answered || !made || !open) return fail(`"${SENTENCE}": a .glb ${!!made}, open ${open}; the app says: ${(await page.locator('main').innerText()).slice(-900)}`)
  const { issues } = await validator.validateBytes(new Uint8Array(made))
  const seen = await inViewer(page, made, 'Head', [0.35, 1, 2])
  if (shots) writeFileSync(join(shots, 'model-viewer.png'), Buffer.from(seen.picture.split(',')[1], 'base64'))
  const whole = ['Desk_lamp', 'Foot', 'Arm', 'Rod', 'Head', 'Shade', 'Bulb', 'Light'].every((name) => seen.names.includes(name))
  const [down, half, end] = seen.turned
  if (issues.numErrors || issues.numWarnings || !whole || seen.clips.join() !== 'nod 2' || down < 8 || half || end || !near(seen.size[1], 0.406, 0.01) || seen.there < 0.03 || seen.there > 0.6) {
    fail(`the lamp's .glb elsewhere: ${JSON.stringify({ issues, ...seen, picture: undefined })}`)
  } else step(`"${SENTENCE}", said on the wall: the AI builds it with the tools, Khronos's checker finds nothing wrong with its .glb, and a plain three.js viewer opens it, where the head nods by ${down} degrees`)

  // Each call of the AI is a step of its own, which the person takes back and brings again. A step waits for the one before
  // it, and each has the model drawn anew: on a slow machine without a graphics card that is longer than 6 seconds.
  const SLOWLY = 300
  const last = read(scene)
  await view.focus()
  await keys('Control+KeyZ')
  const unexported = await until(() => !existsSync(at(glb)), SLOWLY)
  await keys('Control+KeyZ')
  const still = await until(() => !JSON.parse(read(scene)).clips?.nod, SLOWLY)
  await keys('Control+Shift+KeyZ', 'Control+Shift+KeyZ')
  const again = await until(() => read(scene) === last && existsSync(at(glb)) && readFileSync(at(glb)).equals(made), SLOWLY)
  if (!unexported || !still || !again) fail(`the AI's steps taken back: its .glb ${!!unexported}, its movement ${!!still}, both again ${!!again}`)
  else step('what the AI did is taken back step by step, and comes again to the byte')
  return undefined
}

// fromTerminal is an AI in a terminal beside the app, which calls the same tools: the person sees what it does while it
// does it, and what it says is wrong helps it on.
async function fromTerminal({ step, fail, picture, bin, env, dir, read, frame, studio, view, keys }) {
  const call = caller({ bin, env, projectDir: dir, extension: 'model' })
  await studio(() => window.model.studio.open('models/crane'))
  const crane = 'models/crane/scene.json'
  const was = read(crane)
  const wrong = await call('change', { model: 'crane', objects: [{ name: 'Towr', material: 'steel' }] })
  const wanted = ['- crane: 5 objects; clip turn; the user has it open', '- broken: does not read', '1 3D file beside them, which look and read take by their path, and bring puts into a model: assets/crate.obj']
  let models = null
  const listed = await until(async () => { // the page writes down what it has open a moment after it opened it
    models = await call('models', {})
    return !models.code && wanted.every((words) => models.text.includes(words))
  })
  if (!listed || !wrong.code || !wrong.text.includes('there is no object called Towr: there are Foot, Tower, Jib, Beam, Hook') || read(crane) !== was) fail(`an AI in a terminal looks around: ${models.code} ${models.text}; a wrong name: ${wrong.code} ${wrong.text}`)
  // It hangs a lamp under the hook, where the numbers are Model's to find.
  const add = await call('add', { objects: [{ name: 'Lantern', shape: 'cylinder', radius: 0.08, height: 0.16, material: 'warm light' }] })
  const place = await call('place', { objects: ['Lantern'], beside: 'Hook', side: 'bottom' })
  const says = await shown(frame.locator('#told'), /Claude Code Place Lantern/)
  const { marks, hangs } = await studio(() => {
    const { studio, stage } = window.model
    const [low, high] = ['Hook', 'Lantern'].map((name) => stage.world.boxOf([name]))
    return { marks: studio.marks.join(), hangs: low.min[1] - high.max[1] }
  })
  await drawn(frame)
  await picture('model-terminal')
  const [, seen] = /^\[a picture, .*?: (.+\.(?:jpg|jpeg|png))\]$/m.exec(place.text) ?? [] // it came with the answer, and lies in a file
  if (add.code || place.code || !says || marks !== 'Lantern' || !near(hangs, 0, 0.004) || !seen || !existsSync(seen)) fail(`a lantern under the hook: ${add.code} ${add.text}; ${place.code} ${place.text}; the person sees ${says}, marked ${marks}, ${hangs} m from the hook; its picture ${seen}`)
  else step('an AI in a terminal hangs a lantern under the crane’s hook with the same tools: the person sees it come, with a line that says who did it, and the AI gets a picture of it')
  await view.focus()
  await keys('Control+KeyZ', 'Control+KeyZ')
  if (!(await until(() => read(crane) === was))) fail(`the AI's lantern taken back: ${read(crane)}`)
}

// The ferry crosses in 0.4 seconds, so that its film is short.
const FERRY = scene(
  'Ferry',
  [{ name: 'Water', shape: 'box', size: [2, 0.04, 0.6], position: [0, 0.02, 0] }, { name: 'Ferry', shape: 'box', size: [0.4, 0.2, 0.24], position: [-0.7, 0.14, 0], material: 'red' }],
  { materials: { red: { color: '#d0201c', roughness: 0.6 } }, clips: { cross: { length: 0.4, tracks: { Ferry: { position: [[0, [-0.7, 0.14, 0], 'linear'], [0.4, [0.7, 0.14, 0]]] } } } } },
)

// plays is how the browser's own decoder plays a picture that moves: its size, for how many ms each picture is seen, how
// far to the right the red is in each, of 100, and how solid a corner is.
const plays = (page, bytes, type) =>
  page.evaluate(
    async ([data, type]) => {
      const decoder = new window.ImageDecoder({ data: Uint8Array.from(atob(data), (c) => c.charCodeAt(0)), type })
      await decoder.tracks.ready
      const { frameCount, repetitionCount } = decoder.tracks.selectedTrack
      const [longs, reds] = [[], []]
      let [size, corner] = ['', 0]
      for (let frameIndex = 0; frameIndex < frameCount; frameIndex++) {
        const { image } = await decoder.decode({ frameIndex })
        const { displayWidth: width, displayHeight: height } = image
        const context = new OffscreenCanvas(width, height).getContext('2d')
        context.drawImage(image, 0, 0)
        const { data: pixels } = context.getImageData(0, 0, width, height)
        let [sum, count] = [0, 0]
        for (let i = 0; i < pixels.length; i += 4) if (pixels[i + 3] > 200 && pixels[i] > 90 && pixels[i] > 2 * pixels[i + 1]) (sum += (i / 4) % width, count++)
        longs.push(image.duration / 1000)
        reds.push(Math.round((100 * sum) / count / width))
        ;[size, corner] = [`${width} x ${height}`, pixels[3]]
        image.close()
      }
      return { size, longs, reds, corner, forever: repetitionCount === Infinity }
    },
    [bytes.toString('base64'), type],
  )

// thatMoves has a movement as a picture for a README: by hand, who sees it made and played before it is saved, and by an
// AI, with nothing behind the model.
async function thatMoves({ page, step, fail, picture, bin, env, dir, at, write, frame, studio, wall, card, axe }) {
  write('models/ferry/scene.json', FERRY)
  await until(() => studio(() => window.model.studio.library?.models.some((one) => one.path === 'models/ferry')))
  await studio(() => window.model.studio.open('models/ferry'))
  await page.getByRole('button', { name: 'Export the model', exact: true }).click()
  await pressOn(page, page.getByRole('menuitem', { name: 'Picture that moves', exact: true }))
  const dialog = frame.getByRole('dialog', { name: 'A picture that moves', exact: true })
  await dialog.getByRole('img', { name: 'cross, as the file plays it', exact: true }).waitFor({ timeout: 60_000 })
  const says = await dialog.getByRole('status').innerText()
  await picture('model-film')
  const axed = await serious(frame, axe)
  await pressOn(page, dialog.getByRole('button', { name: 'Into the project', exact: true }))
  const [mine, theirs] = ['models/ferry/ferry-cross.gif', 'models/ferry/small.png']
  const made = await until(() => existsSync(at(mine)) && readFileSync(at(mine)))
  const closed = await until(async () => !(await dialog.count()) && studio(() => document.activeElement.id === 'view' && !window.model.stage.rests))
  if (!made || !closed || axed.length) return fail(`a movement as a picture: ${JSON.stringify({ says, made: !!made, closed: !!closed, axed })}`)
  const call = caller({ bin, env, projectDir: dir, extension: 'model' })
  const told = await call('export', { model: 'ferry', as: 'gif', clip: 'cross', clear: true, width: 160, height: 120, file: 'small' })
  if (told.code || !existsSync(at(theirs))) return fail(`an AI's picture that moves: ${told.code} ${told.text}`)
  const [hand, ai] = [await plays(page, made, 'image/gif'), await plays(page, readFileSync(at(theirs)), 'image/png')]
  const right = ({ longs, reds, forever }) => longs.join() === Array(10).fill(40).join() && reds.every((at, i) => !i || at > reds[i - 1]) && reds[9] - reds[0] > 25 && forever
  if (!right(hand) || !right(ai) || hand.corner !== 255 || ai.corner || ai.size !== '160 x 120' || !told.text.includes('![Ferry](models/ferry/small.png)')) fail(`a picture that moves, as the browser plays it: ${JSON.stringify({ hand, ai })}; the AI is told ${told.text}`)
  else step(`a ferry's crossing goes into the project as a .gif of ${hand.size} pixels, which the browser plays; an AI has it with nothing behind it, for the README`)

  // The page hears of the AI's picture a moment after the AI has its answer, and goes along to the ferry. On the wall it
  // would open it again: wait until it has told of it.
  if (!(await shown(frame.locator('#told'), /Export small\.png/))) fail('the person hears nothing of the picture that an AI made')

  // On the wall it crosses while the pointer is on it. It would for the keyboard too, which comes back to its card.
  await studio(() => window.model.studio.go('wall'))
  const its = card('Ferry')
  await its.evaluate((el) => (el.focus(), el.blur()))
  await its.hover()
  const crossing = its.locator('canvas.plays')
  const begun = await until(async () => (await crossing.count()) && crossing.evaluate((canvas) => canvas.toDataURL()))
  const goes = begun && (await until(() => crossing.evaluate((canvas, begun) => canvas.toDataURL() !== begun, begun)))
  await wall.getByRole('heading', { name: 'Models', exact: true }).hover() // Chrome tells no page of a driven pointer that goes out of it
  const rests = await until(async () => !(await crossing.count()))
  if (!goes || !rests) fail(`the ferry under the pointer: it begins ${!!begun}, goes ${!!goes}, and rests after that ${!!rests}`)
  else step('on the wall it crosses while the pointer is on its picture, and rests when that is gone')
  return undefined
}

// aFile looks at a 3D file of the project as it is, which writes nothing, and makes a model of its parts. In another model
// it comes in one piece, and is taken apart there; its movement comes with it.
async function aFile({ page, step, fail, picture, at, read, frame, studio, wall, view, keys }) {
  // The crane's own .glb is one that another program could have written, but for the word in it on whose it is.
  const [glb, old] = ['models/crane/crane.glb', 'assets/old-crane.glb']
  await studio(() => window.model.studio.open('models/crane'))
  await view.focus()
  await keys('Control+KeyE')
  const bytes = await until(() => existsSync(at(glb)) && readFileSync(at(glb)), 20)
  await keys('Control+KeyZ')
  if (!bytes || !(await until(() => !existsSync(at(glb))))) return fail(`the crane written as a .glb, and taken back: ${!!bytes}`)
  writeFileSync(at(old), Buffer.from(bytes.toString('latin1').replace('"of":"models/crane"', '"by":"models/crane"'), 'latin1'))
  await studio(() => window.model.studio.go('wall'))
  const models = readdirSync(at('models')).join()
  // The card is new: its picture comes while a hand is still down on it, and the press counts all the same.
  const its = wall.locator(`[data-path="${old}"]`)
  await its.hover()
  await page.mouse.down()
  await its.locator('img').waitFor({ timeout: 20_000 })
  await page.mouse.up()
  const parts = frame.locator('#objects').getByRole('treeitem')
  await parts.filter({ hasText: 'Hook' }).waitFor({ timeout: 20_000 })
  await frame.getByRole('button', { name: 'Play', exact: true }).click()
  const seen = {
    parts: (await parts.evaluateAll((all) => all.map((one) => one.dataset.id))).join(),
    ...(await until(() => studio(() => {
      const { playing, clip, readOnly } = window.model.studio
      const { triangles } = window.model.stage.world.count()
      return playing && triangles && { clip, readOnly, triangles }
    }))),
  }
  await drawn(frame)
  await picture('model-file')
  const nothing = readdirSync(at('models')).join() === models
  if (seen.parts !== 'Foot,Tower,Jib,Beam,Hook' || seen.clip !== 'turn' || !seen.readOnly || !nothing) fail(`a 3D file looked at: ${JSON.stringify({ ...seen, nothing })}`)
  await frame.getByRole('button', { name: 'Make a model of it', exact: true }).click()
  const own = 'models/old-crane/scene.json'
  const made = await until(() => existsSync(at(own)) && JSON.parse(read(own)))
  const beam = made?.objects.find((one) => one.name === 'Jib')?.children?.find((one) => one.name === 'Beam')
  if (beam?.file !== old || beam.part !== 'Beam' || !made.clips?.turn?.tracks.Jib) fail(`a model of its parts: ${JSON.stringify(made)?.slice(0, 900)}`)

  // Into the buoy's model: in one piece, then in its parts, and both steps back.
  const buoy = 'models/buoy/scene.json'
  const was = read(buoy)
  await studio(() => window.model.studio.open('models/buoy'))
  await view.focus()
  await keys('Shift+KeyA')
  await frame.locator('fd-popover.add').getByRole('button', { name: 'From the project', exact: true }).click()
  await pressOn(page, page.getByRole('menuitem', { name: old, exact: true }))
  const crane = () => JSON.parse(read(buoy)).objects.find((one) => one.name === 'Old crane')
  const whole = await until(() => crane())
  await frame.locator('#right').getByRole('button', { name: 'Take it apart', exact: true }).click()
  const apart = await until(() => crane()?.children && JSON.parse(read(buoy)))
  await drawn(frame)
  await picture('model-apart')
  const names = apart && crane().children.map((one) => one.name).join()
  if (whole?.file !== old || whole.part || names !== 'Foot,Tower,Jib' || !apart.clips?.turn) fail(`a 3D file in a model, taken apart: ${JSON.stringify({ whole, names, clips: apart?.clips })}`)
  await view.focus()
  await keys('Control+KeyZ', 'Control+KeyZ')
  if (!(await until(() => read(buoy) === was))) fail(`and that taken back: ${read(buoy)}`)
  else step('a press on a 3D file of the project shows its parts and plays its movement, and writes nothing; a press more makes a model of them; and in another model it is taken apart where it stands')
  remove(at(old))
  return undefined
}

// fromOutside takes in what others made: the 3D file that the project has, a drawing and a picture let go of over the
// view, a file from the computer, and a part of another model over the clipboard.
async function fromOutside({ page, step, fail, picture, at, read, frame, studio, wall, view, keys }) {
  const objects = (name) => JSON.parse(read(`models/${name}/scene.json`)).objects
  const named = (name, wanted) => until(() => existsSync(at(`models/${name}/scene.json`)) && objects(name).find((one) => one.name === wanted))
  await studio(() => window.model.studio.go('wall'))
  await wall.locator('[data-path="assets/crate.obj"]').click()
  await frame.getByRole('button', { name: 'Make a model of it', exact: true }).click()
  const crate = await named('crate', 'crate')
  // The file that was looked at is called crate as well, so the view may still show that one.
  await frame.waitForFunction(() => window.model.studio.doc?.folder === 'models/crate' && window.model.stage.world.count().triangles === 12 && !window.model.stage.fresh, null, { polling: 50 })
  // drop lets go of files over the view, as a hand does that carries them in from a folder: in the middle of the top of
  // something, or on the ground so far to its side. It finds the place and lets go in one: the view may still draw back
  // for what came in before.
  const drop = (files, name, aside = 0) =>
    view.evaluate((el, { files, name, aside }) => {
      const { stage } = window.model
      const { min, max } = stage.world.boxOf([name])
      const [x, y] = stage.spot([(min[0] + max[0]) / 2 + aside, aside ? 0 : max[1], (min[2] + max[2]) / 2])
      const { left, top } = el.getBoundingClientRect()
      const dataTransfer = new DataTransfer()
      for (const { name, type, data } of files) dataTransfer.items.add(new File([Uint8Array.from(atob(data), (c) => c.charCodeAt(0))], name, { type }))
      for (const type of ['dragover', 'drop']) el.dispatchEvent(new DragEvent(type, { bubbles: true, cancelable: true, dataTransfer, clientX: left + x, clientY: top + y }))
    }, { files, name, aside })
  await drop([{ name: 'anchor.svg', type: 'image/svg+xml', data: Buffer.from(ANCHOR).toString('base64') }], 'crate')
  const anchor = await named('crate', 'Anchor')
  await drop([{ name: 'poster.png', type: 'image/png', data: PIXEL }], 'crate', -1)
  const poster = await named('crate', 'Poster')
  await drawn(frame)
  await picture('model-dropped')
  const kept = existsSync(at('models/crate/parts/poster.png')) && readFileSync(at('models/crate/parts/poster.png')).toString('base64') === PIXEL
  const [, high] = poster?.size ?? [1, 1] // a size that is as it always is at first is left out of the file
  const near = (one, wanted) => one?.position?.length === 3 && one.position.every((n, k) => Math.abs(n - wanted[k]) < 0.06)
  if (crate?.file !== 'assets/crate.obj' || crate.position || !anchor?.children?.length || !near(anchor, [0, 0.5, 0])) fail(`a drawing let go of on a crate: ${JSON.stringify({ crate, anchor })}`)
  if (poster?.shape !== 'plane' || !near(poster, [-1, high / 2, 0]) || !kept) fail(`a picture let go of beside it: ${JSON.stringify({ poster, kept })}`)
  // A part goes to another model over the clipboard, with its materials.
  await studio(() => window.model.studio.pick(['Anchor']))
  await view.focus()
  await keys('ControlOrMeta+KeyC')
  await studio(() => window.model.studio.open('models/buoy'))
  await view.focus()
  await keys('ControlOrMeta+KeyV')
  const pasted = await named('buoy', 'Anchor')
  const painted = pasted && Object.keys(JSON.parse(read('models/buoy/scene.json')).materials)
  if (JSON.stringify(pasted) !== JSON.stringify(anchor) || painted.length < 3) fail(`an anchor over the clipboard: ${JSON.stringify(pasted)}, with ${painted}`)
  // A file from the computer becomes a model of its own, which keeps it.
  await studio(() => window.model.studio.go('wall'))
  const chooser = page.waitForEvent('filechooser')
  await wall.getByRole('group', { name: 'Start from' }).getByRole('button', { name: 'A file', exact: true }).click()
  await (await chooser).setFiles([{ name: 'Big Box.obj', mimeType: 'text/plain', buffer: Buffer.from(CRATE) }])
  const chosen = await named('big-box', 'Big Box')
  if (chosen?.file !== 'models/big-box/parts/big-box.obj' || read(chosen.file) !== CRATE) fail(`a file from the computer: ${JSON.stringify(chosen)}`)
  else step('a drawing stands on the crate that it is let go of on, and a picture beside it; a part goes to another model over the clipboard; a file from the computer is kept with the model that it becomes')
}

// thatDoesNotRead opens the model whose file is broken: the page says where and why, the model is there as soon as
// anybody mends the file, and one that breaks while it is open is a press away from how it was.
async function thatDoesNotRead({ page, step, fail, picture, write, read, frame, studio, card, wall }) {
  await studio(() => window.model.studio.go('wall'))
  await wall.waitFor()
  await card('Broken').dblclick()
  const told = frame.locator('#wrong')
  const said = await until(async () => /This model does not read[\s\S]*models\/broken\/scene\.json\s*line \d/.test(await told.innerText()) && (await told.locator('[data-here] code').innerText()))
  const asks = await told.getByRole('button', { name: 'Ask your AI to mend it', exact: true }).count()
  const wallOf = scene('Broken wall', [{ name: 'Wall', shape: 'box', size: [2, 1, 0.1], position: [0, 0.5, 0] }])
  write('models/broken/scene.json', wallOf)
  const mended = await until(() => studio(() => !window.model.studio.doc.problem && window.model.stage.world.count().triangles === 12))
  const gone = await until(async () => !(await told.innerText()).trim())
  write('models/broken/scene.json', FILES['models/broken/scene.json'])
  const back = told.getByRole('button', { name: 'Go back to a version that reads', exact: true })
  await back.waitFor()
  await picture('model-broken')
  await pressOn(page, back)
  const same = await until(async () => read('models/broken/scene.json') === wallOf && !(await told.innerText()).trim())
  write('models/broken/scene.json', FILES['models/broken/scene.json'])
  if (!said || !asks || !mended || !gone || !same) fail(`a model that does not read: ${JSON.stringify({ said, asks, mended: !!mended, gone: !!gone, same: !!same })}`)
  else step('a model whose file does not read shows the line where it stops, offers it to the AI, is there once the file is mended by whomever, and a press brings back how it was')
}

// besideThePage opens what a thread of its own reads: an .obj of more than a megabyte, with a corner that is no number, and
// a .glb whose bodies are packed with Draco.
async function besideThePage({ page, step, fail, picture, at, write, frame, studio, wall }) {
  const [ground, cart] = ['assets/ground.obj', 'assets/cart.glb']
  write(ground, groundOf(150))
  copyFileSync(join(import.meta.dirname, 'fixtures', 'cart-draco.glb'), at(cart))
  const pane = frame.locator('#right')
  const opened = async (path) => {
    await studio(() => window.model.studio.go('wall'))
    const its = wall.locator(`[data-path="${path}"]`)
    await its.locator('img').waitFor({ timeout: 30_000 })
    await pressOn(page, its)
    return until(() => studio((one) => {
      const { doc } = window.model.studio
      const { triangles } = window.model.stage.world.count()
      return doc?.path === one && !window.model.stage.fresh && triangles && { triangles, clips: Object.keys(doc.scene.clips).join() }
    }, path), 20) // prettier-ignore
  }
  const large = await opened(ground)
  const lost = await until(async () => /What is wrong[\s\S]*6 of its triangles are left out: they have corners that are no numbers/.test(await pane.innerText()))
  await picture('model-large')
  if (large?.triangles !== 44_396 || !lost) fail(`a large .obj with a corner that is no number: ${JSON.stringify({ large, lost: !!lost, pane: await pane.innerText() })}`)
  const packed = await opened(cart)
  const parts = (await frame.locator('#objects').getByRole('treeitem').evaluateAll((all) => all.map((one) => one.dataset.id))).join()
  await picture('model-packed')
  if (packed?.triangles !== 204 || packed.clips !== 'roll' || parts !== 'Bed,Axle,Wheel') fail(`a .glb that is packed with Draco: ${JSON.stringify({ packed, parts })}`)
  if (large && lost && packed) step('a large .obj shows without what has no place in it, and its pane says so; a .glb that was packed with Draco shows its parts and moves')
  await studio(() => window.model.studio.go('wall'))
  remove(at(ground), at(cart))
}

// paints says which of the colours of PAINT a picture of the page has on it, or the view, which can only be read right after
// it was drawn.
const paints = (one) => {
  const [width, height] = one.tagName === 'IMG' ? [one.naturalWidth, one.naturalHeight] : [one.width, one.height]
  const context = Object.assign(document.createElement('canvas'), { width, height }).getContext('2d')
  if (one.tagName === 'CANVAS') window.model.stage.draw()
  context.drawImage(one, 0, 0)
  const { data } = context.getImageData(0, 0, width, height)
  const seen = { red: 0, green: 0, blue: 0, yellow: 0 }
  for (let i = 0; i < data.length; i += 4) {
    const [r, g, b, solid] = data.subarray(i, i + 4)
    if (solid < 200) continue
    if (r > 1.6 * g && r > 1.6 * b) seen.red++
    else if (g > 1.3 * r && g > 1.3 * b) seen.green++
    else if (b > 1.4 * r && b > 1.4 * g) seen.blue++
    else if (r > 1.7 * b && g > 1.7 * b) seen.yellow++
  }
  return Object.keys(seen).filter((one) => seen[one] > (width * height) / 200).join()
}

// inPieces opens models that lie in several files, a .gltf and an .obj, each with what it names beside it, which comes later:
// so it is where somebody copies a folder into the project. A picture on a material changes while its model is open. Then a
// folder with one of the models is let go of over the first page, and becomes a model with one .glb.
async function inPieces({ page, step, fail, picture, at, read, write, frame, studio, wall }) {
  const ALL = 'red,green,blue,yellow'
  const [crateFile, boxFile] = ['assets/painted-crate/scene.gltf', 'assets/box/box.obj']
  const cardOf = (path) => wall.locator(`[data-path="${path}"]`)
  await studio(() => window.model.studio.go('wall'))
  write(crateFile, PIECES['painted-crate/scene.gltf'])
  await cardOf(crateFile).filter({ hasText: 'does not read' }).waitFor({ timeout: 30_000 })
  for (const [path, content] of Object.entries(PIECES)) write(`assets/${path}`, content)
  const seen = {}
  for (const path of [crateFile, boxFile]) {
    await studio(() => window.model.studio.go('wall'))
    const its = cardOf(path)
    const img = its.locator('img')
    const colours = async () => (await img.count()) && img.evaluate(paints)
    await until(async () => (await colours()) === ALL, 30)
    const card = { says: (await its.innerText()).replace(/\s+/g, ' ').trim(), colours: await colours(), wrong: await its.locator('.wrong-look, .left').count() }
    await pressOn(page, its)
    const triangles = await until(() => studio((one) => window.model.studio.doc?.path === one && !window.model.stage.fresh && window.model.stage.world.count().triangles, path), 20)
    await drawn(frame)
    await picture(`model-pieces-${path.split('.').pop()}`)
    seen[path] = { ...card, triangles, left: /Left out/.test(await frame.locator('#right').innerText()) }
  }
  const right = ({ colours, wrong, triangles, left }) => colours === ALL && !wrong && triangles === 12 && !left
  if (!Object.values(seen).every(right) || !seen[crateFile].says.startsWith('painted-crate/scene.gltf')) fail(`models that lie in several files: ${JSON.stringify(seen)}`)
  else step('a .gltf shows with the numbers and the picture that lie beside it as soon as they are there, and an .obj with its colours')

  const map = 'assets/box/textures/four colours.png'
  write('models/parcel/scene.json', scene('Parcel', [{ name: 'Parcel', shape: 'box', material: 'Paper' }], { materials: { Paper: { map } } }))
  await until(() => studio(() => !!window.model.studio.library.model('models/parcel')), 20)
  await studio(() => window.model.studio.open('models/parcel').then(() => 'open'))
  const view = frame.locator('#view canvas').first()
  // views waits until the view shows so many of the colours, and answers which they are.
  const views = async (least, most) => {
    let seen = ''
    const fits = async () => ((seen = await view.evaluate(paints)), seen && seen.split(',').length >= least && seen.split(',').length <= most)
    return { came: await until(fits, 30), seen }
  }
  const first = await views(3, 4) // not every side of it is before the eye
  write(map, Buffer.from(PIXEL, 'base64')) // which is all green
  const saved = await views(1, 1)
  if (!first.came || !saved.came || saved.seen !== 'green') fail(`a picture on a material: ${JSON.stringify({ first, saved })}`)
  else step('a picture on a material shows in the view, and another as soon as somebody saves one over it')

  await studio(() => window.model.studio.go('wall'))
  await wall.waitFor()
  const folder = at('assets/painted-crate')
  const { x, y, width, height } = await page.locator(PANEL).boundingBox()
  const hand = await page.context().newCDPSession(page)
  for (const type of ['dragEnter', 'dragOver', 'drop']) await hand.send('Input.dispatchDragEvent', { type, x: x + width / 2, y: y + height / 2, data: { items: [], files: [folder], dragOperationsMask: 1 } })
  const own = 'models/painted-crate'
  const crate = () => existsSync(at(`${own}/scene.json`)) && JSON.parse(read(`${own}/scene.json`)).objects?.[0]
  // Chrome keeps a folder from a page like this one: a line says so then, and its key has it chosen.
  const key = frame.getByRole('button', { name: 'Choose the folder', exact: true })
  const asked = await until(async () => ((await key.count()) ? 'by way of a line that asks for it' : crate() && 'at once'), 20)
  if (asked && !crate()) {
    await picture('model-folder')
    const chooser = page.waitForEvent('filechooser')
    await key.click()
    await (await chooser).setFiles(folder)
  }
  const made = await until(crate, 20)
  const shows = await until(() => studio((own) => window.model.studio.doc?.folder === own && !window.model.stage.fresh && window.model.stage.world.count().triangles === 12, own), 20)
  const files = existsSync(at(own)) && readdirSync(at(own), { recursive: true }).map((path) => path.replaceAll('\\', '/')).sort().join()
  if (made?.name !== 'Painted crate' || made.file !== `${own}/parts/painted-crate.glb` || !shows || files !== 'parts,parts/painted-crate.glb,scene.json' || (await key.count())) fail(`a folder with a model in it: ${JSON.stringify({ asked, made, shows: !!shows, files, line: await key.count() })}`)
  else step(`a folder let go of over the first page comes in ${asked}, as a model with one .glb of all that is in it`)
  await studio(() => window.model.studio.go('wall'))
  remove(...[own, 'models/parcel', 'assets/painted-crate', 'assets/box'].map((path) => at(path)))
}

// ofReadyThings has what is ready made go into a model by hand: a part off the shelf onto a face, a head of a person that gets a smile, and a
// sheet of all sides as a picture in the project.
async function ofReadyThings({ page, step, fail, picture, at, read, write, frame, studio, view, corner }) {
  const mine = 'models/case/scene.json'
  write(mine, scene('Case', [{ name: 'Shell', shape: 'box', size: [0.6, 0.4, 0.4], bevel: 0.02, position: [0, 0.2, 0] }]))
  await until(() => studio(() => !!window.model.studio.library.model('models/case')), 20)
  await studio(() => window.model.studio.open('models/case'))
  await drawn(frame)
  const objects = () => JSON.parse(read(mine)).objects
  const add = async (name) => {
    await frame.getByRole('button', { name: /^Add/ }).first().click()
    await frame.locator('fd-popover.add .line', { hasText: name }).first().click()
  }
  await add('Ready part')
  const latch = frame.locator('#materials .look', { hasText: 'Toggle latch' }).first()
  await latch.scrollIntoViewIfNeeded()
  const from = await latch.boundingBox()
  const [x, y] = await corner()
  const [u, v] = await view.evaluate((el) => {
    const { left, top } = el.getBoundingClientRect()
    const [a, b] = window.model.stage.spot([0.05, 0.2, 0.2])
    return [left + a, top + b]
  })
  await page.mouse.move(from.x + from.width / 2, from.y + 20)
  await page.mouse.down()
  await page.mouse.move(from.x + from.width / 2 + 20, from.y + 25, { steps: 3 })
  await page.mouse.move(x + u, y + v, { steps: 8 })
  await frame.waitForTimeout(300)
  await page.mouse.up()
  const part = await until(() => objects().flatMap((one) => [one, ...(one.children ?? [])]).find((one) => one.shape === 'part'), 20)
  await drawn(frame)
  await picture('model-part')
  if (part?.part !== 'toggle latch' || Math.abs(part.position?.[2] - 0.2) > 0.03) fail(`a part off the shelf, onto the front of a box: ${JSON.stringify(objects())}`)
  else step('a latch comes off the shelf of parts onto the face under the hand, and stands on it')

  await add('Head')
  const head = () => objects().find((one) => one.shape === 'person')
  const there = await until(head, 30)
  await studio(() => window.model.studio.builder.ready(window.model.studio.scene))
  await frame.getByRole('button', { name: 'Add to face' }).click()
  await page.getByRole('menuitem', { name: 'Smile', exact: true }).first().click()
  const smiles = await until(() => head()?.face?.smile > 0, 20)
  await studio(() => window.model.studio.builder.ready(window.model.studio.scene))
  await picture('model-person')
  if (!there || !smiles) fail(`a head of a person that smiles: ${JSON.stringify(objects())}`)
  else step('a head of a person is put in, and smiles')

  await page.getByRole('button', { name: /^Export/ }).first().click()
  await page.getByRole('menuitem', { name: /^Sheet of several views/ }).click()
  const showing = frame.locator('.showing')
  const isDrawn = () => frame.waitForFunction(() => document.querySelector('.showing figure')?.getAttribute('aria-busy') === 'false', null, { timeout: 90_000, polling: 100 })
  await isDrawn()
  await picture('model-sheet')
  step('a sheet shows the model from all its sides')
  // Two sides are enough where no graphics card draws them, and the page answers nobody while it does.
  await showing.getByRole('button', { name: 'Right', exact: true }).click({ timeout: 90_000 })
  await isDrawn()
  await showing.getByRole('button', { name: 'Into the project' }).click({ timeout: 90_000 })
  const sheet = await until(() => existsSync(at('models/case/case-sheet.png')) && readFileSync(at('models/case/case-sheet.png')).length > 50_000, 90)
  await page.keyboard.press('Escape')
  if (!sheet) fail('the sheet of several views did not come into the project')
  else step('all its sides come as one picture into the project')
}

// looks has axe read every page, dark and light, and goes through the studio with Tab. Nothing may move while axe reads.
async function looks({ page, step, fail, app, frame, studio, view, keys, axe }) {
  const crane = () => window.model.studio.open('models/crane')
  const PAGES = {
    'the wall': [() => window.model.studio.go('wall')],
    'a model': [crane, () => (window.model.studio.showClip(null), window.model.studio.pick([]))],
    'an object of it': [() => window.model.studio.pick(['Jib'])],
    'its movement': [() => window.model.studio.showClip('turn')],
    'its mesh': [() => (window.model.studio.pick(['Tower']), window.model.studio.ways.go('mesh'))],
    'a brush on it': [() => window.model.studio.ways.go('sculpt')],
    'paint on it': [() => window.model.studio.ways.go('paint')],
    'a layer of its texture': [() => { const { texturing } = window.model.studio; texturing.addPaint({ kind: 'fill', name: 'Dust', mask: { by: 'edges' } }, 'Dust') }],
    'its mask, and the shelf at stencils': [() => { const { studio } = window.model; studio.texturing.pick([studio.texturing.one], { masks: true }); document.querySelector('.shelf-kinds [role=radio]:last-of-type')?.click() }],
    'the materials': [() => window.model.studio.back(), () => window.model.studio.ways.go('objects'), () => ((window.model.studio.pane = 'materials'), window.model.studio.draw())],
    'what can be added': [() => ((window.model.studio.pane = 'objects'), window.model.studio.draw()), 'Shift+KeyA'],
    'the help': ['Escape', '?'],
    'a model that does not read': ['Escape', () => window.model.studio.open('models/broken')],
  }
  if (!(await until(() => studio(() => window.model.studio.running === false), 30))) fail('Model still says that its AI is at work, half a minute after its last words')
  const theme = (await app('GET', '/app/prefs/theme')).body?.value
  const wrong = []
  await page.mouse.move(800, 990) // on nothing
  for (const mode of ['light', 'dark']) {
    await app('PUT', '/app/prefs/theme', mode)
    await frame.waitForFunction((mode) => document.documentElement.dataset.theme === mode, mode, { polling: 50 })
    for (const [name, ways] of Object.entries(PAGES)) {
      for (const way of ways) {
        if (typeof way !== 'string') await studio(way)
        else {
          if (way !== 'Escape') await view.focus()
          await keys(way)
        }
      }
      // What comes to lie where the pointer was last seen in the page tells after a moment what it is: a wheel ends that.
      await frame.evaluate(() => window.dispatchEvent(new Event('wheel')))
      await drawn(frame)
      wrong.push(...(await serious(frame, axe)).map((found) => `${name}, ${mode}: ${found}`))
    }
  }
  await app(theme ? 'PUT' : 'DELETE', '/app/prefs/theme', theme)
  if (wrong.length) fail(`Model: axe ${wrong.join('; ')}`)
  else step(`Model: axe finds nothing serious on its ${Object.keys(PAGES).length} pages, dark and light`)
  await studio(crane)

  // ---- High contrast takes every fill away: the lights look as they are all the same, and the one that is on is told.
  await studio(() => window.model.studio.pick([]))
  await page.emulateMedia({ forcedColors: 'active' })
  const untold = await toldInContrast(frame, { 'the light that is on': '.skies > [aria-checked="true"]' }, { 'a light': '.skies > button > i' })
  await page.emulateMedia({ forcedColors: 'none' })
  if (untold.length) fail(`Model in high contrast: ${untold.join('; ')}`)
  else step('in high contrast a light looks as it is, and the one that is on is told')
  const passed = await tabThrough(page, await frame.frameElement())
  if (passed.wrong) fail(`Tab through Model's page: ${passed.wrong}`)
  else step(`Tab goes through Model's page and on: from "${passed.before}" into it, out of it to "${passed.after}", and back`)
}

// inTheApp looks at Model in the app's own pages: a run shows the models it changed, as they were and as they are, and one
// of them leads to the studio, which says what is another; a project shows its models; one goes with a message.
async function inTheApp({ page, step, fail, app, picture, read, goTo, runDir, project, keys, axe }) {
  const sectionOf = async (piece) => {
    const section = page.locator(`[data-slot=piece-section][data-piece="model/${piece}"]`)
    await section.scrollIntoViewIfNeeded({ timeout: 15_000 })
    const inner = await (await section.locator('iframe').elementHandle()).contentFrame()
    await inner.waitForFunction(() => document.querySelectorAll('.shot').length > 0 && [...document.querySelectorAll('.shot .looks > span')].every((one) => one.querySelector('img')?.naturalWidth || one.querySelector('fd-icon')), null, { timeout: 30_000, polling: 100 })
    return { inner, names: await inner.locator('.shot').evaluateAll((all) => all.map((one) => (one.getAttribute('aria-label') ?? one.textContent).trim())), axed: await serious(inner, axe) }
  }
  const key = ((await app('GET', '/api/runs')).body?.runs ?? []).find((one) => resolve(one.path) === resolve(runDir))?.key
  await goTo(`#/runs/${encodeURIComponent(key)}`)
  await runFacts(page)
  const ofRun = await sectionOf('changed')
  await picture('model-run-section')
  await pressOn(page, ofRun.inner.getByRole('button', { name: 'Crane Changed', exact: true }))
  const opened = () => pageOf(page, 'model', 'Model', () => !!window.model?.studio.doc)
  const ofChange = await opened()
  const now = () => ofChange.evaluate(() => {
    const { doc, marks } = window.model.studio
    const paint = doc.scene.materials.paint?.color
    return { path: doc.one?.path, side: doc.side, says: doc.says, marks: [...marks].sort().join(), paint, mast: doc.scene.objects.find((one) => one.name === 'Mast')?.height }
  })
  const after = await until(async () => (await now()).says && now())
  await drawn(ofChange)
  await picture('model-run')
  await ofChange.getByRole('radio', { name: 'Before', exact: true }).click()
  const before = await until(async () => (await now()).side === 'before' && now())
  const axed = [...ofRun.axed, ...(await serious(ofChange, axe))]
  if (ofRun.names.join() !== 'Crane Changed,Lighthouse New,Old boat Gone' || after?.path !== 'models/crane' || after.paint !== '#2b7bd9' || before?.paint !== '#d9862b' || axed.length) fail(`what a run changed: ${JSON.stringify({ names: ofRun.names, after, before, axed })}`)
  else step(`a run shows the three models it changed, before and after; a press on one opens it as the run left it and as it was: ${after.says}`)

  await goTo(`#/projects/${encodeURIComponent(project.id)}/runs`)
  const ofProject = await sectionOf('models')
  await picture('model-project')
  const [first] = ofProject.names
  await pressOn(page, ofProject.inner.getByRole('button', { name: first, exact: true }))
  const its = await opened()
  const folder = () => its.evaluate(() => window.model.studio.doc?.folder)
  const shown = await until(async () => (await folder()) === `models/${first.toLowerCase().replaceAll(' ', '-')}` && folder())
  if (!first || !shown || ofProject.axed.length) fail(`a project's models: ${JSON.stringify({ names: ofProject.names, axed: ofProject.axed })}, opened ${shown}`)
  else step(`a project shows its ${ofProject.names.length} models, the one that changed last first, and a press opens it`)

  await goTo('#/home')
  const newRun = page.locator('[data-slot=home]')
  const goes = newRun.getByRole('list', { name: 'Goes with the message' })
  await newRun.getByRole('button', { name: /^Repository |^Pick a repository$/ }).click()
  await page.getByRole('dialog', { name: 'In the repository' }).getByRole('option', { name: 'dockyard', exact: true }).click()
  const picks = await attachFrom(newRun, 'model/attach')
  await pressOn(page, picks.getByRole('button', { name: 'Crane', exact: true }))
  await picture('model-attach')
  await pressOn(page, picks.getByRole('button', { name: 'Attach 1 model', exact: true }))
  const attached = await until(async () => (await goes.count()) && (await goes.textContent()).includes('Crane'), 20)
  await picture('model-attached')
  if (!attached) fail('a model picked over the message is not on it')
  else step('a model of the project, picked over a message, goes with it')
  await goes.getByRole('button', { name: /^Leave out Crane/ }).first().click()

  // From another page Ctrl K begins a new one, and Model's page has the keyboard at once.
  await goTo('#/runs/all/table')
  await page.locator('[data-slot=every-run] [data-row]').first().waitFor()
  await keys('Control+KeyK')
  await page.getByRole('combobox', { name: 'Search or run a command' }).fill('new 3d model')
  await page.getByRole('option', { name: /^New 3D model/ }).click()
  const fresh = await opened()
  const made = await until(() => fresh.evaluate(() => /^models\/untitled/.test(window.model.studio.doc?.folder) && window.model.studio.doc.folder))
  await keys('Shift+KeyA')
  await fresh.locator('fd-popover.add').getByRole('button', { name: 'Box', exact: true }).waitFor()
  await keys('Enter')
  const inIt = made && (await until(() => JSON.parse(read(`${made}/scene.json`)).objects?.length === 1))
  if (!inIt) fail(`“New 3D model” of Ctrl K: ${made}`)
  else step('Ctrl K begins a new model from another page of the app, and the next key adds something to it')
}

// inTabs has several of the project's models open at once, each in a tab of the page with its name: from the wall with the
// middle button, with Ctrl Enter and from the menu. Each stays with its model, over a reload of the app too, and one that
// was closed comes back with Undo.
async function inTabs({ page, step, fail, picture, at, goTo, keys, bin, env, dir }) {
  const { tab, shows, check, inHand, close, gone, wrong } = pageTabs(page)
  const its = (title) => pageOf(page, 'model', `${title}, Model`, () => !!window.model?.studio.doc)

  await goTo('#/extensions/model/studio')
  let studio = await pageOf(page, 'model', 'Model', () => window.model?.studio.loaded)
  if (await studio.evaluate(() => !!window.model.studio.doc)) await studio.getByRole('button', { name: 'All models', exact: true }).click()
  const card = (path) => studio.locator(`#wall [data-path="${path}"]`)
  await pressOn(page, card('models/crane'), 1, null, 'middle')
  let crane = await its('Crane')
  await shows('the middle button', 'Model,Crane*')
  await tab('Model').click()
  await card('models/buoy').focus()
  await keys('ControlOrMeta+Enter')
  await its('Buoy')
  await shows('Ctrl Enter', 'Model,Crane,Buoy*')
  await tab('Model').click()
  await pressOn(page, card('assets/crate.obj'), 1, null, 'right')
  await pressOn(page, page.getByRole('menuitem', { name: /^Open in a new tab/ }))
  await drawn(await its('crate.obj'))
  await shows('the menu', 'Model,Crane,Buoy,crate.obj*')
  await picture('model-tabs')

  // Two beside each other, and in one row again.
  await tab('Crane').click({ modifiers: ['ControlOrMeta'] })
  await shows('beside', 'Model,Buoy,crate.obj*')
  await drawn(crane)
  await picture('model-tabs-beside')
  // What an AI shows is before the person at once where it is open, though they were at the other one.
  const told = await caller({ bin, env, projectDir: dir, extension: 'model' })('show', { model: 'crane', objects: ['Hook'] })
  check('the answer to an AI that shows a part of one', told.text.trim(), 'The user has Hook before them now.')
  check('what is picked for it', await until(() => crane.evaluate(() => window.model.studio.picked.join())), 'Hook')
  await page.getByRole('button', { name: 'Reset', exact: true }).click()
  await shows('Reset', 'Model,Buoy,crate.obj*,Crane')

  // The tab goes by the model's name.
  await tab('Crane').click()
  crane = await its('Crane')
  await crane.locator('#right input.title').fill('Harbour crane')
  await keys('Enter')
  await shows('another name', 'Model,Buoy,crate.obj,Harbour crane*')
  check('its folder', existsSync(at('models/harbour-crane/scene.json')), true)

  // They are there when the app's page loads anew: the wall behind it a moment later, and what else waits once it shows.
  await page.reload()
  await its('Harbour crane')
  await shows('after a reload', 'Model,Buoy,crate.obj,Harbour crane*')
  const loaded = () => page.locator('iframe[data-slot=extension-frame][data-extension=model]').evaluateAll((all) => all.map((one) => one.title).sort().join('; '))
  await until(async () => (await loaded()).endsWith('; Model'))
  check('pages that loaded', await loaded(), 'Harbour crane, Model; Model')
  await tab('Buoy').click()
  check('the one that waited', await (await its('Buoy')).evaluate(() => window.model.studio.doc.folder), 'models/buoy')

  // Closed, and had again.
  await close('Buoy')
  await shows('closed', 'Model,crate.obj,Harbour crane*')
  await page.locator('[data-slot=toast]', { hasText: 'Closed Buoy' }).getByRole('button', { name: 'Undo', exact: true }).click()
  await inHand('once it is back', await its('Buoy'))
  await shows('and back', 'Model,Buoy*,crate.obj,Harbour crane')
  await keys('Control+Backspace')
  await shows('to the wall', 'Model*,Buoy,crate.obj,Harbour crane')
  studio = await pageOf(page, 'model', 'Model', () => window.model?.studio.loaded)
  await still(studio)
  await picture('model-tabs-wall')

  for (const name of ['Buoy', 'crate.obj']) await close(name)
  await tab('Harbour crane').click()
  crane = await its('Harbour crane')
  await crane.locator('#right input.title').fill('Crane')
  await keys('Enter')
  await shows('its old name', 'Model,Crane*')
  await close('Crane')
  await gone()
  if (wrong.length) fail(`models in tabs of their own: ${wrong.join('; ')}`)
  else step('several models are open at once, each in a tab with its name: beside each other, after a reload, and closed and had again')
}

const PARTS = { byKeys, byHand, onOneBody, onItsTexture, intoAGame, fromWords, fromTerminal, thatMoves, fromOutside, aFile, thatDoesNotRead, besideThePage, inPieces, ofReadyThings, looks, inTheApp, inTabs }

// ---- at the end of the pass, when the app was started anew

// STUDIO is Model in the project of the harbour, for openIn.
const STUDIO = { key: 'user:model', panel: 'studio', title: 'Model', ready: () => window.model?.studio.loaded && window.model.studio.project.name === 'dockyard' }

// modelAgain looks at what the app kept: the wall's pictures are there without being drawn anew, and what was done to a
// model before can still be taken back.
export async function modelAgain({ page, step, fail, bin, env, projectDir }) {
  const dir = join(dirname(projectDir), 'dockyard')
  const file = join(dir, 'models', 'untitled', 'scene.json')
  const text = readFileSync(file, 'utf8')
  const frame = await openIn({ page, bin, env, dir, ...STUDIO })
  const pictured = await until(() => frame.evaluate(() => [...document.querySelectorAll('#wall .card img')].filter((one) => one.naturalWidth).length >= 4))
  await frame.evaluate(() => window.model.studio.open('models/untitled'))
  const keys = page.getByRole('group', { name: 'Keys of Model' }) // a notice may have an Undo of its own
  await keys.getByRole('button', { name: 'Undo', exact: true }).click()
  const back = await until(() => readFileSync(file, 'utf8') !== text)
  await keys.getByRole('button', { name: 'Redo', exact: true }).click()
  const again = await until(() => readFileSync(file, 'utf8') === text)
  if (!pictured || !back || !again) fail(`Model after the app started anew: pictures ${!!pictured}, undo changed the model ${!!back}, redo brought it back ${!!again}`)
  else step('the app starts anew: the models’ pictures are there, and what was done to a model before can still be taken back')
}

// modelLocked is for an app that was started to look only: every model can be looked at, and neither a hand nor an AI
// changes one.
export async function modelLocked({ page, step, fail, bin, env, projectDir }) {
  const dir = join(dirname(projectDir), 'dockyard')
  const file = join(dir, 'models', 'crane', 'scene.json')
  const was = readFileSync(file, 'utf8')
  const frame = await openIn({ page, bin, env, dir, ...STUDIO }, '--read-only')
  const begins = await frame.locator('#wall .starter, #wall textarea').count()
  await frame.evaluate(() => window.model.studio.open('models/crane'))
  await drawn(frame)
  await frame.locator('#view').focus()
  for (const keys of ['ControlOrMeta+KeyA', 'Delete', 'KeyG', 'KeyX', 'Digit1', 'Enter', 'Shift+KeyA']) await page.keyboard.press(keys)
  const left = await frame.evaluate(() => ({ picked: window.model.studio.picked.length, adds: document.querySelector('fd-popover.add').opened, fields: document.querySelectorAll('#right :is(input, textarea):not([readonly], [disabled])').length }))
  await frame.evaluate(() => window.model.studio.pick(['Tower']))
  for (const keys of ['KeyC', 'KeyP']) await page.keyboard.press(keys)
  const way = await frame.evaluate(() => window.model.studio.ways.way)
  const call = caller({ bin, env, projectDir: dir, extension: 'model' })
  const read = await call('read', { model: 'crane' })
  const wrote = await call('change', { model: 'crane', objects: [{ name: 'Tower', material: 'steel' }], look: false })
  const same = readFileSync(file, 'utf8') === was
  if (begins || !left.picked || left.adds || left.fields || way !== 'objects' || read.code !== 0 || !read.text.includes('Tower') || wrote.code === 0 || !same) {
    fail(`Model, to look only: ${JSON.stringify({ begins, ...left, way, same })}; read ${read.code} ${read.text.slice(0, 200)}; wrote ${wrote.code} ${wrote.text.slice(0, 200)}`)
  } else step(`started to look only, the models are there to see, and neither a hand nor an AI changes one (${wrote.text.trim().split('\n').pop()})`)
}
