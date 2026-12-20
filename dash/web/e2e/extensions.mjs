// The extensions' end-to-end pass (#361, the door's security tests): the real forge-dash binary, a real
// Chrome and a hostile extension (e2e/fixtures/hostile) that tries every way out of its frame: the
// app's routes, the data server's, the websocket, its parent, the top window, a new window, a form post,
// storage, other sites. Each must fail, while its own files and its hello on its own port work. Then the
// panel floats and moves, and the frame must not reload; it pops out, and the page there must get its
// hello again.
//
//   npm run e2e:extensions          after `make -C dash`
//
// FORGE_DASH_E2E_BIN and FORGE_DASH_E2E_CHROME as for e2e/pass.mjs.
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, realpathSync, rmSync, writeFileSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const windows = process.platform === 'win32'
const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../../..')
const bin = process.env.FORGE_DASH_E2E_BIN || join(root, 'dash', 'bin', windows ? 'forge-dash.exe' : 'forge-dash')
const started = Date.now()
const failures = []
const step = (text) => console.log(`[${((Date.now() - started) / 1000).toFixed(1).padStart(5)}s] ${text}`)
const fail = (text) => {
  failures.push(text)
  console.error(`  FAIL ${text}`)
}

if (!existsSync(bin)) {
  console.error(`No forge-dash at ${bin}: build it with \`make -C dash\`, or name one in FORGE_DASH_E2E_BIN.`)
  process.exit(2)
}

// A machine of its own, with the hostile extension in the extensions folder.
const box = realpathSync(mkdtempSync(join(tmpdir(), 'forge-dash-ext-')))
const dirs = Object.fromEntries(['home', 'config', 'state', 'data', 'cache'].map((name) => [name, join(box, name)]))
for (const dir of Object.values(dirs)) mkdirSync(dir, { recursive: true })
const env = {
  ...process.env,
  HOME: dirs.home,
  USERPROFILE: windows ? dirs.home : process.env.USERPROFILE,
  XDG_CONFIG_HOME: dirs.config,
  XDG_STATE_HOME: dirs.state,
  XDG_DATA_HOME: dirs.data,
  XDG_CACHE_HOME: dirs.cache,
  FORGE_DASH_FORGE: root,
  FORGE_DASH_PORT: '0',
}
for (const name of ['FORGE_DASH_TOKEN', 'FORGE_UI_TOKEN', 'FORGE_DASH_BROWSER', 'FORGE_DASH_READONLY', 'FORGE_DASH_BIN']) delete env[name]
if (env.USERPROFILE === undefined) delete env.USERPROFILE
const dash = join(dirs.config, 'forge', 'dash')
mkdirSync(join(dash, 'extensions'), { recursive: true })
cpSync(join(here, 'fixtures', 'hostile'), join(dash, 'extensions', 'hostile'), { recursive: true })
writeFileSync(join(dash, 'prefs.json'), JSON.stringify({ 'harnesses.checks': 'off', 'setup.done': true }))

step(`starting ${bin}`)
const opened = spawnSync(bin, ['open', '--no-browser'], { env, cwd: root, encoding: 'utf8', timeout: 120_000 })
const link = `${opened.stdout}`.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=\S+/)?.[0]
if (!link) throw new Error(`forge-dash open printed no link:\n${opened.stdout}\n${opened.stderr}`)
const origin = new URL(link).origin
const token = new URL(link).searchParams.get('token')

async function app(method, path, body) {
  const response = await fetch(origin + path, {
    method,
    headers: { 'X-Forge-Dash-Token': token, 'Content-Type': 'application/json' },
    body: body === undefined ? undefined : JSON.stringify(body),
  })
  return { status: response.status, body: await response.json().catch(() => null) }
}

