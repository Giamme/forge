// Architecture's part of the extensions' end-to-end pass (extensions.mjs runs it): a project with a past, read through
// git and drawn as a map in the real app, flat and in 3D, down to its functions, along the ways that something goes
// through its code, and as it was at each stop of its life. What a person writes on the map and what an AI writes with
// the tools lands in one file of the project, and both can be taken back; what a run does to the architecture shows on
// the app's own pages, with the line that does it; and all of it is there for the keyboard alone.
import { spawnSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { asGit, attachFrom, projectAt, worksIn } from './asks.mjs'
import { pace, pressOn, runFacts, still, tabThrough, until } from './hands.mjs'

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const json = (value) => `${JSON.stringify(value, null, 2)}\n`
const MAP = 'docs/architecture/map.json'

// A shop for tea: its pages, a client for them, an API that keeps the orders in Postgres, a script in Python; and a back
// office of 60 screens, which open each other a dozen at a time, so that the map holds as much as one of a real project.
// Its README tries to have something run.
const HOSTILE = '<img src=x onerror="window.owned = 1"><script>window.owned = 2</script>'
const FILES = {
  'package.json': json({ name: 'harbour', private: true, workspaces: ['apps/*', 'packages/*', 'services/*'] }),
  'README.md': `# Harbour Tea\n\nTea by post, straight from the harbour.\n\n- \`apps/web\`: the shop itself ${HOSTILE}\n- \`apps/office\`: where orders are looked after\n- \`services/api\`: answers the shop and keeps the orders\n`,
  'compose.yaml': 'services:\n  db:\n    image: postgres:17\n',
  'apps/web/package.json': json({ name: '@harbour/web', dependencies: { '@harbour/client': '*' } }),
  'apps/web/src/main.ts': "import { showCart } from './cart'\n\nshowCart(document.body)\n",
  'apps/web/src/cart.ts': "import { place } from '@harbour/client'\n\nexport async function showCart(el: HTMLElement) {\n  el.textContent = await place(['sencha'])\n}\n",
  'apps/office/package.json': json({ name: '@harbour/office', dependencies: { '@harbour/client': '*' } }),
  'apps/office/src/shared/frame.ts': 'export const frame = (...parts: string[]) => parts.join(String.fromCharCode(10))\n',
  'packages/client/package.json': json({ name: '@harbour/client', main: 'src/index.ts' }),
  'packages/client/src/index.ts': "export const place = (teas: string[]) =>\n  fetch('/orders', { method: 'POST', body: JSON.stringify(teas) }).then((answer) => answer.text())\n",
  'services/api/package.json': json({ name: '@harbour/api', dependencies: { express: '5', pg: '8' } }),
  'services/api/src/server.ts': "import express from 'express'\nimport { orders } from './routes/orders'\n\nexpress().use(orders).listen(8080)\n",
  'services/api/src/routes/orders.ts': "import { Router } from 'express'\nimport { placeOrder } from '../orders/place'\n\nexport const orders = Router()\norders.post('/orders', async (request, response) => response.send(await placeOrder(request.body)))\n",
  'services/api/src/orders/place.ts': "import { saveOrder } from '../db/orders'\n\nexport async function placeOrder(teas: string[]) {\n  if (!teas.length) throw new Error('Nothing to order')\n  return saveOrder(teas)\n}\n",
  'services/api/src/db/orders.ts': "import { Pool } from 'pg'\n\nconst pool = new Pool()\n\nexport const saveOrder = (teas: string[]) => pool.query('insert into orders (teas) values ($1)', [teas])\n",
  'tools/report.py': 'from amounts import total\n\nprint(total([3, 4]))\n',
  'tools/amounts.py': 'def total(numbers):\n    return sum(numbers)\n',
}
const screen = (i) => `screen-${String(i).padStart(2, '0')}`
for (let i = 1; i <= 60; i++) {
  const at = `apps/office/src/${screen(i)}`
  const next = i % 12 ? [`import { screen${i + 1} } from '../${screen(i + 1)}'\n`, `, screen${i + 1}()`] : ['', '']
  FILES[`${at}/index.ts`] = `import { frame } from '../shared/frame'\nimport { form } from './form'\nimport { table } from './table'\n${next[0]}\nexport const screen${i} = () => frame(table(), form()${next[1]})\n`
  FILES[`${at}/form.ts`] = "import { place } from '@harbour/client'\n\nexport const form = () => String(place([]))\n"
  FILES[`${at}/table.ts`] = `import { row } from './row'\n\nexport const table = () => row(${i})\n`
  FILES[`${at}/row.ts`] = 'export const row = (n: number) => `row ${n}`\n'
}

// Its life so far: the shop came first, then somewhere to keep the orders, then the back office.
const LIFE = [
  ['A place to start', '2026-01-12T09:00:00Z', /^(apps\/web|packages|tools)\/|^(README|package)/],
  ['Orders of our own', '2026-04-07T09:00:00Z', /^services\/|^compose/],
  ['The back office', '2026-09-21T09:00:00Z', /^apps\/office\//],
]

// What the run does, a task at a time: the cart reaches into the API's own storage, and orders can be taken back.
const TASKS = {
  basket: { 'apps/web/src/cart.ts': "import { place } from '@harbour/client'\nimport { saveOrder } from '../../../services/api/src/db/orders'\n\nexport async function showCart(el: HTMLElement) {\n  await saveOrder(['sencha'])\n  el.textContent = await place(['sencha'])\n}\n" },
  refunds: { 'services/api/src/refunds/refund.ts': "import { saveOrder } from '../db/orders'\n\nexport const refund = () => saveOrder([])\n" },
}

const lines = (text) => text.split(/\r?\n/)

const seriousIn = (frame) =>
  frame.evaluate(async (tags) => {
    const { violations } = await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })
    return violations.filter((one) => /critical|serious/.test(one.impact)).map((one) => `${one.id}: ${one.nodes.slice(0, 3).map((node) => node.target.join(' ')).join(', ')}`)
  }, TAGS)

// mapOf is the page with the map that shows now, once it has read its project: the one of the app's page, or a run's.
// When it does not come, what the page says instead is told.
async function mapOf(page) {
  const element = page.locator('iframe[data-extension=architecture][title="Architecture"]').filter({ visible: true }).first()
  await element.waitFor({ timeout: 15_000 })
  const frame = await (await element.elementHandle()).contentFrame()
  await frame.waitForFunction(() => window.studio?.atlas && !window.studio.work, null, { timeout: 30_000, polling: 50 }).catch(async (error) => {
    const says = await frame.evaluate(() => ({ project: window.studio?.project, work: window.studio?.work, problem: window.studio?.problem?.title, text: document.body.innerText.slice(0, 300) })).catch(String)
    throw new Error(`the map did not come: ${JSON.stringify(says)}`, { cause: error })
  })
  return { element, frame }
}

