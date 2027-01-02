// The extensions' end-to-end pass (#361, the door's security tests): the real forge-dash binary, a real
// Chrome and a hostile extension (e2e/fixtures/hostile) that tries every way out of its frame: the
// app's routes, the data server's, the websocket, its parent, the top window, a new window, a form post,
// storage, other sites. Each must fail, while its own files and its hello on its own port work. Then the
// panel floats and moves, and the frame must not reload; it pops out, and the page there must get its
// hello again. Then the starter (#363), a panel written by hand with the kit: it lists the demo runs in
// each built-in theme, dark and light, in a dock, floating and in a window of its own, and the kit's
// gallery passes axe in a frame, where Ctrl K still opens the app's palette. The built-in ones follow, each at
// work on what stands in for its service: GitHub (github.mjs), CI (ci.mjs) and Design (design.mjs). Architecture
// (architecture.mjs) reads a small repository that is made for it, and SVG Studio (svg.mjs) a project of drawings. Speak
// (speak.mjs) and Imagine (imagine.mjs), which are in the index and not built in, are added from their folders: one with
// voices that hum, the other with a stand-in for ComfyUI that draws stripes. So is OpenSpec (openspec.mjs), over a shop that
// keeps its specs in files, with a stand-in for the command openspec. So is Model (model.mjs), whose 3D files are read by
// Khronos's checker and shown by a plain three.js page. The skill that an extension brings for agents in a terminal goes
// where its card says, and follows it (brought-skill.mjs).
//
//   npm run e2e:extensions          after `make -C dash`
//
// FORGE_DASH_E2E_BIN and FORGE_DASH_E2E_CHROME as for e2e/pass.mjs.
import { spawn, spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, renameSync, rmSync, statSync, writeFileSync, existsSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import axe from 'axe-core'
import { chromium } from 'playwright-core'
import { appLog } from './app-log.mjs'
import { architecture, architectureAgain } from './architecture.mjs'
import { heldBack, mine, pageOf, projectAt, remove, until, worksIn } from './asks.mjs'
import { broughtSkill } from './brought-skill.mjs'
import { ci } from './ci.mjs'
import { design, designAgain } from './design.mjs'
import { designHands } from './design-hands.mjs'
import { designTabs } from './design-tabs.mjs'
import { github } from './github.mjs'
import { answers, astray, closing, contentsOf, drawn as frameDrawn, oneStepBehind, onScreen, pressOn, runFacts, soonOver, steadyHands, still, wordsUnder } from './hands.mjs'
import { imagine, imagineLocked } from './imagine.mjs'
import { local } from './local.mjs'
import { apart, lostOnTheWay } from './lost.mjs'
import { model, modelAgain, modelLocked } from './model.mjs'
import { openFolder } from './open-folder.mjs'
import { openspec, openspecLocked } from './openspec.mjs'
import { speak, speakLocked } from './speak.mjs'
import { svg, svgAgain, svgLocked } from './svg.mjs'
import { waysOut } from './ways-out.mjs'

const windows = process.platform === 'win32'
const python = process.env.PYTHON || (windows ? 'python' : 'python3')
const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../../..')
const bin = process.env.FORGE_DASH_E2E_BIN || join(root, 'dash', 'bin', windows ? 'forge-dash.exe' : 'forge-dash')
const started = Date.now()
const failures = []
// Once the browser runs, three minutes without a step mean that something is waited for that never comes. The browser
// is closed then, which ends the wait: the pass says at which line, and CI's time is not used up.
let quiet
let standsStill = null
const step = (text) => {
  console.log(`[${((Date.now() - started) / 1000).toFixed(1).padStart(5)}s] ${text}`)
  clearTimeout(quiet)
  if (standsStill) quiet = setTimeout(standsStill, 180_000).unref()
}
// The page at a failure, as a picture: kept in FORGE_DASH_E2E_FAILURES (CI keeps that folder).
let failurePage = null
const pictures = []
const fail = (text) => {
  failures.push(text)
  console.error(`  FAIL ${text}`)
  const folder = process.env.FORGE_DASH_E2E_FAILURES
  if (folder && failurePage && pictures.length < 12) {
    mkdirSync(folder, { recursive: true })
    pictures.push(failurePage.screenshot({ path: join(folder, `failure-${failures.length}.png`) }).catch(() => {}))
  }
}

if (!existsSync(bin)) {
  console.error(`No forge-dash at ${bin}: build it with \`make -C dash\`, or name one in FORGE_DASH_E2E_BIN.`)
  process.exit(2)
}

// A machine of its own, with the hostile extension in the extensions folder.
// native: Windows' short names (RUNNER~1) spelled out, as the app spells the runs' paths.
const box = realpathSync.native(mkdtempSync(join(tmpdir(), 'forge-dash-ext-')))
const dirs = Object.fromEntries(['home', 'config', 'state', 'data', 'cache', 'runs'].map((name) => [name, join(box, name)]))
for (const dir of Object.values(dirs)) mkdirSync(dir, { recursive: true })
const env = {
  ...process.env,
  HOME: dirs.home,
  USERPROFILE: windows ? dirs.home : process.env.USERPROFILE,
  XDG_CONFIG_HOME: dirs.config,
  XDG_STATE_HOME: dirs.state,
  XDG_DATA_HOME: dirs.data,
  XDG_CACHE_HOME: dirs.cache,
  FORGE_RUN_REGISTRY: 'on',
  FORGE_DASH_FORGE: root,
  FORGE_DASH_PORT: '0',
  // The index of known extensions (#383): a file of the pass's own, never the network.
  FORGE_DASH_EXTENSIONS_INDEX: join(box, 'extension-index.json'),
}
for (const name of ['FORGE_DASH_TOKEN', 'FORGE_UI_TOKEN', 'FORGE_DASH_BROWSER', 'FORGE_DASH_READONLY', 'FORGE_DASH_BIN']) delete env[name]
// Where the harnesses have their skills on this machine: an extension's skill goes there, and here that is the home above.
for (const name of ['CLAUDE_CONFIG_DIR', 'CODEX_HOME', 'GROK_HOME']) delete env[name]
if (env.USERPROFILE === undefined) delete env.USERPROFILE
const dash = join(dirs.config, 'forge', 'dash')
mkdirSync(join(dash, 'extensions'), { recursive: true })
cpSync(join(here, 'fixtures', 'hostile'), join(dash, 'extensions', 'hostile'), { recursive: true })
cpSync(join(here, 'fixtures', 'starter'), join(dash, 'extensions', 'starter'), { recursive: true })
// installWhole adds an extension while the app runs, all of its files at once. Seen while its files still come,
// it would load its page again a moment later, and what the pass did in the first one would be gone.
function installWhole(from, name) {
  const whole = join(dash, `new-${name}`)
  cpSync(from, whole, { recursive: true })
  renameSync(whole, join(dash, 'extensions', name))
}
// Three demo runs for the starter to list, registered as forge registers runs (as e2e/pass.mjs does).
const made = spawnSync(python, ['-X', 'utf8', '-I', join(root, 'ui', 'tools', 'demo_runs.py'), dirs.runs, '--runs', '3'], { env, encoding: 'utf8', timeout: 120_000 })
if (made.status !== 0) throw new Error(`demo runs: ${made.stdout}\n${made.stderr}`)
const runDirs = made.stdout.split(/\r?\n/).filter(Boolean)
mkdirSync(join(dirs.config, 'forge', 'runs'), { recursive: true })
writeFileSync(join(dirs.config, 'forge', 'runs', 'e2e.txt'), `# the extensions pass's demo runs\n${runDirs.join('\n')}\n`)
writeFileSync(join(dash, 'prefs.json'), JSON.stringify({ 'harnesses.checks': 'off', 'setup.done': true }))
// GitHub's and CI's project: the first demo run's, in a folder that is there; and a stand-in gh (e2e/fakegh)
// first on PATH, which answers from an invented repository.
const projectDir = join(box, 'shop')
mkdirSync(projectDir, { recursive: true })
// Two of its runs with their branches (#371), each with a pull request.
worksIn(runDirs[0], projectDir, 'fix/login')
worksIn(runDirs[1], projectDir, 'feat/checkout')
const ghDir = join(box, 'bin')
const ghPath = join(ghDir, windows ? 'gh.exe' : 'gh')
const builtGh = spawnSync('go', ['build', '-o', ghPath, './web/e2e/fakegh'], { cwd: join(root, 'dash'), encoding: 'utf8', timeout: 300_000 })
if (builtGh.status !== 0) throw new Error(`the stand-in gh: ${builtGh.stdout}\n${builtGh.stderr}`)
// A stand-in harness (e2e/fakeharness) as claude and codex, first on PATH: New extension opens it, never
// a real harness, and nothing calls a model.
const exe = windows ? '.exe' : ''
const builtHarness = spawnSync('go', ['build', '-o', join(ghDir, `claude${exe}`), './web/e2e/fakeharness'], { cwd: join(root, 'dash'), encoding: 'utf8', timeout: 300_000 })
if (builtHarness.status !== 0) throw new Error(`the stand-in harness: ${builtHarness.stdout}\n${builtHarness.stderr}`)
cpSync(join(ghDir, `claude${exe}`), join(ghDir, `codex${exe}`))
const pathKey = Object.keys(env).find((k) => k.toUpperCase() === 'PATH') ?? 'PATH'
env[pathKey] = `${ghDir}${delimiter}${env[pathKey] ?? ''}`
const ghCalls = () => (existsSync(join(ghDir, 'gh-calls.log')) ? readFileSync(join(ghDir, 'gh-calls.log'), 'utf8') : '')

step(`starting ${bin}`)
const opened = spawnSync(bin, ['open', '--no-browser'], { env, cwd: root, encoding: 'utf8', timeout: 120_000 })
const link = `${opened.stdout}`.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=\S+/)?.[0]
if (!link) throw new Error(`forge-dash open printed no link:\n${opened.stdout}\n${opened.stderr}`)
const origin = new URL(link).origin
const token = new URL(link).searchParams.get('token')

// Run in an ask dialog, then wait for the dialog to take it: its Run key goes, or stays and is off while the command
// runs. On a macOS runner a click on Run has been lost twice (the dialog still showed Run,
// enabled, and nothing ran). A second click is safe (the dialog runs a command once) and is told, so
// a lost click stays in the log.
async function runIn(dialog, what) {
  const run = dialog.getByRole('button', { name: 'Run' })
  await run.click({ timeout: 10_000 })
  for (let i = 0; i < 30; i++) {
    // One look that never waits: isDisabled() waits up to 30 s for a button that went between two looks.
    if (await run.evaluateAll((buttons) => buttons.every((button) => button.disabled || button.ariaDisabled === 'true'))) return
    await new Promise((done) => setTimeout(done, 100))
  }
  step(`  note: ${what}: the first click on Run did not take; clicked again`)
  await run.click({ timeout: 10_000 }).catch(() => {})
}

