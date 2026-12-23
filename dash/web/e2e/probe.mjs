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
import { createRequire } from 'node:module'
const here = dirname(fileURLToPath(import.meta.url))
const need = createRequire(join(here, '..', 'package.json'))
const axe = need('axe-core')
const { chromium } = need('playwright-core')
const { onScreen, steadyHands } = await import('./hands.mjs')
const { model, modelAgain, modelLocked } = await import('./model.mjs')

const windows = process.platform === 'win32'
const python = process.env.PYTHON || (windows ? 'python' : 'python3')
const root = resolve(here, '../../..')
const bin = process.env.FORGE_DASH_E2E_BIN || join(root, 'dash', 'bin', windows ? 'forge-dash.exe' : 'forge-dash')
const started = Date.now()
const failures = []
// What the first picture of a model costs, with its programs made one by one as they are needed, and all at once before.
const PROGRAMS = async () => {
  const { Painter } = await import(new URL('view/painter.js', location.href).href)
  const { World } = await import(new URL('view/world.js', location.href).href)
  const { stage, studio } = window.model
  const gl = stage.painter.renderer.getContext()
  const out = { card: gl.getParameter(gl.getExtension('WEBGL_debug_renderer_info').UNMASKED_RENDERER_WEBGL), parallel: !!gl.getExtension('KHR_parallel_shader_compile'), cores: navigator.hardwareConcurrency }
  let n = 0
  for (const name of ['lamp', 'island', 'robot']) {
    const { readScene } = await import(new URL('doc/scene.js', location.href).href)
    const read = readScene(await (await fetch(new URL(`starter/${name}.json`, location.href))).text())
    const parsed = read.scene ?? read
    for (const first of [false, true]) {
      const own = (n++ * 7 + 13) / 1e4
      const painter = new Painter(document.createElement('canvas'))
      const patch = (material) => {
        painter.patch(material)
        const before = material.onBeforeCompile
        material.onBeforeCompile = (shader, renderer) => {
          before(shader, renderer)
          const at = shader.fragmentShader.lastIndexOf('}')
          shader.fragmentShader = `${shader.fragmentShader.slice(0, at)} if ( gl_FragCoord.x < -1.0e9 ) gl_FragColor.r = ${own.toFixed(5)};\n}`
        }
        return material
      }
      const world = new World(studio.builder, { patch, picture: () => null })
      world.show(parsed)
      await studio.builder.ready(parsed)
      world.show(parsed)
      const { Eye } = await import(new URL('view/eye.js', location.href).href)
      const eye = new Eye()
      eye.state = stage.eye.state
      painter.size(960, 640, 1)
      const row = {}
      const t0 = performance.now()
      if (first) {
        painter.ready(world, { grid: true, eye: eye.state })
        painter.renderer.setRenderTarget(painter.film.get('live'))
        painter.renderer.compile(world.three, eye.frame(1.5, world.boxOf()))
        row.blocked = Math.round(performance.now() - t0)
        while (!painter.renderer.info.programs.every((one) => one.isReady())) await new Promise((done) => setTimeout(done, 5))
        row.made = Math.round(performance.now() - t0)
      }
      const t1 = performance.now()
      painter.show(world, eye, { grid: true }, true)
      row.first = Math.round(performance.now() - t1)
      painter.wait(painter.film)
      row.drawn = Math.round(performance.now() - t0)
      row.programs = painter.renderer.info.programs.length
      const t2 = performance.now()
      for (let i = 0; i < 5; i++) painter.show(world, eye, { grid: true }, true)
      painter.wait(painter.film)
      row.next = Math.round((performance.now() - t2) / 5)
      out[`${name} ${first ? 'all at once' : 'one by one'}`] = row
      painter.dispose()
    }
  }
  return out
}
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
  args: (process.env.PROBE_ARGS ?? '').split(' ').filter(Boolean),
})
console.log(`the browser: ${browser.version()} with ${process.env.PROBE_ARGS || 'nothing more'}`)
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
  steadyHands(page)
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
        await onScreen(shows)
        return
      }
    }
    if (shots) await page.screenshot({ path: join(shots, 'not-opened.png') })
    throw new Error(`${command} did not open (at ${await page.evaluate(() => location.hash)})`)
  }
  console.log('the size of the interface before:', JSON.stringify((await app('GET', '/app/prefs')).body?.prefs?.['app.ui-scale'] ?? 'its own'))
  if (process.env.TIMES) {
    const own = page.keyboard.press.bind(page.keyboard)
    let last = Date.now()
    page.keyboard.press = async (keys, ...how) => { const s = Date.now(); await own(keys, ...how); console.log(`   ${keys}: ${s - last} before, ${Date.now() - s} for it`); last = Date.now() }
  }
  globalThis.probe = async (frame) => console.log(JSON.stringify(await frame.evaluate(PROGRAMS), null, 1))
  await model({ page, app, step, fail, shots, bin, env, projectDir, runDir: runDirs[2], harnessDir: ghDir, install: () => installWhole(join(root, 'dash', 'extensions', 'model'), 'model'), openFromPalette, axe }, ...(process.env.ONLY ? [process.env.ONLY.split(',')] : []))
  if (process.env.AGAIN) {
    const again = async (...how) => {
      spawnSync(bin, ['stop', '--force'], { env, cwd: root, timeout: 30_000 })
      await page.goto(spawnSync(bin, ['open', '--no-browser', ...how], { env, cwd: root, encoding: 'utf8', timeout: 30_000 }).stdout.match(/http:\S+token=\S+/)[0])
      await page.waitForSelector('[data-slot=page-header]')
    }
    await again()
    await modelAgain({ page, step, fail, bin, env, projectDir })
    await again('--read-only')
    await modelLocked({ page, step, fail, bin, env, projectDir })
  }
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
if (process.env.KEEP) process.exit(0)
try {
  rmSync(box, { recursive: true, force: true })
} catch {
  // Windows can hold a file of a process that just ended
}