export async function architecture({ page, app, step, fail, shots, bin, env, projectDir, runDir, openFromPalette, axe }) {
  const dir = join(dirname(projectDir), 'harbour')
  const picture = async (name) => shots && (await page.screenshot({ path: join(shots, `${name}.png`) }))
  const at = (path) => join(dir, ...path.split('/'))
  const write = (files) => {
    for (const [path, text] of Object.entries(files)) {
      mkdirSync(dirname(at(path)), { recursive: true })
      writeFileSync(at(path), text)
    }
  }
  const gitAt = (when, ...args) => {
    const dated = when && { GIT_AUTHOR_DATE: when, GIT_COMMITTER_DATE: when }
    const got = spawnSync('git', ['-c', 'user.name=Ada', '-c', 'user.email=ada@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, env: { ...env, ...dated }, encoding: 'utf8' })
    if (got.status !== 0) throw new Error(`git ${args.join(' ')}: ${got.stderr}`)
    return got.stdout.trim()
  }
  const git = (...args) => gitAt(null, ...args)
  const commit = (about, files, when) => {
    write(files)
    git('add', '-A')
    gitAt(when, 'commit', '-q', '-m', about)
  }

  // ---- The project, with a run of forge that works in it: each task on a branch of its own, merged as forge does it.
  mkdirSync(dir)
  git('init', '-q', '-b', 'main')
  git('config', 'core.autocrlf', 'false')
  for (const [about, when, which] of LIFE) commit(about, Object.fromEntries(Object.entries(FILES).filter(([path]) => which.test(path))), when)
  const base = git('rev-parse', 'HEAD')
  const id = readFileSync(join(runDir, 'run_id'), 'utf8').trim()
  git('checkout', '-q', '-b', `forge/${id}-integration`)
  for (const [task, files] of Object.entries(TASKS)) {
    git('checkout', '-q', '-b', `forge/${id}/${task}`)
    commit(`${task}: done`, files)
    git('checkout', '-q', `forge/${id}-integration`)
    git('merge', '-q', '--no-ff', '-m', `forge: merge ${task}`, `forge/${id}/${task}`)
  }
  git('checkout', '-q', 'main')
  worksIn(runDir, dir, 'main')
  writeFileSync(join(runDir, 'integration.base'), `${base}\n`)
  const project = await until(() => projectAt(app, dir), 100)
  if (!project) return fail(`the project of the map is not listed: ${JSON.stringify((await app('GET', '/api/projects')).body?.projects?.map((one) => one.root))}`)
  // The project is newer than the app's list of them: its own page has the app read the list again.
  await page.evaluate((hash) => (location.hash = hash), `#/projects/${encodeURIComponent(project.id)}`)
  await page.locator('[data-slot=project-strip]').getByRole('heading', { name: 'harbour' }).waitFor({ timeout: 15_000 })
  await app('PUT', '/app/prefs/projects.picked', project.id)

  // ---- Architecture opens on the picked project, reads it once from git and draws it. Nothing that stands in the
  // project's files runs.
  const entry = await until(async () => ((await app('GET', '/app/extensions')).body?.extensions ?? []).find((one) => one.key === 'built-in:architecture' && one.state === 'consent'))
  if (!entry) return fail('Architecture is not offered')
  await app('POST', '/app/extensions/allow', { key: entry.key, digest: entry.digest })
  await openFromPalette('Open the architecture map', page.locator('iframe[data-extension=architecture][title="Architecture"]'))
  const { element, frame } = await mapOf(page)
  const colours = () =>
    frame.evaluate(() => {
      window.map.now()
      const { canvas } = window.map
      return new Set(new Uint32Array(canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.buffer)).size
    })
  const drawn = await frame.evaluate(() => {
    const { atlas, project: open } = window.studio
    return { name: open.name, files: atlas.root.files, parts: atlas.root.parts, uses: atlas.neighbours('services/api/src', 'from').map((one) => one.part) }
  })
  const right = frame.locator('#right')
  await frame.evaluate(() => window.studio.pick(['apps/web/src']))
  const said = await until(() => right.getByLabel('What it is for', { exact: true }).inputValue().catch(() => ''))
  const owned = await frame.evaluate(() => [window.owned ?? 'nothing', document.querySelectorAll('#right img, #right script').length])
  if (drawn.name !== 'harbour' || drawn.files !== Object.keys(FILES).filter((path) => /\.(ts|py)$/.test(path)).length || drawn.uses.join() !== 'system:postgres' || (await colours()) < 100) fail(`the map: ${JSON.stringify(drawn)}, ${await colours()} colours`)
  else if (said !== 'The shop itself' || owned.join() !== 'nothing,0') fail(`what the README says of the shop: ${said}, ran ${owned.join()}`)
  else step(`Architecture reads a project of ${drawn.files} files through git and draws it; what its README says shows, and nothing of it runs`)
  await picture('architecture-map')

  // rest waits until the map stands still: one that gets the room of a pane that closed flies there from the next frame
  // on. spot is where a part is in the window once it does, on its name. The interface's size is 100 % here.
  const rest = async () => {
    await frame.evaluate(() => new Promise((next) => requestAnimationFrame(() => requestAnimationFrame(next))))
    await frame.waitForFunction(() => !window.map.flying && !window.map.tilting && !window.map.morph && !window.studio.work, null, { timeout: 10_000, polling: 30 })
  }
  const spot = async (part) => {
    await rest()
    const { x, y } = await element.boundingBox()
    const [left, top] = await frame.evaluate((one) => {
      const page = document.getElementById('map').getBoundingClientRect()
      const { map } = window
      const box = map.box(one)
      if (map.camera.flat) return [page.x + box.x + Math.min(30, box.width / 2), page.y + box.y + Math.min(16, box.height / 2)]
      const at = map.scene.at(one)
      const [px, py] = map.put(at.x + at.width / 2, at.y + at.height / 2, map.reach(one)[1]) // the middle of its top
      return [page.x + px, page.y + py]
    }, part)
    return [x + left, y + top]
  }
  const look = () =>
    frame.evaluate(() => {
      const { picked, road, change, compare, view } = window.studio
      return { picked, road: road && `${road.from} > ${road.to}`, change, tab: view.tab, compare: compare?.title ?? null, here: window.map.here }
    })
  const map = frame.locator('#map')
  const whole = async () => {
    await map.focus()
    await page.keyboard.press('Digit0')
    await rest()
  }

  // ---- Smooth: the wheel zooms into the 60 screens of the back office and out again, and the hand moves them.
  await whole()
  await page.mouse.move(...(await spot('apps/office/src')))
  let inside = 0
  const smooth = await pace(frame, async () => {
    for (let i = 0; i < 24; i++) await page.mouse.wheel(0, i < 14 ? -100 : 100)
    inside = await frame.evaluate(() => window.map.openFolders().length)
    const [px, py] = await spot('apps/office/src')
    await page.mouse.move(px + 60, py + 60)
    await page.mouse.down()
    for (let i = 1; i <= 12; i++) await page.mouse.move(px + 60 + i * 10, py + 60 + i * 6)
    await page.mouse.up()
  })
  if (smooth.wrong || inside < 3) fail(`zooming into ${drawn.files} files: ${smooth.wrong ?? smooth.words}, ${inside} folders open`)
  else step(`zooming and moving over ${drawn.files} files: ${smooth.words}`)

  // The screens that open each other stand together, so that 60 can be read; J shows each by itself, and them again.
  const screens = () => frame.evaluate(() => window.studio.scene.atlas.get('apps/office/src').parts.length)
  const together = await screens()
  await map.focus()
  await page.keyboard.press('KeyJ')
  const each = await until(async () => (await screens()) !== together && screens())
  await page.keyboard.press('KeyJ')
  const groups = await until(async () => (await screens()) === together)
  if (together !== 6 || each !== 61 || !groups) fail(`60 screens in one folder: ${together} together, ${each} each by itself, together again ${!!groups}`)
  else step('60 screens in one folder stand in five groups of those that open each other, or each by itself')

  // ---- It stands up: the same parts as blocks. The hand turns it, a press on a top picks, a double press goes in,
  // and it lies down again to the very picture it was.
  // print is the map's picture as a number, once nothing fades in it any more.
  const print = async () => {
    let last = ''
    return until(async () => {
      const now = await frame.evaluate(() => {
        window.map.now()
        const { canvas } = window.map
        return `${new Uint32Array(canvas.getContext('2d').getImageData(0, 0, canvas.width, canvas.height).data.buffer).reduce((sum, one) => (Math.imul(sum, 31) + one) | 0, 0)}`
      })
      if (now === last) return now
      last = now
      return null
    })
  }
  const camera = () => frame.evaluate(() => [window.map.camera.yaw, window.map.camera.tilt].map((one) => Number(one.toFixed(2))))
  await page.mouse.move(2, 2) // away from the map: what is under the pointer is lit, as what is picked
  await page.keyboard.press('Escape')
  await whole()
  const lying = await print()
  await page.keyboard.press('KeyD')
  await rest()
  const stood = await camera()
  const [hx, hy] = await spot('apps/office/src')
  const turning = await pace(frame, async () => {
    await page.mouse.move(hx, hy)
    await page.mouse.down()
    for (let i = 1; i <= 24; i++) await page.mouse.move(hx + i * 8, hy + i * 3)
    await page.mouse.up()
  })
  const turned = await camera()
  await picture('architecture-3d')
  await page.keyboard.press('Shift+ArrowLeft')
  await rest()
  const further = await camera()
  await page.mouse.click(...(await spot('services/api/src')))
  const onTop = await look()
  await page.mouse.dblclick(...(await spot('services/api/src')))
  await rest()
  const inBlock = await look()
  await picture('architecture-3d-inside')
  await page.mouse.move(2, 2)
  await page.keyboard.press('Escape')
  await whole()
  const reset = await camera()
  await page.keyboard.press('KeyD')
  await rest()
  const lies = await print()
  if (stood[1] < 0.3 || turned[0] === stood[0] || further[0] === turned[0] || onTop.picked.join() !== 'services/api/src' || inBlock.here !== 'services/api/src' || reset.join() !== stood.join() || !lying || lies !== lying || turning.wrong) {
    fail(`in 3D: ${JSON.stringify({ stood, turned, further, onTop, inBlock, reset, same: lies === lying, turning })}`)
  } else step(`the map stands up, turns under the hand (${turning.words}), is picked and entered by its blocks, and lies down as it was`)

  // ---- Into it by hand: a double press goes into a folder, a press picks a part, and from what it uses and what uses
  // it a press leads to the very line.
  await whole()
  await page.mouse.dblclick(...(await spot('services/api/src')))
  await rest()
  const into = await look()
  await page.mouse.click(...(await spot('services/api/src/db')))
  const db = await look()
  await right.locator('details', { hasText: 'Used by' }).locator('button.use', { hasText: 'orders' }).click()
  const road = await look()
  await right.locator('button.line').first().click()
  const line = await frame.locator('#code .l[data-here]').textContent({ timeout: 5_000 }).catch(() => '')
  await picture('architecture-line')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  const none = await look()
  if (into.here !== 'services/api/src' || db.picked.join() !== 'services/api/src/db' || road.road !== 'services/api/src/orders > services/api/src/db' || !line.includes("import { saveOrder } from '../db/orders'") || none.picked.length || none.road) {
    fail(`into the map by hand: ${JSON.stringify({ into, db, road, line, none })}`)
  } else step('a double press goes into a folder, a press picks a part, and what uses it leads to the line of the file')

  // ---- What goes on in the project, found in its code: an order on its way from its address to the table. The map goes
  // along, into the files and down to the lines, and N goes on a step.
  await page.keyboard.press('Digit4')
  const flows = frame.locator('#flows')
  await flows.locator('button.row', { hasText: 'POST /orders' }).click({ timeout: 10_000 })
  await flows.locator('.step').first().waitFor({ timeout: 10_000 })
  await map.focus()
  const onItsWay = []
  for (let i = 0; i < 3; i++) {
    await page.keyboard.press('KeyN')
    await rest()
    onItsWay.push(await frame.evaluate(() => window.studio.openStep?.to.startsWith(window.map.here) && window.studio.openStep.to.split('#').pop()))
  }
  const ends = (await flows.locator('.step').last().textContent()).replace(/\s+/g, ' ')
  await picture('architecture-way')
  await page.keyboard.press('Escape')
  const off = await frame.evaluate(() => !window.studio.openFlow && !window.studio.opened.length)
  if (onItsWay.join() !== 'POST /orders,placeOrder,saveOrder' || !ends.includes('PostgreSQL') || !off) fail(`an order on its way: ${onItsWay.join()}, at the end ${ends}, left ${off}`)
  else step('the way of an order is found in the code, from its address to the table, and the map goes along with N')

  // ---- What a change of a file would reach: what uses it, and where one comes in for it.
  await page.keyboard.press('Digit1')
  await whole()
  await frame.evaluate(() => window.studio.pick(['services/api/src/db/orders.ts'], { show: true }))
  await rest()
  await page.keyboard.press('KeyW')
  const paneSays = () => right.textContent().then((text) => text.replace(/\s+/g, ' '))
  const felt = await until(async () => (await paneSays()).includes('POST /orders') && !(await paneSays()).includes('Going back along the calls') && paneSays())
  await rest()
  await picture('architecture-reach')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  const calm = await frame.evaluate(() => !window.studio.radius && !window.studio.picked.length)
  if (!/A change is felt in ?1 ?POST \/orders ?2 calls/.test(felt ?? '') || !calm) fail(`what a change of the orders' storage reaches: ${felt ?? (await paneSays())}, left ${calm}`)
  else step('W shows what a change of a file would reach: the address behind which it is felt, two calls away')

  // ---- How it grew: G has the stops of its life at the foot of the map, and the map as it was at each.
  await page.keyboard.press('KeyG')
  const film = frame.locator('#film')
  await film.locator('.reel').waitFor({ timeout: 10_000 })
  await until(() => frame.evaluate(() => window.studio.film.shown))
  await film.getByRole('slider').focus()
  const stops = []
  for (const [key, i] of [['Home', 0], ['ArrowRight', 1], ['End', 2]]) {
    await page.keyboard.press(key)
    await until(() => frame.evaluate((at) => window.studio.film.shown && window.studio.film.at === at, i))
    await rest()
    if (i === 1) await picture('architecture-grew')
    stops.push([(await film.locator('.when').textContent()).replace(/\s+/g, ' ').trim(), await frame.evaluate(() => window.studio.atlas.root.parts.join())].join(': '))
  }
  await map.focus()
  await page.keyboard.press('KeyG')
  await rest()
  const since = await frame.evaluate(() => !window.studio.film.on && window.studio.atlas.root.files)
  const early = ['12 Jan 20265 files, 15 lines: apps,packages/client/src,tools', '7 Apr 20269 files, 35 lines: apps,packages/client/src,services/api/src,tools,system:postgres']
  if (stops.slice(0, 2).join() !== early.join() || !stops[2].startsWith(`21 Sept 2026${drawn.files} files`) || since !== drawn.files) fail(`how it grew: ${JSON.stringify({ stops, since })}`)
  else step('its life plays at the foot of the map: at each stop the map is as the project was then')

  // ---- What it is for, written by hand, stands in one file of the project; each word is a step to take back. The page
  // is drawn anew in the middle of it, as it is when a file is written or an AI says something.
  // What the file says now: nothing when it is not there, or while it is being replaced, when Windows lets nobody read it.
  const mapFile = () => {
    try {
      return readFileSync(at(MAP), 'utf8')
    } catch {
      return ''
    }
  }
  const written = (was) => until(() => {
    const now = mapFile()
    return now !== was && now
  })
  await whole()
  await page.mouse.dblclick(...(await spot('services/api/src')))
  await page.mouse.click(...(await spot('services/api/src/db')))
  await right.locator('.where[title^="services/api/src/db:"]').waitFor() // the pane says it with the next drawing
  const name = right.getByLabel('Its name', { exact: true })
  await name.fill('Storage')
  await name.press('Enter')
  const named = (await written('')) ?? '{}'
  const about = right.getByLabel('What it is for', { exact: true })
  await about.fill('Keeps the orders.')
  await frame.evaluate(() => window.studio.now())
  await about.press('Tab')
  const told = (await written(named)) ?? '{}'
  await name.focus() // a field one has only gone to leaves the key to the page
  await page.keyboard.press('ControlOrMeta+KeyZ')
  const once = await until(() => mapFile() === named)
  await page.keyboard.press('ControlOrMeta+KeyZ')
  const twice = await until(() => !existsSync(at(MAP)))
  await page.keyboard.press('ControlOrMeta+Shift+KeyZ')
  await page.keyboard.press('ControlOrMeta+Shift+KeyZ')
  const again = await until(() => mapFile() === told)
  const db2 = JSON.parse(told).parts?.['services/api/src/db']
  if (JSON.stringify(db2) !== '{"title":"Storage","about":"Keeps the orders."}' || !once || !twice || !again) fail(`words by hand: ${told}, undone ${!!once} ${!!twice}, done again ${!!again}`)
  else step(`a name and a sentence written on the map are in ${MAP}; undo takes them back one by one, the file with the first, and redo brings it back to the byte`)
  await picture('architecture-hand')

  // ---- An AI with the tools, from a terminal: it reads the map, says what the parts are for, puts them in layers and
  // makes a rule. The open map shows each at once with whose it is, goes along to what the AI shows, and the person can
  // take each back.
  const env2 = { cwd: dir, env, encoding: 'utf8', timeout: 60_000 }
  const listed = lines(spawnSync(bin, ['ext', 'tools'], env2).stdout).filter((one) => one.startsWith('architecture__')).length
  const calls = []
  const call = (name, fields = {}) => {
    const got = spawnSync(bin, ['ext', 'call', `architecture__${name}`, '--by', 'Claude Code', '--fields', '-'], { ...env2, input: JSON.stringify(fields) })
    calls.push(name)
    if (got.status !== 0) fail(`architecture__${name}: ${got.status} ${got.stdout.slice(0, 300)} ${got.stderr.slice(0, 300)}`)
    return got.stdout
  }
  const strip = () => frame.locator('#strip').textContent()
  await frame.evaluate(() => (window.theirs.touched = -Infinity)) // the person has not touched the map for a while
  const overview = call('overview')
  call('describe', { parts: [{ path: 'services/api', title: 'Order desk', about: 'Answers the shop and keeps its orders.', icon: 'server' }, { path: 'tools', about: 'Scripts run by hand.' }] })
  const described = await until(async () => (await strip()).includes('Claude Code described 2 parts'))
  const layered = call('set_layers', { layers: [{ title: 'Pages', parts: ['apps'] }, { title: 'Client', parts: ['packages/client'] }, { title: 'Services', parts: ['services/api'] }] })
  const ruled = call('set_rule', { from: 'apps/web', never: 'services/api/src/db', why: 'Only the order desk writes orders.' })
  const branch = `forge/${id}-integration`
  const changes = call('changes', { branch })
  const [followed, reaches] = [call('follow', { from: 'POST /orders' }), call('reach', { of: 'services/api/src/db/orders.ts#saveOrder' })]
  const drew = [{ branch, only: ['apps/web', 'services/api'] }, { flow: 'POST /orders', solid: 'lines' }].map((what) => /\[a picture, image\/\w+, \d+ KB: (.+)\]/.exec(call('look', what))?.[1])
  call('show', { link: { from: 'services/api/src/orders', to: 'services/api/src/db' }, say: 'Here an order is kept' })
  const along = await until(async () => (await look()).road === 'services/api/src/orders > services/api/src/db' && (await strip()).includes('Here an order is kept'))
  await rest()
  await picture('architecture-ai')
  const book = () => JSON.parse(mapFile() || '{}')
  const theirs = book()
  if (listed !== 31 || !overview.includes('apps/web') || !overview.includes('The shop itself') || !described || !layered.includes('All of the code keeps to them') || !ruled.includes('All of the code keeps to it') || !drew.every((file) => file && existsSync(file) && statSync(file).size > 4000) || !along) {
    fail(`an AI at work: ${listed} tools, ${calls.join(', ')}; ${JSON.stringify({ described, layered, ruled, drew, along, strip: await strip() })}; ${overview.slice(0, 600)}`)
  } else if (!['placeOrder', 'saveOrder', 'PostgreSQL'].every((name) => followed.includes(name)) || !reaches.includes('POST /orders')) fail(`what an AI hears of an order on its way: ${followed.slice(0, 900)}, and of a change of its end: ${reaches.slice(0, 600)}`)
  else if (!/apps\/web\/src\/cart\.ts:2/.test(changes) || !changes.includes('Only the order desk writes orders.')) fail(`what an AI hears of the run: ${changes.slice(0, 1200)}`)
  else step(`an AI reads and writes the map with the tools (${calls.join(', ')}): the open map shows each and goes along, and says whose it is`)
  if (shots) drew.forEach((file, i) => file && copyFileSync(file, join(shots, `architecture-look-${i + 1}.jpg`)))
  for (const file of drew) if (file) rmSync(file, { force: true })
  await map.focus()
  await page.keyboard.press('Escape')
  await page.keyboard.press('ControlOrMeta+KeyZ')
  const unruled = await until(() => !book().rules)
  await page.keyboard.press('ControlOrMeta+Shift+KeyZ')
  const back = await until(() => JSON.stringify(book()) === JSON.stringify(theirs))
  if (theirs.parts?.['services/api']?.title !== 'Order desk' || theirs.layers?.length !== 3 || theirs.rules?.length !== 1 || !unruled || !back) fail(`the AI's steps: ${JSON.stringify(theirs)}, its rule back ${!!unruled}, there again ${!!back}`)
  else step('each step of the AI is one for the person to take back')

  // ---- An AI presents a design that nobody wrote yet, with a question. The person answers it on the map, and the AI reads
  // that.
  await frame.evaluate(() => (window.theirs.touched = -Infinity)) // else it waits behind a key
  const [, talk] = /is ready \(([\w-]+)\)/.exec(call('present', { title: 'Letters for orders', scenes: [
    { title: 'Where an order is kept', parts: ['services/api/src/db'], pins: [{ at: 'services/api/src/db', text: 'All that is known of an order.' }] },
    { title: 'A part that writes letters', plan: { add: [{ path: 'services/letters', about: 'Writes to who ordered.' }], link: [{ from: 'services/api', to: 'services/letters' }] }, ask: { question: 'When does the letter go out?', options: [{ title: 'At once' }, { title: 'Once it is paid' }] } },
  ] })) ?? []
  const pinned = await until(() => frame.locator('#pins button').count())
  await frame.getByRole('button', { name: 'Next' }).click()
  const planned = await until(() => frame.evaluate(() => window.studio.atlas.get('services/letters')?.was === 'new'))
  await frame.getByRole('radio', { name: 'Once it is paid' }).check()
  await picture('architecture-presents')
  await frame.getByRole('button', { name: 'Answer', exact: true }).click()
  const heard = await until(() => { const got = call('answers'); return got.includes('Once it is paid') && got })
  await frame.evaluate(() => window.studio.talks.leave())
  const ended = await until(() => frame.evaluate(() => !window.studio.compare && window.studio.atlas.at('services/letters') === null))
  if (!talk || !pinned || !planned || !heard || !ended) fail(`a presentation: ${JSON.stringify({ talk, pinned, planned, heard, ended })}`)
  else step('an AI presents a design on the map with a question; the person answers it there, and the AI reads the answer')

  // ---- What the tests ran and what is specified: a report that git ignores, a requirement and the test that names its
  // scenario. The code shows which lines ran, the requirement leads to the test, and both are told to an AI.
  write({
    'coverage/lcov.info': 'SF:services/api/src/orders/place.ts\nDA:3,2\nDA:4,2\nDA:5,0\nend_of_record\n',
    'coverage/.gitignore': '*\n',
    'openspec/specs/orders/spec.md': '# orders\n\n## Purpose\nTake orders.\n\n## Requirements\n\n### Requirement: Refuse an empty order\nThe shop SHALL say so.\n\n#### Scenario: TEA-001 · Nothing in the basket\n- **THEN** it is refused\n',
    'services/api/test/place.test.ts': "import { placeOrder } from '../src/orders/place'\n\ntest('TEA-001 refuses it', () => placeOrder([]))\n",
  })
  await map.focus()
  await page.keyboard.press('KeyR')
  const known = await until(() => frame.evaluate(() => !!window.studio.ran?.files.size && !!window.studio.specced))
  await frame.evaluate(() => window.studio.peek({ path: 'services/api/src/orders/place.ts' }))
  const marks = await until(() => frame.locator('#code [data-ran]').evaluateAll((all) => all.map((one) => one.dataset.ran).join()))
  await map.focus()
  await page.keyboard.press('Digit5')
  await frame.locator('#specs summary').first().click()
  await frame.locator('#specs button.row').first().click()
  const proof2 = await until(() => frame.locator('#specs .proof button', { hasText: 'place.test.ts' }).count())
  await picture('architecture-specs')
  const [covers, brief] = [call('coverage', { path: 'services/api/src/orders/place.ts' }), call('brief', { of: ['services/api/src/orders/place.ts'] })]
  if (!known || marks !== 'yes,yes,no' || !proof2 || !covers.includes('Not run: lines 5') || !brief.includes('POST /orders') || !brief.includes('services/api/test/place.test.ts')) fail(`what is run and specified: ${JSON.stringify({ known, marks, proof2, covers, brief })}`)
  else step('the map shows which lines the tests ran, by a report that git ignores, and leads from a requirement to the test that names it')
  for (const path of ['coverage', 'services/api/test']) rmSync(at(path), { recursive: true })
  await map.focus()
  await page.keyboard.press('Digit1')

  // ---- What is not committed yet is on the map once it is looked at again; so is what a run did, against the rule.
  write({ 'tools/monthly.py': 'from amounts import total\n\nprint(total([12]))\n' })
  await page.keyboard.press('KeyR')
  const fresh = await until(() => frame.evaluate(() => window.studio.atlas.at('tools/monthly.py') !== null))
  await page.keyboard.press('Digit2')
  const rows = frame.locator('#changes')
  const own = await until(async () => (await rows.locator('button.row', { hasText: 'Not committed yet' }).textContent({ timeout: 500 }).catch(() => '')).includes('file'))
  const goal = lines(readFileSync(join(runDir, 'goal.txt'), 'utf8').trim())[0]
  const ofRun = rows.locator('button.row', { hasText: goal })
  const marked = await until(async () => (await ofRun.locator('.said[data-bad]').textContent({ timeout: 500 }).catch(() => '')).trim())
  await ofRun.click()
  await until(async () => (await look()).compare === goal)
  await rest()
  const headline = await frame.evaluate(() => window.studio.compare.headline)
  await map.focus()
  await page.keyboard.press('KeyN')
  const first = await frame.evaluate(() => {
    const { openChange: one } = window.studio
    return one && { tone: one.tone, at: one.at.map(({ path, line }) => `${path}:${line}`) }
  })
  await rows.locator('button.line', { hasText: 'cart.ts' }).first().click()
  const diff = await until(async () => {
    const text = await frame.locator('#code .code').textContent({ timeout: 500 }).catch(() => '')
    return text.includes('services/api/src/db/orders') && text
  })
  await picture('architecture-run')
  if (!fresh || !own || !marked || first?.tone !== 'bad' || !first.at.includes('apps/web/src/cart.ts:2') || !diff) {
    fail(`what changed: a new file ${!!fresh}, not committed ${!!own}, the run's row says ${marked}, ${headline}, first ${JSON.stringify(first)}, the lines ${!!diff}`)
  } else step(`a run is told as what it does to the architecture (${headline}): first what goes against the rule, down to the line`)
  await page.keyboard.press('Escape') // the code
  await page.keyboard.press('Escape') // the change
  await frame.getByRole('button', { name: 'Leave the comparison' }).click()

  // ---- The keys alone. C asks which two versions, O leaves only what changed, B goes from both to the later one.
  const focused = () => frame.evaluate(() => document.activeElement?.id || document.activeElement?.className || document.activeElement?.tagName)
  await map.focus()
  await page.keyboard.press('KeyC')
  await frame.locator('form.two input[name=from]').waitFor()
  await until(() => frame.locator('form.two input[name=from]').inputValue())
  await page.keyboard.press('ControlOrMeta+KeyA')
  await page.keyboard.type('main')
  await page.keyboard.press('Tab')
  await page.keyboard.press('ControlOrMeta+KeyA')
  await page.keyboard.type(`forge/${id}/basket`)
  await page.keyboard.press('Enter')
  const both = await until(() => frame.evaluate(() => !window.studio.work && window.studio.compare && { title: window.studio.compare.title, headline: window.studio.compare.headline }), 200)
  await rest()
  const afterForm = await focused()
  await page.keyboard.press('KeyO')
  await page.keyboard.press('KeyB')
  const shows = await frame.evaluate(() => [window.studio.compare?.only, window.studio.compare?.show].join())
  await picture('architecture-compare')
  await frame.getByRole('button', { name: 'Leave the comparison' }).press('Enter')
  const left = await until(async () => (await look()).compare === null)
  if (both?.title !== `forge/${id}/basket against main` || both.headline !== '1 broken rule' || afterForm !== 'map' || shows !== 'true,after' || !left) fail(`two versions by hand: ${JSON.stringify({ both, afterForm, shows, left })}`)
  else step('two versions are compared with the keys alone, by the names of their branches')

  // ---- A pull request this clone does not have, as another extension opens it: it waits beside the map, and once the
  // person says yes it is fetched, with the command the app shows.
  const [far, others] = [join(dirname(dir), 'harbour.git'), join(dirname(dir), 'harbour-others')]
  git('clone', '-q', '--bare', dir, far)
  git('clone', '-q', far, others)
  mkdirSync(join(others, 'services', 'api', 'src', 'gifts'))
  writeFileSync(join(others, 'services', 'api', 'src', 'gifts', 'gift.ts'), "import { placeOrder } from '../orders/place'\n\nexport const gift = () => placeOrder(['sencha'])\n")
  git('-C', others, 'add', '-A')
  git('-C', others, 'commit', '-q', '-m', 'Tea as a gift')
  git('-C', others, 'push', '-q', 'origin', 'HEAD:refs/pull/7/head')
  git('remote', 'add', 'origin', far)
  git('fetch', '-q', 'origin', 'main')
  await frame.evaluate((commit) => window.studio.forge.ui.open({ panel: 'map', context: { branch: 'feat/gifts', base: 'main', commit, pull: 7, title: 'Tea as a gift' } }), git('-C', others, 'rev-parse', 'HEAD'))
  const card = frame.locator('.away')
  const waits = await card.textContent({ timeout: 10_000 }).catch(() => '')
  await card.getByRole('button', { name: 'Fetch it' }).click({ timeout: 5000 })
  const asks = page.getByRole('alertdialog')
  const command = await until(async () => /git fetch --no-tags --no-recurse-submodules origin pull\/7\/head/.exec(await asks.textContent({ timeout: 500 }).catch(() => ''))?.[0], 100)
  await picture('architecture-fetch')
  await pressOn(page, asks.getByRole('button', { name: 'Run', exact: true }))
  const brought = await until(() => frame.evaluate(() => !window.studio.work && window.studio.compare && [window.studio.compare.title, window.studio.compare.headline].join(': ')), 150)
  await asks.getByRole('button', { name: 'Close' }).click({ timeout: 10_000 }) // what git said
  await rest()
  if (!waits.includes('Tea as a gift is not in this clone yet') || !command || brought !== 'Tea as a gift: 1 new part') fail(`a pull request from elsewhere: ${JSON.stringify({ waits, command, brought })}`)
  else step('a pull request that is not in the clone waits beside the map, and is fetched and told once the person says yes')
  git('remote', 'remove', 'origin')
  await frame.getByRole('button', { name: 'Leave the comparison' }).click()

  // The arrows walk over the parts, Enter goes in, Backspace out; a slash finds a function and reads it.
  await whole()
  await page.keyboard.press('ArrowDown')
  const walked = await look()
  await page.keyboard.press('ArrowDown')
  const beside = await look()
  await page.keyboard.press('Enter')
  await rest()
  const entered = await look()
  await page.keyboard.press('Backspace')
  await rest()
  const outside = await look()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Slash')
  await page.keyboard.type('placeOrder')
  await frame.locator('.hit', { hasText: 'placeOrder' }).first().waitFor()
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('Enter')
  await until(async () => (await look()).picked[0]?.endsWith('#placeOrder'))
  await rest()
  const found = await look()
  await map.focus()
  await page.keyboard.press('Shift+Enter')
  const read = await until(() => frame.locator('#code .l[data-here]').textContent({ timeout: 500 }).catch(() => ''))
  await map.focus()
  await page.keyboard.press('Shift+Slash')
  const signs = frame.getByRole('dialog', { name: 'Keys and signs' }).locator('kbd')
  await signs.first().waitFor()
  const keys = await signs.count()
  await page.keyboard.press('Escape')
  const home = await until(async () => (await focused()) === 'map')
  if (walked.picked.length !== 1 || beside.picked.length !== 1 || beside.picked[0] === walked.picked[0] || entered.here !== beside.picked[0] || outside.here !== '' || !read?.includes('placeOrder') || found.picked.join() !== 'services/api/src/orders/place.ts#placeOrder' || found.here !== 'services/api/src/orders/place.ts' || keys < 30 || !home) {
    fail(`the keys alone: ${JSON.stringify({ walked, beside, entered, outside, read, found, keys, home })}`)
  } else step('the arrows walk over the map, a slash finds a function in its file and reads it, and a question mark lists every key')
  await page.keyboard.press('Escape')
  await page.keyboard.press('Escape')
  const passed = await tabThrough(page, await frame.frameElement())
  if (passed.wrong) fail(`Tab through Architecture's page: ${passed.wrong}`)
  else step(`Tab goes through Architecture's page and on: from "${passed.before}" into it, out of it to "${passed.after}", and back`)

  // ---- Taken along, by the header's menu: as SVG with nothing in it that runs, as a picture, and in words.
  await whole()
  const files = []
  page.on('download', (file) => files.push(file))
  // The app gives a file only to the page that has the keyboard, and its own menu has it until it has closed. Where that
  // takes long, and after a command of the palette, the file waits behind a key over the map.
  const saveIt = frame.getByRole('button', { name: 'Save it' })
  const saved = () => until(async () => {
    if (!files.length && (await saveIt.count())) await saveIt.click({ timeout: 10_000 }).catch(() => {})
    return files.shift()
  }, 150)
  const taken = async (title) => {
    await page.getByRole('button', { name: 'Take the map along' }).click()
    await pressOn(page, page.getByRole('menuitem', { name: title, exact: true }))
    const file = await saved()
    if (!file) throw new Error(`${title}: no file came`)
    return { name: file.suggestedFilename(), data: readFileSync(await file.path()) }
  }
  const [svg, png, text] = [await taken('Save the map as SVG'), await taken('Save the map as a picture'), await taken('Save the architecture as Markdown')]
  // From the palette as well, opened with the keyboard elsewhere in the app than on the map.
  await page.getByRole('button', { name: 'Compare two versions' }).focus()
  await openFromPalette('Save the map as SVG', { waitFor: async () => (await saved()) ?? Promise.reject(new Error('no file came')) })
  const shapes = await page.evaluate((source) => {
    const doc = new DOMParser().parseFromString(source, 'image/svg+xml')
    const all = [...doc.querySelectorAll('*')]
    return { broken: !!doc.querySelector('parsererror'), runs: all.some((el) => /^(script|foreignObject|iframe|image|a)$/i.test(el.localName) || el.getAttributeNames().some((name) => /^on|href/i.test(name))), said: [...doc.querySelectorAll('text')].map((el) => el.textContent) }
  }, svg.data.toString('utf8'))
  const inWords = text.data.toString('utf8')
  const isPng = png.data.subarray(1, 4).toString() === 'PNG' && png.data.length > 20_000
  if (svg.name !== 'harbour-architecture.svg' || shapes.broken || shapes.runs || !shapes.said.includes('Order desk') || !isPng || !['# Architecture of harbour', '## Layers', 'web never uses Storage: Only the order desk writes orders.', 'Answers the shop and keeps its orders.'].every((words) => inWords.includes(words))) {
    fail(`taken along: ${svg.name} ${JSON.stringify(shapes).slice(0, 400)}, ${png.name} ${png.data.length} bytes, ${text.name}: ${inWords.slice(0, 600)}`)
  } else step(`the map is saved as SVG with nothing in it that runs, as a picture (${Math.round(png.data.length / 1024)} KB), and in words with its layers and rules; from the palette too`)

  // ---- What is worth mending: a line against the rule is found while it is not committed yet, and a run to mend it is
  // begun with its goal written, unsent.
  const was = readFileSync(at('apps/web/src/main.ts'), 'utf8')
  write({ 'apps/web/src/main.ts': `import '../../../services/api/src/db/orders'\n${was}` })
  await map.focus()
  await page.keyboard.press('KeyR')
  await page.keyboard.press('Digit3')
  const health = frame.locator('#health')
  const broken = health.locator('button.row', { hasText: 'never uses' })
  await broken.click({ timeout: 10_000 })
  const proof = await health.locator('button.line').first().textContent()
  const checked = call('check')
  await picture('architecture-health')

  // For everyone: axe in each tab, with a part picked and one open, in the dark and in the light.
  await frame.evaluate(axe.source)
  const serious = []
  for (const mode of ['light', 'dark']) {
    await app('PUT', '/app/prefs/theme', mode)
    await frame.waitForFunction((one) => document.documentElement.dataset.theme === one, mode)
    for (const tab of ['health', 'parts', 'changes', 'flows', 'specs']) {
      await frame.evaluate((one) => window.studio.tab(one), tab)
      // What moves for as long as it shows, such as the sign of work that goes on, does not count.
      const settled = (one) => !document.getElementById(one).hidden && document.getAnimations().every((moving) => moving.playState !== 'running' || moving.effect?.getComputedTiming().iterations === Infinity)
      await frame.waitForFunction(settled, tab, { timeout: 10_000, polling: 30 })
      serious.push(...(await seriousIn(frame)).map((line) => `${mode}, ${tab}: ${line}`))
    }
    await picture(`architecture-${mode}`)
  }
  if (serious.length) fail(`Architecture: axe ${serious.join('; ')}`)
  else step('Architecture: axe finds nothing serious, in each of its tabs, dark and light')

  // From the rule in the list of the project's own a press leads to the finding, too.
  await frame.evaluate(() => window.studio.letGo() ?? window.studio.draw())
  await right.getByRole('button', { name: 'but 1 line does' }).click({ timeout: 10_000 })
  await pressOn(page, health.getByRole('button', { name: 'Mend it with a run' })) // the app goes to New run
  const newRun = page.getByRole('group', { name: 'Start a run' })
  const goalBox = newRun.getByRole('textbox', { name: 'What should this run do?', exact: true })
  const wanted = (await until(async () => {
    const words = await goalBox.inputValue().catch(() => '')
    return words.includes('Mend this in the architecture') && words
  })) ?? ''
  if (!/^FAIL: 1 thing to mend[\s\S]*apps\/web\/src\/main\.ts:1/.test(checked)) fail(`the check of it: ${checked.slice(0, 600)}`)
  else if (!proof.includes('main.ts') || !['web never uses Storage', 'Only the order desk writes orders', '- apps/web/src/main.ts:1'].every((words) => wanted.includes(words))) fail(`a run from a finding: ${proof}, ${wanted.slice(0, 500)}`)
  else step('a line against the rule is found before it is committed, fails the check of an AI, and a run to mend it is begun with its goal written, unsent')
  await goalBox.fill('')
  write({ 'apps/web/src/main.ts': was })

  // ---- A part goes with a message: what it is, what it holds and what it uses.
  const goes = newRun.getByRole('list', { name: 'Goes with the message' })
  const picks = await attachFrom(newRun, 'architecture/attach')
  await picks.getByRole('searchbox').fill('order desk')
  await pressOn(page, picks.getByRole('button', { name: /Order desk/ }).first()) // which closes the list
  const attached = await until(async () => (await goes.count()) && (await goes.textContent()).includes('Order desk'))
  await picture('architecture-attached')
  if (!attached) fail('a part picked over the message is not on it')
  else step('a part of the project, picked over a message, goes with it')
  await goes.getByRole('button', { name: 'Leave out Order desk' }).click()

  // ---- The app's own pages: a run says in its header, in the list of runs and in its Run tab what it does to the
  // architecture, and a press on the line that goes against the rule leads to the run's own map, at that change. A
  // project's page shows its map.
  const goTo = (address) => page.evaluate((hash) => (location.hash = hash), address)
  const sectionOf = async (piece) => {
    const section = page.locator(`[data-slot=piece-section][data-piece="architecture/${piece}"]`)
    await section.scrollIntoViewIfNeeded({ timeout: 15_000 })
    const inner = await (await section.locator('iframe').elementHandle()).contentFrame()
    await inner.waitForFunction(() => document.querySelector('.row, .quiet') && !document.querySelector('[aria-busy=true]'), null, { timeout: 15_000, polling: 50 })
    await still(inner) // a page fades in once it has its rows
    await inner.evaluate(axe.source)
    return { inner, words: await inner.evaluate(() => document.getElementById('app').innerText), serious: await seriousIn(inner) }
  }
  const key = ((await app('GET', '/api/runs')).body?.runs ?? []).find((one) => resolve(one.path) === resolve(runDir))?.key
  await goTo('#/runs/all/table')
  const inList = await until(() => page.locator('[data-piece="architecture/runs-mark"]').first().textContent({ timeout: 500 }).catch(() => ''), 150)
  await goTo(`#/runs/${encodeURIComponent(key)}`)
  const inHeader = await until(() => page.locator('[data-piece="architecture/run-mark"]').first().textContent({ timeout: 500 }).catch(() => ''), 150)
  // Its title is cut when it is long, and never the mark beside it.
  const uncut = await page.locator('[data-slot=run-strip] h1').evaluate((title) => {
    const [text, marks] = [title.firstChild, title.nextElementSibling]
    const words = text.nodeValue
    text.nodeValue = `${words} `.repeat(20)
    const fits = title.scrollWidth > title.clientWidth && marks.scrollWidth <= marks.clientWidth
    text.nodeValue = words
    return fits
  })
  await runFacts(page)
  const ofIt = await sectionOf('run-part')
  await picture('architecture-run-section')
  await pressOn(page, page.frameLocator('[data-slot=piece-section][data-piece="architecture/run-part"] iframe').locator('.row[data-was=bad]').first())
  const led = await until(async () => {
    const { frame: own } = await mapOf(page).catch(() => ({}))
    return own?.evaluate(() => window.studio.openChange && { tone: window.studio.openChange.tone, run: window.studio.compare?.run, leaves: window.studio.canLeave }).catch(() => null)
  })
  const address = await page.evaluate(() => location.hash)
  await picture('architecture-run-tab')
  if (!inList?.endsWith('1 broken rule') || !inHeader?.endsWith('1 broken rule') || !uncut || !ofIt.words.includes('web now uses Storage, against a rule') || led?.tone !== 'bad' || led.run !== key || led.leaves || address !== `#/runs/${key}/architecture.run`) {
    fail(`on the run: ${JSON.stringify({ inList, inHeader, uncut, words: ofIt.words.slice(0, 300), led, address })}`)
  } else step("a run says '1 broken rule' in its header, in the list and in its Run tab; a press on the line leads to its own map, at that change")

  // Whichever project was picked last, a run that one comes to from the list of all has its own project's map, and that
  // one is picked from then on: the chat beside the map is about it too.
  const usual = await projectAt(app, projectDir)
  await goTo('#/runs/all/table')
  await app('PUT', '/app/prefs/projects.picked', usual.id)
  await goTo(`#/runs/${encodeURIComponent(key)}`)
  await page.getByRole('tab', { name: 'Architecture', exact: true }).click()
  const { frame: ownMap } = await mapOf(page)
  const isAbout = await ownMap.evaluate(() => ({ project: window.studio.project?.name, run: window.studio.compare?.run, problem: window.studio.problem?.title }))
  const follows = await until(async () => (await app('GET', '/app/prefs')).body?.['projects.picked'] === project.id)
  await picture('architecture-run-of-another')
  if (isAbout.project !== 'harbour' || isAbout.run !== key || !follows) fail(`the map of a run of another project than the picked one: ${JSON.stringify({ isAbout, follows })}`)
  else step('the map on a run\'s page is that of its own project, whichever was picked last')
  await goTo(`#/projects/${encodeURIComponent(project.id)}/runs`)
  const ofProject = await sectionOf('project-part')
  await picture('architecture-project')
  await pressOn(page, page.frameLocator('[data-slot=piece-section][data-piece="architecture/project-part"] iframe').getByRole('button', { name: 'Open the map of harbour' }))
  await element.waitFor({ timeout: 10_000 })
  if (!ofProject.words.includes('251 files in 4 parts') || !ofProject.words.includes('3 layers · 1 rule')) fail(`on the project: ${ofProject.words.slice(0, 400)}`)
  else if (ofIt.serious.length || ofProject.serious.length) fail(`the sections: axe ${[...ofIt.serious, ...ofProject.serious].join('; ')}`)
  else step("a project's page shows its map and what is worth mending, and a press opens it; axe finds nothing serious in either section")

  await app('POST', '/app/extensions/disable', { key: entry.key })
  const before = await projectAt(app, projectDir)
  await app('PUT', '/app/prefs/projects.picked', before.id)
}

// architectureAgain is for the end of the pass: the app is started to look only. The map is there with all that was
// written on it, and neither a hand nor an AI can write.
export async function architectureAgain({ page, step, fail, bin, env, projectDir }) {
  const dir = join(dirname(projectDir), 'harbour')
  const run = (args, more) => spawnSync(bin, args, { env, cwd: dir, encoding: 'utf8', timeout: 60_000, ...more })
  const linkOf = ({ stdout }) => new URL(stdout.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=\S+/)[0])
  const now = linkOf(run(['open', '--no-browser']))
  const ask = (method, path, body) => fetch(now.origin + path, { method, headers: { 'X-Forge-Dash-Token': now.searchParams.get('token'), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) }).then((answer) => answer.json())
  const { projects } = await ask('GET', '/api/projects')
  await ask('PUT', '/app/prefs/projects.picked', projects.find((one) => one.root === asGit(dir)).id)
  await ask('POST', '/app/extensions/enable', { key: 'built-in:architecture' })
  run(['stop', '--force'])
  await page.goto(linkOf(run(['open', '--no-browser', '--read-only'])).href)
  await page.waitForSelector('[data-slot=page-header]')
  await page.evaluate(() => (location.hash = '#/extensions/architecture/map'))
  const { frame } = await mapOf(page)
  const was = readFileSync(join(dir, ...MAP.split('/')), 'utf8')
  await frame.evaluate(() => window.studio.pick(['services/api/src']))
  const right = frame.locator('#right')
  const name = right.getByLabel('Its name', { exact: true })
  const shown = await until(() => name.inputValue({ timeout: 500 }).catch(() => ''))
  const fixed = await name.evaluate((el) => el.readOnly || el.disabled)
  await frame.locator('#map').focus()
  await page.keyboard.press('ControlOrMeta+KeyZ')
  const told = run(['ext', 'call', 'architecture__part', '--fields', '-'], { input: '{"path":"services/api"}' })
  const wrote = run(['ext', 'call', 'architecture__describe', '--fields', '-'], { input: '{"parts":[{"path":"tools","title":"x"}]}' })
  const same = readFileSync(join(dir, ...MAP.split('/')), 'utf8') === was
  if (shown !== 'Order desk' || !fixed || !told.stdout.includes('Answers the shop and keeps its orders.') || wrote.status === 0 || !same) {
    fail(`to look only: ${JSON.stringify({ shown, fixed, same })}; read ${told.status} ${told.stdout.slice(0, 200)} ${told.stderr.slice(0, 200)}; wrote ${wrote.status} ${wrote.stdout.slice(0, 200)} ${wrote.stderr.slice(0, 200)}`)
  } else step(`started to look only, the map is there to read, and neither a hand nor an AI writes on it (${(wrote.stderr || wrote.stdout).trim().split('\n').pop()})`)
}