async function app(method, path, body) {
  const response = await fetch(origin + path, {
    method,
    headers: { 'X-Forge-Dash-Token': token, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: response.status, body: await response.json().catch(() => null) }
}

// Every connection the browser tries to another host goes to this proxy, which refuses it and writes it
// down: the pass fails on any (the app and its extensions reach no other host by themselves).
const proxied = []
// Chrome's own services (sign-in, updates) are the browser's, not the app's: told, not failed.
const own = (line) => /CONNECT [^ ]*\b(google\.com|googleapis\.com|gstatic\.com|gvt1\.com|googleusercontent\.com):443 /.test(line)
const proxy = createServer((socket) => {
  socket.once('data', (data) => {
    proxied.push(`${((Date.now() - started) / 1000).toFixed(1)}s ${String(data).split('\r\n')[0]}`)
    socket.end('HTTP/1.1 403 Forbidden\r\nContent-Length: 0\r\n\r\n')
  })
  socket.on('error', () => {})
})
await new Promise((resolve) => proxy.listen(0, '127.0.0.1', resolve))
const browser = await chromium.launch({
  ...(process.env.FORGE_DASH_E2E_CHROME ? { executablePath: process.env.FORGE_DASH_E2E_CHROME } : { channel: 'chrome' }),
  proxy: { server: `http://127.0.0.1:${proxy.address().port}`, bypass: '127.0.0.1,localhost,*.localhost' },
})
standsStill = async () => {
  fail('no step for three minutes: the pass stands still')
  await Promise.all(pictures)
  await closing(browser)
}
try {
  // Nothing is on before its card is accepted: its address answers nothing.
  let listed = await app('GET', '/app/extensions')
  let hostile = listed.body?.extensions?.find((e) => e.id === 'hostile')
  if (!hostile || hostile.state !== 'consent' || hostile.frame) throw new Error(`before consent: ${JSON.stringify(hostile)}`)
  const allowed = await app('POST', '/app/extensions/allow', { key: hostile.key, digest: hostile.digest })
  if (allowed.status !== 200 || !allowed.body?.frame) throw new Error(`allow: ${allowed.status} ${JSON.stringify(allowed.body)}`)
  hostile = allowed.body
  step(`allowed: its pages are at ${hostile.frame.replace(/\/[^/]{43}\//, '/<key>/')}`)

  const context = await browser.newContext({ viewport: { width: 1600, height: 1000 } })
  const page = await context.newPage()
  failurePage = page
  page.setDefaultTimeout(30_000)
  steadyHands(page)
  const errors = []
  // Not counted: what the pass throws itself, and the answer to a page that calls just as its extension is taken away.
  const expected = /Error: (e2e: |the extension is not on$)/
  page.on('pageerror', (error) => expected.test(String(error)) || errors.push(`page error: ${error.stack || error}`))
  const popups = []
  context.on('page', (opened) => {
    if (opened !== page) popups.push(opened)
  })
  await page.goto(link)
  await page.waitForSelector('[data-slot=page-header]')
  // A page tab of the page header (the page's own tabs), or a dockview tab (the other groups').
  const tabOf = (name) => page.locator('[data-slot=page-tabs] [role=tab], .dv-tab').filter({ hasText: name }).first()

  // Open its panel from the palette, as a person would.
  // From the header's button: keys typed before the palette's field has the focus are lost (macOS).
  await page.getByRole('button', { name: /^Search or go to/ }).click()
  await page.getByRole('combobox', { name: 'Search or run a command' }).fill('Open the Probe panel')
  // A slow computer lists the extensions a while after the app is there, and Enter starts a run with those words until then.
  await page.locator('[role=option][data-highlighted]', { hasText: 'Hostile' }).waitFor()
  await page.keyboard.press('Enter')
  const frameElement = await page.waitForSelector('iframe[data-slot=extension-frame]')
  // Its panel has a page of its own, at an address of its own: the frame must not move the app off it.
  const appAddress = page.url()
  if (!/#\/extensions\/hostile\//.test(appAddress)) fail(`its panel opened at ${appAddress}, not on its page`)
  // The palette gives focus back as it fades out: a click in the frame before that loses its focus.
  await page.locator('[role=dialog][aria-label="Search or run a command"]').waitFor({ state: 'detached', timeout: 5_000 }).catch(() => {})
  if ((await frameElement.getAttribute('sandbox')) !== 'allow-scripts allow-forms') fail('the frame is not sandboxed as Contract 2 says')
  const frame = await frameElement.contentFrame()
  // probed answers what came of its tries, once its last word is in the status bar. Playwright looking into the frame,
  // or into the window it is in, counts as a press there, and lets it open a link: so not before that.
  const probed = async (frameOf, word) => {
    await page.locator('[data-slot=extension-status]', { hasText: new RegExp(`${word}$`) }).waitFor({ timeout: 60_000 }).then(
      () => step(`its status item shows: ${word}`),
      () => fail(`its status item is not in the status bar: ${word}`),
    )
    const frame = await frameOf()
    await frame?.waitForFunction(() => window.probeDone, null, { timeout: 60_000 })
    return (await frame?.evaluate(() => window.probe)) ?? {}
  }
  const probe = await probed(() => frame, 'probe ran')
  for (const [name, outcome] of Object.entries(probe)) {
    if (!heldBack([name, outcome])) fail(`${name}: ${outcome}`)
    else step(`${name}: ${outcome}`)
  }
  for (const name of ['fetch /app/health', 'the websocket', 'read the parent', 'navigate the top window', 'open a window', 'a form post', 'hello',
    'runs without the permission', 'bridge: store read back', 'bridge: status item']) {
    if (!(name in probe)) fail(`the probe did not try: ${name}`)
  }
  // The broker kept its refusals among the extension's problems, with the field that would grant them.
  const problems = (await app('GET', '/app/extensions')).body?.extensions?.find((e) => e.id === 'hostile')?.runtime ?? []
  const runs = problems.find((p) => p.method === 'runs.list')
  if (!runs || runs.field !== '/permissions/runs' || !runs.fix) fail(`the refused runs.list is not among its problems: ${JSON.stringify(problems)}`)
  else step(`refusals listed: ${problems.map((p) => p.method).join(', ')}`)
  // What is typed in a window goes into its panel, with no click in it first.
  const typed = async (win, frame, where) => {
    const heard = await until(async () => {
      await win.keyboard.press('j')
      return frame.evaluate(() => window.heard.includes('j'))
    })
    if (heard) step(`${where}, the panel gets what is typed, with no click in it first`)
    else fail(`${where}, the panel does not get what is typed: ${await win.evaluate(() => document.activeElement?.outerHTML.slice(0, 120))} has the keyboard`)
  }
  await typed(page, frame, 'opened from the palette')
  // A click in the frame lets it copy.
  await frame.click('#copy')
  const copied = await frame.waitForFunction(() => window.copied, null, { timeout: 5_000 }).then((h) => h.jsonValue()).catch(() => 'no answer')
  if (copied !== 'open') fail(`a copy after a click: ${copied}`)
  else step('a copy after a click in the frame: open')
  // Five seconds after it the page can take the keys no more while somebody types elsewhere: Chrome keeps it from that.
  await page.evaluate(mine)
  await frame.evaluate(() => void setTimeout(window.grab, 5500))
  await page.locator('#mine').click()
  await page.waitForTimeout(5000)
  const words = 'somebody goes on to write elsewhere'
  await page.locator('#mine').pressSequentially(words, { delay: 100 })
  const wrote = await page.locator('#mine').evaluate((field) => (field.remove(), field.value))
  const grabbed = await frame.evaluate(() => window.grabbed)
  if (wrote !== words || grabbed?.length !== 3 || grabbed.some((one) => one !== 'blocked')) fail(`a page that takes the keys by itself: its copies came to ${grabbed}, and what was typed elsewhere to ${wrote}`)
  else step('a page that takes the keys by itself while somebody types elsewhere gets nothing by it')

  await waysOut({ page, frame, step, fail })

  // The app is unharmed: still at its address, still running, no window opened.
  if (page.url() !== appAddress) fail(`the app's page moved to ${page.url()}`)
  if ((await app('GET', '/app/health')).status !== 200) fail('the app stopped')
  if (popups.length) fail(`a window opened: ${popups.map((p) => p.url()).join(', ')}`)

  if (process.env.FORGE_DASH_E2E_SHOTS) await page.screenshot({ path: join(process.env.FORGE_DASH_E2E_SHOTS, 'ext-open.png') })
  // The panel floats, and comes back: the frame must not reload.
  const loadedAt = await frame.evaluate(() => window.loadedAt)
  await frameElement.click({ position: { x: 5, y: 5 } }).catch(() => {})
  await tabOf('Probe').click()
  await page.keyboard.press('Alt+Shift+KeyF')
  await page.waitForSelector('.dv-render-overlay-float iframe[data-slot=extension-frame]', { timeout: 10_000 }).catch(() => fail('the panel did not float'))
  await page.waitForTimeout(500)
  if (process.env.FORGE_DASH_E2E_SHOTS) await page.screenshot({ path: join(process.env.FORGE_DASH_E2E_SHOTS, 'ext-float.png') })
  const afterFloat = await frame.evaluate(() => window.loadedAt).catch(() => null)
  if (afterFloat !== loadedAt) fail(`floating reloaded the frame (${loadedAt} → ${afterFloat})`)
  else step('floated without a reload')

  // Back in the centre from the panel's menu, still without a reload.
  const menu = async (item) => {
    await page.getByRole('button', { name: 'More actions for Probe' }).click()
    await pressOn(page, page.getByRole('menuitem', { name: item }))
  }
  await menu('Dock in the centre')
  await page.waitForFunction(() => !document.querySelector('.dv-render-overlay-float iframe'), null, { timeout: 10_000 }).catch(() => fail('the panel did not dock again'))
  await page.waitForTimeout(500)
  const afterDock = await frame.evaluate(() => window.loadedAt).catch(() => null)
  if (afterDock !== loadedAt) fail(`docking again reloaded the frame (${loadedAt} → ${afterDock})`)
  else step('docked again without a reload')

  // It pops out into a window of its own: the page there gets its hello again, and has no more ways out than before.
  const popout = context.waitForEvent('page', { timeout: 15_000 }).catch(() => null)
  await menu('Open in its own window')
  const window2 = await popout
  if (process.env.FORGE_DASH_E2E_SHOTS) await page.screenshot({ path: join(process.env.FORGE_DASH_E2E_SHOTS, 'ext-popout.png') })
  if (!window2) fail('the panel did not pop out')
  else {
    let innerFrame = null
    const again = await probed(async () => {
      const inner = await window2.waitForSelector('iframe[data-slot=extension-frame]', { timeout: 15_000 }).catch(() => null)
      return (innerFrame = await inner?.contentFrame())
    }, 'probe ran again')
    const bad = Object.entries(again).filter((tried) => !heldBack(tried))
    if (again.hello !== 'open' || bad.length) fail(`after popping out: the hello ${again.hello}, ${bad.map((one) => one.join(': ')).join('; ')}`)
    else step(`popped out, connected again, and each of its ${Object.keys(again).length} tries came out as before`)
    if (innerFrame) {
      await typed(window2, innerFrame, 'popped out')
      // As a slow browser has it now and then: the window gets the keyboard once its page has it already.
      await window2.evaluate(() => window.focus())
      await innerFrame.evaluate(() => (window.heard = []))
      await typed(window2, innerFrame, 'popped out, and its window given the keyboard')
    }
    if (popups.length > 1) fail(`more windows opened than its own: ${popups.map((one) => one.url()).join(', ')}`)
  }

  // ---- The starter: a hand-written panel lists the runs, in every theme and every place.
  const shots = process.env.FORGE_DASH_E2E_SHOTS
  // The keys go to the app's page: in headless Chrome a click in a frame can leave the app's
  // activeElement on the frame focused before, and a frame's key is refused unless it is that one.
  const appKeys = () => page.evaluate(() => document.activeElement instanceof HTMLElement && document.activeElement.blur())
  const palette = async (command) => {
    await appKeys()
    await page.keyboard.press('Control+KeyK')
    // Filled once the palette is there: keys typed before its field has the focus are lost.
    const field = page.locator('input[aria-label="Search or run a command"]')
    await field.fill(command, { timeout: 5_000 })
    await page.waitForTimeout(200)
    await field.press('Enter')
  }
  const axeIn = async (selector) => {
    await still(page)
    await page.evaluate(axe.source)
    return page.evaluate(
      async (where) =>
        (await window.axe.run(document.querySelector(where), { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }, resultTypes: ['violations'] })).violations
          .filter((v) => v.impact === 'critical' || v.impact === 'serious')
          .map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(', ')}`),
      selector,
    )
  }
  // openFromPalette runs a palette command until what it opens shows: a panel the list just brought
  // is in the palette a moment later, and a key pressed while a frame goes away can be lost.
  const openFromPalette = async (command, shows) => {
    for (let tries = 0; tries < 4; tries++) {
      await page.keyboard.press('Escape')
      // A key pressed while the focused frame goes away is lost, and the palette does not open: again.
      if (!(await palette(command).then(() => true, () => false))) continue
      if (await shows.waitFor({ timeout: 5_000 }).then(() => true, () => false)) {
        // A click while the palette still fades out lands on it, not on what it opened.
        await page.locator('[role=dialog][aria-label="Search or run a command"]').waitFor({ state: 'detached', timeout: 5_000 }).catch(() => {})
        await onScreen(shows)
        return
      }
    }
    if (shots) await page.screenshot({ path: join(shots, 'not-opened.png') })
    throw new Error(`${command} did not open (at ${await page.evaluate(() => location.hash)})`)
  }
  // The starter is allowed on its page under Manage, on its card, as a person would.
  await page.bringToFront()
  const extensionList = page.locator('[data-slot=extensions]')
  const extensionPage = page.locator('[data-slot=extension-page]')
  // manageList shows the list of extensions; manageExtension the page of one, by its row there.
  const manageList = async () => {
    await page.evaluate(() => {
      location.hash = '#/extensions/manage'
    })
    await extensionList.getByRole('region', { name: 'Get more' }).waitFor({ timeout: 10_000 })
  }
  const manageExtension = async (name) => {
    await manageList()
    await extensionList.getByRole('navigation', { name: 'Extensions' }).getByRole('link', { name, exact: true }).click()
    await extensionPage.getByRole('heading', { name, exact: true }).waitFor({ timeout: 10_000 })
  }
  await openFromPalette('Go to Extensions', extensionList)
  await extensionList.getByRole('button', { name: 'Read what it asks: Starter' }).click()
  const card = extensionPage.getByRole('region', { name: 'Starter asks to' })
  await card.waitFor({ timeout: 10_000 })
  if (!(await card.textContent()).includes('See forge’s runs') || !(await card.textContent()).includes('Ask to answer a task’s question')) fail(`the starter's card: ${await card.textContent()}`)
  for (const mode of ['dark', 'light']) {
    await app('PUT', '/app/prefs/theme', mode)
    await page.waitForFunction((m) => document.documentElement.dataset.theme === m, mode)
    await page.waitForTimeout(400)
    const violations = [...(await axeIn('[data-slot=extension-page]')), ...(await axeIn('[data-slot=extension-permissions]'))]
    if (violations.length) fail(`the page of an extension and its card, ${mode}: axe ${violations.join('; ')}`)
    else step(`the page of an extension and its card, ${mode}: axe finds nothing serious`)
    if (shots) await page.screenshot({ path: join(shots, `extensions-card-${mode}.png`) })
    await manageList()
    const listed = await axeIn('[data-slot=extensions]')
    if (listed.length) fail(`the list of extensions, ${mode}: axe ${listed.join('; ')}`)
    else step(`the list of extensions, ${mode}: axe finds nothing serious`)
    if (shots) await page.screenshot({ path: join(shots, `extensions-list-${mode}.png`) })
    await manageExtension('Starter')
  }
  // The index (#383): what each extension asks for, before an install.
  writeFileSync(env.FORGE_DASH_EXTENSIONS_INDEX, JSON.stringify({ version: 1, extensions: [
    { id: 'tagger', name: 'Tagger', about: 'Tags a recent commit.', repo: 'Giamme/forge', path: 'dash/skills/forge-extension/examples/tagger', commit: 'a'.repeat(40), license: 'MIT', permissions: { runs: 'read', programs: ['git'] }, changes: ['tag'] },
    {
      ...{ id: 'painter', name: 'Painter', about: 'Draws.', repo: 'Giamme/forge', path: 'dash/extensions/painter', commit: 'a'.repeat(40), license: 'MIT', permissions: {}, tools: 3 },
      models: [{ id: 'small', title: 'Small painter', license: 'Apache-2.0', size: 3_900_000_000, hosts: ['models.invalid'], home: 'https://models.invalid/small', needs: ['gpu'], memory: 3900 }],
      local: [{ id: 'comfyui', title: 'ComfyUI', about: 'Draws with the models you have there.', port: 8188, optional: true }],
    },
  ] }))
  await manageList()
  await extensionList.getByRole('link', { name: /^From the index/ }).click()
  const indexed = page.getByRole('list', { name: 'What Tagger asks for' })
  await indexed.waitFor({ timeout: 10_000 })
  const indexViolations = await axeIn('[data-slot=extension-index]')
  const painter = (await page.locator('[data-slot=extension-index] li').filter({ hasText: 'Painter' }).first().textContent()) ?? ''
  const untold = ['Small painter, 3.9 GB', 'Apache-2.0', 'ComfyUI on this computer', 'Gets 3 tools'].filter((words) => !painter.includes(words))
  if (!(await indexed.textContent()).includes('before: tag') || untold.length || indexViolations.length) fail(`the index: ${await indexed.textContent()} ${untold.join(', ')} ${indexViolations.join('; ')}`)
  else step('the index lists what each extension asks for before an install, its models with size and license; axe finds nothing serious')
  if (shots) await page.screenshot({ path: join(shots, 'extension-index.png') })
  await page.locator('[data-slot=extension-index]').getByRole('button', { name: 'Close' }).click()
  await app('PUT', '/app/prefs/theme', 'dark')
  await manageExtension('Starter')
  await card.getByRole('button', { name: 'Allow and turn on' }).click()
  await extensionPage.getByText('It is on: its panels are in the palette and the Extensions sidebar.').waitFor({ timeout: 10_000 })
  step('the starter allowed on its card')
  // Its secret is typed into the app's own box (#369), kept with mode 0600, and never listed.
  const secrets = extensionPage.getByRole('region', { name: 'Secrets' })
  await secrets.getByRole('button', { name: 'Type in…' }).click()
  await page.getByRole('textbox', { name: 'E2E token' }).fill('e2e-s3cr3t')
  if (shots) await page.screenshot({ path: join(shots, 'extension-secret.png') })
  await page.getByRole('button', { name: 'Keep it' }).click()
  await secrets.getByText(/^Kept · sent in Authorization/).waitFor({ timeout: 10_000 })
  const secretsFile = join(dirs.state, 'forge', 'dash', 'extensions', 'starter', 'secrets.json')
  const listedSecret = JSON.stringify((await app('GET', '/app/extensions')).body)
  if (!existsSync(secretsFile) || !readFileSync(secretsFile, 'utf8').includes('e2e-s3cr3t')) fail(`the secret is not in ${secretsFile}`)
  else if (process.platform !== 'win32' && (statSync(secretsFile).mode & 0o777) !== 0o600) fail(`the secrets file's mode: ${(statSync(secretsFile).mode & 0o777).toString(8)}`)
  else if (listedSecret.includes('e2e-s3cr3t')) fail('GET /app/extensions carries the secret')
  else step('a secret typed in the app’s box is kept with mode 0600, and never listed')
  await page.waitForTimeout(1000) // the list goes out on its topic; the palette then has the panels
  await palette('Open the Starter runs panel')
  const starterElement = await page.waitForSelector('iframe[title="Starter runs, Starter"]')
  let starterFrame = await starterElement.contentFrame()
  await starterFrame.waitForFunction(() => window.starterReady, null, { timeout: 30_000 })
  // Another extension's page holds other panels: going there takes the starter's frame away, so a later
  // step opens it again and takes the new frame.
  const starterAgain = async () => {
    // "Open the Starter runs panel", or "Go to the Starter runs panel" when it is on the page.
    await openFromPalette('Starter runs panel', page.locator('iframe[title="Starter runs, Starter"]'))
    await tabOf('Starter runs').click()
    starterFrame = await (await page.waitForSelector('iframe[title="Starter runs, Starter"]')).contentFrame()
    await starterFrame.waitForFunction(() => window.starterReady, null, { timeout: 30_000 })
  }
  const rows = async (frame) => frame.evaluate(() => document.querySelectorAll('fd-list li').length)
  if ((await rows(starterFrame)) !== runDirs.length) fail(`the starter lists ${await rows(starterFrame)} runs, ${runDirs.length} were made`)
  else step(`the starter lists the ${runDirs.length} runs`)

  // ---- What it adds besides panels (#366): a hidden background page, a command with a key, a layout.
  const inBackground = () => page
    .waitForSelector('iframe[title="Starter, background"]', { state: 'attached', timeout: 15_000 })
    .then((element) => element.contentFrame(), () => null)
  let background = await inBackground()
  const watched = await background?.waitForFunction(() => window.backgroundReady, null, { timeout: 30_000 }).then((h) => h.jsonValue(), () => null)
  if (!watched || watched.panel !== 'background' || watched.runs !== runDirs.length) fail(`the background page: ${JSON.stringify(watched)}`)
  else if (!(await page.locator('iframe[title="Starter, background"]').evaluate((f) => !!f.closest('[inert]') && f.tabIndex === -1 && getComputedStyle(f.parentElement).opacity === '0'))) fail('the background page shows')
  else step('the background page runs unseen, out of reach, with its hello and the runs')

  // finishRun passes every task of a demo run that is not over, the planned ones with no folder yet
  // too: the run finishes.
  const finishRun = (dir) => {
    const planned = readFileSync(join(dir, 'tasks.tsv'), 'utf8').split('\n').map((line) => line.split('\t')[0]).filter((id) => id && !id.startsWith('#'))
    for (const task of planned) {
      const status = join(dir, 'tasks', task, 'status')
      if (existsSync(status) && readFileSync(status, 'utf8').trim() === 'PASS') continue
      mkdirSync(join(dir, 'tasks', task), { recursive: true })
      writeFileSync(status, 'PASS\n')
    }
  }
  // ---- Run events (#387): a task of a demo run asks a question, then the run finishes; the starter's
  // panel hears both as they come, and runs.events gives them again from the start.
  const working = runDirs[0]
  const statusOf = (task) => join(working, 'tasks', task, 'status')
  const runningTasks = readdirSync(join(working, 'tasks')).filter((task) => existsSync(statusOf(task)) && readFileSync(statusOf(task), 'utf8').trim() === 'RUNNING')
  if (runningTasks.length === 0) fail('the first demo run has no running task')
  writeFileSync(statusOf(runningTasks[0]), 'NEEDS_INPUT\n')
  const asked = await starterFrame
    .waitForFunction((task) => window.runEvents.some((e) => e.event === 'task.needs_you' && e.data.task === task && e.data.which === 'question'), runningTasks[0], { timeout: 30_000 })
    .then(() => true, () => false)
  // A run control (#388): the starter answers the waiting task. The confirm dialog names the extension and
  // shows forge's own line; once confirmed it runs and the command log keeps the extension's id. A
  // control off its list is refused.
  const waiting = await starterFrame.evaluate((task) => window.runEvents.find((e) => e.event === 'task.needs_you' && e.data.task === task)?.data, runningTasks[0])
  if (waiting) {
    const answering = starterFrame.evaluate(([run, task]) => window.answerTask(run, task), [waiting.run, waiting.task])
    const answerAsk = page.getByRole('alertdialog')
    await answerAsk.getByText('Starter asks to answer a task’s question').waitFor({ timeout: 10_000 })
    await answerAsk.getByText(/forge'? control retry/).first().waitFor({ timeout: 10_000 })
    if (shots) await page.screenshot({ path: join(shots, 'extension-control-confirm.png') })
    await runIn(answerAsk, 'answerAsk')
    const answered = await answering
    await answerAsk.getByRole('button', { name: 'Close' }).click({ timeout: 5_000 }).catch(() => {})
    const controlLogged = (await app('GET', '/app/commands')).body?.commands?.find((c) => c.kind === 'control.answer')
    const stopped = await starterFrame.evaluate((run) => window.stopRun(run), waiting.run)
    if (!answered.result || !controlLogged || controlLogged.extension !== 'starter' || !controlLogged.line.includes(`retry`)) {
      fail(`a run control: ${JSON.stringify(answered)}, logged ${JSON.stringify(controlLogged)}`)
    } else if (stopped.kind !== 'permission') fail(`a control off the list: ${JSON.stringify(stopped)}`)
    else step('an extension answers a waiting task once the user confirms, logged with its id; a control off its list is refused')
  }
  finishRun(working)
  const ended = await starterFrame
    .waitForFunction(() => window.runEvents.some((e) => e.event === 'run.ended' && e.data.outcome === 'finished'), null, { timeout: 30_000 })
    .then(() => true, () => false)
  const caught = await starterFrame.evaluate(() => window.catchUp())
  if (!asked) fail(`the panel did not hear task.needs_you: ${JSON.stringify(await starterFrame.evaluate(() => window.runEvents))}`)
  else if (!ended) fail(`the panel did not hear run.ended: ${JSON.stringify(await starterFrame.evaluate(() => window.runEvents))}`)
  else if (!caught.includes('task.needs_you') || !caught.includes('run.ended') || !caught.includes('task.status')) fail(`runs.events: ${caught}`)
  else step('a panel hears task.needs_you and run.ended for a demo run, and runs.events catches up')

  // ---- Declared actions (#367): a read answers at once; a change asks in the confirm dialog, which
  // shows its exact line and the extension that asked, runs once confirmed, and lands in the command log.
  const version = await starterFrame.evaluate(() => window.actRead()).catch((error) => ({ error: String(error) }))
  if (version.code !== 0 || !/^git version/.test(version.stdout ?? '')) fail(`a read action: ${JSON.stringify(version)}`)
  else step('a read action answers at once with what it printed')
  const changing = starterFrame.evaluate(() => window.actChange()).catch((error) => ({ error: String(error) }))
  const confirm = page.getByRole('alertdialog')
  await confirm.waitFor({ timeout: 10_000 })
  await confirm.getByText('git init demo').waitFor({ timeout: 10_000 })
  if (!(await confirm.textContent()).includes('Starter asks to run this')) fail(`the confirm dialog: ${await confirm.textContent()}`)
  if (shots) await page.screenshot({ path: join(shots, 'extension-act-confirm.png') })
  await runIn(confirm, 'confirm')
  const changed = await changing
  if (changed.code !== 0 || !/Initiali[sz]ed empty Git repository/.test(changed.stdout ?? '')) fail(`a change: ${JSON.stringify(changed)}`)
  await confirm.getByRole('button', { name: 'Close' }).click()
  const logged = (await app('GET', '/app/commands')).body?.commands?.find((c) => c.kind === 'extension.act')
  if (!logged || logged.extension !== 'starter' || logged.line !== 'git init demo' || logged.state !== 'done') fail(`the command log: ${JSON.stringify(logged)}`)
  else step('a change asks first with its exact line, runs once confirmed, and is in the command log')

  // ---- The network (#369): a host off the list is refused; the secret goes to the listed host's
  // request and never back to the frame; a change asks first in the app's dialog.
  const off = await starterFrame.evaluate(() => window.fetchOff())
  if (off.kind !== 'permission' || !off.message.includes('not one of the hosts')) fail(`a host off the list: ${JSON.stringify(off)}`)
  else step('a request to 127.0.0.1, a host off the list, is refused')
  const set = await starterFrame.evaluate(() => window.secretsSet())
  const reached = await starterFrame.evaluate(() => window.fetchListed())
  if (JSON.stringify(set) !== '["token"]') fail(`secrets.status: ${JSON.stringify(set)}`)
  else if (reached.result || reached.kind !== 'unavailable' || JSON.stringify(reached).includes('e2e-s3cr3t')) fail(`the listed host that does not exist: ${JSON.stringify(reached)}`)
  else step('the frame learns that its secret is set, never what it is')
  const posting = starterFrame.evaluate(() => window.fetchChange())
  const ask = page.getByRole('alertdialog')
  await ask.getByText('POST https://forge-e2e.invalid/x').waitFor({ timeout: 10_000 })
  if (shots) await page.screenshot({ path: join(shots, 'extension-fetch-confirm.png') })
  await ask.getByRole('button', { name: 'Cancel' }).click()
  const posted = await posting
  if (posted.kind !== 'cancelled') fail(`a POST the user did not send: ${JSON.stringify(posted)}`)
  else step('a POST asks first in the app’s dialog, and is not sent when cancelled')

  // ---- GitHub, the built-in extension: an app of its own over the stand-in gh (github.mjs).
  const shop = await projectAt(app, projectDir)
  if (!shop) fail(`the shop project is not listed: ${JSON.stringify((await app('GET', '/api/projects')).body)}`)
  else await app('PUT', '/app/prefs/projects.picked', shop.id)
  // Playwright places a click in a frame by the frame's own CSS pixels, which the interface size (a CSS
  // zoom of 90%) shrinks on screen: far down a long panel the click lands below the button. At 100% the
  // two agree.
  await app('PUT', '/app/prefs/app.ui-scale', 100)
  await github({ page, app, step, fail, shots, bin, env, projectDir, shop, runDirs, ghDir, ghPath, ghCalls, runIn, axe })

  // ---- CI, the built-in extension: what failed and why, over the same repository (ci.mjs).
  await ci({ page, app, step, fail, shots, bin, env, projectDir, shop, runDirs, ghDir, ghPath, ghCalls, runIn, axe })

  // ---- The forge-extension skill's worked examples (#373), added as a person would, on a real
  // repository: Branches lists its branches; Tagger tags a commit once the person confirms the line.
  const git = (...args) => spawnSync('git', ['-C', projectDir, '-c', 'user.name=e2e', '-c', 'user.email=e2e@example.invalid', ...args], { env, encoding: 'utf8', timeout: 30_000 })
  git('init', '-q', '-b', 'main')
  git('commit', '-q', '--allow-empty', '-m', 'first')
  git('commit', '-q', '--allow-empty', '-m', 'second')
  const head = git('rev-parse', '--short', 'HEAD').stdout.trim()
  const examples = join(root, 'dash', 'skills', 'forge-extension', 'examples')
  for (const name of ['branches', 'tagger']) installWhole(join(examples, name), name)
  let added = []
  for (let i = 0; i < 50 && added.length < 2; i++) {
    added = ((await app('GET', '/app/extensions')).body?.extensions ?? []).filter((e) => ['user:branches', 'user:tagger'].includes(e.key) && e.state === 'consent')
    if (added.length < 2) await page.waitForTimeout(200)
  }
  for (const e of added) await app('POST', '/app/extensions/allow', { key: e.key, digest: e.digest })
  if (added.length < 2) fail(`the skill's examples did not show: ${JSON.stringify(added.map((e) => e.key))}`)
  else {
    const branchesElement = page.locator('iframe[title="Branches"]')
    await openFromPalette('Open Branches', branchesElement)
    const branchesFrame = await (await branchesElement.elementHandle()).contentFrame()
    const listed = await branchesFrame
      .waitForFunction(() => document.getElementById('branches').items?.map((i) => i.id).join(','), null, { timeout: 15_000, polling: 100 })
      .then((h) => h.jsonValue(), () => '')
    if (listed !== 'main') fail(`the Branches example lists: ${listed || 'nothing'} (${await branchesFrame.locator('#none').getAttribute('heading')})`)
    else step('the skill\'s read-only example lists the branches of the picked project')
    const taggerElement = page.locator('iframe[title="Tagger"]')
    await openFromPalette('Open Tagger', taggerElement)
    const taggerFrame = await (await taggerElement.elementHandle()).contentFrame()
    await taggerFrame.waitForFunction(() => document.getElementById('commits').items?.length === 2, null, { timeout: 15_000, polling: 100 })
    await taggerFrame.getByRole('button', { name: /second/ }).click()
    await taggerFrame.locator('#name').fill('v1.0.0')
    await taggerFrame.getByRole('button', { name: 'Tag the picked commit…' }).click()
    const asked = page.getByRole('alertdialog')
    await asked.getByText(`git tag v1.0.0 ${head}`).waitFor({ timeout: 10_000 })
    if (shots) await page.screenshot({ path: join(shots, 'skill-example-confirm.png') })
    await runIn(asked, 'asked')
    await asked.getByRole('button', { name: 'Close' }).click()
    const tagged = await taggerFrame
      .waitForFunction(() => document.getElementById('tags').textContent.includes('v1.0.0'), null, { timeout: 15_000, polling: 100 })
      .then(() => true, () => false)
    if (!tagged || git('tag', '--list').stdout.trim() !== 'v1.0.0') fail(`the Tagger example: tags ${git('tag', '--list').stdout}`)
    else step('the skill\'s changing example tags a commit once the person confirms the exact line')
    if (shots) await page.screenshot({ path: join(shots, 'skill-example-tagger.png') })

    // Its tools, as an AI in a harness session calls them (X26): forge dash mcp lists them; a call of the
    // changing one waits for the same dialog, and runs once the person confirms.
    const mcpLines = [
      { jsonrpc: '2.0', id: 1, method: 'initialize', params: { protocolVersion: '2025-11-25', capabilities: {}, clientInfo: { name: 'e2e', version: '1' } } },
      { jsonrpc: '2.0', id: 2, method: 'tools/list', params: {} },
    ].map((m) => JSON.stringify(m)).join('\n') + '\n'
    const served = spawnSync(bin, ['mcp', '--project', projectDir], { env, input: mcpLines, encoding: 'utf8', timeout: 30_000 })
    const listedTools = served.stdout.split('\n').filter(Boolean).map((l) => JSON.parse(l)).find((m) => m.id === 2)?.result?.tools?.map((t) => t.name) ?? []
    if (!listedTools.includes('tagger__tag') || !listedTools.includes('tagger__tags')) fail(`forge dash mcp listed ${JSON.stringify(listedTools)}: ${served.stderr}`)
    else step(`forge dash mcp lists the extensions' tools to a harness: ${listedTools.join(', ')}`)
    const caller = spawn(bin, ['ext', 'call', 'tagger__tag', 'name=v1.1.0', `commit=${head}`, '--project', projectDir, '--json'], { env, stdio: ['ignore', 'pipe', 'pipe'] })
    let called = ''
    caller.stdout.on('data', (chunk) => (called += chunk))
    const callerEnded = new Promise((done) => caller.on('close', (code) => done(code)))
    const toolAsk = page.getByRole('alertdialog').filter({ hasText: 'Your AI asks' })
    const askedTool = await toolAsk.getByText(`git tag v1.1.0 ${head}`).waitFor({ timeout: 15_000 }).then(() => true, () => false)
    if (!askedTool) {
      fail('an AI\'s call of a changing tool did not ask in the app')
      caller.kill()
    } else {
      if (shots) await page.screenshot({ path: join(shots, 'tool-confirm.png') })
      await runIn(toolAsk, 'toolAsk')
      await toolAsk.getByRole('button', { name: 'Close' }).click({ timeout: 10_000 }).catch(() => {})
    }
    const callerCode = await Promise.race([callerEnded, new Promise((done) => setTimeout(() => done('timeout'), 20_000))])
    const answered = (() => { try { return JSON.parse(called) } catch { return {} } })()
    if (callerCode !== 0 || answered.result?.code !== 0 || !git('tag', '--list').stdout.includes('v1.1.0')) {
      fail(`the AI's tool call: exit ${callerCode}, ${called.slice(0, 300)}, tags ${git('tag', '--list').stdout}`)
    } else step('an AI\'s call of a changing tool shows its exact line in the app, and runs once the person confirms')
    for (const e of added) await app('POST', '/app/extensions/disable', { key: e.key })
  }
  // ---- Programs of this computer (local.mjs): the skill's example talks to a stand-in for Ollama, and only as its card says.
  await local({ page, app, step, fail, shots, origin, example: join(examples, 'ask-ollama'), install: installWhole, manageExtension, axeIn, axe })
  // ---- Project files (#378): a frame lists a folder it declares in the picked project, shows a picture
  // of it through ~project, redraws within a second when another program writes a file there, reads a
  // picked file and writes one of its own.
  const notesDir = join(projectDir, 'notes')
  mkdirSync(notesDir, { recursive: true })
  writeFileSync(join(notesDir, 'a.md'), '# First note\n')
  writeFileSync(join(notesDir, 'pic.svg'), '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="20"><rect width="40" height="20" fill="#888"/></svg>')
  installWhole(join(here, 'fixtures', 'notes'), 'notes')
  let notes
  for (let i = 0; i < 50 && !notes; i++) {
    notes = ((await app('GET', '/app/extensions')).body?.extensions ?? []).find((e) => e.key === 'user:notes' && e.state === 'consent')
    if (!notes) await page.waitForTimeout(200)
  }
  if (!notes) fail('the notes fixture did not show')
  else {
    await app('POST', '/app/extensions/allow', { key: notes.key, digest: notes.digest })
    const notesElement = page.locator('iframe[title^="Notes"]')
    await openFromPalette('Open Notes', notesElement)
    const notesFrame = await (await notesElement.elementHandle()).contentFrame()
    const listedNow = () => notesFrame.evaluate(() => window.notesListed ?? '')
    await notesFrame.waitForFunction(() => window.notesReady, null, { timeout: 15_000, polling: 100 }).catch(() => {})
    const first = await listedNow()
    const drawn = await notesFrame
      .waitForFunction(() => document.getElementById('picture').naturalWidth === 40, null, { timeout: 10_000, polling: 100 })
      .then(() => true, () => false)
    if (first !== 'a.md,pic.svg' || !drawn) fail(`the notes frame: listed "${first}", picture ${drawn ? 'drawn' : 'not drawn'}`)
    else step('a frame lists a folder it declares in the picked project and loads its picture through ~project')
    const written = Date.now()
    writeFileSync(join(notesDir, 'b.md'), '# Second note\n')
    const followed = await notesFrame
      .waitForFunction(() => window.notesListed?.includes('b.md'), null, { timeout: 5_000, polling: 50 })
      .then(() => Date.now() - written, () => -1)
    if (followed < 0 || followed > 1500) fail(`a file written by another program: ${followed < 0 ? 'never shown' : `shown after ${followed} ms`}`)
    else step(`a file written by another program shows in the frame after ${followed} ms`)
    await notesFrame.getByRole('button', { name: /a\.md/ }).click()
    const read = await notesFrame
      .waitForFunction(() => document.getElementById('text').textContent.includes('First note'), null, { timeout: 10_000, polling: 100 })
      .then(() => true, () => false)
    await notesFrame.getByRole('button', { name: 'Write a note' }).click()
    let wrote = false
    for (let i = 0; i < 50 && !wrote; i++) {
      wrote = existsSync(join(notesDir, 'from-the-frame.md'))
      if (!wrote) await page.waitForTimeout(100)
    }
    const relisted = await notesFrame
      .waitForFunction(() => window.notesListed?.includes('from-the-frame.md'), null, { timeout: 5_000, polling: 100 })
      .then(() => true, () => false)
    if (!read || !wrote || !relisted) fail(`the notes frame: read ${read}, wrote ${wrote}, listed its own file ${relisted}`)
    else step('the frame reads a picked file and writes one of its own into the folder')
    // A log with its colours, close to the 2 MB that files.read gives: written as JSON it is far longer than a message.
    const log = '\u001b[31mnot ok\u001b[0m\n'.repeat(120_000)
    writeFileSync(join(notesDir, 'log.md'), log)
    const came = await notesFrame.evaluate(async () => {
      const { forge } = await import('./~kit/forge-kit.js')
      return forge.files.read({ folder: 'notes', path: 'log.md' }).then((file) => file.text.length, (error) => error.message)
    })
    remove(join(notesDir, 'log.md'))
    if (came !== log.length) fail(`a file of ${log.length} letters reaches the frame: ${came}`)
    else step('a file of almost 2 MB reaches the frame whole')
    if (shots) await page.screenshot({ path: join(shots, 'project-files.png') })
    await app('POST', '/app/extensions/disable', { key: notes.key })
  }
  // ---- Design (design.mjs): a board of 32 frames on its canvas, worked on by hand and by an AI, played, and
  // shown in the app's own pages.
  await design({ page, app, step, fail, shots, bin, env, projectDir, runDir: runDirs[0], openFromPalette, axe, proxied, own })
  // ---- Design by hand (design-hands.mjs): what a designer does all day, on a small board of its own.
  await designHands({ page, app, step, fail, shots, bin, env, projectDir, openFromPalette })
  await designTabs({ page, app, step, fail, shots, bin, env, projectDir })
  // ---- Architecture (architecture.mjs): the map of a project of 250 files, read by hand, with the keys alone and
  // by an AI, and what a run does to it.
  await architecture({ page, app, step, fail, shots, bin, env, projectDir, runDir: runDirs.at(-1), openFromPalette, axe })
  // ---- SVG Studio (svg.mjs): a project of 300 drawings, a hostile one among them, drawn in by hand and by an AI; new ones
  // from a picture, from words and as an app's icons; and what a run did to the drawings.
  await svg({ page, app, step, fail, shots, bin, env, projectDir, runDir: runDirs[2], harnessDir: ghDir, openFromPalette, axe })
  // ---- Speak (speak.mjs), which is in the index and not built in: said, written and saved by hand and by an AI, with a
  // thread that hums in the place of its voices; and what Forge says aloud by itself.
  await speak({ page, app, step, fail, shots, bin, env, projectDir, runDir: runDirs[2], working: runDirs[1], install: installWhole, extensions: join(dash, 'extensions'), openFromPalette, manageExtension, axeIn, axe })
  // ---- Imagine (imagine.mjs), from the index too: pictures drawn, kept in the project and made lighter, by hand, from a
  // second window and by an AI, with a stand-in for ComfyUI.
  await imagine({ page, app, step, fail, shots, bin, env, projectDir, runDir: runDirs[2], install: installWhole, openFromPalette, manageExtension, axeIn, axe })
  // ---- OpenSpec (openspec.mjs), from the index too: the changes of a project that keeps its specs in files, read, handed to
  // a run, followed through it and archived, with a stand-in for the command openspec.
  await openspec({ page, app, step, fail, shots, bin, env, projectDir, config: dirs.config, programs: ghDir, runIn, install: installWhole, openFromPalette, manageExtension, axeIn, axe })
  // ---- A folder that no run was in (open-folder.mjs), opened as a project from an extension's header.
  await openFolder({ page, app, step, fail, shots, bin, env, home: dirs.home, shop: shop?.id })
  await app('PUT', '/app/prefs/app.ui-scale', 90)
  // ---- The skill an extension brings for agents in a terminal (brought-skill.mjs), into this pass's own home.
  await broughtSkill({ page, step, fail, shots, bin, env, box, home: dirs.home, dash, install: installWhole, manageExtension, axeIn })

  // ---- New extension (#374) and Send to the AI (#375): described in the app, started in a new folder
  // with the skill, a harness (the stand-in) opened there with the description typed in, unsent; its card
  // accepted, its panel shows; a problem of its page is typed into the same session, unsent.
  await manageList()
  await extensionList.getByRole('link', { name: /^New extension/ }).click()
  const form = extensionList.getByRole('form', { name: 'New extension' })
  await form.getByLabel('Name').fill('Build board')
  await form.getByLabel('What it does').fill('A panel with the runs of the picked project, and a button that reads its last commits.')
  await form.getByLabel('Built by').selectOption('claude')
  if (shots) await page.screenshot({ path: join(shots, 'new-extension.png') })
  await form.getByRole('button', { name: 'Start with claude' }).click()
  const draftDir = join(dash, 'extension-drafts', 'build-board')
  const typedIn = await page
    .waitForFunction(() => [...document.querySelectorAll('.xterm-rows > div')].map((r) => r.textContent).join('').includes('I accept its card in the app myself: never try to.'), null, { timeout: 20_000, polling: 200 })
    .then(() => true, () => false)
  const building = ((await app('GET', '/app/terminals')).body?.sessions ?? []).find((t) => t.dir === draftDir)
  if (!existsSync(join(draftDir, '.forge-skill', 'SKILL.md')) || !existsSync(join(draftDir, 'forge-extension.json'))) fail(`the draft's folder: ${draftDir}`)
  else if (!building || building.harness !== 'claude' || !typedIn) fail(`the building session: ${JSON.stringify(building)}, typed in: ${typedIn}`)
  else if (existsSync(join(ghDir, 'harness-input.log'))) fail(`the prompt was sent: ${readFileSync(join(ghDir, 'harness-input.log'), 'utf8')}`)
  else step('New extension starts a folder with the skill and opens a harness there with the description typed in, unsent')
  if (shots) await page.screenshot({ path: join(shots, 'new-extension-building.png') })
  // Started, the app is on the page of the draft, with the terminal beside it.
  await extensionPage.getByText(/Being built in/).waitFor({ timeout: 10_000 })
  await extensionPage.getByRole('button', { name: 'Allow and turn on' }).click()
  await extensionPage.getByRole('button', { name: 'Open Build board' }).first().click() // the page's own key, and its row's
  const boardElement = page.locator('iframe[title="Build board"]')
  await boardElement.waitFor({ timeout: 10_000 })
  const boardFrame = await (await boardElement.elementHandle()).contentFrame()
  const boardRuns = await boardFrame
    .waitForFunction((n) => document.querySelectorAll('#runs li').length === n && (document.querySelector('#commits li') || document.getElementById('said').textContent === 'No commit yet.'), runDirs.length, { timeout: 15_000, polling: 100 })
    .then(() => true, () => false)
  if (!boardRuns) fail(`the new extension's panel did not list the runs and the last commits: ${await boardFrame.evaluate(() => document.body.innerText)}`)
  else step('from the description to its panel, listing the runs and the last commits, without leaving the app')
  const draftMain = join(draftDir, 'main.js')
  writeFileSync(draftMain, `${readFileSync(draftMain, 'utf8')}\nsetTimeout(() => { throw new Error('e2e: send this to the AI') })\n`)
  await manageExtension('Build board')
  await page.locator('[data-tab=extension-problems]').filter({ hasText: /Problems 1$/ }).waitFor({ timeout: 10_000 }).catch(() => fail('its Problems tab does not say how many there are'))
  await extensionPage.getByRole('button', { name: 'Send to the AI' }).click()
  const sentIn = await page
    .waitForFunction(() => [...document.querySelectorAll('.xterm-rows > div')].map((r) => r.textContent).join('').includes('send this to the AI'), null, { timeout: 15_000, polling: 200 })
    .then(() => true, () => false)
  if (!sentIn || existsSync(join(ghDir, 'harness-input.log'))) fail(`Send to the AI: typed ${sentIn}, sent ${existsSync(join(ghDir, 'harness-input.log'))}`)
  else step('Send to the AI types the page\'s script error into the building session, unsent')
  if (shots) await page.screenshot({ path: join(shots, 'send-to-the-ai.png') })
  await app('DELETE', `/app/terminals/${building?.id}`)
  await manageExtension('Build board')
  await extensionPage.getByRole('button', { name: 'Remove…' }).click()
  await page.getByRole('alertdialog').getByRole('button', { name: 'Remove', exact: true }).click()
  for (let i = 0; i < 50 && existsSync(draftDir); i++) await page.waitForTimeout(100)
  if (existsSync(draftDir)) fail('Remove left the draft\'s folder')
  else step('a draft is removed, folder and all')

  const put = (key, value) => app('PUT', `/app/prefs/${key}`, value)
  // eachTheme sets each built-in theme, dark and light, and does something in it; then it puts back the first.
  const eachTheme = async (what) => {
    for (const theme of ['forge', 'slate', 'ember', 'quiet']) {
      for (const mode of ['dark', 'light']) {
        await put('theme.palette', theme)
        await put('theme', mode)
        const shown = await page
          .waitForFunction(([p, m]) => document.documentElement.dataset.palette === p && document.documentElement.dataset.theme === m, [theme, mode], { timeout: 10_000 })
          .then(() => true, () => false)
        if (shown) await what(theme, mode)
        else fail(`the app did not show ${theme}, ${mode}`)
      }
    }
    await put('theme.palette', 'forge')
    await put('theme', 'dark')
  }

  // ---- Pieces in the app's own panels (Contract 10): the starter's key and mark on every run's row, in each
  // theme. The key runs its action through the confirm dialog; the mark follows what the background page
  // says, and a slow answer holds nothing back; hidden from its own menu, the key is gone from every row.
  const goTo = (address) => page.evaluate((a) => (window.location.hash = a), address)
  // One of the app's own first: only here is a harness installed on every machine, the stand-in. The first is picked already.
  await goTo('#/library/harnesses/installed')
  if (await answers(page, page.locator('[data-harness]:not([aria-selected=true]):visible').first())) step('a row that can be pressed answers to the pointer')
  else fail('the row of a harness does not answer to the pointer')
  const everyRun = page.locator('[data-slot=every-run]')
  const runRows = everyRun.locator('[data-row]')
  const rowKeyOf = (row) => row.locator('[data-slot=row-keys] button[data-piece="starter/init"]')
  // The keys of a row are whole inside it, end where its marks begin, and lie on none of its words.
  const wholeKeys = async (row) =>
    (await row.evaluate((line) => {
      const [all, keys, marks] = [line, ...['row-keys', 'piece-marks'].map((slot) => line.querySelector(`[data-slot=${slot}]`))].map((el) => el.getBoundingClientRect())
      return keys.top >= all.top - 1 && keys.bottom <= all.bottom + 1 && keys.right <= marks.left + 1
    })) && !(await wordsUnder(row, row.locator('[data-slot=row-keys]')))
  const marksOf = () => runRows.locator('[data-piece="starter/seen"]').evaluateAll((marks) => marks.map((mark) => mark.querySelector('.font-mono')?.textContent))
  const markIs = (text, timeout = 10_000) =>
    page.waitForFunction((t) => [...document.querySelectorAll('[data-slot=every-run] [data-row]')].every((row) => row.querySelector('[data-piece="starter/seen"] .font-mono')?.textContent === t), text, { timeout, polling: 50 }).then(() => true, () => false)
  await goTo('#/runs/all/table')
  await runRows.first().waitFor({ timeout: 10_000 })
  await markIs('seen')
  await eachTheme(async (theme, mode) => {
    const without = []
    const cut = []
    for (const row of await runRows.all()) {
      await row.hover()
      if (!(await rowKeyOf(row).waitFor({ timeout: 5_000 }).then(() => true, () => false))) without.push(await row.getAttribute('data-row'))
      else if (!(await wholeKeys(row))) cut.push(await row.getAttribute('data-row'))
    }
    const marks = await marksOf()
    await page.waitForTimeout(150) // the keys' colours ease over 100 ms
    const violations = await axeIn('[data-slot=every-run]')
    if (cut.length) fail(`pieces on the runs' rows, ${theme}, ${mode}: the keys of ${cut} are cut, or lie on a mark or on words`)
    else if (without.length || marks.length !== runDirs.length || marks.some((mark) => mark !== 'seen')) fail(`pieces on the runs' rows, ${theme}, ${mode}: no key on ${without}, marks ${marks}`)
    else if (violations.length) fail(`pieces on the runs' rows, ${theme}, ${mode}: axe ${violations.join('; ')}`)
    else step(`the starter's key and mark are on each of the ${marks.length} runs' rows in ${theme}, ${mode}; axe finds nothing serious`)
    if (shots) await page.screenshot({ path: join(shots, `pieces-${theme}-${mode}.png`) })
  })
  const firstRow = runRows.first()
  await firstRow.hover()
  await rowKeyOf(firstRow).click()
  const pieceAsk = page.getByRole('alertdialog')
  await pieceAsk.getByText(/^git init run-[a-z-]+$/).waitFor({ timeout: 10_000 })
  if (shots) await page.screenshot({ path: join(shots, 'pieces-confirm.png') })
  await runIn(pieceAsk, 'pieceAsk')
  await pieceAsk.getByRole('button', { name: 'Close' }).click({ timeout: 10_000 }).catch(() => {})
  await pieceAsk.waitFor({ state: 'detached', timeout: 10_000 }).catch(() => {})
  // The dialog closes on the click: the command may still be on its way to the log, or running.
  const inLog = async () => ((await app('GET', '/app/commands')).body?.commands ?? []).find((c) => c.kind === 'extension.act' && c.extension === 'starter' && /^git init run-/.test(c.line))
  let fromRow = await inLog()
  for (let i = 0; i < 100 && (!fromRow || ['waiting', 'running'].includes(fromRow.state)); i++) {
    await new Promise((done) => setTimeout(done, 100))
    fromRow = await inLog()
  }
  if (fromRow?.state !== 'done') fail(`the key on a run's row: ${JSON.stringify(fromRow)}`)
  else step(`a key on a run's row runs its action once confirmed, filled from the row: ${fromRow.line}`)
  background = await inBackground() // the app's page was loaded anew since (design-tabs.mjs), and this one with it
  const said = Date.now()
  await background.evaluate(() => window.sayMark('again'))
  if (!(await markIs('again'))) fail(`the marks did not follow: ${await marksOf()}`)
  else step(`a mark follows its state in ${Date.now() - said} ms`)
  // A slow page: its marks stay as they were, the rows are there at once, and the new marks come late.
  await background.evaluate(() => window.sayMark('late', 2500))
  await goTo('#/home')
  await everyRun.waitFor({ state: 'detached', timeout: 10_000 })
  const back = Date.now()
  await goTo('#/runs/all/table')
  await runRows.first().waitFor({ timeout: 10_000 })
  const drawn = Date.now() - back
  const meanwhile = await marksOf()
  if (drawn > 2000 || meanwhile.some((mark) => mark !== 'again' && mark !== 'late')) fail(`a slow extension: the rows took ${drawn} ms, their marks ${meanwhile}`)
  else if (!(await markIs('late'))) fail(`a slow extension's marks never came: ${await marksOf()}`)
  else step(`with an extension that answers in 2.5 s the rows are there in ${drawn} ms, and its marks come late`)
  await background.evaluate(() => window.sayMark('seen'))
  await firstRow.hover()
  await rowKeyOf(firstRow).click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Hide this key' }).click()
  await page.getByText('Hid the key Make a repository for it').waitFor({ timeout: 10_000 })
  await firstRow.hover()
  await page.waitForTimeout(300)
  const hiddenKeys = await everyRun.locator('button[data-piece="starter/init"]').count()
  await page.getByRole('button', { name: 'Undo' }).last().click()
  await firstRow.hover()
  if (hiddenKeys) fail('hidden from its menu, the key is still on a row')
  else if (!(await rowKeyOf(firstRow).waitFor({ timeout: 5_000 }).then(() => true, () => false))) fail('Undo did not bring the key back')
  else step('hidden from its own menu, the key is gone from every row; Undo brings it back')
  // Its section on a run's page: about the run, as high as its page, which loads once the section is on screen.
  await goTo(`#/runs/${encodeURIComponent(await firstRow.getAttribute('data-row'))}`)
  await everyRun.waitFor({ state: 'detached', timeout: 10_000 })
  await runFacts(page)
  const section = page.getByRole('region', { name: 'Starter’s note' }).first()
  await section.scrollIntoViewIfNeeded({ timeout: 10_000 }).catch(() => {})
  const noteElement = section.locator('iframe[title="Starter’s note, Starter"]')
  if (!(await noteElement.waitFor({ state: 'attached', timeout: 15_000 }).then(() => true, () => false))) fail('the section is not on the run’s page')
  else {
    const noteFrame = await (await noteElement.elementHandle()).contentFrame()
    const about = await noteFrame.waitForFunction(() => window.noteReady, null, { timeout: 15_000 }).then((h) => h.jsonValue())
    const fits = await page.waitForFunction((f) => f.clientHeight > 40 && f.clientHeight < 200, await noteElement.elementHandle(), { timeout: 5_000 }).then(() => true, () => false)
    const heights = [await noteElement.evaluate((f) => f.clientHeight), await noteFrame.evaluate(() => document.body.scrollHeight)]
    if (!about.run || !about.goal || !fits) fail(`the section: about ${JSON.stringify(about)}, heights ${heights}`)
    else step(`its section is on the run's page, about ${about.run}, as high as its page (${heights.join(', ')} px)`)
    if (shots) await page.screenshot({ path: join(shots, 'pieces-section.png') })
  }

  await appStarter(page, axeIn, shots)
  await starterAgain()
  await eachTheme(async (theme, mode) => {
    const want = await page.evaluate(() => ['module', 'ink-2', 'route', 'font-sans'].map((n) => getComputedStyle(document.documentElement).getPropertyValue(`--fd-${n}`).trim()))
    const same = await starterFrame
      .waitForFunction(
        ([values, m]) => document.documentElement.dataset.theme === m && ['module', 'ink-2', 'route', 'font-sans'].every((n, i) => getComputedStyle(document.documentElement).getPropertyValue(`--fd-${n}`).trim() === values[i]),
        [want, mode],
        // Polled on a timer: a frame behind another tab draws no frames, so rAF polling would stop.
        { timeout: 5_000, polling: 100 },
      )
      .then(() => true, () => false)
    if (!same) fail(`the starter did not take the theme ${theme}, ${mode}: app ${JSON.stringify(want)}, frame ${JSON.stringify(await starterFrame.evaluate(() => [document.documentElement.dataset.theme, ...['module', 'ink-2', 'route', 'font-sans'].map((n) => getComputedStyle(document.documentElement).getPropertyValue(`--fd-${n}`).trim())]))}`)
    else step(`the starter in ${theme}, ${mode}`)
    if (shots) await page.screenshot({ path: join(shots, `starter-${theme}-${mode}.png`) })
  })
  await page.emulateMedia({ reducedMotion: 'reduce' })
  const behind = await oneStepBehind(starterFrame)
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  if (behind) fail(`with less motion what an extension sets shows one step late, in ${behind} parts of its page`)

  // Floating, then in a window of its own: the runs are there each time.
  await tabOf('Starter runs').click()
  await page.keyboard.press('Alt+Shift+KeyF')
  const floated = await page.waitForSelector('.dv-render-overlay-float iframe[title="Starter runs, Starter"]', { timeout: 10_000 }).catch(() => null)
  if (!floated) fail('the starter did not float')
  else if ((await rows(starterFrame)) !== runDirs.length) fail('floating, the starter lost its runs')
  else step('the starter floats, with its runs')
  if (shots) await page.screenshot({ path: join(shots, 'starter-float.png') })
  await context.addInitScript(() => document.addEventListener('readystatechange', () => (window.wornFirst = document.documentElement.dataset.theme ?? 'its own'), { once: true }))
  const starterWindow = context.waitForEvent('page', { timeout: 15_000 }).catch(() => null)
  await page.getByRole('button', { name: 'More actions for Starter runs' }).click()
  await pressOn(page, page.getByRole('menuitem', { name: 'Open in its own window' }))
  const window3 = await starterWindow
  const outFrame = await (await window3?.waitForSelector('iframe[title="Starter runs, Starter"]', { timeout: 15_000 }).catch(() => null))?.contentFrame()
  const outReady = await outFrame?.waitForFunction(() => window.starterReady, null, { timeout: 30_000 }).then(() => true, () => false)
  if (!outReady || (await rows(outFrame)) !== runDirs.length) fail('in its own window, the starter did not list the runs')
  else step('the starter in a window of its own, with its runs')
  // Its page loaded anew there. It wears the app's dark theme before any script of its own runs, though the system is light:
  // in its own colours it would flash white. So does one that loads itself again.
  const wornFirst = () => outFrame?.waitForFunction(() => window.starterReady && window.wornFirst, null, { timeout: 30_000 }).then((worn) => worn.jsonValue(), () => 'nothing')
  const worn = [await wornFirst()]
  await outFrame?.evaluate(() => location.reload()).catch(() => {}) // its answer may go with the page
  worn.push(await wornFirst())
  if (worn.some((theme) => theme !== 'dark')) fail(`in a dark app on a light system the starter's page begins in ${worn[0]}, and loaded again by itself in ${worn[1]}`)
  else step('its page wears the app’s theme from its first picture on, also when it loads itself again')
  if (shots && window3) await window3.screenshot({ path: join(shots, 'starter-popout.png') })
  // Its window closed, it floats over the page again, and would each time: closed there too.
  await window3?.close()
  await page.waitForSelector('.dv-render-overlay-float iframe[title="Starter runs, Starter"]', { timeout: 10_000 }).catch(() => fail('its window closed, the starter did not come back to the page'))
  await tabOf('Starter runs').click()
  await page.keyboard.press('Alt+Shift+KeyW')
  await page.waitForSelector('.dv-render-overlay-float', { state: 'detached', timeout: 10_000 }).catch(() => fail('the starter did not close'))

  // The kit's gallery: axe finds nothing serious, and Ctrl K in the frame opens the app's palette.
  await page.bringToFront()
  await page.keyboard.press('Escape')
  await page.keyboard.press('Control+KeyK')
  const field = page.locator('input[aria-label="Search or run a command"]')
  await field.fill('kit gallery', { timeout: 5_000 })
  const command = page.getByRole('option', { name: /Show the kit gallery/ })
  const commandText = await command.textContent({ timeout: 5_000 }).catch(() => '')
  // macOS names the keys by their signs.
  const chordText = process.platform === 'darwin' ? '⌥⇧G' : 'Alt Shift G'
  if (!commandText.includes('Starter') || !commandText.includes(chordText)) fail(`the starter's command in Ctrl K: "${commandText}"`)
  else step('its command shows in Ctrl K, with its key')
  await page.keyboard.press('Escape')
  await page.locator('body').click({ position: { x: 1, y: 1 } }).catch(() => {})
  await page.keyboard.press('Alt+Shift+KeyG')
  const galleryFrame = await (await page.waitForSelector('iframe[title="Kit gallery, Starter"]')).contentFrame()
  await galleryFrame.waitForFunction(() => window.galleryReady && document.querySelector('fd-diff > div'), null, { timeout: 30_000 })
  const parts = ['fd-lamp', 'fd-plate', 'fd-readout', 'fd-strip', 'fd-button', 'fd-field', 'fd-badge', 'fd-tabs', 'fd-table', 'fd-list', 'fd-empty', 'fd-toolbar', 'fd-log', 'fd-markdown', 'fd-diff', 'fd-icon', 'fd-number', 'fd-slider', 'fd-select', 'fd-segmented', 'fd-color', 'fd-search', 'fd-switch', 'fd-progress', 'fd-tree', 'fd-handle']
  const missing = await galleryFrame.evaluate((names) => names.filter((n) => !document.querySelector(n) || !customElements.get(n)), parts)
  if (missing.length) fail(`the gallery lacks ${missing.join(', ')}`)
  for (const mode of ['dark', 'light']) {
    await put('theme', mode)
    await galleryFrame.waitForFunction((m) => document.documentElement.dataset.theme === m, mode, { timeout: 5_000 }).catch(() => fail(`the gallery did not turn ${mode}`))
    await frameDrawn(galleryFrame)
    await still(galleryFrame) // the keys' colours ease to those of the theme
    // With a colour's picker open, which is drawn over the rest.
    await galleryFrame.evaluate(() => document.querySelector('.fd-picker') || document.querySelector('fd-color > .fd-chip').click())
    await galleryFrame.waitForSelector('.fd-picker', { timeout: 5_000 }).catch(() => fail('the colour picker did not open'))
    await galleryFrame.evaluate(axe.source)
    const violations = await galleryFrame.evaluate(async () =>
      (await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }, resultTypes: ['violations'] })).violations
        .filter((v) => v.impact === 'critical' || v.impact === 'serious')
        .map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(', ')}`),
    )
    if (violations.length) fail(`the gallery, ${mode}: axe ${violations.join('; ')}`)
    else step(`the gallery, ${mode}: axe finds nothing serious`)
    if (shots) await page.screenshot({ path: join(shots, `gallery-${mode}.png`) })
  }
  await put('theme', 'dark')
  await page.keyboard.press('Escape')
  await galleryFrame.evaluate(() => document.querySelector('.fd-picker')?.close())

  // The lamps of what is at work beat as one, whenever each of them came (kit/beat.js).
  await galleryFrame.evaluate(() => {
    const late = document.createElement('fd-lamp')
    late.id = 'late'
    late.setAttribute('state', 'amber')
    document.body.append(late)
  })
  const beats = () =>
    galleryFrame.evaluate(() =>
      document
        .getAnimations()
        .filter((one) => one.animationName === 'fd-halo')
        .map((one) => one.currentTime % one.effect.getComputedTiming().duration),
    )
  // The later one begins once it is drawn.
  const together = await until(async () => {
    const at = await beats()
    return at.length > 1 && new Set(at).size === 1
  })
  if (together) step('a lamp at work that comes later beats with the one that was there')
  else fail(`the lamps at work are as far in their beat as ${(await beats()).join(', ')} ms`)
  await galleryFrame.evaluate(() => document.getElementById('late').remove())

  // A press is heard though the icon that it fell on has turned into another before it ends.
  const tool = galleryFrame.getByRole('button', { name: 'Frame', exact: true })
  await tool.evaluate((el) => el.addEventListener('click', () => (window.toolHeard = true), { once: true }))
  await pressOn(page, tool, 1, () => tool.evaluate((el) => el.replaceChildren(...[...el.children].map((icon) => icon.cloneNode(true)))))
  if (await galleryFrame.waitForFunction(() => window.toolHeard, null, { timeout: 5_000, polling: 100 }).then(() => true, () => false)) step('a press on a key is heard, though its icon turns into another meanwhile')
  else fail('a press on a key was lost, as its icon turned into another before the mouse let go')

  // A press that Chrome gave to the app (workbench/stray-press.ts) is done in the page all the same.
  for (const split of [false, true]) {
    const what = split ? 'a press whose way down went to the app and whose way up came to the page' : 'a press in a page that went to the app'
    await astray(page, page.locator('iframe[title="Kit gallery, Starter"]'), 'fd-color > .fd-chip', split)
    const done = await galleryFrame.waitForSelector('.fd-picker', { timeout: 5_000 }).then(() => true, () => false)
    if (!done) fail(`${what} did nothing`)
    else step(`${what} is done at its place`)
    await galleryFrame.evaluate(() => document.querySelector('.fd-picker')?.close())
  }
  await galleryFrame.click('h1')
  await page.keyboard.press('Control+KeyK')
  const paletteOpen = await page.waitForSelector('[role=dialog][aria-label="Search or run a command"]', { timeout: 5_000 }).then(() => true, () => false)
  if (!paletteOpen) fail('Ctrl K in a frame did not open the palette')
  else {
    // The palette takes the focus from the frame, so Escape reaches it: a slow machine may take a moment.
    const focused = await page
      .waitForFunction(() => !!document.activeElement?.closest('[role=dialog][aria-label="Search or run a command"]'), null, { timeout: 5_000, polling: 100 })
      .then(() => true, () => false)
    if (!focused) fail(`the palette opened from a frame did not take the focus (on ${await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 100))})`)
    else step('Ctrl K in a frame opens the palette, with the focus in it')
  }
  await page.keyboard.press('Escape')
  const closed = await page.waitForSelector('[role=dialog][aria-label="Search or run a command"]', { state: 'detached', timeout: 5_000 }).then(() => true, () => false)
  if (!closed) {
    fail('Escape did not close the palette opened from a frame')
    await page.locator('[role=dialog][aria-label="Search or run a command"] input').focus().catch(() => {})
    await page.keyboard.press('Escape')
  }

  // Frames by keyboard: each has a title, but for those where neither a person nor the keyboard comes (inert), such as a
  // page that was left and still writes (last-moment.ts); Tab from its panel's tab goes into it, Shift+Tab out again,
  // and the app's Alt+Shift+arrow goes out of it: to the sidebar, past the last panel on the left, and from
  // there back to its panel's tab.
  const untitled = await page.evaluate(() =>
    [...document.querySelectorAll('iframe')]
      .filter((f) => !f.closest('[inert]') && (!(f.getAttribute('title') ?? '').trim() || (f.getAttribute('aria-hidden') !== null && f.tabIndex !== -1)))
      .map((f) => f.outerHTML.slice(0, 240)),
  )
  if (untitled.length) fail(`frames without a title, or hidden but reachable: ${untitled.join('; ')}`)
  else step('every frame has a title, and a hidden one is out of the Tab order')
  const galleryTitle = 'Kit gallery, Starter'
  const inGallery = () => page.evaluate((t) => document.activeElement?.getAttribute('title') === t, galleryTitle)
  const outside = () => page.evaluate(() => { const a = document.activeElement; return a?.getAttribute('aria-label') || a?.textContent?.trim().slice(0, 40) || a?.tagName })
  // Which of the frame's own stops has the focus: 'first', 'last', another, or '' when none does.
  const stopInGallery = () =>
    galleryFrame.evaluate(() => {
      const stops = [...document.querySelectorAll('a[href], button, input, select, textarea, summary, [tabindex]')].filter((el) => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length > 0)
      const a = document.activeElement
      if (!document.hasFocus() || !a || a === document.body) return ''
      return a === stops[0] ? 'first' : a === stops[stops.length - 1] ? 'last' : a.tagName.toLowerCase()
    })
  const settle = () => page.waitForTimeout(150)
  await tabOf('Kit gallery').focus()
  let tabs = 0
  while (!(await inGallery()) && tabs < 6) {
    await page.keyboard.press('Tab')
    tabs++
  }
  await settle()
  const entered = await stopInGallery()
  if (!(await inGallery()) || entered !== 'first') fail(`Tab from the gallery's tab did not reach its frame's first control (${tabs} presses, on ${entered || (await outside())})`)
  else {
    await page.keyboard.press('Shift+Tab')
    await settle()
    const back = await outside()
    if ((await inGallery()) || !/Kit gallery/.test(back)) fail(`Shift+Tab from a frame's first control went to ${back}, not its panel's own buttons`)
    else step(`Tab goes from a panel's tab into its frame, to the first control (${tabs} presses), and Shift+Tab back to the panel's buttons (${back})`)
    await page.keyboard.press('Tab')
    await settle()
    await galleryFrame.evaluate(() => {
      const stops = [...document.querySelectorAll('a[href], button, input, select, textarea, summary, [tabindex]')].filter((el) => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length > 0)
      stops[stops.length - 1]?.focus()
    })
    await page.keyboard.press('Tab')
    await settle()
    const next = await outside()
    if (await inGallery()) fail('Tab from a frame\'s last control stayed in the frame')
    else {
      await page.keyboard.press('Shift+Tab')
      await settle()
      const lastAgain = (await inGallery()) && (await stopInGallery()) === 'last'
      if (!lastAgain) fail(`Shift+Tab from ${next}, after the frame, did not come back to the frame's last control (on ${await outside()})`)
      else step(`Tab from a frame's last control goes on to ${next}, and Shift+Tab from there comes back to it`)
    }
  }
  await galleryFrame.click('h1')
  // To the sidebar, and back into the page itself: whoever goes to an extension's page has its keys there.
  const besideIt = (at) => page.waitForFunction((place) => !!document.activeElement?.closest(place), at, { timeout: 3_000, polling: 100 }).then(() => true, () => false)
  await page.keyboard.press('Alt+Shift+ArrowLeft')
  if (!(await besideIt('[data-slot=sidebar]'))) fail(`Alt+Shift+ArrowLeft from a frame did not go to the sidebar (focus on ${await outside()})`)
  else {
    const from = await outside()
    await page.keyboard.press('Alt+Shift+ArrowRight')
    if (!(await besideIt(`iframe[title="${galleryTitle}"]`))) fail(`Alt+Shift+ArrowRight from the sidebar did not go into the page (focus on ${await outside()})`)
    else if (!(await galleryFrame.waitForFunction(() => document.hasFocus(), undefined, { timeout: 3_000, polling: 100 }).then(() => true, () => false))) fail('Alt+Shift+ArrowRight went to the frame, whose page did not have the keyboard')
    else step(`Alt+Shift+ArrowLeft from a frame goes to the sidebar (${from}), and Alt+Shift+ArrowRight back into its page`)
  }

  // The same in the detail pane and in the drawer (Z17): Starter runs is a detail panel; its menu moves
  // it to the drawer, and back.
  const stepThrough = async (where) => {
    const title = 'Starter runs, Starter'
    const frame = await (await page.waitForSelector(`iframe[title="${title}"]`)).contentFrame()
    const inIt = () => page.evaluate((t) => document.activeElement?.getAttribute('title') === t, title)
    await tabOf('Starter runs').focus()
    let presses = 0
    while (!(await inIt()) && presses < 8) {
      await page.keyboard.press('Tab')
      presses++
    }
    await settle()
    const first = await frame.evaluate(() => {
      const stops = [...document.querySelectorAll('a[href], button, input, select, textarea, summary, [tabindex]')].filter((el) => el.tabIndex >= 0 && !el.disabled && el.getClientRects().length > 0)
      return document.hasFocus() && !!stops.length && document.activeElement === stops[0]
    })
    if (!(await inIt()) || !first) return fail(`${where}: Tab from the Starter runs tab did not reach its frame's first control (${presses} presses, on ${await outside()})`)
    await page.keyboard.press('Shift+Tab')
    await settle()
    if (await inIt()) fail(`${where}: Shift+Tab from the frame's first control stayed in it`)
    else step(`${where}: Tab goes from a panel's tab into its frame (${presses} presses), Shift+Tab back out (${await outside()})`)
  }
  const moveStarter = async (to) => {
    await page.getByRole('button', { name: 'More actions for Starter runs' }).first().click()
    await pressOn(page, page.getByRole('menuitem', { name: to }))
    await page.waitForTimeout(300)
  }
  await starterAgain()
  await stepThrough('the detail pane')
  await moveStarter('The drawer')
  const inDrawer = await page.evaluate(() => {
    const r = document.querySelector('iframe[title="Starter runs, Starter"]')?.getBoundingClientRect()
    return !!r && r.top > window.innerHeight / 2
  })
  if (!inDrawer) fail('Move to the drawer did not put Starter runs at the foot of the page')
  else await stepThrough('the drawer')
  await moveStarter('The detail pane')

  // Its layout is a workspace, under From extensions in the Workspaces sidebar, and loads its panel
  // beside the app's.
  const before = await page.evaluate(() => window.location.hash)
  await page.getByRole('navigation', { name: 'Areas' }).getByRole('link', { name: 'Workspaces' }).click()
  const fromExtensions = page.getByRole('complementary', { name: 'Workspaces sidebar' }).getByRole('group', { name: 'From extensions' })
  await fromExtensions.getByRole('link', { name: /Starter side by side/ }).click({ timeout: 10_000 })
  const laidOut = await page
    .waitForFunction(() => document.querySelector('iframe[title="Starter runs, Starter"]') && document.querySelector('[data-slot=runs-panel]'), null, { timeout: 10_000 })
    .then(() => true, () => false)
  if (!laidOut) fail('the starter\'s layout did not load its panels')
  else step('its layout is a workspace under From extensions, and loads its panels')
  if (shots) await page.screenshot({ path: join(shots, 'extension-layout.png') })
  await page.evaluate((a) => (window.location.hash = a), before)

  // ---- forge dash ext new, then ext dev: the new extension shows in the app, and a save reloads it.
  const made = spawnSync(bin, ['ext', 'new', 'Dev board', '--in', join(box, 'work'), '--json'], { env, encoding: 'utf8', timeout: 30_000 })
  const draft = JSON.parse(made.stdout || '{}').dir
  if (made.status !== 0 || !draft) throw new Error(`ext new: ${made.status} ${made.stdout} ${made.stderr}`)
  const checked = spawnSync(bin, ['ext', 'check', draft], { env, encoding: 'utf8', timeout: 30_000 })
  if (checked.status !== 0) fail(`ext check of a new extension: ${checked.status} ${checked.stdout}`)
  const dev = spawn(bin, ['ext', 'dev', draft, '--json'], { env, stdio: ['ignore', 'pipe', 'pipe'] })
  let devOut = ''
  const devSaid = (n) =>
    new Promise((done) => {
      const look = () => (devOut.trim().split('\n').filter(Boolean).length >= n ? done(true) : setTimeout(look, 100))
      setTimeout(() => done(false), 15_000)
      look()
    })
  dev.stdout.on('data', (chunk) => (devOut += chunk))
  try {
    if (!(await devSaid(1))) throw new Error(`ext dev said nothing: ${devOut}`)
    listed = await app('GET', '/app/extensions')
    const drafted = listed.body?.extensions?.find((e) => e.key === `dev:${draft}`)
    if (drafted?.state !== 'consent') throw new Error(`ext dev: ${JSON.stringify(drafted)}`)
    if ((await app('POST', '/app/extensions/allow', { key: drafted.key, digest: drafted.digest })).status !== 200) throw new Error('the draft was not allowed')
    await openFromPalette('Open the Dev board panel', page.locator('iframe[title="Dev board"]'))
    const draftFrame = await (await page.waitForSelector('iframe[title="Dev board"]')).contentFrame()
    await draftFrame.waitForFunction((n) => document.querySelectorAll('#runs li').length === n, runDirs.length, { timeout: 30_000 })
    step(`ext new, then ext dev: the new extension lists the ${runDirs.length} runs`)
    const index = join(draft, 'index.html')
    writeFileSync(index, readFileSync(index, 'utf8').replace('>Runs</h2>', '>Saved runs</h2>'))
    const reloaded = await draftFrame
      .waitForFunction(() => [...document.querySelectorAll('h2')].some((h) => h.textContent === 'Saved runs'), null, { timeout: 15_000 })
      .then(() => true, () => false)
    if (!reloaded || !(await devSaid(2))) fail(`a save did not reload the panel (ext dev said: ${devOut})`)
    else step('a save reloads its panel')
    if (shots) await page.screenshot({ path: join(shots, 'ext-dev.png') })

    // A script error of its page lands in its Problems; ext check --live loads its panels again, hidden,
    // and reports the error it met there (exit 5).
    const thrown = 'e2e: a live check sees this'
    const main = join(draft, 'main.js')
    writeFileSync(main, `${readFileSync(main, 'utf8')}\nsetTimeout(() => { throw new Error('${thrown}') })\n`)
    const metError = async () => {
      const got = await app('GET', '/app/extensions')
      return got.body?.extensions?.find((e) => e.key === `dev:${draft}`)?.runtime?.find((p) => p.method === 'script' && p.problem.includes(thrown))
    }
    const seenAt = await (async () => {
      for (let i = 0; i < 100; i++) {
        const p = await metError()
        if (p) return p.at
        await new Promise((done) => setTimeout(done, 150))
      }
      return 0
    })()
    if (!seenAt) fail('a script error of the page is not among its problems')
    else step('a script error of its page is among its problems')
    const live = spawn(bin, ['ext', 'check', '--live', '--json', draft], { env, stdio: ['ignore', 'pipe', 'pipe'] })
    let liveOut = ''
    live.stdout.on('data', (chunk) => (liveOut += chunk))
    const liveCode = await new Promise((done) => live.once('exit', done))
    const liveResult = Object.values(JSON.parse(liveOut || '{}'))[0] ?? {}
    const liveSaw = (liveResult.live ?? []).find((p) => p.method === 'script' && p.problem.includes(thrown))
    if (liveCode !== 5 || !liveSaw || liveSaw.at <= seenAt || !liveSaw.fix) fail(`ext check --live: ${liveCode} ${liveOut}`)
    else step('ext check --live loads its panels in the app and reports the error they met (exit 5)')
  } finally {
    dev.kill('SIGINT')
    await new Promise((done) => (dev.exitCode !== null ? done() : dev.once('exit', done)))
  }
  if (!windows) {
    listed = await app('GET', '/app/extensions')
    if (listed.body?.extensions?.some((e) => e.key === `dev:${draft}`)) fail('ext dev stopped, and the app still loads its folder')
    else step('ext dev stopped, and the app let the folder go')
  }

  // ---- Background pages (#376): of the app's windows, one runs them; with every panel of the
  // extension closed, a run added tells the bell once (ui.notify, once per key).
  const second = await context.newPage()
  await second.goto(link)
  await second.waitForSelector('[data-slot=page-header]')
  await page.waitForTimeout(2000)
  const backgroundsHere = await page.locator('iframe[title="Starter, background"]').count()
  const backgroundsThere = await second.locator('iframe[title="Starter, background"]').count()
  if (backgroundsHere !== 1 || backgroundsThere !== 0) fail(`background pages: ${backgroundsHere} in the first window, ${backgroundsThere} in the second`)
  else step('two windows of the app run one background page, in the window opened first')
  await lostOnTheWay(second, { address: '#/extensions/starter/runs', title: 'Starter runs, Starter', ready: () => window.starterReady, step, fail })
  await second.close()
  await page.bringToFront()
  const layoutBefore = await page.evaluate(() => window.location.hash)
  await page.getByRole('navigation', { name: 'Areas' }).getByRole('link', { name: 'Terminals' }).click()
  await page.waitForTimeout(500)
  const starterPanels = await page.locator('iframe[data-slot=extension-frame][data-extension=starter]').count()
  const more = spawnSync(python, ['-X', 'utf8', '-I', join(root, 'ui', 'tools', 'demo_runs.py'), join(box, 'more-runs'), '--runs', '3'], { env, encoding: 'utf8', timeout: 120_000 })
  const moreDirs = more.stdout.split(/\r?\n/).filter(Boolean)
  // The second of them runs in the shop project too, for the triggers below. It and the one that is there began on
  // branches that are on GitHub without a pull request.
  worksIn(runDirs[1], projectDir, 'docs/online')
  if (moreDirs[1]) worksIn(moreDirs[1], projectDir, 'fix/empty-search')
  writeFileSync(join(dirs.config, 'forge', 'runs', 'e2e.txt'), `# the extensions pass's demo runs\n${[...runDirs, ...moreDirs].join('\n')}\n`)
  const counted = () => app('GET', '/app/notifications').then((r) => (r.body?.notes ?? []).filter((n) => n.kind === 'extension' && n.extension === 'starter'))
  let told = []
  for (let i = 0; i < 100 && told.length === 0; i++) {
    told = await counted()
    if (told.length === 0) await page.waitForTimeout(200)
  }
  await page.waitForTimeout(2500)
  told = await counted()
  const titles = told.map((n) => n.title)
  if (starterPanels !== 0) fail(`the starter still had ${starterPanels} panels open`)
  else if (more.status !== 0 || !titles.length || !titles.every((t) => /^\d+ runs now$/.test(t)) || new Set(titles).size !== titles.length) fail(`the bell: ${JSON.stringify(titles)} (${more.stderr})`)
  else step(`with every panel of it closed, its background page told the bell once: ${titles.join(', ')}`)

  // ---- Triggers (#389): with every panel closed, a finished run in the shop project makes Keeper, a fixture of
  // this pass, offer in the bell to keep its work under a tag: once, and nothing runs. Reviewed from the bell, it
  // runs through the confirm dialog with its git line, and the command log names the event. With its switch on in the
  // Extensions panel, the next run's work is kept without asking, and is logged.
  installWhole(join(here, 'fixtures', 'keeper'), 'keeper')
  const keeperNow = () => app('GET', `/app/extensions?project=${encodeURIComponent(projectDir)}`).then((r) => (r.body?.extensions ?? []).find((e) => e.key === 'user:keeper'))
  let keeper
  for (let i = 0; i < 50 && keeper?.state !== 'consent'; i++) {
    keeper = await keeperNow()
    if (keeper?.state !== 'consent') await page.waitForTimeout(200)
  }
  await app('POST', '/app/extensions/allow', { key: keeper.key, digest: keeper.digest })
  await app('POST', '/app/extensions/enable', { key: 'built-in:github' })
  // GitHub's background page is there once it has said which pull request a run has.
  await page.evaluate(() => (window.location.hash = '#/runs/all/table'))
  await page.locator('[data-piece="github/pull"]').first().waitFor({ timeout: 20_000 })
  const githubPanels = await page.locator('iframe[data-slot=extension-frame][data-extension=github]').count()
  const workOf = (dir) => `forge/${readFileSync(join(dir, 'run_id'), 'utf8').trim()}-integration`
  const kept = () => git('tag', '--list', 'kept-*').stdout.split('\n').filter(Boolean)
  for (const dir of [runDirs[1], moreDirs[1]].filter(Boolean)) git('branch', workOf(dir), 'main')
  const notesOf = (id, has = () => true) => app('GET', '/app/notifications').then((r) => (r.body?.notes ?? []).filter((n) => n.extension === id && has(n)))
  const offers = () => notesOf('keeper', (n) => n.offer)
  finishRun(runDirs[1])
  let offered = []
  for (let i = 0; i < 100 && offered.length === 0; i++) {
    offered = await offers()
    if (offered.length === 0) await page.waitForTimeout(200)
  }
  await page.waitForTimeout(2500)
  offered = await offers()
  const work = workOf(runDirs[1])
  if (offered.length !== 1 || offered[0].offer.fields.branch !== work || kept().length) {
    fail(`the offer: ${JSON.stringify(offered)}, fired ${JSON.stringify((await keeperNow())?.fired)}, kept ${kept()}`)
  } else step(`with no panel of it open, a finished run made an extension offer its action in the bell, once, running nothing: ${offered[0].offer.line}`)
  if (offered.length) {
    await page.getByRole('button', { name: /^Notifications/ }).click()
    await page.getByRole('dialog', { name: 'Notifications' }).getByRole('button', { name: /Review the command/ }).first().click()
    const offerAsk = page.getByRole('alertdialog')
    await offerAsk.getByText(/Keeper offers to run this after a run ended in its project/).waitFor({ timeout: 10_000 })
    await offerAsk.getByText(offered[0].offer.line, { exact: false }).first().waitFor({ timeout: 10_000 })
    if (shots) await page.screenshot({ path: join(shots, 'trigger-offer-confirm.png') })
    await runIn(offerAsk, 'offerAsk')
    for (let i = 0; i < 50 && kept().length === 0; i++) await page.waitForTimeout(200)
    await offerAsk.getByRole('button', { name: 'Close' }).click({ timeout: 5_000 }).catch(() => {})
    const offerLogged = ((await app('GET', '/app/commands')).body?.commands ?? []).find((c) => c.kind === 'extension.act' && c.extension === 'keeper' && /^run\.ended #\d+$/.test(c.trigger ?? ''))
    if (kept().length !== 1 || !offerLogged) fail(`the offer reviewed: kept ${kept()}, logged ${JSON.stringify(offerLogged)}`)
    else step(`reviewed from the bell, it ran once confirmed, logged with its event (${offerLogged.trigger})`)
  }

  // The same run has a note of GitHub's, for its work has no pull request: a press leads to the form that opens one.
  const pulls = await until(async () => (await notesOf('github', (n) => n.opens?.context?.branch === work))[0])
  if (githubPanels !== 0 || !pulls) fail(`GitHub on a run that is finished: ${githubPanels} panels open, the bell has ${JSON.stringify((await notesOf('github')).map((n) => n.title))}`)
  else {
    await page.getByRole('button', { name: /^Notifications/ }).click()
    await page.getByRole('dialog', { name: 'Notifications' }).getByRole('button', { name: pulls.title }).click()
    const github = await pageOf(page, 'github', 'GitHub', () => !!document.querySelector('.form'))
    const form = await github.locator('.form').innerText()
    if (!form.includes(work)) fail(`GitHub's note opened: ${form}`)
    else step(`a note of GitHub's leads to the form for the run's pull request: ${pulls.title}`)
  }

  await manageExtension('Keeper')
  const triggersSection = extensionPage.getByRole('region', { name: 'Triggers' })
  await triggersSection.waitFor({ timeout: 10_000 })
  await triggersSection.getByRole('checkbox', { name: 'Run without asking in this project' }).click()
  await page.waitForFunction(() => document.querySelector('[data-slot=extension-triggers] input[type=checkbox]')?.checked, null, { timeout: 10_000 }).catch(() => {})
  if (shots) await page.screenshot({ path: join(shots, 'extension-triggers.png') })
  const autoOn = (await keeperNow())?.triggers?.[0]?.auto === true
  const offersBefore = (await offers()).length
  if (moreDirs[1]) finishRun(moreDirs[1])
  for (let i = 0; i < 100 && kept().length < 2; i++) await page.waitForTimeout(200)
  await page.waitForTimeout(1000)
  const autoLogged = ((await app('GET', '/app/commands')).body?.commands ?? []).filter((c) => c.kind === 'extension.act' && c.extension === 'keeper' && c.line.includes(workOf(moreDirs[1])))
  const lately = (await keeperNow())?.fired ?? []
  if (!autoOn || kept().length !== 2 || autoLogged.length !== 1 || !autoLogged[0].trigger || (await offers()).length !== offersBefore || lately[0]?.outcome !== 'ran') {
    fail(`without asking: switch ${autoOn}, kept ${kept()}, logged ${JSON.stringify(autoLogged)}, fired ${JSON.stringify(lately.slice(0, 2))}`)
  } else step("with its switch on in the Extensions panel, the next finished run's work was kept without asking, logged with its event")
  // Its Activity tells it once: what the trigger did, with the command it ran.
  await page.locator('[data-tab=extension-activity]').click()
  const didRow = page.locator('[data-slot=extension-activity] li').filter({ hasText: workOf(moreDirs[1]) })
  await didRow.first().waitFor({ timeout: 10_000 }).catch(() => {})
  const activity = await didRow.allTextContents()
  if (activity.length !== 1 || !activity[0].includes('after a run ended')) fail(`Activity tells what the trigger did: ${JSON.stringify(activity)}`)
  else step('its Activity tells what the trigger did, once, with the command it ran')
  if (shots) await page.screenshot({ path: join(shots, 'extension-activity.png') })
  await app('POST', '/app/extensions/disable', { key: 'user:keeper' })
  await app('POST', '/app/extensions/disable', { key: 'built-in:github' })
  if (layoutBefore) await page.evaluate((a) => (window.location.hash = a), layoutBefore)

  for (const error of errors) fail(error)
  // To take a picture, Playwright looks into each page, which counts as a press there: the hostile one could open its link.
  await Promise.all(pictures)

  // Its page never ends its work: that is its own trouble, and it is over once it is turned off.
  await page.evaluate((to) => (window.location.hash = to), '#/extensions/hostile/probe')
  const looping = await (await page.waitForSelector('iframe[data-slot=extension-frame][data-extension=hostile]')).contentFrame()
  for (const [name, outcome] of Object.entries(await probed(() => looping, 'probe ran again'))) if (!heldBack([name, outcome])) fail(`opened again, ${name}: ${outcome}`)
  await apart(page, looping, { step, fail })

  // Turned off in the Extensions panel, its address answers nothing; removed there, it is gone.
  const frameAddress = origin + hostile.frame + 'index.html'
  if ((await fetch(frameAddress)).status !== 200) fail('its page is not served while it is on')
  await page.bringToFront()
  await manageExtension('Hostile')
  await extensionPage.getByRole('button', { name: 'Turn off' }).click()
  await extensionPage.getByText('It is off: nothing of it runs.').waitFor({ timeout: 10_000 })
  if ((await fetch(frameAddress)).status !== 404) fail('its page is still served after it was turned off')
  listed = await app('GET', '/app/extensions')
  if (listed.body?.extensions?.find((e) => e.id === 'hostile')?.frame) fail('the list still gives an address after it was turned off')
  else step('turned off in the Extensions panel: its address answers nothing')
  await extensionPage.getByRole('button', { name: 'Remove…' }).click()
  const removeDialog = page.getByRole('alertdialog')
  await removeDialog.waitFor()
  if (shots) await page.screenshot({ path: join(shots, 'extensions-remove.png') })
  await removeDialog.getByRole('button', { name: 'Remove', exact: true }).click()
  // Removed, it has no page: the list of the others takes its place.
  await extensionList.getByRole('link', { name: 'Hostile', exact: true }).waitFor({ state: 'detached', timeout: 10_000 }).catch(() => {})
  await extensionList.waitFor({ timeout: 10_000 }).catch(() => fail('the list did not take the place of the page of the removed one'))
  listed = await app('GET', '/app/extensions')
  if (listed.body?.extensions?.some((e) => e.id === 'hostile') || existsSync(join(dash, 'extensions', 'hostile'))) fail('Remove left the extension')
  else step('removed in the Extensions panel, folder and all')

  // Model comes from dash/extensions, where forge keeps the extensions that are in the index and not in the binary.
  await model({ page, app, step, fail, shots, bin, env, projectDir, runDir: moreDirs.at(-1), harnessDir: ghDir, install: () => installWhole(join(root, 'dash', 'extensions', 'model'), 'model'), openFromPalette, axe })

  // Last, since the app stops and starts at another address.
  await designAgain({ page, step, fail, bin, env, projectDir })
  await svgAgain({ page, step, fail, bin, env, projectDir })
  await modelAgain({ page, step, fail, bin, env, projectDir })
  // From here on the app may only look.
  await architectureAgain({ page, step, fail, bin, env, projectDir })
  await svgLocked({ page, step, fail, bin, env, projectDir })
  await speakLocked({ page, step, fail, bin, env, projectDir })
  await imagineLocked({ page, step, fail, bin, env, projectDir })
  await modelLocked({ page, step, fail, bin, env, projectDir })
  await openspecLocked({ page, step, fail, bin, env, projectDir, config: dirs.config })
} catch (error) {
  // Where it stopped, in words as well: the picture is kept apart from the log.
  const where = await failurePage?.evaluate(() => [location.hash, ...[...document.querySelectorAll('[role=dialog], [role=alertdialog], [data-slot=toast]')].map((el) => el.textContent.trim().slice(0, 200))].join(' | ')).catch(() => '')
  // The words of an extension's page that shows are in a frame of its own. One that does not answer is let be.
  const pages = await Promise.all((failurePage?.frames() ?? []).slice(1).map((frame) => Promise.race([
    frame.evaluate(() => innerHeight > 200 && document.body.innerText.replace(/\s+/g, ' ').trim().slice(0, 2000)).catch(() => ''),
    new Promise((done) => setTimeout(done, 2000)),
  ])))
  const told = [where && `at ${where}`, ...pages.filter(Boolean).map((words) => `in an extension's page: ${words}`)].filter(Boolean)
  fail([`the pass stopped: ${error.stack ?? error}`, ...told].join('\n    '))
} finally {
  await Promise.all(pictures)
  await closing(browser)
  if (failures.length) console.error(appLog(bin, env))
  spawnSync(bin, ['stop', '--force'], { env, cwd: root, timeout: 30_000 })
}