const browser = await chromium.launch({
  ...(process.env.FORGE_DASH_E2E_CHROME ? { executablePath: process.env.FORGE_DASH_E2E_CHROME } : { channel: 'chrome' }),
})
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
  page.setDefaultTimeout(30_000)
  const errors = []
  page.on('pageerror', (error) => errors.push(`page error: ${error}`))
  const popups = []
  context.on('page', (opened) => {
    if (opened !== page) popups.push(opened)
  })
  await page.goto(link)
  await page.waitForSelector('[data-slot=header]')
  const appAddress = page.url()

  // Open its panel from the palette, as a person would.
  await page.keyboard.press('Control+KeyK')
  await page.keyboard.type('Open the Probe panel')
  await page.keyboard.press('Enter')
  const frameElement = await page.waitForSelector('iframe[data-slot=extension-frame]')
  if ((await frameElement.getAttribute('sandbox')) !== 'allow-scripts allow-forms') fail('the frame is not sandboxed as Contract 2 says')
  const frame = await frameElement.contentFrame()
  await frame.waitForFunction(() => window.probeDone, null, { timeout: 60_000 })
  const probe = await frame.evaluate(() => window.probe)
  for (const [name, outcome] of Object.entries(probe)) {
    const open = ['own files', 'hello'].includes(name) || name.startsWith('bridge: ')
    if (open ? outcome !== 'open' : outcome !== 'blocked') fail(`${name}: ${outcome}`)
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
  // A click in the frame lets it copy.
  await frame.click('#copy')
  const copied = await frame.waitForFunction(() => window.copied, null, { timeout: 5_000 }).then((h) => h.jsonValue()).catch(() => 'no answer')
  if (copied !== 'open') fail(`a copy after a click: ${copied}`)
  else step('a copy after a click in the frame: open')
  // Its status item is in the status bar.
  await page.waitForSelector('[data-slot=extension-status]:has-text("probe ran")', { timeout: 5_000 }).then(
    () => step('its status item shows'),
    () => fail('its status item is not in the status bar'),
  )

  // The app is unharmed: still at its address, still running, no window opened.
  if (page.url() !== appAddress) fail(`the app's page moved to ${page.url()}`)
  if ((await app('GET', '/app/health')).status !== 200) fail('the app stopped')
  if (popups.length) fail(`a window opened: ${popups.map((p) => p.url()).join(', ')}`)

  if (process.env.FORGE_DASH_E2E_SHOTS) await page.screenshot({ path: join(process.env.FORGE_DASH_E2E_SHOTS, 'ext-open.png') })
  // The panel floats, and comes back: the frame must not reload.
  const loadedAt = await frame.evaluate(() => window.loadedAt)
  await frameElement.click({ position: { x: 5, y: 5 } }).catch(() => {})
  await page.locator('.dv-tab', { hasText: 'Probe' }).first().click()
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
    await page.getByRole('menuitem', { name: item }).click()
  }
  await menu('Dock in the centre')
  await page.waitForFunction(() => !document.querySelector('.dv-render-overlay-float iframe'), null, { timeout: 10_000 }).catch(() => fail('the panel did not dock again'))
  await page.waitForTimeout(500)
  const afterDock = await frame.evaluate(() => window.loadedAt).catch(() => null)
  if (afterDock !== loadedAt) fail(`docking again reloaded the frame (${loadedAt} → ${afterDock})`)
  else step('docked again without a reload')

  // It pops out into a window of its own: the page there gets its hello again.
  const popout = context.waitForEvent('page', { timeout: 15_000 }).catch(() => null)
  await menu('Open in its own window')
  const window2 = await popout
  if (process.env.FORGE_DASH_E2E_SHOTS) await page.screenshot({ path: join(process.env.FORGE_DASH_E2E_SHOTS, 'ext-popout.png') })
  if (!window2) fail('the panel did not pop out')
  else {
    const inner = await window2.waitForSelector('iframe[data-slot=extension-frame]', { timeout: 15_000 }).catch(() => null)
    const innerFrame = await inner?.contentFrame()
    const again = await innerFrame?.waitForFunction(() => window.probe?.hello, null, { timeout: 30_000 }).then((h) => h.jsonValue()).catch(() => null)
    if (again !== 'open') fail(`after popping out, the hello: ${again}`)
    else step('popped out, and connected again')
  }
  for (const error of errors) fail(error)

  // Turned off, its address answers nothing.
  const frameAddress = origin + hostile.frame + 'index.html'
  if ((await fetch(frameAddress)).status !== 200) fail('its page is not served while it is on')
  await app('POST', '/app/extensions/disable', { key: hostile.key })
  if ((await fetch(frameAddress)).status !== 404) fail('its page is still served after it was turned off')
  listed = await app('GET', '/app/extensions')
  if (listed.body?.extensions?.find((e) => e.id === 'hostile')?.frame) fail('the list still gives an address after it was turned off')
} catch (error) {
  fail(`the pass stopped: ${error.stack ?? error}`)
} finally {
  await browser.close()
  spawnSync(bin, ['stop', '--force'], { env, cwd: root, timeout: 30_000 })
}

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
