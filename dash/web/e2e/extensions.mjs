// The extensions' end-to-end pass (#361, the door's security tests): the real forge-dash binary, a real
// Chrome and a hostile extension (e2e/fixtures/hostile) that tries every way out of its frame: the
// app's routes, the data server's, the websocket, its parent, the top window, a new window, a form post,
// storage, other sites. Each must fail, while its own files and its hello on its own port work. Then the
// panel floats and moves, and the frame must not reload; it pops out, and the page there must get its
// hello again. Then the starter (#363), a panel written by hand with the kit: it lists the demo runs in
// each built-in theme, dark and light, in a dock, floating and in a window of its own, and the kit's
// gallery passes axe in a frame, where Ctrl K still opens the app's palette.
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

const windows = process.platform === 'win32'
const python = process.env.PYTHON || (windows ? 'python' : 'python3')
const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(here, '../../..')
const bin = process.env.FORGE_DASH_E2E_BIN || join(root, 'dash', 'bin', windows ? 'forge-dash.exe' : 'forge-dash')
const started = Date.now()
const failures = []
const step = (text) => console.log(`[${((Date.now() - started) / 1000).toFixed(1).padStart(5)}s] ${text}`)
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
const made = spawnSync(python, ['-I', join(root, 'ui', 'tools', 'demo_runs.py'), dirs.runs, '--runs', '3'], { env, encoding: 'utf8', timeout: 120_000 })
if (made.status !== 0) throw new Error(`demo runs: ${made.stdout}\n${made.stderr}`)
const runDirs = made.stdout.split(/\r?\n/).filter(Boolean)
mkdirSync(join(dirs.config, 'forge', 'runs'), { recursive: true })
writeFileSync(join(dirs.config, 'forge', 'runs', 'e2e.txt'), `# the extensions pass's demo runs\n${runDirs.join('\n')}\n`)
writeFileSync(join(dash, 'prefs.json'), JSON.stringify({ 'harnesses.checks': 'off', 'setup.done': true }))
// The GitHub extension's project: the first demo run's, in a folder that is there; and a stand-in gh
// (e2e/fakegh) first on PATH, answering from e2e/fixtures/gh.
const projectDir = join(box, 'shop')
mkdirSync(projectDir, { recursive: true })
writeFileSync(join(runDirs[0], 'repo'), `${projectDir}\n`)
// Two of its runs with their branches (#371): one has pull request #12, one has none yet.
writeFileSync(join(runDirs[0], 'repo.identity'), JSON.stringify({ root: projectDir, branch: 'fix/login' }))
writeFileSync(join(runDirs[1], 'repo'), `${projectDir}\n`)
writeFileSync(join(runDirs[1], 'repo.identity'), JSON.stringify({ root: projectDir, branch: 'feat/checkout' }))
const ghDir = join(box, 'bin')
const ghPath = join(ghDir, windows ? 'gh.exe' : 'gh')
const builtGh = spawnSync('go', ['build', '-o', ghPath, './web/e2e/fakegh'], { cwd: join(root, 'dash'), encoding: 'utf8', timeout: 300_000 })
if (builtGh.status !== 0) throw new Error(`the stand-in gh: ${builtGh.stdout}\n${builtGh.stderr}`)
cpSync(join(here, 'fixtures', 'gh'), join(ghDir, 'gh-fixtures'), { recursive: true })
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