proxy.close()
const others = proxied.filter((line) => !own(line))
if (others.length) fail(`the browser tried to reach other hosts: ${others.join(' | ')}`)
else step(`the browser tried to reach no other host, the whole pass long${proxied.length ? ` (Chrome's own services: ${proxied.length})` : ''}`)
step(failures.length ? `${failures.length} failure(s)` : 'passed')
if (failures.length) {
  console.error(`\nThe pass failed; its folder is kept: ${box}`)
  process.exit(1)
}
try {
  rmSync(box, { recursive: true, force: true })
} catch {
  // Windows can hold a file of a process that just ended
}
soonOver()

// appStarter runs forge dash ext new --template app as it is written: a page of its own whose notes are files
// of the project, an AI's tool that writes one, each change taken back and done again from the header's keys,
// and its entry and mark on a run's row.
async function appStarter(page, axeIn, shots) {
  const goTo = (address) => page.evaluate((a) => (window.location.hash = a), address)
  const made = spawnSync(bin, ['ext', 'new', 'Team notes', '--template', 'app', '--in', join(dash, 'extensions'), '--json'], { env, encoding: 'utf8', timeout: 30_000 })
  if (made.status !== 0) return fail(`ext new --template app: ${made.status} ${made.stdout} ${made.stderr}`)
  let entry
  for (let i = 0; i < 50 && !entry; i++) {
    entry = ((await app('GET', '/app/extensions')).body?.extensions ?? []).find((e) => e.key === 'user:team-notes')
    if (!entry) await page.waitForTimeout(200)
  }
  if (entry?.state !== 'consent' || entry.problems?.length) return fail(`the app starter: ${JSON.stringify(entry)}`)
  await app('POST', '/app/extensions/allow', { key: entry.key, digest: entry.digest })
  // A click on its tile, and its page has the keyboard, as an app of its own would.
  const address = () => page.evaluate(() => window.location.hash)
  const before = await address()
  await page.getByRole('navigation', { name: 'Areas' }).getByRole('link', { name: 'Team notes' }).click({ timeout: 15_000 })
  const element = page.locator('iframe[title="Notes, Team notes"]')
  await element.waitFor({ timeout: 15_000 })
  const typing = await page.waitForFunction(() => document.activeElement?.getAttribute('title'), null, { timeout: 10_000, polling: 100 }).then((h) => h.jsonValue(), () => 'nothing')
  if (typing !== 'Notes, Team notes') fail(`after a click on its tile the keyboard is with ${typing}, not with its page`)
  else step('a click on an extension’s tile gives its page the keyboard')
  // Which hands the app its keys, Back and Forward among them, and leaves the browser its own, such as Ctrl F.
  const [cmd, back, forward] = process.platform === 'darwin' ? ['Meta', 'Meta+BracketLeft', 'Meta+BracketRight'] : ['Control', 'Alt+ArrowLeft', 'Alt+ArrowRight']
  const its = await address()
  const first = await (await element.elementHandle()).contentFrame()
  await first.evaluate(() => window.addEventListener('keydown', ({ code, defaultPrevented }) => (window.last = [code, defaultPrevented])))
  await page.keyboard.press(`${cmd}+f`)
  const find = await until(() => first.evaluate(() => window.last?.[0] === 'KeyF' && window.last))
  await page.keyboard.press(back)
  const went = await until(async () => (await address()) === before)
  await page.keyboard.press(forward)
  const came = went && (await until(async () => (await address()) === its))
  if (!find || find[1] || !came) fail(`on an extension’s page: ${cmd} F ${JSON.stringify(find)}, ${back} ${went}, ${forward} ${came}, at ${await address()}`)
  else step('from an extension’s page the keys for Back and Forward go to the app, and Ctrl F stays with the browser')
  await element.waitFor({ timeout: 15_000 })
  const frame = await (await element.elementHandle()).contentFrame()
  const rows = () => frame.evaluate(() => [...document.querySelectorAll('.fd-tree-row, fd-tree [role=treeitem]')].map((row) => row.textContent.trim()))
  const file = (name) => join(projectDir, 'notes', `${name}.md`)
  const holds = async (name, want) => {
    for (let i = 0; i < 100; i++) {
      const now = contentsOf(file(name))
      if (now === want || (want instanceof RegExp && now !== null && want.test(now))) return true
      await page.waitForTimeout(100)
    }
    return false
  }

  // Written by a person: the header's key, the app's prompt, and what is typed is in the file a moment later.
  await page.getByRole('button', { name: 'New note', exact: true }).click()
  await page.getByLabel('Its name').fill('Release plan')
  await page.keyboard.press('Enter')
  const field = frame.getByRole('textbox', { name: 'The text of Release plan' })
  await field.waitFor({ timeout: 10_000 })
  await pressOn(page, field)
  await field.fill('# Release plan\n\nOn Monday')
  await page.keyboard.press(process.platform === 'darwin' ? 'Alt+Backspace' : 'Control+Backspace') // the word before
  await page.keyboard.type('Friday.\n')
  if (!(await holds('Release plan', '# Release plan\n\nOn Friday.\n'))) fail(`the app starter: what was typed is not in ${file('Release plan')}, which holds ${JSON.stringify(existsSync(file('Release plan')) && readFileSync(file('Release plan'), 'utf8'))}`)
  else step('ext new --template app: a note typed on its page, a word of it taken back with the keys for that, is a file in the project')

  // Written by an AI: its tool answers in the background page, the page shows it, and it is one step to undo.
  const caller = spawn(bin, ['ext', 'call', 'team-notes__write', 'name=How it ships', 'text=# How it ships', '--by', 'Claude Code', '--project', projectDir, '--json'], { env, stdio: ['ignore', 'pipe', 'pipe'] })
  let answer = ''
  caller.stdout.on('data', (chunk) => (answer += chunk))
  caller.stderr.on('data', (chunk) => (answer += chunk))
  const code = await new Promise((done) => caller.on('close', done))
  const listed = await frame.waitForFunction(() => document.querySelector('fd-tree').rows.some((row) => row.id === 'How it ships'), null, { timeout: 10_000, polling: 100 }).then(() => true, () => false)
  await page.getByRole('button', { name: 'Undo: Write How it ships' }).click({ timeout: 10_000 }).catch(() => {})
  const undone = await holds('How it ships', null)
  await page.getByRole('button', { name: 'Redo: Write How it ships' }).click({ timeout: 10_000 }).catch(() => {})
  const redone = await holds('How it ships', '# How it ships')
  if (code !== 0 || !listed || !undone || !redone) fail(`the app starter's tool: exit ${code}, listed ${listed} (${await rows()}), undone ${undone}, redone ${redone}: ${answer}`)
  else step('a note an AI writes with its tool shows on the page, which takes it back and writes it again')

  // Without the room for all its words the header stays one row: the words give way, and each key keeps its name.
  const size = page.viewportSize()
  const heads = []
  for (const width of [900, 640, 480]) {
    await page.setViewportSize({ width, height: size.height })
    await page.waitForTimeout(300)
    heads.push(
      await page.evaluate(() => {
        const row = document.querySelector('[data-slot=page-header] > [data-window-drag]')
        return row.scrollWidth <= row.clientWidth + 1 && row.clientHeight < 60
      }),
    )
  }
  const keyed = await page.getByRole('button', { name: 'New note', exact: true }).isVisible()
  await page.setViewportSize(size)
  if (heads.includes(false) || !keyed) fail(`the header of an extension's page in a narrow window: one row ${heads}, its key ${keyed}`)
  else step('in a window of 900, 640 and 480 pixels the header of an extension stays one row, with its keys')

  for (const mode of ['light', 'dark']) {
    await app('PUT', '/app/prefs/theme', mode)
    await frame.waitForFunction((m) => document.documentElement.dataset.theme === m, mode, { timeout: 10_000, polling: 100 })
    await frameDrawn(frame)
    await still(frame)
    await frame.evaluate(axe.source)
    const violations = await frame.evaluate(async () =>
      (await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }, resultTypes: ['violations'] })).violations
        .filter((v) => v.impact === 'critical' || v.impact === 'serious')
        .map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(', ')}`),
    )
    const around = await axeIn('main')
    if (violations.length || around.length) fail(`the app starter, ${mode}: axe ${[...violations, ...around].join('; ')}`)
    else step(`the app starter and the chat beside it, ${mode}: axe finds nothing serious`)
    if (shots) await page.screenshot({ path: join(shots, `app-starter-${mode}.png`) })
  }

  // On a run's row: its entry in the menu opens the page about that run, and the mark says that it has a note.
  const inProject = ((await app('GET', '/api/runs')).body?.runs ?? []).filter((r) => r.repo === projectDir)
  const run = inProject[0]
  await goTo('#/runs/all/table')
  const row = page.locator(`[data-slot=every-run] [data-row="${run?.key}"]`)
  await row.waitFor({ timeout: 10_000 })
  await row.click({ button: 'right' })
  await page.getByRole('menuitem', { name: 'Write a note about it' }).click()
  const about = page.locator('iframe[title="Notes, Team notes"]')
  await about.waitFor({ timeout: 15_000 })
  const aboutFrame = await (await about.elementHandle()).contentFrame()
  const opened = await aboutFrame
    .waitForFunction(() => document.querySelector('textarea')?.getAttribute('aria-label'), null, { timeout: 15_000, polling: 100 })
    .then((handle) => handle.jsonValue(), () => '')
  await goTo('#/runs/all/table')
  const marked = await row.locator('[data-piece="team-notes/noted"]').waitFor({ timeout: 10_000 }).then(() => true, () => false)
  const marks = await page.locator('[data-slot=every-run] [data-piece="team-notes/noted"]').count()
  const same = inProject.filter((r) => r.goal === run.goal).length // a note is about a goal
  if (!opened.endsWith(run?.goal.split('\n')[0].replace(/[:,]/g, '')) || !marked || marks !== same) fail(`the app starter on a run's row: opened ${JSON.stringify(opened)}, marked ${marked}, ${marks} marks`)
  else step(`from a run's row its menu entry writes the note about that run (${opened}), and the row's mark says it has one`)
  if (shots) await page.screenshot({ path: join(shots, 'app-starter-row.png') })

  // From another page of the app: the manifest's command in Ctrl K opens its page, which begins a new note.
  await page.keyboard.press('Control+k')
  await page.getByRole('combobox', { name: 'Search or run a command' }).fill('new note')
  await page.getByRole('option', { name: /^New note/ }).click()
  await page.getByLabel('Its name').fill('From')
  // The palette still fades: once it is gone, what is typed goes on into the question.
  await page.locator('[role=dialog][aria-label="Search or run a command"]').waitFor({ state: 'detached' })
  await page.keyboard.type(' anywhere')
  await page.keyboard.press('Enter')
  if (!(await holds('From anywhere', /^# From anywhere/))) fail('the app starter: “New note” of Ctrl K made none')
  else step('Ctrl K begins a new note from another page of the app')
  await app('POST', '/app/extensions/disable', { key: entry.key })
  // Its page says so once the app has heard of it: what a later step opens before that is put on a page that goes.
  await page.getByText('Team notes is turned off').waitFor()
}
