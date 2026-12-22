// Architecture's part of the extensions' end-to-end pass (extensions.mjs runs it): a project with a past, read through
// git and drawn as a map in the real app. What a person writes on the map and what an AI writes with the tools lands in
// one file of the project, and both can be taken back; what a run does to the architecture shows on the app's own
// pages, with the line that does it; and all of it is there for the keyboard alone.
import { spawnSync } from 'node:child_process'
import { existsSync, mkdirSync, readFileSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { basename, dirname, join } from 'node:path'

const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const json = (value) => `${JSON.stringify(value, null, 2)}\n`
const MAP = 'docs/architecture/map.json'

// A shop for tea: its pages, a client for them, an API that keeps the orders in Postgres, a script in Python; and a back
// office of 60 screens, so that the map holds as much as one of a real project. Its README tries to have something run.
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
for (let i = 1; i <= 60; i++) {
  const at = `apps/office/src/screen-${String(i).padStart(2, '0')}`
  FILES[`${at}/index.ts`] = `import { frame } from '../shared/frame'\nimport { form } from './form'\nimport { table } from './table'\n\nexport const screen${i} = () => frame(table(), form())\n`
  FILES[`${at}/form.ts`] = "import { place } from '@harbour/client'\n\nexport const form = () => String(place([]))\n"
  FILES[`${at}/table.ts`] = `import { row } from './row'\n\nexport const table = () => row(${i})\n`
  FILES[`${at}/row.ts`] = 'export const row = (n: number) => `row ${n}`\n'
}

// What the run does, a task at a time: the cart reaches into the API's own storage, and orders can be taken back.
const TASKS = {
  basket: { 'apps/web/src/cart.ts': "import { place } from '@harbour/client'\nimport { saveOrder } from '../../../services/api/src/db/orders'\n\nexport async function showCart(el: HTMLElement) {\n  await saveOrder(['sencha'])\n  el.textContent = await place(['sencha'])\n}\n" },
  refunds: { 'services/api/src/refunds/refund.ts': "import { saveOrder } from '../db/orders'\n\nexport const refund = () => saveOrder([])\n" },
}

const lines = (text) => text.split(/\r?\n/)
// until asks until there is an answer: 6 seconds, unless it is given more.
const until = async (look, tries = 60) => {
  for (let i = 0; i < tries; i++) {
    const got = await look()
    if (got) return got
    await new Promise((done) => setTimeout(done, 100))
  }
  return null
}

// pressIn presses something in a frame of a page that scrolls, once the pointer is on it: the frame's page says so.
async function pressIn(page, target) {
  const on = await until(async () => {
    await target.hover({ timeout: 500 }).catch(() => {})
    return target.evaluate((el) => el.matches(':hover'), null, { timeout: 500 }).catch(() => false)
  })
  if (!on) throw new Error(`the pointer never came to ${target}`)
  await page.mouse.down()
  await page.mouse.up()
}

const seriousIn = (frame) =>
  frame.evaluate(async (tags) => {
    const { violations } = await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })
    return violations.filter((one) => /critical|serious/.test(one.impact)).map((one) => `${one.id}: ${one.nodes.slice(0, 3).map((node) => node.target.join(' ')).join(', ')}`)
  }, TAGS)