// Run in an ask dialog, then wait for the dialog to take it: its Run key goes (or greys while the change
// waits its turn). On a macOS runner a click on Run has been lost twice (the dialog still showed Run,
// enabled, and nothing ran). A second click is safe (the dialog runs a command once) and is told, so
// a lost click stays in the log.
async function runIn(dialog, what) {
  const run = dialog.getByRole('button', { name: 'Run' })
  await run.click({ timeout: 10_000 })
  for (let i = 0; i < 30; i++) {
    // One look that never waits: isDisabled() waits up to 30 s for a button that went between two looks.
    if (await run.evaluateAll((buttons) => buttons.every((button) => button.disabled))) return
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
  proxy: { server: `http://127.0.0.1:${proxy.address().port}`, bypass: '127.0.0.1,localhost' },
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
  failurePage = page
  page.setDefaultTimeout(30_000)
  const errors = []
  page.on('pageerror', (error) => /Error: e2e: /.test(String(error)) || errors.push(`page error: ${error}`))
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
  await page.waitForTimeout(300)
  await page.keyboard.press('Enter')
  const frameElement = await page.waitForSelector('iframe[data-slot=extension-frame]')
  // Its panel has a page of its own, at an address of its own: the frame must not move the app off it.
  const appAddress = page.url()
  if (!/#\/extensions\/hostile\//.test(appAddress)) fail(`its panel opened at ${appAddress}, not on its page`)
  // The palette gives focus back as it fades out: a click in the frame before that loses its focus.
  await page.locator('[role=dialog][aria-label="Search or run a command"]').waitFor({ state: 'detached', timeout: 5_000 }).catch(() => {})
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
        return
      }
    }
    if (shots) await page.screenshot({ path: join(shots, 'not-opened.png') })
    throw new Error(`${command} did not open (at ${await page.evaluate(() => location.hash)})`)
  }
  // The starter is allowed from the Extensions panel, on its card, as a person would.
  await page.bringToFront()
  const extensionsPanel = page.locator('[data-slot=extensions]')
  // manageExtension shows an extension's page under Manage: from the list of them all, by its row.
  const manageExtension = async (name) => {
    await page.evaluate(() => {
      location.hash = '#/extensions/manage'
    })
    const row = extensionsPanel.getByRole('button', { name: new RegExp(`^${name}`) })
    await row.waitFor({ timeout: 10_000 })
    await row.click()
  }
  await openFromPalette('Go to Extensions', extensionsPanel)
  await extensionsPanel.getByRole('button', { name: /^Starter/ }).click()
  const card = extensionsPanel.getByRole('region', { name: 'Starter asks to' })
  await card.waitFor({ timeout: 10_000 })
  if (!(await card.textContent()).includes('See forge’s runs') || !(await card.textContent()).includes('Ask to answer a task’s question')) fail(`the starter's card: ${await card.textContent()}`)
  for (const mode of ['dark', 'light']) {
    await app('PUT', '/app/prefs/theme', mode)
    await page.waitForFunction((m) => document.documentElement.dataset.theme === m, mode)
    await page.waitForTimeout(400)
    const violations = await axeIn('[data-slot=extensions]')
    if (violations.length) fail(`the Extensions panel and its card, ${mode}: axe ${violations.join('; ')}`)
    else step(`the Extensions panel and its card, ${mode}: axe finds nothing serious`)
    if (shots) await page.screenshot({ path: join(shots, `extensions-card-${mode}.png`) })
  }
  // The index (#383): what each extension asks for, before an install.
  writeFileSync(env.FORGE_DASH_EXTENSIONS_INDEX, JSON.stringify({ version: 1, extensions: [
    { id: 'tagger', name: 'Tagger', about: 'Tags a recent commit.', repo: 'Giamme/forge', path: 'dash/skills/forge-extension/examples/tagger', commit: 'a'.repeat(40), license: 'MIT', permissions: { runs: 'read', programs: ['git'] }, changes: ['tag'] },
  ] }))
  await extensionsPanel.getByRole('button', { name: 'From the index…' }).click()
  const indexed = page.getByRole('list', { name: 'What Tagger asks for' })
  await indexed.waitFor({ timeout: 10_000 })
  const indexViolations = await axeIn('[data-slot=extension-index]')
  if (!(await indexed.textContent()).includes('before: tag') || indexViolations.length) fail(`the index: ${await indexed.textContent()} ${indexViolations.join('; ')}`)
  else step('the index lists what each extension asks for before an install; axe finds nothing serious')
  if (shots) await page.screenshot({ path: join(shots, 'extension-index.png') })
  await page.locator('[data-slot=extension-index]').getByRole('button', { name: 'Close' }).click()
  await app('PUT', '/app/prefs/theme', 'dark')
  await card.getByRole('button', { name: 'Allow and turn on' }).click()
  await extensionsPanel.getByText('It is on: its panels are in the palette and the Extensions sidebar.').waitFor({ timeout: 10_000 })
  step('the starter allowed on its card')
  // Its secret is typed into the app's own box (#369), kept with mode 0600, and never listed.
  const secrets = extensionsPanel.getByRole('region', { name: 'Secrets' })
  await secrets.getByRole('button', { name: 'Type in…' }).click()
  await page.getByRole('textbox', { name: 'E2E token' }).fill('e2e-s3cr3t')
  if (shots) await page.screenshot({ path: join(shots, 'extension-secret.png') })
  await page.getByRole('button', { name: 'Keep it' }).click()
  await secrets.getByText(/^kept · sent in Authorization/).waitFor({ timeout: 10_000 })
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
  const background = await page
    .waitForSelector('iframe[title="Starter, background"]', { state: 'attached', timeout: 15_000 })
    .then((element) => element.contentFrame(), () => null)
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
    await answerAsk.getByText(`forge control retry`).first().waitFor({ timeout: 10_000 })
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

  // ---- The GitHub extension (#370), built in: allowed on its card, it reads and changes GitHub through
  // the stand-in gh alone, asks before each change, and says why it cannot when gh cannot.
  const shop = ((await app('GET', '/api/projects')).body?.projects ?? []).find((p) => p.root === projectDir)
  if (!shop) fail(`the shop project is not listed: ${JSON.stringify((await app('GET', '/api/projects')).body)}`)
  else await app('PUT', '/app/prefs/projects.picked', shop.id)
  // Playwright places a click in a frame by the frame's own CSS pixels, which the interface size (a CSS
  // zoom of 90%) shrinks on screen: far down a long panel the click lands below the button. At 100% the
  // two agree.
  await app('PUT', '/app/prefs/app.ui-scale', 100)
  const github = ((await app('GET', '/app/extensions')).body?.extensions ?? []).find((e) => e.key === 'built-in:github')
  if (!github || github.state !== 'consent' || github.programs?.gh !== ghPath) fail(`the GitHub extension before its card: ${JSON.stringify(github && { state: github.state, programs: github.programs })}`)
  await app('POST', '/app/extensions/allow', { key: github.key, digest: github.digest })
  await page.waitForTimeout(1000)
  const prsElement = page.locator('iframe[title="Pull requests, GitHub"]')
  await openFromPalette('Show the pull requests', prsElement)
  let prsFrame = await (await prsElement.elementHandle()).contentFrame()
  await prsFrame.waitForFunction(() => window.githubReady, null, { timeout: 30_000 })
  const prRows = await prsFrame.evaluate(() => document.getElementById('list').items.map((i) => `${i.title}|${i.lamp}`))
  if (prRows.join(',') !== 'Fix the login page|red,Add a dark mode|amber') fail(`the open pull requests: ${prRows}`)
  else step('the GitHub extension lists the open pull requests, with the lamps of their checks')
  await page.locator('[role=dialog][aria-label="Search or run a command"]').waitFor({ state: 'detached', timeout: 5_000 }).catch(() => {})
  const detailElement = page.locator('iframe[title="GitHub detail, GitHub"]')
  // A click while the palette still fades out lands on it, not the frame: click again until it opens.
  for (let tries = 0; tries < 3 && !(await detailElement.count()); tries++) {
    await prsFrame.getByRole('button', { name: /Fix the login page/ }).click()
    await detailElement.waitFor({ state: 'attached', timeout: 3_000 }).catch(() => {})
  }
  await detailElement.waitFor({ state: 'attached', timeout: 10_000 }).catch(async () => {
    const runtime = ((await app('GET', '/app/extensions')).body?.extensions ?? []).find((e) => e.key === 'built-in:github')?.runtime
    const titles = await page.evaluate(() => [...document.querySelectorAll('iframe')].map((f) => f.title))
    throw new Error(`no detail panel: frames ${titles}, refusals ${JSON.stringify(runtime)}`)
  })
  const detailFrame = await (await detailElement.elementHandle()).contentFrame()
  await detailFrame.waitForFunction(() => window.githubReady && document.getElementById('title').textContent === '#12 Fix the login page', null, { timeout: 30_000 })
  const checks = await detailFrame.evaluate(() => document.getElementById('checks').items.map((i) => `${i.title}|${i.lamp}`))
  const talk = await detailFrame.locator('#talk-part').innerText()
  if (checks.join(',') !== 'test|green,lint|red' || !talk.includes('forgot') || !talk.includes('one nit below')) fail(`the pull request's detail: ${checks} ${talk}`)
  // The detail pane is narrow, so the button is far down: the frame scrolls to it itself (Playwright's own
  // scroll into view would also scroll the app's clipped boxes around the frame, and miss).
  await detailFrame.evaluate(() => window.scrollTo(0, document.documentElement.scrollHeight))
  // A notice in the corner (a run's event) would take the click: it is closed first.
  for (const close of await page.locator('[data-slot=toast-close]').all()) await close.click().catch(() => {})
  await page.locator('[data-slot=toast]').first().waitFor({ state: 'detached', timeout: 5_000 }).catch(() => {})
  await detailFrame.getByRole('button', { name: 'Show the changes' }).click()
  await detailFrame
    .waitForFunction(() => !document.getElementById('diff').hidden && document.getElementById('diff').textContent.includes("go(next || '/')"), null, { timeout: 10_000 })
    .catch(async () => {
      if (shots) await page.screenshot({ path: join(shots, 'github-diff-failed.png') })
      const runtime = ((await app('GET', '/app/extensions')).body?.extensions ?? []).find((e) => e.key === 'built-in:github')?.runtime
      throw new Error(`the diff: ${await detailFrame.evaluate(() => [document.getElementById('diff').hidden, document.getElementById('diff').textContent.slice(0, 300)].join(' | '))}; refusals ${JSON.stringify(runtime ?? [])}`)
    })
  step('picked, the pull request shows in the detail panel: checks as lamps, the conversation, the changes')
  if (shots) await page.screenshot({ path: join(shots, 'github-pr.png') })
  for (const [frame, name] of [[prsFrame, 'Pull requests'], [detailFrame, 'detail']]) {
    await frame.evaluate(axe.source)
    const violations = await frame.evaluate(async () =>
      (await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }, resultTypes: ['violations'] })).violations
        .filter((v) => v.impact === 'critical' || v.impact === 'serious')
        .map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(', ')}`),
    )
    if (violations.length) fail(`GitHub ${name}: axe ${violations.join('; ')}`)
    else step(`GitHub ${name}: axe finds nothing serious`)
  }
  // A merge asks first with its gh line, and runs once confirmed; so does a comment, its text piped in.
  await detailFrame.getByRole('button', { name: 'Merge…' }).click()
  const mergeAsk = page.getByRole('alertdialog')
  await mergeAsk.getByText('gh pr merge 12 --squash').waitFor({ timeout: 10_000 })
  if (shots) await page.screenshot({ path: join(shots, 'github-merge-confirm.png') })
  await runIn(mergeAsk, 'mergeAsk')
  // Up to 40 s: on a macOS runner a change has waited that long behind the panels' gh reads.
  for (let i = 0; i < 400 && !ghCalls().includes('pr merge 12 --squash'); i++) await page.waitForTimeout(100)
  await mergeAsk.getByRole('button', { name: 'Close' }).click({ timeout: 10_000 }).catch(() => {})
  await mergeAsk.waitFor({ state: 'detached', timeout: 10_000 }).catch(() => {})
  await detailFrame.locator('#comment').fill('Thanks, merging.')
  await detailFrame.getByRole('button', { name: 'Comment…' }).click()
  // The comment's own dialog, not the merge's on its way out.
  const commentAsk = page.getByRole('alertdialog').filter({ hasText: 'gh pr comment 12' })
  if (!(await commentAsk.waitFor({ timeout: 10_000 }).then(() => true, () => false))) {
    fail(`a comment did not ask first; dialogs: ${JSON.stringify(await page.getByRole('alertdialog').allInnerTexts())}; the detail panel says ${JSON.stringify((await detailFrame.locator('body').innerText()).slice(0, 300))}`)
  } else {
    await runIn(commentAsk, 'commentAsk')
    for (let i = 0; i < 400 && !ghCalls().includes('pr comment 12'); i++) await page.waitForTimeout(100)
    if (!ghCalls().includes('pr comment 12')) fail(`the comment never ran; dialogs: ${JSON.stringify(await page.getByRole('alertdialog').allInnerTexts())}`)
    await commentAsk.getByRole('button', { name: 'Close' }).click({ timeout: 10_000 }).catch(() => {})
    await commentAsk.waitFor({ state: 'detached', timeout: 10_000 }).catch(() => {})
  }
  if (!ghCalls().includes('pr merge 12 --squash') || !ghCalls().includes('pr comment 12 --body-file - <<< Thanks, merging.')) fail(`gh was run with: ${ghCalls()}`)
  else step('a merge and a comment ask first with their gh lines, and run once confirmed')
  // Ties to forge (#371). The run picked in the app shows its branch's pull request; a run whose branch has
  // none offers to open one, asking first. A milestone lists the runs on its pull requests' branches, and
  // an issue starts a run with its text written in, in the project.
  const runsListed = (await app('GET', '/api/runs')).body?.runs ?? []
  const keyOf = (dir) => runsListed.find((r) => resolve(r.path) === resolve(dir))?.key
  const [loginRun, checkoutRun] = [keyOf(runDirs[0]), keyOf(runDirs[1])]
  if (!loginRun || !checkoutRun) fail(`the demo runs' keys: ${JSON.stringify(runsListed.map((r) => r.path))}`)
  // A run is picked from the palette with Ctrl Enter: picked, and the page stays where it is.
  const pickRun = async (key) => {
    await page.keyboard.press('Escape')
    await appKeys()
    await page.keyboard.press('Control+KeyK')
    const field = page.locator('input[aria-label="Search or run a command"]')
    await field.fill(key, { timeout: 5_000 })
    await page.waitForTimeout(200)
    await field.press('Control+Enter')
    await page.locator('[role=dialog][aria-label="Search or run a command"]').waitFor({ state: 'detached', timeout: 5_000 }).catch(() => {})
  }
  await pickRun(loginRun)
  const runPr = await prsFrame
    .waitForFunction(() => !document.getElementById('run-part').hidden && !document.getElementById('run-pr').hidden && document.getElementById('run-pr').textContent, null, { timeout: 10_000 })
    .then((h) => h.jsonValue(), () => '')
  if (runPr !== '#12 Fix the login page') fail(`the picked run's pull request: "${runPr}" (${await prsFrame.locator('#run-part').innerText().catch(() => '')})`)
  else step("the run picked in the app shows its branch's pull request")
  if (shots) await page.screenshot({ path: join(shots, 'github-run-pr.png') })
  await pickRun(checkoutRun)
  await prsFrame.getByRole('button', { name: 'Open a pull request…' }).click({ timeout: 10_000 })
  const createAsk = page.getByRole('alertdialog').filter({ hasText: 'gh pr create --head feat/checkout' })
  await createAsk.waitFor({ timeout: 20_000 })
  if (shots) await page.screenshot({ path: join(shots, 'github-pr-create.png') })
  await runIn(createAsk, 'createAsk')
  for (let i = 0; i < 400 && !ghCalls().includes('pr create --head feat/checkout'); i++) await page.waitForTimeout(100)
  await createAsk.getByRole('button', { name: 'Close' }).click({ timeout: 10_000 }).catch(() => {})
  if (!ghCalls().includes('pr create --head feat/checkout --title ')) fail(`no pull request opened from the run's branch: ${ghCalls()}`)
  else step('a run whose branch has no pull request offers one, asking first with its gh line')
  // A milestone: v1 holds #12, on fix/login, so the first run is its.
  const milestonesElement = page.locator('iframe[title="Milestones, GitHub"]')
  await openFromPalette('Show the milestones', milestonesElement)
  const milestonesFrame = await (await milestonesElement.elementHandle()).contentFrame()
  await milestonesFrame.waitForFunction(() => window.githubReady, null, { timeout: 30_000 })
  await milestonesFrame.getByRole('button', { name: /\bv1\b/ }).first().click()
  const milestoneRuns = await detailFrame
    .waitForFunction(() => document.getElementById('kind').textContent === 'Milestone' && !document.getElementById('runs-part').hidden && document.getElementById('runs').items.length, null, { timeout: 10_000 })
    .then(() => detailFrame.evaluate(() => document.getElementById('runs').items.map((i) => i.id)), () => [])
  if (milestoneRuns.join(',') !== loginRun) fail(`the milestone's runs: ${milestoneRuns} (want ${loginRun})`)
  else step("a milestone lists the runs on its pull requests' branches")
  if (shots) await page.screenshot({ path: join(shots, 'github-milestone-runs.png') })
  // An issue: Start a run from it fills Start a run, in the shop project; nothing is sent.
  const issuesElement = page.locator('iframe[title="Issues, GitHub"]')
  await openFromPalette('Show the issues', issuesElement)
  const issuesFrame = await (await issuesElement.elementHandle()).contentFrame()
  await issuesFrame.waitForFunction(() => window.githubReady, null, { timeout: 30_000 })
  await issuesFrame.getByRole('button', { name: /Checkout fails on Safari/ }).first().click()
  await detailFrame.waitForFunction(() => document.getElementById('title').textContent === '#7 Checkout fails on Safari', null, { timeout: 10_000 })
  await detailFrame.getByRole('button', { name: 'Start a run from this issue' }).click()
  const goalBox = page.getByRole('textbox', { name: 'What should this run do?', exact: true })
  for (let i = 0; i < 50 && !(await goalBox.inputValue().catch(() => '')).startsWith('Checkout'); i++) await page.waitForTimeout(100)
  const goalText = await goalBox.inputValue().catch(() => '')
  // The chip's title is the project's root as forge keeps it: on Windows perhaps in its short form.
  const chipTitles = await page.locator('[title]').evaluateAll((els) => els.map((el) => el.getAttribute('title')))
  const inShop = chipTitles.some((title) => {
    try {
      return realpathSync.native(title).toLowerCase() === projectDir.toLowerCase()
    } catch {
      return false
    }
  })
  if (!goalText.startsWith('Checkout fails on Safari (#7)') || !inShop) fail(`Start a run from an issue: goal "${goalText.slice(0, 80)}", repository chip ${inShop ? 'shop' : 'not shop'}`)
  else step('an issue starts a run with its text written in, in the project: the user sends it')
  if (shots) await page.screenshot({ path: join(shots, 'github-issue-start-run.png') })
  await goalBox.fill('')

  // On the project's page (Z18): GitHub's pull requests and issues are tabs of it, after the app's own,
  // each with its address, and the pull requests tab lists that project's pull requests.
  await page.evaluate((id) => {
    location.hash = `#/projects/${encodeURIComponent(id)}/runs`
  }, shop.id)
  const pageTabs = page.locator('[data-slot=page-tabs] [role=tab]')
  await pageTabs.filter({ hasText: 'Pull requests' }).first().waitFor({ timeout: 10_000 })
  const tabNames = (await pageTabs.allInnerTexts()).map((t) => t.trim())
  await pageTabs.filter({ hasText: 'Pull requests' }).first().click()
  const tabAddress = await page
    .waitForFunction((id) => location.hash === `#/projects/${encodeURIComponent(id)}/github.prs`, shop.id, { timeout: 5_000 })
    .then(() => true, () => false)
  const tabFrame = await (await page.waitForSelector('iframe[title="Pull requests, GitHub"]', { timeout: 10_000 })).contentFrame()
  const tabListed = await tabFrame
    .waitForFunction(() => window.githubReady && document.getElementById('list')?.items?.length === 2, null, { timeout: 30_000 })
    .then(() => true, () => false)
  if (tabNames.slice(0, 4).join(',') !== 'Runs,Findings,Memory,Worktrees' || !tabNames.includes('Issues') || tabNames.indexOf('Pull requests') < 4 || !tabAddress || !tabListed) {
    fail(`the project's GitHub tabs: ${tabNames.join(', ')}; address ${await page.evaluate(() => location.hash)}; listed ${tabListed}`)
  } else step(`a project's page has the extension's tabs after its own (${tabNames.slice(4).join(', ')}), and Pull requests lists the project's pull requests`)
  if (shots) await page.screenshot({ path: join(shots, 'project-extension-tabs.png') })

  await openFromPalette('Show the pull requests', prsElement)
  // Start a run went to New run: the GitHub page is laid out again, with a new frame.
  prsFrame = await (await prsElement.elementHandle()).contentFrame()
  await prsFrame.waitForFunction(() => window.githubReady, null, { timeout: 30_000 })

  // When gh cannot: signed out, then outside a GitHub repository. The dialogs above gave the focus back to
  // the detail panel; a click in the list panel must still count as a click there (lib/frame-focus.ts).
  writeFileSync(join(ghDir, 'gh-mode'), 'signed-out')
  await prsFrame.getByRole('button', { name: 'Refresh' }).click()
  await prsFrame.waitForFunction(() => document.getElementById('empty').getAttribute('heading') === 'gh is not signed in', null, { timeout: 10_000 }).catch(() => fail('no "gh is not signed in"'))
  await prsFrame.getByRole('button', { name: 'Type gh auth login in a terminal' }).click()
  let typed = null
  for (let i = 0; i < 50 && !typed; i++) {
    typed = ((await app('GET', '/app/terminals')).body?.sessions ?? []).find((t) => t.title === 'gh auth login · GitHub')
    if (!typed) await page.waitForTimeout(100)
  }
  if (!typed) {
    const runtime = ((await app('GET', '/app/extensions')).body?.extensions ?? []).find((e) => e.key === 'built-in:github')?.runtime
    const titles = ((await app('GET', '/app/terminals')).body?.sessions ?? []).map((t) => t.title)
    fail(`no terminal with gh auth login typed in: terminals ${JSON.stringify(titles)}, refusals ${JSON.stringify(runtime ?? [])}, page says ${await page.locator('[data-sonner-toast]').allInnerTexts().catch(() => [])}`)
  } else await app('DELETE', `/app/terminals/${typed.id}`)
  writeFileSync(join(ghDir, 'gh-mode'), 'no-repo')
  await prsFrame.getByRole('button', { name: 'Refresh' }).click()
  const notRepo = await prsFrame
    .waitForFunction(() => document.getElementById('empty').getAttribute('heading') === 'Not a GitHub repository', null, { timeout: 10_000 })
    .then(() => true, () => false)
  if (!notRepo) fail('no "Not a GitHub repository"')
  else step('signed out, it offers gh auth login typed in a terminal; outside a GitHub repository, it says so')
  rmSync(join(ghDir, 'gh-mode'))

  // ---- The CI extension (#377), built in: runs with their lamps and the picked forge run's branch; a
  // failed job's log, and a forge run to fix it written in; a re-run asked first; a watched run tells
  // the bell once; a workflow started with its inputs, asked first. All through the stand-in gh.
  const ci = ((await app('GET', '/app/extensions')).body?.extensions ?? []).find((e) => e.key === 'built-in:ci')
  if (!ci || ci.state !== 'consent') fail(`the CI extension before its card: ${JSON.stringify(ci && { state: ci.state, problems: ci.problems })}`)
  await app('POST', '/app/extensions/allow', { key: ci.key, digest: ci.digest })
  await page.waitForTimeout(1000)
  const ciRunsElement = page.locator('iframe[title="CI runs, CI"]')
  await openFromPalette('Show the CI runs', ciRunsElement)
  let ciRunsFrame = await (await ciRunsElement.elementHandle()).contentFrame()
  await ciRunsFrame.waitForFunction(() => window.ciReady, null, { timeout: 30_000, polling: 100 })
  const ciRows = await ciRunsFrame.evaluate(() => document.getElementById('list').items.map((i) => `${i.id}:${i.lamp}`).join(','))
  const ciBranch = await ciRunsFrame
    .waitForFunction(() => !document.getElementById('branch-part').hidden && document.getElementById('branch-list').items.map((i) => i.id).join(','), null, { timeout: 10_000, polling: 100 })
    .then((h) => h.jsonValue(), () => '')
  if (ciRows !== '9001:red,9002:amber,9003:green,9004:green') fail(`the CI runs: ${ciRows}`)
  else if (ciBranch !== '9002') fail(`the picked forge run's CI runs: "${ciBranch}"`)
  else step("the CI extension lists the workflow runs with their lamps, and the picked forge run's branch's beside it")
  if (shots) await page.screenshot({ path: join(shots, 'ci-runs.png') })
  // A failed run: its failed job's log, and a forge run to fix it, written in for the user to send.
  const ciRunElement = page.locator('iframe[title="CI run, CI"]')
  await ciRunsFrame.evaluate(() => document.getElementById('list').dispatchEvent(new CustomEvent('select', { detail: { id: '9001' } })))
  await ciRunElement.waitFor({ timeout: 10_000 })
  let ciRunFrame = await (await ciRunElement.elementHandle()).contentFrame()
  await ciRunFrame.waitForFunction(() => window.ciRun === '9001' && !document.getElementById('job-part').hidden, null, { timeout: 15_000, polling: 100 })
  await ciRunFrame.getByRole('button', { name: "Show the failed steps' log" }).click()
  const ciLog = await ciRunFrame
    .waitForFunction(() => !document.getElementById('log').hidden && document.getElementById('log').textContent, null, { timeout: 10_000, polling: 100 })
    .then((h) => h.jsonValue(), () => '')
  if (!ciLog.includes('TestLoginKeepsTheNextPage')) fail(`the failed job's log: ${ciLog.slice(0, 200)}`)
  else step("a failed run shows its jobs and steps with lamps, and the failed job's log")
  if (shots) await page.screenshot({ path: join(shots, 'ci-run-failed-log.png') })
  for (const [frame, name] of [[ciRunsFrame, 'CI runs'], [ciRunFrame, 'CI run']]) {
    await frame.evaluate(axe.source)
    const violations = await frame.evaluate(async () =>
      (await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }, resultTypes: ['violations'] })).violations
        .filter((v) => v.impact === 'critical' || v.impact === 'serious')
        .map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(', ')}`),
    )
    if (violations.length) fail(`${name}: axe ${violations.join('; ')}`)
    else step(`${name}: axe finds nothing serious`)
  }
  await ciRunFrame.getByRole('button', { name: 'Start a run to fix it' }).click()
  const fixBox = page.getByRole('textbox', { name: 'What should this run do?', exact: true })
  for (let i = 0; i < 50 && !(await fixBox.inputValue().catch(() => '')).startsWith('Fix the failing'); i++) await page.waitForTimeout(100)
  const fixText = await fixBox.inputValue().catch(() => '')
  if (!fixText.startsWith('Fix the failing CI job "unit (ubuntu)" of the workflow "Tests" on the branch fix/login.') || !fixText.includes('redirected to / instead of /cart')) {
    fail(`a run to fix the job: "${fixText.slice(0, 200)}"`)
  } else step('a failed job becomes the goal of a new forge run, written in for the user to send')
  await fixBox.fill('')
  // New run is a page of its own: back on the CI page, the frame is a new one.
  await openFromPalette('Show the CI runs', ciRunsElement)
  ciRunsFrame = await (await ciRunsElement.elementHandle()).contentFrame()
  await ciRunsFrame.waitForFunction(() => window.ciReady, null, { timeout: 30_000, polling: 100 })
  await openFromPalette('Show the picked CI run', ciRunElement)
  ciRunFrame = await (await ciRunElement.elementHandle()).contentFrame()
  await ciRunFrame.waitForFunction(() => window.ciRun === '9001', null, { timeout: 15_000, polling: 100 })
  await ciRunFrame.getByRole('button', { name: 'Re-run failed jobs…' }).click()
  const rerunAsk = page.getByRole('alertdialog')
  await rerunAsk.getByText('gh run rerun 9001 --failed').waitFor({ timeout: 10_000 })
  if (shots) await page.screenshot({ path: join(shots, 'ci-rerun-confirm.png') })
  await runIn(rerunAsk, 'rerunAsk')
  for (let i = 0; i < 50 && !ghCalls().includes('run rerun 9001 --failed'); i++) await page.waitForTimeout(100)
  await rerunAsk.getByRole('button', { name: 'Close' }).click({ timeout: 10_000 }).catch(() => {})
  if (!ghCalls().includes('run rerun 9001 --failed')) fail(`no re-run: ${ghCalls()}`)
  else step('re-running the failed jobs asks first with its gh line, and runs once confirmed')
  // A running run, watched: once it ended, the bell tells it once.
  await ciRunsFrame.evaluate(() => document.getElementById('list').dispatchEvent(new CustomEvent('select', { detail: { id: '9002' } })))
  await ciRunFrame.waitForFunction(() => window.ciRun === '9002', null, { timeout: 15_000, polling: 100 })
  const ended9002 = JSON.parse(readFileSync(join(ghDir, 'gh-fixtures', 'run-9002.json'), 'utf8'))
  writeFileSync(join(ghDir, 'gh-fixtures', 'run-9002.json'), JSON.stringify({ ...ended9002, status: 'completed', conclusion: 'success', updatedAt: '2026-12-20T09:14:00Z' }))
  await ciRunFrame.getByRole('button', { name: 'Tell me when it ends' }).click()
  const ciNotes = () => app('GET', '/app/notifications').then((r) => (r.body?.notes ?? []).filter((n) => n.extension === 'ci'))
  let ciTold = []
  for (let i = 0; i < 100 && ciTold.length === 0; i++) {
    ciTold = await ciNotes()
    if (ciTold.length === 0) await page.waitForTimeout(200)
  }
  await page.waitForTimeout(1500)
  ciTold = await ciNotes()
  if (ciTold.length !== 1 || ciTold[0].title !== 'Tests passed: Add the checkout page') fail(`the watched run's note: ${JSON.stringify(ciTold.map((n) => n.title))}`)
  else step(`a watched run that ends tells the bell once: ${ciTold[0].title}`)
  // A workflow started by hand, with its inputs, asked first; the inputs go in on gh's input.
  const workflowsElement = page.locator('iframe[title="Workflows, CI"]')
  await openFromPalette('Show the workflows', workflowsElement)
  const workflowsFrame = await (await workflowsElement.elementHandle()).contentFrame()
  await workflowsFrame.waitForFunction(() => window.ciReady, null, { timeout: 30_000, polling: 100 })
  await workflowsFrame.evaluate(() => document.getElementById('list').dispatchEvent(new CustomEvent('select', { detail: { id: '102' } })))
  await workflowsFrame.locator('#start').waitFor({ timeout: 10_000 })
  await workflowsFrame.getByLabel('version (needed)').fill('1.2.0')
  await workflowsFrame.getByLabel('channel').selectOption('beta')
  if (shots) await page.screenshot({ path: join(shots, 'ci-workflow-start.png') })
  // What happened is told when no dialog comes: whether the click reached the form, and the CI
  // extension's calls since, each with how long it took (or "open" when it has not answered).
  await workflowsFrame.evaluate(() =>
    document.getElementById('start').addEventListener('submit', () => {
      window.e2eSubmitted = (window.e2eSubmitted ?? 0) + 1
    }),
  )
  const ciCalls = new Map()
  const seeCall = (request) => {
    if (!request.url().endsWith('/app/extensions/call')) return
    let body
    try {
      body = request.postDataJSON()
    } catch {
      body = null // not JSON: not a call of the bridge
    }
    if (body?.key === 'built-in:ci') ciCalls.set(request, { method: body.method, action: body.params?.action, at: Date.now() })
  }
  const callDone = (request) => {
    const call = ciCalls.get(request)
    if (call) call.took = Date.now() - call.at
  }
  page.on('request', seeCall)
  page.on('requestfinished', callDone)
  page.on('requestfailed', callDone)
  const submitted = () => workflowsFrame.evaluate(() => window.e2eSubmitted ?? 0).catch(() => -1)
  const startAsk = page.getByRole('alertdialog')
  const startLine = startAsk.getByText('gh workflow run 102 --ref main --json')
  const started = Date.now()
  await workflowsFrame.getByRole('button', { name: 'Start…' }).click()
  // A slow machine (macOS in CI) can take a while: the act waits in the kit's queue behind the CI
  // pages' own reads of gh, so a click the form saw is never made twice (it would ask twice). A click
  // the form never saw is made again, once.
  let shown = await startLine.waitFor({ timeout: 20_000 }).then(() => true, () => false)
  if (!shown && (await submitted()) === 0) {
    step('  note: the click on Start… never reached the form; clicked again')
    await workflowsFrame.getByRole('button', { name: 'Start…' }).click()
  }
  if (!shown) shown = await startLine.waitFor({ timeout: 20_000 }).then(() => true, () => false)
  page.off('request', seeCall)
  page.off('requestfinished', callDone)
  page.off('requestfailed', callDone)
  if (!shown) {
    const runtime = ((await app('GET', '/app/extensions')).body?.extensions ?? []).find((e) => e.key === 'built-in:ci')?.runtime ?? []
    const ref = await workflowsFrame.locator('#ref').inputValue().catch(() => '?')
    const toasts = await page.locator('[data-sonner-toast]').allInnerTexts().catch(() => [])
    const calls = [...ciCalls.values()].map((c) => `${c.method}${c.action ? ' ' + c.action : ''} +${((c.at - started) / 1000).toFixed(1)}s ${c.took === undefined ? 'open' : c.took + 'ms'}`)
    const dialogs = await page.getByRole('alertdialog').allInnerTexts().catch(() => [])
    throw new Error(
      `the workflow's Start… showed no dialog in 40 s; the form saw ${await submitted()} click(s); ref ${JSON.stringify(ref)}; ` +
        `refusals ${JSON.stringify(runtime.slice(0, 3))}; toasts ${JSON.stringify(toasts)}; dialogs ${JSON.stringify(dialogs.map((d) => d.slice(0, 80)))}; ` +
        `the CI extension's calls ${JSON.stringify(calls)}`,
    )
  }
  const waited = Date.now() - started
  if (waited > 5_000) step(`the workflow's dialog came after ${Math.round(waited / 1000)} s`)
  if (shots) await page.screenshot({ path: join(shots, 'ci-workflow-start-confirm.png') })
  await runIn(startAsk, 'startAsk')
  const wantStart = 'workflow run 102 --ref main --json <<< {"version":"1.2.0","channel":"beta","dry_run":"true"}'
  for (let i = 0; i < 200 && !ghCalls().includes(wantStart); i++) await page.waitForTimeout(100)
  await startAsk.getByRole('button', { name: 'Close' }).click({ timeout: 10_000 }).catch(() => {})
  if (!ghCalls().includes(wantStart)) fail(`the workflow start: ${ghCalls().split('\n').filter((l) => l.startsWith('workflow')).join(' | ')}`)
  else step('a workflow starts with its inputs once confirmed, its gh line and inputs shown first')
  await app('POST', '/app/extensions/disable', { key: ci.key })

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
    if (shots) await page.screenshot({ path: join(shots, 'project-files.png') })
    await app('POST', '/app/extensions/disable', { key: notes.key })
  }
  // ---- The design board (#379, #380): a board written by forge dash board new, then 30 frames written
  // as an AI would. The canvas shows them all and pans and zooms them smoothly; a frame's page reaches
  // neither the board, the app nor the network; a note pinned in the app lands in comments.json; a frame
  // and a note the "AI" changes redraw; the prototype follows a frame's link to the next frame.
  await designBoard(page, openFromPalette, shots)
  await app('POST', '/app/extensions/disable', { key: github.key })
  await app('PUT', '/app/prefs/app.ui-scale', 90)

  // ---- New extension (#374) and Send to the AI (#375): described in the app, started in a new folder
  // with the skill, a harness (the stand-in) opened there with the description typed in, unsent; its card
  // accepted, its panel shows; a problem of its page is typed into the same session, unsent.
  await page.evaluate(() => {
    location.hash = '#/extensions/manage'
  })
  await extensionsPanel.getByRole('button', { name: 'New extension…' }).click()
  const form = extensionsPanel.getByRole('form', { name: 'New extension' })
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
  await manageExtension('Build board')
  await extensionsPanel.getByText(/Being built in/).waitFor({ timeout: 10_000 })
  await extensionsPanel.getByRole('button', { name: 'Allow and turn on' }).click()
  await extensionsPanel.getByRole('button', { name: 'Open Build board' }).click()
  const boardElement = page.locator('iframe[title="Build board"]')
  await boardElement.waitFor({ timeout: 10_000 })
  const boardFrame = await (await boardElement.elementHandle()).contentFrame()
  const boardRuns = await boardFrame
    .waitForFunction((n) => document.querySelectorAll('fd-list li').length === n, runDirs.length, { timeout: 15_000, polling: 100 })
    .then(() => true, () => false)
  if (!boardRuns) fail('the new extension\'s panel did not list the runs')
  else step('from the description to its panel, listing the runs, without leaving the app')
  const draftMain = join(draftDir, 'main.js')
  writeFileSync(draftMain, `${readFileSync(draftMain, 'utf8')}\nsetTimeout(() => { throw new Error('e2e: send this to the AI') })\n`)
  await manageExtension('Build board')
  await extensionsPanel.getByRole('button', { name: 'Send to the AI' }).click()
  const sentIn = await page
    .waitForFunction(() => [...document.querySelectorAll('.xterm-rows > div')].map((r) => r.textContent).join('').includes('send this to the AI'), null, { timeout: 15_000, polling: 200 })
    .then(() => true, () => false)
  if (!sentIn || existsSync(join(ghDir, 'harness-input.log'))) fail(`Send to the AI: typed ${sentIn}, sent ${existsSync(join(ghDir, 'harness-input.log'))}`)
  else step('Send to the AI types the page\'s script error into the building session, unsent')
  if (shots) await page.screenshot({ path: join(shots, 'send-to-the-ai.png') })
  await app('DELETE', `/app/terminals/${building?.id}`)
  await manageExtension('Build board')
  await extensionsPanel.getByRole('button', { name: 'Remove…' }).click()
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
  const everyRun = page.locator('[data-slot=every-run]')
  const runRows = everyRun.locator('[data-row]')
  const rowKeyOf = (row) => row.locator('[data-slot=row-keys] button[data-piece="starter/init"]')
  const marksOf = () => runRows.locator('[data-piece="starter/seen"]').evaluateAll((marks) => marks.map((mark) => mark.querySelector('.font-mono')?.textContent))
  const markIs = (text, timeout = 10_000) =>
    page.waitForFunction((t) => [...document.querySelectorAll('[data-slot=every-run] [data-row]')].every((row) => row.querySelector('[data-piece="starter/seen"] .font-mono')?.textContent === t), text, { timeout, polling: 50 }).then(() => true, () => false)
  await goTo('#/runs/all/table')
  await runRows.first().waitFor({ timeout: 10_000 })
  await markIs('seen')
  await eachTheme(async (theme, mode) => {
    const without = []
    for (const row of await runRows.all()) {
      await row.hover()
      if (!(await rowKeyOf(row).waitFor({ timeout: 5_000 }).then(() => true, () => false))) without.push(await row.getAttribute('data-row'))
    }
    const marks = await marksOf()
    await page.waitForTimeout(150) // the keys' colours ease over 100 ms
    const violations = await axeIn('[data-slot=every-run]')
    if (without.length || marks.length !== runDirs.length || marks.some((mark) => mark !== 'seen')) fail(`pieces on the runs' rows, ${theme}, ${mode}: no key on ${without}, marks ${marks}`)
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
  await page.getByRole('tablist', { name: 'Inspector' }).getByRole('tab', { name: 'Run' }).click()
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

  // Floating, then in a window of its own: the runs are there each time.
  await tabOf('Starter runs').click()
  await page.keyboard.press('Alt+Shift+KeyF')
  const floated = await page.waitForSelector('.dv-render-overlay-float iframe[title="Starter runs, Starter"]', { timeout: 10_000 }).catch(() => null)
  if (!floated) fail('the starter did not float')
  else if ((await rows(starterFrame)) !== runDirs.length) fail('floating, the starter lost its runs')
  else step('the starter floats, with its runs')
  if (shots) await page.screenshot({ path: join(shots, 'starter-float.png') })
  const starterWindow = context.waitForEvent('page', { timeout: 15_000 }).catch(() => null)
  await page.getByRole('button', { name: 'More actions for Starter runs' }).click()
  await page.getByRole('menuitem', { name: 'Open in its own window' }).click()
  const window3 = await starterWindow
  const outFrame = await (await window3?.waitForSelector('iframe[title="Starter runs, Starter"]', { timeout: 15_000 }).catch(() => null))?.contentFrame()
  const outReady = await outFrame?.waitForFunction(() => window.starterReady, null, { timeout: 30_000 }).then(() => true, () => false)
  if (!outReady || (await rows(outFrame)) !== runDirs.length) fail('in its own window, the starter did not list the runs')
  else step('the starter in a window of its own, with its runs')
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
  const chordText = process.platform === 'darwin' ? '⌥⇧K' : 'Alt Shift K'
  if (!commandText.includes('Starter') || !commandText.includes(chordText)) fail(`the starter's command in Ctrl K: "${commandText}"`)
  else step('its command shows in Ctrl K, with its key')
  await page.keyboard.press('Escape')
  await page.locator('body').click({ position: { x: 1, y: 1 } }).catch(() => {})
  await page.keyboard.press('Alt+Shift+KeyK')
  const galleryFrame = await (await page.waitForSelector('iframe[title="Kit gallery, Starter"]')).contentFrame()
  await galleryFrame.waitForFunction(() => window.galleryReady && document.querySelector('fd-diff > div'), null, { timeout: 30_000 })
  const parts = ['fd-lamp', 'fd-plate', 'fd-readout', 'fd-strip', 'fd-button', 'fd-field', 'fd-badge', 'fd-tabs', 'fd-table', 'fd-list', 'fd-empty', 'fd-toolbar', 'fd-log', 'fd-markdown', 'fd-diff', 'fd-icon', 'fd-number', 'fd-slider', 'fd-select', 'fd-segmented', 'fd-color', 'fd-search', 'fd-switch', 'fd-progress', 'fd-tree', 'fd-handle']
  const missing = await galleryFrame.evaluate((names) => names.filter((n) => !document.querySelector(n) || !customElements.get(n)), parts)
  if (missing.length) fail(`the gallery lacks ${missing.join(', ')}`)
  for (const mode of ['dark', 'light']) {
    await put('theme', mode)
    await galleryFrame.waitForFunction((m) => document.documentElement.dataset.theme === m, mode, { timeout: 5_000 }).catch(() => fail(`the gallery did not turn ${mode}`))
    await page.waitForTimeout(400) // the keys' colours ease over 100 ms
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

  // Frames by keyboard: each has a title; Tab from its panel's tab goes into it, Shift+Tab out again,
  // and the app's Alt+Shift+arrow moves the focus to the next panel from inside it.
  const untitled = await page.evaluate(() =>
    [...document.querySelectorAll('iframe')]
      .filter((f) => !(f.getAttribute('title') ?? '').trim() || (f.getAttribute('aria-hidden') !== null && f.tabIndex !== -1))
      .map((f) => f.outerHTML.slice(0, 120)),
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
  await page.keyboard.press('Alt+Shift+ArrowLeft')
  const moved = await page
    .waitForFunction((t) => document.activeElement?.getAttribute('title') !== t && !!document.activeElement?.closest('.dv-tab, [data-slot=page-tabs] [role=tab]'), galleryTitle, { timeout: 3_000, polling: 100 })
    .then(() => true, () => false)
  if (!moved) fail(`Alt+Shift+Left in a frame did not move the focus to a panel's tab (focus on ${await outside()})`)
  else step(`Alt+Shift+Left in a frame moves the focus out, to the next panel's tab (${await outside()})`)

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
    await page.getByRole('menuitem', { name: to }).click()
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
  const fromExtensions = page.getByRole('complementary', { name: 'Workspaces sidebar' }).getByRole('region', { name: 'From extensions' })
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
    await draftFrame.waitForFunction((n) => document.querySelectorAll('fd-list li').length === n, runDirs.length, { timeout: 30_000 })
    step(`ext new, then ext dev: the new extension lists the ${runDirs.length} runs`)
    const index = join(draft, 'index.html')
    writeFileSync(index, readFileSync(index, 'utf8').replace('<fd-plate>Runs</fd-plate>', '<fd-plate>Saved runs</fd-plate>'))
    const reloaded = await draftFrame
      .waitForFunction(() => [...document.querySelectorAll('fd-plate')].some((p) => p.textContent === 'Saved runs'), null, { timeout: 15_000 })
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
  await second.close()
  await page.bringToFront()
  const layoutBefore = await page.evaluate(() => window.location.hash)
  await page.getByRole('navigation', { name: 'Areas' }).getByRole('link', { name: 'Terminals' }).click()
  await page.waitForTimeout(500)
  const starterPanels = await page.locator('iframe[data-slot=extension-frame][data-extension=starter]').count()
  const more = spawnSync(python, ['-I', join(root, 'ui', 'tools', 'demo_runs.py'), join(box, 'more-runs'), '--runs', '3'], { env, encoding: 'utf8', timeout: 120_000 })
  const moreDirs = more.stdout.split(/\r?\n/).filter(Boolean)
  // The second of them runs in the shop project too, for the triggers below.
  if (moreDirs[1]) {
    writeFileSync(join(moreDirs[1], 'repo'), `${projectDir}\n`)
    writeFileSync(join(moreDirs[1], 'repo.identity'), JSON.stringify({ root: projectDir, branch: 'feat/search' }))
  }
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

  // ---- Triggers (#389): with every panel closed, a finished run in the shop project makes the GitHub
  // extension offer a pull request in the bell, once, and nothing runs; reviewed from the bell, it runs
  // through the confirm dialog with its gh line, and the command log names the event. With its switch
  // on in the Extensions panel, the next run's pull request opens without asking, and is logged.
  await app('POST', '/app/extensions/enable', { key: 'built-in:github' })
  await page.waitForTimeout(500)
  const githubPanels = await page.locator('iframe[data-slot=extension-frame][data-extension=github]').count()
  const ghBeforeOffer = ghCalls()
  finishRun(runDirs[1])
  const offers = () => app('GET', '/app/notifications').then((r) => (r.body?.notes ?? []).filter((n) => n.extension === 'github' && n.offer))
  let offered = []
  for (let i = 0; i < 100 && offered.length === 0; i++) {
    offered = await offers()
    if (offered.length === 0) await page.waitForTimeout(200)
  }
  await page.waitForTimeout(2500)
  offered = await offers()
  const githubNow = () => app('GET', `/app/extensions?project=${encodeURIComponent(projectDir)}`).then((r) => (r.body?.extensions ?? []).find((e) => e.key === 'built-in:github'))
  if (githubPanels !== 0) fail(`the GitHub extension had ${githubPanels} panels open`)
  else if (offered.length !== 1 || offered[0].offer.fields.branch !== 'feat/checkout' || ghCalls() !== ghBeforeOffer) {
    fail(`the offer: ${JSON.stringify(offered)}, fired ${JSON.stringify((await githubNow())?.fired)}, gh ${ghCalls().slice(ghBeforeOffer.length)}`)
  } else step(`with every panel closed, a finished run made the GitHub extension offer a pull request in the bell, once, running nothing: ${offered[0].offer.line.slice(0, 60)}…`)
  if (offered.length) {
    await page.getByRole('button', { name: /^Notifications/ }).click()
    await page.getByRole('dialog', { name: 'Notifications' }).getByRole('button', { name: /Review the command/ }).first().click()
    const offerAsk = page.getByRole('alertdialog')
    await offerAsk.getByText(/GitHub offers to run this after run\.ended #\d+ in its project/).waitFor({ timeout: 10_000 })
    await offerAsk.getByText('gh pr create --head feat/checkout', { exact: false }).first().waitFor({ timeout: 10_000 })
    if (shots) await page.screenshot({ path: join(shots, 'trigger-offer-confirm.png') })
    await runIn(offerAsk, 'offerAsk')
    let created = false
    for (let i = 0; i < 50 && !created; i++) {
      created = ghCalls().slice(ghBeforeOffer.length).includes('pr create --head feat/checkout')
      if (!created) await page.waitForTimeout(200)
    }
    await offerAsk.getByRole('button', { name: 'Close' }).click({ timeout: 5_000 }).catch(() => {})
    const offerLogged = ((await app('GET', '/app/commands')).body?.commands ?? []).find((c) => c.kind === 'extension.act' && c.extension === 'github' && /^run\.ended #\d+$/.test(c.trigger ?? ''))
    if (!created || !offerLogged) fail(`the offer reviewed: gh ${ghCalls().slice(ghBeforeOffer.length)}, logged ${JSON.stringify(offerLogged)}`)
    else step(`reviewed from the bell, it ran once confirmed, logged with its event (${offerLogged.trigger})`)
  }
  await manageExtension('GitHub')
  const triggersSection = extensionsPanel.getByRole('region', { name: 'Triggers' })
  await triggersSection.waitFor({ timeout: 10_000 })
  await triggersSection.getByRole('checkbox', { name: 'Run without asking in this project' }).click()
  await page.waitForFunction(() => document.querySelector('[data-slot=extension-triggers] input[type=checkbox]')?.checked, null, { timeout: 10_000 }).catch(() => {})
  if (shots) await page.screenshot({ path: join(shots, 'extension-triggers.png') })
  const autoOn = (await githubNow())?.triggers?.[0]?.auto === true
  const ghBeforeAuto = ghCalls()
  const offersBefore = (await offers()).length
  if (moreDirs[1]) finishRun(moreDirs[1])
  let ranAlone = false
  for (let i = 0; i < 100 && !ranAlone; i++) {
    ranAlone = ghCalls().slice(ghBeforeAuto.length).includes('pr create --head feat/search')
    if (!ranAlone) await page.waitForTimeout(200)
  }
  await page.waitForTimeout(1000)
  const autoLogged = ((await app('GET', '/app/commands')).body?.commands ?? []).filter((c) => c.kind === 'extension.act' && c.extension === 'github' && c.line.includes('feat/search'))
  const lately = (await githubNow())?.fired ?? []
  if (!autoOn || !ranAlone || autoLogged.length !== 1 || !autoLogged[0].trigger || (await offers()).length !== offersBefore || lately[0]?.outcome !== 'ran') {
    fail(`without asking: switch ${autoOn}, gh ${ghCalls().slice(ghBeforeAuto.length)}, logged ${JSON.stringify(autoLogged)}, fired ${JSON.stringify(lately.slice(0, 2))}`)
  } else step('with its switch on in the Extensions panel, the next finished run opened its pull request without asking, logged with its event')
  await app('POST', '/app/extensions/trigger', { key: 'built-in:github', project: projectDir, index: 0, on: false })
  await app('POST', '/app/extensions/disable', { key: 'built-in:github' })
  if (layoutBefore) await page.evaluate((a) => (window.location.hash = a), layoutBefore)

  for (const error of errors) fail(error)

  // Turned off in the Extensions panel, its address answers nothing; removed there, it is gone.
  const frameAddress = origin + hostile.frame + 'index.html'
  if ((await fetch(frameAddress)).status !== 200) fail('its page is not served while it is on')
  await page.bringToFront()
  await manageExtension('Hostile')
  await extensionsPanel.getByRole('button', { name: 'Turn off' }).click()
  await extensionsPanel.getByText('It is off: nothing of it runs.').waitFor({ timeout: 10_000 })
  if ((await fetch(frameAddress)).status !== 404) fail('its page is still served after it was turned off')
  listed = await app('GET', '/app/extensions')
  if (listed.body?.extensions?.find((e) => e.id === 'hostile')?.frame) fail('the list still gives an address after it was turned off')
  else step('turned off in the Extensions panel: its address answers nothing')
  await extensionsPanel.getByRole('button', { name: 'Remove…' }).click()
  const removeDialog = page.getByRole('alertdialog')
  await removeDialog.waitFor()
  if (shots) await page.screenshot({ path: join(shots, 'extensions-remove.png') })
  await removeDialog.getByRole('button', { name: 'Remove', exact: true }).click()
  await page.waitForFunction(() => !document.querySelector('[data-slot=extensions] nav button[aria-current]')?.textContent?.startsWith('Hostile'), null, { timeout: 10_000 }).catch(() => {})
  listed = await app('GET', '/app/extensions')
  if (listed.body?.extensions?.some((e) => e.id === 'hostile') || existsSync(join(dash, 'extensions', 'hostile'))) fail('Remove left the extension')
  else step('removed in the Extensions panel, folder and all')
} catch (error) {
  fail(`the pass stopped: ${error.stack ?? error}`)
} finally {
  await Promise.all(pictures)
  await browser.close()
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

async function designBoard(page, openFromPalette, shots) {
  const boards = join(projectDir, 'design', 'boards')
  const made = spawnSync(bin, ['board', 'new', 'Checkout', '--in', boards, '--json'], { env, encoding: 'utf8', timeout: 30_000 })
  const boardDir = join(boards, 'checkout')
  if (made.status !== 0 || !existsSync(join(boardDir, 'board.json'))) return fail(`board new: ${made.status} ${made.stdout} ${made.stderr}`)
  const frames = []
  for (let i = 1; i <= 30; i++) {
    const id = `f${String(i).padStart(2, '0')}`
    const next = `f${String((i % 30) + 1).padStart(2, '0')}`
    frames.push({ id, title: `Screen ${i}`, file: `frames/${id}.html`, x: ((i - 1) % 6) * 1400, y: Math.floor((i - 1) / 6) * 950, width: 1280, height: 800 })
    writeFileSync(
      join(boardDir, 'frames', `${id}.html`),
      `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Screen ${i}</title><link rel="stylesheet" href="../tokens.css"></head>` +
        `<body><main style="padding: var(--space-8)"><h1 id="title">Screen ${i}</h1><p>Step ${i} of the checkout.</p>` +
        `<a id="next" class="button" href="${next}.html">Next</a> <a id="away" href="https://example.invalid/away">Help</a></main></body></html>\n`,
    )
  }
  // A frame that tries every way out, and writes down what happened.
  frames.push({ id: 'probe', title: 'Probe', file: 'frames/probe.html', x: 0, y: 5 * 950, width: 800, height: 600 })
  writeFileSync(
    join(boardDir, 'frames', 'probe.html'),
    `<!doctype html><html lang="en"><head><meta charset="utf-8"><title>Probe</title></head><body><p id="out">…</p><script>
const seen = {}
const done = () => { document.getElementById('out').textContent = JSON.stringify(seen); document.body.dataset.done = '1' }
const tries = []
tries.push(fetch('https://example.invalid/x').then(() => { seen.fetch = 'reached' }, () => { seen.fetch = 'blocked' }))
try { parent.document.title; seen.parent = 'reached' } catch { seen.parent = 'blocked' }
try { top.location.href = 'https://example.invalid/top'; seen.top = 'tried' } catch { seen.top = 'blocked' }
try { seen.popup = window.open('https://example.invalid/pop') ? 'opened' : 'blocked' } catch { seen.popup = 'blocked' }
const at = location.pathname.slice(0, location.pathname.indexOf('~project/'))
for (const [name, tag, src] of [['kit', 'script', at + '~kit/forge-kit.js'], ['page', 'script', at + 'board.js'], ['app', 'img', '/app/health'], ['web', 'img', 'https://example.invalid/i.png']]) {
  tries.push(new Promise((resolve) => { const el = document.createElement(tag); el.src = src; el.onload = () => { seen[name] = 'loaded'; resolve() }; el.onerror = () => { seen[name] = 'blocked'; resolve() }; document.head.append(el) }))
}
parent.postMessage({ forge: 'ready', nonce: 'probe' }, '*')
Promise.all(tries).then(done)
</script></body></html>\n`,
  )
  writeFileSync(join(boardDir, 'board.json'), `${JSON.stringify({ forge_design_board: 1, name: 'Checkout', tokens: 'tokens.css', start: 'f01', frames }, null, 2)}\n`)
  rmSync(join(boardDir, 'frames', 'home.html'))
  const checked = spawnSync(bin, ['board', 'check', boardDir], { env, encoding: 'utf8', timeout: 30_000 })
  // The check takes it, and warns of each link out of the board (the probe's tries are made by its
  // script, which the check does not run: the sandbox below is what holds them).
  const warned = checked.stdout.split('\n').filter((l) => l.includes('example.invalid/away leaves the board')).length
  if (checked.status !== 0 || warned !== 30) fail(`board check: ${checked.status} ${checked.stdout.slice(0, 400)}`)
  else step('forge dash board check takes the board an AI wrote, and warns of its 30 links out of the board')

  // What left for the network: a request Chrome sent, not one the frames' rules blocked first (Playwright
  // tells of those too, then of their failure).
  const requests = []
  const listen = (request) => requests.push(request)
  page.on('request', listen)
  const left = async () => {
    const out = []
    for (const request of requests) {
      if (!request.url().includes('example.invalid')) continue
      const failure = request.failure()?.errorText ?? ''
      const response = await request.response().catch(() => null)
      if (response || !/^csp$|ERR_BLOCKED_BY_(CSP|CLIENT|RESPONSE)|ERR_ABORTED/.test(failure)) out.push(`${request.url()} (${response ? response.status() : failure || 'sent'})`)
    }
    return out
  }
  let board
  for (let i = 0; i < 50 && !board; i++) {
    board = ((await app('GET', '/app/extensions')).body?.extensions ?? []).find((e) => e.key === 'built-in:board' && e.state === 'consent')
    if (!board) await page.waitForTimeout(200)
  }
  if (!board) return fail('the design board is not offered')
  await app('POST', '/app/extensions/allow', { key: board.key, digest: board.digest })
  const boardElement = page.locator('iframe[title^="Design board"]')
  await openFromPalette('Show the design board', boardElement)
  const boardFrame = await (await boardElement.elementHandle()).contentFrame()
  // The whole window for it, as a person drawing would (Alt Shift M maximises the active panel).
  for (let i = 0; i < 3 && ((await boardElement.boundingBox())?.height ?? 0) < 500; i++) {
    await page.keyboard.press('Alt+Shift+KeyM')
    await page.waitForTimeout(300)
  }
  const drawn = await boardFrame
    .waitForFunction(() => window.boardReady && document.querySelectorAll('#world iframe').length, null, { timeout: 20_000, polling: 100 })
    .then((h) => h.jsonValue(), () => 0)
  if (drawn !== 31) return fail(`the board shows ${drawn} frames, not 31`)
  step('the design board shows the 31 frames of a board in the picked project')

  // The probe: every way out is closed.
  const probeOut = boardFrame.frameLocator('.frame[data-id="probe"] iframe').locator('body[data-done] #out')
  const probe = await probeOut.textContent({ timeout: 15_000 }).catch(() => null)
  const ways = probe ? JSON.parse(probe) : {}
  const open = Object.entries(ways).filter(([, v]) => v !== 'blocked')
  const sent = await left()
  if (!probe || open.length || Object.keys(ways).length !== 8 || sent.length) {
    const seen = await boardFrame.frameLocator('.frame[data-id="probe"] iframe').locator('html').evaluate((h) => h.outerHTML.slice(-400), null, { timeout: 3000 }).catch((e) => e.message.split('\n')[0])
    fail(`a frame's ways out: ${probe ?? `it never ran: ${seen}`}; sent: ${sent.join(' ') || 'nothing'}`)
  }
  else step(`a frame's page reaches neither the board, the app nor the network (${Object.keys(ways).join(', ')}: blocked)`)

  // Smooth: the wheel pans and zooms the 31 live frames; the frames' own time between drawings.
  const viewport = boardFrame.locator('#viewport')
  const box = await viewport.boundingBox()
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2)
  await boardFrame.evaluate(() => {
    window.frameTimes = []
    let last = performance.now()
    const tick = (now) => {
      window.frameTimes.push(now - last)
      last = now
      if (window.frameTimes.length < 400) requestAnimationFrame(tick)
    }
    requestAnimationFrame(tick)
  })
  for (let i = 0; i < 20; i++) await page.mouse.wheel(30, 20)
  await page.keyboard.down('Control')
  for (let i = 0; i < 10; i++) await page.mouse.wheel(0, i < 5 ? -120 : 120)
  await page.keyboard.up('Control')
  const times = (await boardFrame.evaluate(() => window.frameTimes.slice(1))).sort((a, b) => a - b)
  const median = times[Math.floor(times.length / 2)] ?? 999
  const slow = times[Math.floor(times.length * 0.95)] ?? 999
  // The budget is a drawing every 50 ms at the median (20 a second). macOS runners draw with no GPU on a
  // shared VM and measured 33, 33, 50 and 66.6 ms on the same code (Windows: 16.7 each time), so they
  // get 100 ms: still far under what a broken board costs (a whole layout of 31 frames per drawing).
  const budget = process.platform === 'darwin' ? 100 : 50
  if (!times.length || median > budget) fail(`panning and zooming 31 frames: median ${median.toFixed(1)} ms a drawing (budget ${budget} ms), 95% under ${slow.toFixed(1)} ms`)
  else step(`panning and zooming 31 live frames: ${median.toFixed(1)} ms a drawing at the median, 95% under ${slow.toFixed(1)} ms (headless, no GPU)`)
  await boardFrame.getByRole('button', { name: 'Fit' }).click()

  // A note: Pin a note, a click on a spot of the first frame, its words, Pin it.
  await boardFrame.getByRole('listitem').filter({ hasText: 'Screen 1' }).first().getByRole('button').click()
  await boardFrame.getByRole('button', { name: 'Pin a note' }).click()
  const first = boardFrame.locator('.frame[data-id="f01"]')
  const spot = await first.boundingBox()
  await page.mouse.click(spot.x + spot.width * 0.25, spot.y + spot.height * 0.1)
  await boardFrame.getByLabel('The note').fill('Make the title larger')
  await boardFrame.getByRole('button', { name: 'Pin it' }).click()
  let pinned = null
  for (let i = 0; i < 50 && !pinned; i++) {
    try {
      pinned = JSON.parse(readFileSync(join(boardDir, 'comments.json'), 'utf8')).comments.find((c) => c.text === 'Make the title larger')
    } catch {
      pinned = null
    }
    if (!pinned) await page.waitForTimeout(100)
  }
  if (!pinned || pinned.frame !== 'f01' || pinned.by !== 'person' || pinned.x < 200 || pinned.x > 440 || pinned.y < 40 || pinned.y > 120) fail(`the pinned note: ${JSON.stringify(pinned)}`)
  else step(`a note pinned on a spot of a frame lands in comments.json (${pinned.frame} at ${pinned.x}, ${pinned.y})`)
  if (shots) await page.screenshot({ path: join(shots, 'board-note.png') })

  // The AI's turn: it changes the frame and marks the note done with an answer; the board follows.
  const changedAt = Date.now()
  writeFileSync(join(boardDir, 'frames', 'f01.html'), readFileSync(join(boardDir, 'frames', 'f01.html'), 'utf8').replace('<h1 id="title">Screen 1</h1>', '<h1 id="title" style="font-size: 48px">Screen 1, larger</h1>'))
  const comments = JSON.parse(readFileSync(join(boardDir, 'comments.json'), 'utf8'))
  comments.comments[0] = { ...comments.comments[0], done: true, answer: 'The title is 48 px now.' }
  writeFileSync(join(boardDir, 'comments.json'), `${JSON.stringify(comments, null, 2)}\n`)
  let redrawn = -1
  for (let i = 0; i < 60 && redrawn < 0; i++) {
    const f01 = page.frames().find((f) => /\/frames\/f01\.html\?v=/.test(f.url()))
    const text = f01 && (await f01.evaluate(() => document.getElementById('title')?.textContent).catch(() => ''))
    const marked = await boardFrame.evaluate(() => document.querySelector('.pin')?.classList.contains('done')).catch(() => false)
    if (text === 'Screen 1, larger' && marked) redrawn = Date.now() - changedAt
    else await page.waitForTimeout(50)
  }
  if (redrawn < 0 || redrawn > 1500) fail(`the AI's change: ${redrawn < 0 ? 'never shown' : `shown after ${redrawn} ms`}`)
  else step(`a frame and a note the AI changes redraw on the board after ${redrawn} ms`)
  const answer = await boardFrame.locator('#note-answer').textContent()
  if (!answer.includes('48 px')) fail(`the note's answer: ${answer}`)
  if (shots) await page.screenshot({ path: join(shots, 'board-done.png') })

  // Prototype: the start frame, live; its link goes to the next frame; a link out goes nowhere.
  await boardFrame.getByRole('button', { name: 'Close' }).click()
  await boardFrame.getByRole('button', { name: 'Prototype' }).click()
  const player = boardFrame.frameLocator('#player-box iframe')
  // (a click from script: Playwright misplaces clicks in a frame drawn smaller than its size)
  await player.locator('#next').evaluate((a) => a.click())
  const moved = await boardFrame
    .waitForFunction(() => true, null, { timeout: 1000 })
    .then(async () => {
      for (let i = 0; i < 50; i++) {
        if (page.frames().some((f) => /\/frames\/f02\.html/.test(f.url()) && f.parentFrame()?.url().includes('/board.html'))) return true
        await page.waitForTimeout(100)
      }
      return false
    })
  if (shots) await page.screenshot({ path: join(shots, 'board-prototype.png') })
  const proxiedBefore = proxied.length
  await boardFrame.frameLocator('#player-box iframe').locator('#away').evaluate((a) => a.click()).catch(() => {})
  await page.waitForTimeout(500)
  // Chrome's connection predictor may open a connection to the link's host as the navigation starts,
  // before the board's rule stops it (a known limit: the host name goes out, nothing is sent). Only
  // that is let through here; anything else the browser tries still fails the pass at its end.
  // Chrome's own services may call home in the same half second (content-autofill.googleapis.com was
  // seen on macOS): those stay in the list, told at the end like the rest of the pass's.
  const after = proxied.splice(proxiedBefore)
  proxied.push(...after.filter(own))
  const predicted = after.filter((line) => !own(line))
  if (predicted.some((line) => !/ CONNECT example\.invalid:443 /.test(line))) fail(`a link out of the board: the browser tried ${predicted.join(' | ')}`)
  else if (predicted.length) step(`a link out of the board: Chrome's predictor opened a connection to example.invalid:443 and sent nothing (${predicted.length})`)
  const out = await left()
  const stayed = page.frames().some((f) => /\/frames\/f02\.html/.test(f.url()) && f.parentFrame()?.url().includes('/board.html'))
  if (!moved) fail('the prototype did not follow the link to the next frame')
  else if (out.length || !stayed) fail(`a link out of the board: ${stayed ? 'the frame stayed' : 'the frame left'}; sent: ${out.join(' ') || 'nothing'}`)
  else step('the prototype follows a link to the next frame; a link out of the board goes nowhere, and no request left')
  await boardFrame.getByRole('button', { name: 'Board', exact: true }).click()

  await boardFrame.evaluate(axe.source)
  const violations = await boardFrame.evaluate(async () =>
    (await window.axe.run(document, { runOnly: { type: 'tag', values: ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'] }, resultTypes: ['violations'] })).violations
      .filter((v) => v.impact === 'critical' || v.impact === 'serious')
      .map((v) => `${v.id}: ${v.nodes.slice(0, 3).map((n) => n.target.join(' ')).join(', ')}`),
  )
  if (violations.length) fail(`the design board: axe ${violations.join('; ')}`)
  else step('the design board: axe finds nothing serious')
  page.off('request', listen)
  if (((await boardElement.boundingBox())?.height ?? 0) >= 500) await page.keyboard.press('Alt+Shift+KeyM')

  // Start a run from this board: the goal names the board's frames and tokens, in the shop project;
  // nothing is sent.
  await boardFrame.getByRole('button', { name: 'Start a run from this board…' }).click()
  const goalBox = page.getByRole('textbox', { name: 'What should this run do?', exact: true })
  await goalBox.waitFor({ timeout: 10_000 })
  let goal = ''
  for (let i = 0; i < 50 && !goal.includes('frames/f30.html'); i++) {
    goal = await goalBox.inputValue().catch(() => '')
    if (!goal.includes('frames/f30.html')) await page.waitForTimeout(100)
  }
  const inShop = await page.getByRole('button', { name: /shop/ }).first().isVisible().catch(() => false)
  if (!goal.startsWith('Build the screens of the design board "Checkout" (design/boards/checkout).') || !goal.includes('- Screen 1: design/boards/checkout/frames/f01.html (1280 × 800)') ||
    !goal.includes('design/boards/checkout/tokens.css') || !inShop) fail(`Start a run from this board: ${goal.slice(0, 300)} (shop ${inShop})`)
  else step('Start a run from this board writes a goal that names its frames and tokens, in its project, unsent')
  if (shots) await page.screenshot({ path: join(shots, 'board-start-run.png') })
  await goalBox.fill('')
  await app('POST', '/app/extensions/disable', { key: board.key })
}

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
  await goTo('#/extensions/team-notes/notes')
  const element = page.locator('iframe[title="Notes, Team notes"]')
  await element.waitFor({ timeout: 15_000 })
  const frame = await (await element.elementHandle()).contentFrame()
  const rows = () => frame.evaluate(() => [...document.querySelectorAll('.fd-tree-row, fd-tree [role=treeitem]')].map((row) => row.textContent.trim()))
  const file = (name) => join(projectDir, 'notes', `${name}.md`)
  const holds = async (name, want) => {
    for (let i = 0; i < 100; i++) {
      const now = existsSync(file(name)) ? readFileSync(file(name), 'utf8') : null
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
  await field.fill('# Release plan\n\nOn Friday.\n')
  if (!(await holds('Release plan', '# Release plan\n\nOn Friday.\n'))) fail(`the app starter: what was typed is not in ${file('Release plan')}`)
  else step('ext new --template app: a note typed on its page is a file in the project')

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

  for (const mode of ['light', 'dark']) {
    await app('PUT', '/app/prefs/theme', mode)
    await frame.waitForFunction((m) => document.documentElement.dataset.theme === m, mode, { timeout: 10_000, polling: 100 })
    await page.waitForTimeout(300)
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
  await app('POST', '/app/extensions/disable', { key: entry.key })
}