// mapOf is the page with the map that shows now, once it has read its project: the one of the app's page, or a run's.
async function mapOf(page) {
  const element = page.locator('iframe[data-extension=architecture][title="Architecture"]').filter({ visible: true }).first()
  await element.waitFor({ timeout: 15_000 })
  const frame = await (await element.elementHandle()).contentFrame()
  await frame.waitForFunction(() => window.studio?.atlas && !window.studio.work, null, { timeout: 30_000, polling: 50 })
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
  const git = (...args) => {
    const got = spawnSync('git', ['-c', 'user.name=Ada', '-c', 'user.email=ada@example.invalid', '-c', 'commit.gpgsign=false', ...args], { cwd: dir, env, encoding: 'utf8' })
    if (got.status !== 0) throw new Error(`git ${args.join(' ')}: ${got.stderr}`)
    return got.stdout.trim()
  }
  const commit = (about, files) => {
    write(files)
    git('add', '-A')
    git('commit', '-q', '-m', about)
  }

  // ---- The project, with a run of forge that works in it: each task on a branch of its own, merged as forge does it.
  mkdirSync(dir)
  git('init', '-q', '-b', 'main')
  git('config', 'core.autocrlf', 'false')
  commit('A place to start', FILES)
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
  writeFileSync(join(runDir, 'repo'), `${dir}\n`)
  writeFileSync(join(runDir, 'repo.identity'), json({ root: dir, branch: 'main' }))
  writeFileSync(join(runDir, 'integration.base'), `${base}\n`)
  const project = await until(async () => ((await app('GET', '/api/projects')).body?.projects ?? []).find((one) => one.root === dir), 100)
  if (!project) return fail(`the project of the map is not listed: ${JSON.stringify((await app('GET', '/api/projects')).body?.projects?.map((one) => one.root))}`)
  await app('PUT', '/app/prefs/projects.picked', project.id)
  await page.reload() // the app's page reads the list of projects when it starts
  await page.waitForSelector('[data-slot=page-header]')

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
  else if (!said?.startsWith('The shop itself') || owned.join() !== 'nothing,0') fail(`what the README says of the shop: ${said}, ran ${owned.join()}`)
  else step(`Architecture reads a project of ${drawn.files} files through git and draws it; what its README says shows, and nothing of it runs`)
  await picture('architecture-map')

  // rest waits until the map stands still; spot is where a part is in the window, on its name. The interface's size is
  // 100 % here.
  const rest = () => frame.waitForFunction(() => !window.map.flying && !window.map.morph && !window.studio.work, null, { timeout: 10_000, polling: 30 })
  const spot = async (part) => {
    const { x, y } = await element.boundingBox()
    const [left, top] = await frame.evaluate((one) => {
      const map = document.getElementById('map').getBoundingClientRect()
      const box = window.map.box(one)
      return [map.x + box.x + Math.min(30, box.width / 2), map.y + box.y + Math.min(16, box.height / 2)]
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
  await frame.evaluate(() => {
    window.frameTimes = []
    let last = performance.now()
    const tick = (now) => {
      window.frameTimes.push(now - last)
      last = now
      if (window.frameTimes.length < 400) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  for (let i = 0; i < 24; i++) await page.mouse.wheel(0, i < 14 ? -100 : 100)
  const inside = await frame.evaluate(() => window.map.openFolders().length)
  const [px, py] = await spot('apps/office/src')
  await page.mouse.move(px + 60, py + 60)
  await page.mouse.down()
  for (let i = 1; i <= 12; i++) await page.mouse.move(px + 60 + i * 10, py + 60 + i * 6)
  await page.mouse.up()
  const times = (await frame.evaluate(() => window.frameTimes.slice(1))).sort((a, b) => a - b)
  const median = times[Math.floor(times.length / 2)] ?? 999
  const slow = times[Math.floor(times.length * 0.95)] ?? 999
  // The budget is Design's: a drawing every 50 ms at the median, 100 on macOS runners, which draw with no GPU.
  const budget = process.platform === 'darwin' ? 100 : 50
  if (!times.length || median > budget || inside < 3) fail(`zooming into ${drawn.files} files: median ${median.toFixed(1)} ms a drawing (budget ${budget} ms), 95% under ${slow.toFixed(1)} ms, ${inside} folders open`)
  else step(`zooming and moving over ${drawn.files} files: ${median.toFixed(1)} ms a drawing at the median, 95% under ${slow.toFixed(1)} ms (headless, no GPU)`)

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

  // ---- What it is for, written by hand, stands in one file of the project; each word is a step to take back.
  const written = (was) => until(() => existsSync(at(MAP)) && readFileSync(at(MAP), 'utf8') !== was && readFileSync(at(MAP), 'utf8'))
  await page.mouse.click(...(await spot('services/api/src/db')))
  const name = right.getByLabel('Its name', { exact: true })
  await name.fill('Storage')
  await name.press('Enter')
  const named = (await written('')) ?? '{}'
  const about = right.getByLabel('What it is for', { exact: true })
  await about.fill('Keeps the orders.')
  await about.press('Tab')
  const told = (await written(named)) ?? '{}'
  await map.focus()
  await page.keyboard.press('ControlOrMeta+KeyZ')
  const once = await until(() => readFileSync(at(MAP), 'utf8') === named)
  await page.keyboard.press('ControlOrMeta+KeyZ')
  const twice = await until(() => !existsSync(at(MAP)))
  await page.keyboard.press('ControlOrMeta+Shift+KeyZ')
  await page.keyboard.press('ControlOrMeta+Shift+KeyZ')
  const again = await until(() => existsSync(at(MAP)) && readFileSync(at(MAP), 'utf8') === told)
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
  const looked = call('look', { branch, only: ['apps/web', 'services/api'] })
  const shot = /\[a picture, image\/\w+, \d+ KB: (.+)\]/.exec(looked)?.[1]
  call('show', { link: { from: 'services/api/src/orders', to: 'services/api/src/db' }, say: 'Here an order is kept' })
  const goes = await until(async () => (await look()).road === 'services/api/src/orders > services/api/src/db' && (await strip()).includes('Here an order is kept'))
  await rest()
  await picture('architecture-ai')
  const book = () => (existsSync(at(MAP)) ? JSON.parse(readFileSync(at(MAP), 'utf8')) : {})
  const theirs = book()
  if (listed !== 19 || !overview.includes('apps/web') || !overview.includes('The shop itself') || !described || !layered.includes('All of the code keeps to them') || !ruled.includes('All of the code keeps to it') || !shot || !existsSync(shot) || statSync(shot).size < 4000 || !goes) {
    fail(`an AI at work: ${listed} tools, ${calls.join(', ')}; ${JSON.stringify({ described, layered, ruled, shot, goes, strip: await strip() })}; ${overview.slice(0, 600)}`)
  } else if (!/apps\/web\/src\/cart\.ts:2/.test(changes) || !changes.includes('Only the order desk writes orders.')) fail(`what an AI hears of the run: ${changes.slice(0, 1200)}`)
  else step(`an AI reads and writes the map with the tools (${calls.join(', ')}): the open map shows each and goes along, and says whose it is`)
  if (shot) rmSync(shot, { force: true })
  await map.focus()
  await page.keyboard.press('Escape')
  await page.keyboard.press('ControlOrMeta+KeyZ')
  const unruled = await until(() => !book().rules)
  await page.keyboard.press('ControlOrMeta+Shift+KeyZ')
  const back = await until(() => JSON.stringify(book()) === JSON.stringify(theirs))
  if (theirs.parts?.['services/api']?.title !== 'Order desk' || theirs.layers?.length !== 3 || theirs.rules?.length !== 1 || !unruled || !back) fail(`the AI's steps: ${JSON.stringify(theirs)}, its rule back ${!!unruled}, there again ${!!back}`)
  else step('each step of the AI is one for the person to take back')

  // ---- What is not committed yet is on the map once it is looked at again; so is what a run did, against the rule.
  write({ 'tools/monthly.py': 'from amounts import total\n\nprint(total([12]))\n' })
  await page.keyboard.press('KeyR')
  const fresh = await until(() => frame.evaluate(() => window.studio.atlas.at('tools/monthly.py') !== null))
  await page.keyboard.press('Digit2')
  const rows = frame.locator('#changes')
  const own = await until(async () => (await rows.locator('button.row', { hasText: 'Not committed yet' }).textContent({ timeout: 500 }).catch(() => '')).includes('file'))
  const goal = readFileSync(join(runDir, 'goal.txt'), 'utf8').trim().split('\n')[0]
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
    const text = await frame.locator('#code fd-diff').textContent({ timeout: 500 }).catch(() => '')
    return text.includes('services/api/src/db/orders') && text
  })
  await picture('architecture-run')
  if (!fresh || !own || !marked || first?.tone !== 'bad' || !first.at.includes('apps/web/src/cart.ts:2') || !diff) {
    fail(`what changed: a new file ${!!fresh}, not committed ${!!own}, the run's row says ${marked}, ${headline}, first ${JSON.stringify(first)}, the lines ${!!diff}`)
  } else step(`a run is told as what it does to the architecture (${headline}): first what goes against the rule, down to the line`)
  await page.keyboard.press('Escape')
}
