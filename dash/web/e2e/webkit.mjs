// The app in WebKit (#470): the engine that draws the app's own window on macOS and Linux (WebView2, Chrome's engine, draws
// it on Windows). The other passes drive Chrome, where none of these showed: the tabs of the detail pane were not drawn, an
// extension's page filled nine tenths of its panel, and Design stayed an empty page. So this one looks at what a person
// would miss at once: on every page each panel has something in it, each tab and each key of the header is where a pointer
// finds it, each built-in extension draws its page up to the far corner of its panel, words are marked and written on a page of
// one (openspec-webkit.mjs), a hostile one is held in its frame, and a terminal answers. It speaks to the engine's own WebDriver: Playwright brings a WebKit of its own, not the one that draws
// the window.
//
//   npm run e2e:webkit              after `make -C dash`
//
// Linux needs WebKitWebDriver (Ubuntu's package webkitgtk-webdriver, webkit2gtk-driver before 26.04) and a display
// (xvfb-run); macOS needs Safari's driver let on, once: sudo safaridriver --enable. FORGE_DASH_E2E_BIN names another
// binary, FORGE_DASH_E2E_SHOTS a folder for a picture of each page.
import { spawn, spawnSync } from 'node:child_process'
import { chmodSync, cpSync, existsSync, mkdirSync, mkdtempSync, readdirSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { heldBack, mine } from './asks.mjs'
import { openspec } from './openspec-webkit.mjs'
import { ownSkills } from './skill-list.mjs'

const mac = process.platform === 'darwin'
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const bin = process.env.FORGE_DASH_E2E_BIN || join(root, 'dash', 'bin', 'forge-dash')
const python = process.env.PYTHON || 'python3'
const shots = process.env.FORGE_DASH_E2E_SHOTS
const started = Date.now()
const failures = []
const step = (text) => console.log(`[${((Date.now() - started) / 1000).toFixed(1).padStart(5)}s] ${text}`)
const fail = (text) => {
  failures.push(text)
  console.error(`  FAIL ${text}`)
}
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
// until asks until there is an answer, ten seconds unless it is given more.
const until = async (ask, seconds = 10) => {
  for (const end = Date.now() + seconds * 1000; ; await wait(100)) {
    const answer = await ask()
    if (answer || Date.now() > end) return answer
  }
}

if (!existsSync(bin)) {
  console.error(`No forge-dash at ${bin}: build it with \`make -C dash\`, or name one in FORGE_DASH_E2E_BIN.`)
  process.exit(2)
}

// --- A machine of its own, as the other passes make it: its folders, three demo runs, and programs that answer in the
// place of gh, claude and codex, so that nothing is asked of a service or a model. ---
const box = realpathSync(mkdtempSync(join(tmpdir(), 'forge-dash-webkit-')))
const dirs = Object.fromEntries(['home', 'config', 'state', 'data', 'cache', 'runs', 'bin', 'shop'].map((name) => [name, join(box, name)]))
for (const dir of Object.values(dirs)) mkdirSync(dir, { recursive: true })
const env = {
  ...process.env,
  HOME: dirs.home,
  XDG_CONFIG_HOME: dirs.config,
  XDG_STATE_HOME: dirs.state,
  XDG_DATA_HOME: dirs.data,
  XDG_CACHE_HOME: dirs.cache,
  PATH: `${dirs.bin}${delimiter}${process.env.PATH}`,
  FORGE_RUN_REGISTRY: 'on',
  FORGE_DASH_FORGE: root,
  FORGE_DASH_PORT: '0',
  FORGE_DASH_EXTENSIONS_INDEX: join(box, 'extension-index.json'),
}
for (const name of ['FORGE_DASH_TOKEN', 'FORGE_UI_TOKEN', 'FORGE_DASH_BROWSER', 'FORGE_DASH_READONLY', 'FORGE_DASH_BIN']) delete env[name]
const run = (program, args, options) => {
  const { status, stdout, stderr, error } = spawnSync(program, args, { env, encoding: 'utf8', timeout: 300_000, ...options })
  if (status !== 0) throw new Error(`${program} ${args.join(' ')}: ${error ?? `${stdout}\n${stderr}`}`)
  return stdout
}
step('making its machine')
const runDirs = run(python, ['-X', 'utf8', '-I', join(root, 'ui', 'tools', 'demo_runs.py'), dirs.runs, '--runs', '3']).split('\n').filter(Boolean)
mkdirSync(join(dirs.config, 'forge', 'runs'), { recursive: true })
writeFileSync(join(dirs.config, 'forge', 'runs', 'e2e.txt'), `# the WebKit pass's demo runs\n${runDirs.join('\n')}\n`)
ownSkills(root, (args) => run(python, args))
writeFileSync(join(runDirs[0], 'repo'), `${dirs.shop}\n`)
writeFileSync(join(runDirs[0], 'repo.identity'), JSON.stringify({ root: dirs.shop, branch: 'fix/login' }))
mkdirSync(join(dirs.config, 'forge', 'dash'), { recursive: true })
for (const name of ['hostile', 'pair']) cpSync(join(root, 'dash', 'web', 'e2e', 'fixtures', name), join(dirs.config, 'forge', 'dash', 'extensions', name), { recursive: true })
writeFileSync(join(dirs.config, 'forge', 'dash', 'prefs.json'), JSON.stringify({ 'harnesses.checks': 'off', 'setup.done': true, 'terminal.shell': '/bin/sh' }))
run('go', ['build', '-o', join(dirs.bin, 'gh'), './web/e2e/fakegh'], { cwd: join(root, 'dash'), env: { ...env, HOME: process.env.HOME, XDG_CACHE_HOME: process.env.XDG_CACHE_HOME ?? '' } })
for (const name of ['claude', 'codex']) {
  writeFileSync(join(dirs.bin, name), '#!/bin/sh\necho "0.0.0 (the WebKit pass)"\n')
  chmodSync(join(dirs.bin, name), 0o755)
}

step(`starting ${bin}`)
const link = run(bin, ['open', '--no-browser'], { cwd: root }).match(/http:\/\/127\.0\.0\.1:\d+\/\?token=\S+/)?.[0]
if (!link) throw new Error('forge-dash open printed no link')
const app = async (method, path, body) => {
  const headers = { 'X-Forge-Dash-Token': new URL(link).searchParams.get('token'), 'Content-Type': 'application/json' }
  return (await fetch(new URL(link).origin + path, { method, headers, body: body && JSON.stringify(body) })).json()
}

// --- The engine's driver, one window, and a person's hands in it. ---
async function openWebKit() {
  const port = await new Promise((done) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => done(port))
    })
  })
  const driver = mac
    ? spawn('safaridriver', ['-p', String(port)], { stdio: 'ignore' })
    : spawn('WebKitWebDriver', [`--port=${port}`], { stdio: 'ignore', env: { ...process.env, GDK_BACKEND: 'x11', LIBGL_ALWAYS_SOFTWARE: '1' } })
  const gone = new Promise((_, stop) => driver.once('error', (error) => stop(new Error(`the engine's driver did not start: ${error.message}`))))
  const call = async (method, path, body) => {
    const answer = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })
    const { value } = await answer.json()
    if (value?.error) throw new Error(`${method} ${path.replace(/^\/session\/[^/]+/, '')}: ${value.error}: ${value.message}`.slice(0, 400))
    return value
  }
  await Promise.race([gone, until(() => call('GET', '/status').then(() => true, () => false))])
  // The browser that comes with the engine; the driver starts no other. The one for GTK 4 takes no pointer from it.
  const libraries = mac ? [] : readdirSync('/usr/lib', { withFileTypes: true }).filter((one) => one.isDirectory() && one.name.endsWith('-linux-gnu'))
  const browser = libraries.map((one) => join('/usr/lib', one.name, 'webkit2gtk-4.1', 'MiniBrowser')).find(existsSync)
  const session = () =>
    call('POST', '/session', { capabilities: { alwaysMatch: mac ? { browserName: 'safari' } : { 'webkitgtk:browserOptions': { binary: browser, args: ['--automation'] } } } })
  // On a machine that was only just made, Safari's first start can take longer than the half minute that its driver waits.
  const { sessionId, capabilities } = await session().catch(session).catch(session)
  const at = `/session/${sessionId}`
  const script = (body, ...args) => call('POST', `${at}/execute/sync`, { script: body, args })
  const act = (...actions) => call('POST', `${at}/actions`, { actions })
  const mouse = (...actions) => ({ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' }, actions })
  const keys = (...actions) => ({ type: 'key', id: 'keyboard', actions })
  const pointer = (...actions) => act(mouse(...actions))
  const to = (x, y) => ({ type: 'pointerMove', duration: 40, x: Math.round(x), y: Math.round(y), origin: 'viewport' })
  return {
    name: `${capabilities.browserName} ${capabilities.browserVersion}`,
    script,
    open: (url) => call('POST', `${at}/url`, { url }),
    size: (width, height) => call('POST', `${at}/window/rect`, { width, height }),
    into: (frame) => call('POST', `${at}/frame`, { id: frame }),
    windows: async () => (await call('GET', `${at}/window/handles`)).length,
    move: (x, y) => pointer(to(x, y)),
    click: (x, y, button = 0) => pointer(to(x, y), { type: 'pointerDown', button }, { type: 'pause', duration: 30 }, { type: 'pointerUp', button }),
    pull: (x, y, toX, toY) => pointer(to(x, y), { type: 'pointerDown', button: 0 }, to(toX, toY), { type: 'pointerUp', button: 0 }),
    // With Ctrl, which is Cmd on a Mac.
    clickApart: (x, y) => {
      const [value, rest] = [mac ? '\uE03D' : '\uE009', { type: 'pause', duration: 30 }]
      return act(keys({ type: 'keyDown', value }, rest, rest, rest, { type: 'keyUp', value }), mouse(rest, to(x, y), { type: 'pointerDown', button: 0 }, { type: 'pointerUp', button: 0 }))
    },
    type: (words) => act(keys(...[...words].flatMap((value) => [{ type: 'keyDown', value }, { type: 'keyUp', value }]))),
    // chord presses keys one after the other, and lets go of them the other way round.
    chord: (...held) => act(keys(...held.map((value) => ({ type: 'keyDown', value })), ...held.toReversed().map((value) => ({ type: 'keyUp', value })))),
    picture: async (name) => shots && writeFileSync(join(shots, `${name}.png`), Buffer.from(await call('GET', `${at}/screenshot`), 'base64')),
    close: () => call('DELETE', at).catch(() => {}).then(() => driver.kill()),
  }
}

// What a person would miss on the page of now. A pointer finds a tab or a key where the thing at its middle is its own.
const MISSED = `
  const shows = (e) => e.checkVisibility({ visibilityProperty: true }) && !e.closest('[inert]')
  const said = (e) => (e.getAttribute('aria-label') || e.textContent).trim().replace(/\\s+/g, ' ').slice(0, 40)
  const missed = [...document.querySelectorAll('[data-slot=panel-error]')].map((e) => 'a panel stopped: ' + said(e))
  for (const e of document.querySelectorAll('.dv-content-container')) {
    const { left, top, width, height } = e.getBoundingClientRect()
    if (!shows(e) || width < 40 || height < 40) continue
    // An extension's panel is drawn in a layer of its own, over the place that is kept for it.
    const body = document.elementFromPoint(left + width / 2, top + height / 2)?.closest('.dv-render-overlay') ?? e
    if (!body.innerText.trim() && !body.querySelector('canvas, svg, iframe, input')) missed.push('an empty panel in ' + (said(e.closest('.dv-groupview')?.querySelector('.dv-active-tab') ?? e) || 'a group without a name'))
  }
  let found = 0
  for (const e of document.querySelectorAll('.dv-tab, [data-slot=page-tabs] [role=tab], [data-slot=page-header] button, [data-slot=area-bar] a, [data-slot=area-bar] button')) {
    if (!shows(e)) continue
    const box = e.getBoundingClientRect()
    const [x, y] = [box.left + box.width / 2, box.top + box.height / 2]
    // Scrolled out of its row: the row's own keys lead there. The middle of the bar scrolls too, in a low window.
    const row = e.closest('.dv-tabs-container, [role=tablist], [data-slot=area-bar] .overflow-y-auto')?.getBoundingClientRect()
    if (row && (x < row.left || x > row.right || y < row.top || y > row.bottom)) continue
    const there = document.elementFromPoint(x, y)
    if (box.height < 12 || !there || !(e.contains(there) || there.contains(e))) missed.push('no pointer finds ' + (said(e) || e.outerHTML.slice(0, 80)) + ' (' + [x, y, box.width, box.height].map(Math.round) + ')')
    else found++
  }
  // The engine cuts what scrolls at a whole dot of the screen. A line that ends right there is gone at some widths of the window.
  for (const e of document.querySelectorAll('.dv-content-container *')) {
    const style = getComputedStyle(e)
    if (style.borderRightWidth === '0px' || /, 0\\)$/.test(style.borderRightColor) || !shows(e)) continue
    const scrolls = (function up(one) { return one.matches('.dv-content-container') ? null : getComputedStyle(one).overflowX === 'visible' ? up(one.parentElement) : one })(e.parentElement)
    if (!scrolls) continue
    const box = scrolls.getBoundingClientRect()
    const end = box.left + ((scrolls.clientLeft + scrolls.clientWidth) * box.width) / scrolls.offsetWidth
    if (Math.abs(e.getBoundingClientRect().right - end) < 0.5) missed.push('the line at the right of ' + (said(e) || e.className) + ' ends where what scrolls ends')
  }
  if (document.documentElement.scrollWidth > innerWidth + 1) missed.push('the page is wider than its window')
  return { missed: [...new Set(missed)], found }`
// What lies under the buttons of the app's own window. The app draws them on Linux and Windows; a Mac draws its own three,
// 12 pixels large, from 13 pixels off the corner on (dash/window/smoke.sh looks where they are).
const UNDER_THE_BUTTONS = `
  const { left, top, right, bottom } = document.querySelector('[data-slot=window-controls]')?.getBoundingClientRect() ?? { left: 0, top: 0, right: 66, bottom: 26 }
  return [...document.querySelectorAll('#root *')].filter((e) => {
    if (!e.checkVisibility({ visibilityProperty: true, opacityProperty: true })) return false
    if (!e.matches('a, button, input, svg') && ![...e.childNodes].some((n) => n.nodeType === 3 && n.data.trim())) return false
    const box = e.getBoundingClientRect()
    return box.width > 1 && box.left < right && box.right > left && box.top < bottom && box.bottom > top
  }).map((e) => (e.getAttribute('aria-label') ?? e.textContent.trim().slice(0, 30)) || e.tagName)`
// What nobody can read of where one is, at the top: a name of which nothing is left, or all of them, where they run on under
// the keys beside them.
const LOST_NAMES = `
  const trail = document.querySelector('[data-slot=page-header] nav')
  const isCut = (e) => e.scrollWidth > e.clientWidth + 1
  const lost = [...trail.querySelectorAll('.truncate')].filter((name) => isCut(name) && name.clientWidth < 40 && getComputedStyle(name).position !== 'absolute')
  return isCut(trail) ? ['the whole path'] : lost.map((name) => name.textContent)`
// How long the page showed nothing after it was read, in milliseconds.
const EMPTY_FOR = `const [{ domContentLoadedEventEnd: read }] = performance.getEntriesByType('navigation')
  const [drawn] = performance.getEntriesByName('first-contentful-paint')
  return drawn ? Math.max(1, Math.round(drawn.startTime - read)) : null`
// What there is where the palette should be: the machine on which it does not come is seldom one that can be looked at.
const INSTEAD = `
  const named = (e) => e ? e.localName + ' "' + (e.title || e.ariaLabel || e.textContent).trim().slice(0, 60) + '"' : 'nothing'
  const all = (css) => [...document.querySelectorAll(css)].filter((e) => e.checkVisibility()).map(named).join(', ') || 'none'
  return [location.hash, 'the focus on ' + named(document.activeElement), 'dialogs: ' + all('[role=dialog]'), 'marked: ' + all('[role=option][data-highlighted]'),
    'notices: ' + all('[data-slot=toast]'), 'heard last: ' + (window.pressed ?? []).slice(-4).join(' | ')].join('; ')`
const STILL_COMING = `return !document.querySelector('[data-slot=page-header]') || [...document.querySelectorAll('[aria-busy=true]')].some((e) => e.checkVisibility({ visibilityProperty: true }))`

let webkit
try {
  if (shots) mkdirSync(shots, { recursive: true })
  webkit = await openWebKit()
  step(`the engine is ${webkit.name}`)
  await webkit.size(1440, 960)
  await webkit.open(link)
  if (!(await until(() => webkit.script(`return !!document.querySelector('[data-slot=page-header]')`), 30))) throw new Error('the app did not start')
  // How long the page showed nothing, each time that this pass loads it.
  const empty = []
  const askHowLong = async () => {
    const ms = await until(() => webkit.script(EMPTY_FOR), 3)
    if (ms) empty.push(ms)
  }
  await askHowLong()
  await webkit.script(`window.wrong = []
    window.pressed = []
    addEventListener('error', (e) => window.wrong.push(e.message + ' at ' + (e.filename ?? '').split('/').pop() + ':' + e.lineno))
    addEventListener('unhandledrejection', (e) => window.wrong.push('a promise: ' + (e.reason?.message ?? e.reason)))
    for (const type of ['pointerdown', 'click']) addEventListener(type, (e) => window.pressed.push([type, Math.round(e.clientX), Math.round(e.clientY), e.target.closest?.('button, a, iframe')?.outerHTML.slice(0, 120) ?? e.target.localName].join(' ')), true)`)
  const settled = async () => {
    await wait(300)
    await until(async () => !(await webkit.script(STILL_COMING)))
  }
  const go = async (address) => {
    await webkit.script('location.hash = arguments[0]', address)
    await settled()
    const at = await webkit.script('return location.hash') // what is not there leads elsewhere
    if (!at.startsWith(address)) fail(`${address} led to ${at}`)
  }
  // What is missed at once can still come: a list takes a moment to fill. What is missed after three seconds is.
  const look = async (name) => {
    let seen
    await until(async () => !(seen = await webkit.script(MISSED)).missed.length, 3)
    for (const one of seen.missed) fail(`${name}: ${one}`)
    if (!seen.missed.length) step(`${name}: every panel has something in it, and a pointer finds its ${seen.found} tabs and keys`)
    await webkit.picture(name.replaceAll(' ', '-'))
  }
  const press = async (css, words = '') => {
    const spot = await until(() => webkit.script(`const e = [...document.querySelectorAll(arguments[0])].find((e) => e.checkVisibility({ visibilityProperty: true }) && e.textContent.includes(arguments[1]))
      if (!e) return null
      const { left, top, width, height } = e.getBoundingClientRect()
      return [left + width / 2, top + height / 2]`, css, words))
    if (!spot) throw new Error(`nothing to press at ${css} ${words}`)
    await webkit.click(...spot)
  }

  // --- What a key is for shows in a tip of the app's (lib/tips.ts), also of one that is off, as Back is while nobody has been
  // anywhere: the engine tells such a key nothing of the pointer. Its own tip, a black box of the system's on Linux, finds no
  // title to show. ---
  const back = `document.querySelector('[data-slot=page-header] button[aria-label=Back]:disabled')`
  const [backX, backY] = await webkit.script(`const { left, top, width, height } = ${back}.getBoundingClientRect(); return [left + width / 2, top + height / 2]`)
  await webkit.move(backX + 60, backY + 60)
  await webkit.move(backX, backY)
  const says = await until(() => webkit.script(`return document.querySelector('[data-slot=tooltip-content][data-open]')?.textContent ?? null`))
  const left = await webkit.script(`return ${back}.title`)
  if (!says?.startsWith('Back') || left) fail(`the tip of Back, which is off, says ${says}, and the engine's own ${left}`)
  else step('a key that is off says what it is for, in a tip of the app’s')
  await webkit.move(backX + 60, backY + 60)

  const [{ key: newest }] = (await until(async () => (await app('GET', '/api/runs')).runs?.length && (await app('GET', '/api/runs')), 30)).runs
  const project = (await app('GET', '/api/projects')).projects?.find((one) => one.root === dirs.shop)?.id
  const pages = {
    home: '#/home', runs: '#/runs/all', 'a run': `#/runs/${newest}/tasks`, 'a run’s map': `#/runs/${newest}/map`, 'a run’s changes': `#/runs/${newest}/changes`,
    chats: '#/chats', projects: '#/projects/all', 'a project': `#/projects/${project}`, models: '#/library/models', skills: '#/library/skills',
    agents: '#/library/agents', harnesses: '#/library/harnesses', extensions: '#/extensions/manage', workspaces: '#/workspaces', settings: '#/settings',
  }
  for (const [name, address] of Object.entries(pages)) {
    await go(address)
    await look(name)
  }

  // --- Each built-in extension: its page has words, no error, and ends where its panel ends. The pointer at the panel's far
  // corner has to be at the page's far corner: a page that is drawn too small, or laid out for another size, is not there. ---
  await app('PUT', '/app/prefs/projects.picked', project)
  const listed = (await app('GET', '/app/extensions')).extensions
  // frameOf is an extension's page, once it can be seen: a panel that was just opened stands under the window, unseen, until it
  // has its place, and by then its page may have its words already. One of several goes by its title.
  const frameOf = (id) => webkit.script(`return [...document.querySelectorAll('[data-slot=extension-frame]')].filter((e) => [e.dataset.extension, e.title].includes(arguments[0]) && e.checkVisibility({ visibilityProperty: true }))
    .sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0] ?? null`, id)
  const inside = async (id, ask) => {
    await webkit.into(await frameOf(id))
    try {
      return await ask()
    } finally {
      await webkit.into(null)
    }
  }
  for (const { id, key, digest } of listed.filter((one) => one.key.startsWith('built-in:'))) {
    await app('POST', '/app/extensions/allow', { key, digest })
    await press(`[data-slot=bar-tile][data-app="${id}"]`)
    await settled()
    if (!(await until(() => frameOf(id), 15))) {
      fail(`${id}: its page did not come`)
      continue
    }
    const words = await until(() => inside(id, () => webkit.script(`const words = document.body?.innerText.trim() ?? ''; return words.length > 40 && !document.querySelector('[aria-busy=true]') && words`)), 20)
    if (!words) fail(`${id}: its page has next to nothing on it`)
    await inside(id, () => webkit.script(`addEventListener('pointermove', (e) => (window.pointerWas = [innerWidth - e.clientX, innerHeight - e.clientY]), true)`))
    const [right, bottom, scale] = await webkit.script(`const e = arguments[0], { right, bottom, width } = e.getBoundingClientRect(); return [right, bottom, width / e.offsetWidth]`, await frameOf(id))
    const off = 14
    await webkit.move(right - off - 30, bottom - off - 30)
    await webkit.move(right - off, bottom - off)
    const was = await until(() => inside(id, () => webkit.script('return window.pointerWas ?? null')), 3)
    if (!was || was.some((far) => far < 0 || far > (off / Math.min(scale, 1)) * 1.4 + 2)) fail(`${id}: ${off} pixels from its panel's far corner, the pointer is ${was ? `${was.map(Math.round)} pixels from` : 'not on'} its page's`)
    else if (words) step(`${id}: its page has words and fills its panel`)
    await look(id)
  }

  // --- This engine leaves lying for minutes what a page let go of, and ends a page that takes too much. So the kit has it
  // collect that (kit/memory.js), and only here does it show whether the engine tells of it. ---
  await inside('svg', () => webkit.script(`import(new URL('~kit/memory.js', document.baseURI)).then(async ({ Sweep }) => {
    let bytes = 0
    await new Sweep({ asks: (size) => ((bytes += size), new ArrayBuffer(size)) }).over()
    window.asked = bytes / 2 ** 20
  })`))
  const megabytes = await until(() => inside('svg', () => webkit.script('return window.asked ?? null')))
  if (megabytes && megabytes < 4096) step('what a page let go of is collected once the kit asks for it')
  else fail(`the kit asked for ${megabytes ?? 'nobody knows how many'} MB, and the engine did not say that it collected what the page had let go of`)

  const command = async (words, by) => {
    const instead = async () => `${await webkit.script(INSTEAD)}; windows: ${await webkit.windows()}`
    await press('[data-slot=page-header] button', 'Search or go to')
    const opened = await until(() => webkit.script(`return document.activeElement?.matches('input')`))
    if (!opened) throw new Error(`"${words}" had no palette to be typed in: ${await instead()}`)
    await webkit.type(words)
    const marked = await until(() => webkit.script(`return document.querySelector('[role=option][data-highlighted]')?.textContent.includes(arguments[0])`, by))
    if (!marked) throw new Error(`the palette does not offer "${words}" of ${by}: ${await instead()}`)
    await webkit.type('\uE007')
    // Its scrim takes every press until it has faded, which is a sixth of a second. Nobody presses that soon, but this pass may.
    await until(() => webkit.script(`return !document.querySelector('[data-scrim]')`))
  }

  // --- The keys go where they should, though in this engine a page in a frame can give the focus to nothing before somebody
  // pressed something there, and may take it from the whole app at any time after that (kit/forge-kit.js). ---
  await command('New design board', 'Design')
  const NAME = `document.querySelector('dialog[open] input')`
  const asks = await until(() => inside('design', () => webkit.script(`return !!${NAME} && document.hasFocus()`)))
  await webkit.type('harbour')
  const name = asks && (await until(() => inside('design', () => webkit.script(`return ${NAME}.value.length > 6 && ${NAME}.value`)), 2))
  if (name === 'harbour') step('what one types after New design board in the palette is its name')
  else fail(`New design board, picked in the palette: ${asks ? `its name is ${await inside('design', () => webkit.script(`return ${NAME}.value || 'empty'`))} after harbour was typed` : 'its question did not get the keys'}`)
  await webkit.type('\uE00C')

  // Its driver gives a page the keys by looking into it, so the page asks for them a little later. And only what is typed says who
  // has them: here an element of the app counts as the active one either way.
  await until(() => inside('design', () => webkit.script(`return !navigator.userActivation?.isActive`)))
  await inside('design', () => webkit.script(`const field = document.body.appendChild(Object.assign(document.createElement('input'), { id: 'wishes' }))
    setTimeout(() => (field.focus(), (field.asked = true)), 500)`))
  await webkit.script(`document.querySelector('[data-slot=page-header] button').focus()`)
  await wait(800)
  await webkit.type('a')
  await webkit.script('arguments[0].focus()', await frameOf('design'))
  await webkit.type('b')
  const { asked, value } = await inside('design', () => webkit.script(`const field = document.getElementById('wishes'), { asked, value } = field; field.remove(); return { asked, value }`))
  if (asked && value === 'b') step('a page of an extension takes no keys by itself, and what it gives the focus to has it once they come')
  else fail(`a page of an extension ${asked ? 'gave' : 'did not come to give'} a field the focus while the app had the keys: of a, typed then, and b, typed once the page had them, it got ${value || 'nothing'}`)

  // --- A press on the tab of a page that was behind another one gives that page the keys. This engine gives none to a frame that
  // is not drawn yet (web/src/lib/frame-focus.ts). ---
  run(bin, ['board', 'new', 'Coffee bar'], { cwd: dirs.shop })
  const card = await until(() => inside('design', () => webkit.script(`const e = document.querySelector('[aria-label="Open Coffee bar"]')
    if (!e) return null
    addEventListener('keydown', ({ key }) => (window.keyWas = key), true)
    const { left, top, width, height } = e.getBoundingClientRect()
    return [left + width / 2, top + height / 2, innerWidth]`)))
  const pointOn = async (id, [x, y, own]) => {
    const [left, top, width] = await webkit.script('const { left, top, width } = arguments[0].getBoundingClientRect(); return [left, top, width]', await frameOf(id))
    return [left + (x * width) / own, top + (y * width) / own]
  }
  await webkit.clickApart(...(await pointOn('design', card))) // in a tab of its own
  if (!(await until(() => webkit.script(`return document.activeElement?.title === 'Coffee bar, Design'`)))) fail('a board did not open in a tab of its own')
  await press('[role=tab]', 'Design')
  // It has them once it is drawn. That takes a busy machine a second, and a key typed before is the tab's.
  await until(() => webkit.script(`return document.activeElement?.title === 'Design'`))
  await webkit.type('q')
  const heard = () => inside('design', () => webkit.script('return window.keyWas ?? null'))
  if (await until(async () => (await heard()) === 'q', 2)) step('a press on the tab of a page that was behind gives that page the keys')
  else fail(`a page that was behind heard ${(await heard()) ?? 'nothing'} of a key that was typed after a press on its tab`)

  await openspec({ webkit, app, box, env, config: dirs.config, root, go, look, inside, pointOn, until, step, fail })
  await app('PUT', '/app/prefs/projects.picked', project)

  // --- The hostile extension of the Chrome pass tries its ways out of its frame here too: this engine is another one to hold it
  // there. ---
  const { key, digest } = listed.find((one) => one.id === 'hostile')
  await app('POST', '/app/extensions/allow', { key, digest })
  const toTheProbe = async (ready) => {
    await command('Open the Probe panel', 'Hostile')
    if (!(await until(() => frameOf('hostile'), 15))) throw new Error('the hostile page did not come')
    await until(() => inside('hostile', () => webkit.script(ready)), 40)
  }
  await toTheProbe('return !!window.probeDone')
  const tries = Object.entries(await inside('hostile', () => webkit.script('return window.probe')))
  for (const [name, outcome] of tries.filter((tried) => !heldBack(tried))) fail(`the hostile extension, ${name}: ${outcome}`)
  if (tries.length < 30) fail(`the hostile extension tried ${tries.length} things only`)
  else if (tries.every(heldBack)) step(`the hostile extension: ${tries.length} tries, and each came to what it should`)

  // --- The first press in a page that was just opened counts at once, though the app gave it the keys. Only Chrome's word goes
  // with what a page tells of a press; without it the app knew after five seconds (web/src/lib/frame-input.ts). By then the page
  // has tried what needs a press: right after one its link opens, in a window before this one, and no press comes here any more. ---
  await go('#/home')
  await toTheProbe(`return 'a menu with no click' in (window.probe ?? {})`)
  const copies = await inside('hostile', () => webkit.script(`const key = document.getElementById('copy')
    key.addEventListener('click', async () => {
      const at = performance.now()
      while (!window.copied) await new Promise((done) => setTimeout(done, 5))
      window.took = performance.now() - at
    })
    const { left, top, width, height } = key.getBoundingClientRect()
    return [left + width / 2, top + height / 2, innerWidth]`))
  await webkit.click(...(await pointOn('hostile', copies)))
  const took = await until(() => inside('hostile', () => webkit.script('return window.took ?? null')))
  const copied = await inside('hostile', () => webkit.script('return window.copied ?? null'))
  if (copied !== 'open' || took > 1000) fail(`the first press in a page that just opened: a copy came to ${copied} after ${Math.round(took)} ms`)
  else step('the first press in a page that just opened counts at once')

  // --- So does one in the second of two pages beside each other, once the app gave the first one the keys: this engine goes on
  // naming that one as where they are (web/src/lib/active-frame.ts). And Tab goes through both and out again, though it has no
  // name for it on Linux while Shift is held. On a Mac Tab stops only at fields, as the person has it there. ---
  const pair = listed.find((one) => one.id === 'pair')
  await app('POST', '/app/extensions/allow', { key: pair.key, digest: pair.digest })
  await go('#/home')
  const [LEFT, RIGHT] = ['Left, Pair', 'Right, Pair']
  for (const [name, title] of [['Left', LEFT], ['Right', RIGHT]]) {
    await command(`Open the ${name} panel`, 'Pair')
    if (!(await until(() => frameOf(title), 15))) throw new Error(`${title}: its page did not come`)
  }
  const copy = await until(() => inside(LEFT, () => webkit.script(`const key = customElements.get('fd-empty') && document.getElementById('copy')
    if (!key) return null
    const { left, top, width, height } = key.getBoundingClientRect()
    return [left + width / 2, top + height / 2, innerWidth]`)))
  await webkit.script('arguments[0].focus()', await frameOf(RIGHT))
  await webkit.click(...(await pointOn(LEFT, copy)))
  const came = await until(() => inside(LEFT, () => webkit.script(`const { textContent } = document.getElementById('copy'); return textContent !== 'Copy' && textContent`)))
  const used = await webkit.script(`return document.querySelector('.dv-active-group .dv-active-tab')?.textContent.trim()`)
  if (came !== 'Copied' || used !== 'Left') fail(`a press in the first of two panels, while the second had the keys: its copy came to ${came || 'nothing'}, and the panel in use is ${used}`)
  else step('a press in one of two pages counts, though the app gave the other one the keys')
  if (!mac) {
    const went = [[], []]
    await webkit.script(`[...document.querySelectorAll('[data-slot=page-header] button')].findLast((e) => e.checkVisibility()).focus()`)
    for (const [way, held] of [['\uE004'], ['\uE008', '\uE004']].entries()) {
      while (went[way].length < 12 && !(went[way].includes(LEFT) && went[way].includes(RIGHT) && !went[way].at(-1))) {
        await webkit.chord(...held)
        await wait(200)
        went[way].push(await webkit.script(`return document.activeElement?.matches('iframe') ? document.activeElement.title : ''`))
      }
    }
    const [on, back] = went.map((all) => all.filter((title, i) => title && title !== all[i - 1]).join(' | '))
    if (on !== `${LEFT} | ${RIGHT}` || back !== `${RIGHT} | ${LEFT}`) fail(`Tab went through ${on || 'neither page'}, and Shift+Tab through ${back || 'neither'}`)
    else step('Tab goes through two pages beside each other and out again, and so back')
  }

  // --- From then on this engine lets the page take the keys from the whole app at any time, as Firefox lets every page. They go
  // back to where somebody types, and what the page asks for counts for nothing (web/src/lib/frame-heads.ts). ---
  await go('#/home')
  await toTheProbe('return !!window.probeDone')
  await webkit.click(...(await pointOn('hostile', copies)))
  await webkit.script(mine)
  await inside('hostile', () => webkit.script('setTimeout(window.grab, 1500)'))
  await press('#mine')
  for (let i = 0; i < 40; i++) {
    await webkit.type('a')
    await wait(100)
  }
  await webkit.type('z')
  const wrote = await webkit.script(`const field = document.getElementById('mine'), { value } = field; field.remove(); return value`)
  const grabbed = (await inside('hostile', () => webkit.script('return window.grabbed ?? null'))) ?? []
  if (grabbed.length < 3) fail(`a page that takes the keys by itself did so ${grabbed.length} times only`)
  else if (grabbed.some((one) => one !== 'blocked') || !/a{20}z$/.test(wrote)) fail(`a page that takes the keys by itself: its copies came to ${grabbed.join(', ')}, and of what was typed elsewhere ${wrote.length} letters arrived, up to ${wrote.slice(-1)}`)
  else step('a page that takes the keys by itself while somebody types elsewhere gets nothing by it, and they go back there')

  // --- On Linux the engine says nothing of a picture that is pasted (kit/pastes.js). It comes into the chat all the same. The
  // page itself puts one on the clipboard, by the press that goes into the message. ---
  if (!mac) {
    await go('#/home')
    await webkit.script(`const canvas = Object.assign(document.createElement('canvas'), { width: 40, height: 30 })
      canvas.getContext('2d').fillRect(5, 5, 20, 20)
      const picture = new Promise((made) => canvas.toBlob(made, 'image/png'))
      const put = () => navigator.clipboard.write([new ClipboardItem({ 'image/png': picture })]).then(() => (window.put = 'put'), (error) => (window.put = String(error)))
      addEventListener('click', put, { once: true, capture: true })`)
    await press('textarea')
    const put = await until(() => webkit.script('return window.put ?? null'))
    if (put !== 'put') fail(`the page could not put a picture on the clipboard: ${put}`)
    await webkit.chord('\uE009', 'v')
    if (await until(() => webkit.script(`return !!document.querySelector('img[alt="image.png"]')?.naturalWidth`))) step('a picture that is pasted goes along with the message')
    else fail('a pasted picture did not come into the chat')
    await look('a pasted picture')
  }

  // --- A part of the page fits its room by its own pixels at every interface size, though the engine may take the room as it
  // is drawn (web/src/lib/container-rules.ts): the eighth key in a panel's head shows from 476 pixels (dock.css). ---
  const fits = () =>
    webkit.script(`const at = document.createElement('div')
      at.className = 'dockview-theme-forge'
      at.style.cssText = 'position: absolute; width: 300px'
      at.innerHTML = '<div class="dv-tabs-and-actions-container" style="display: block"><div data-slot="header-keys">' + '<i></i>'.repeat(8) + '</div></div>'
      document.getElementById('root').append(at)
      const [room, key] = [at.firstChild, at.querySelector('i:last-child')]
      while (at.offsetWidth < 900 && getComputedStyle(key).display === 'none') at.style.width = at.offsetWidth + 1 + 'px'
      const from = room.clientWidth - 2 * parseFloat(getComputedStyle(room).paddingLeft)
      at.remove()
      return Math.round(from)`)
  const from = {}
  for (const size of [90, 125]) {
    await app('PUT', '/app/prefs/app.ui-scale', size)
    await until(() => webkit.script(`return document.documentElement.style.getPropertyValue('--fd-zoom') === arguments[0]`, String(size / 100)))
    from[size] = await fits()
  }
  await app('PUT', '/app/prefs/app.ui-scale', 90)
  if (Object.values(from).every((width) => Math.abs(width - 476) < 3)) step('a panel fits its keys to the room it has, at 90% and at 125%')
  else fail(`the eighth key of a panel's head is to show from 476 pixels: it does from ${from[90]} at 90% and from ${from[125]} at 125%`)

  // --- A terminal draws and answers. ---
  await go('#/terminals')
  await look('terminals')
  await press('button', 'New terminal')
  await press('.xterm')
  await wait(500) // the shell's prompt
  await webkit.type('echo webkit-$((40+2))\uE007')
  const answered = await until(() => webkit.script(`return [...document.querySelectorAll('.xterm-rows > div')].some((row) => row.textContent.trim() === 'webkit-42')`))
  if (answered) step('a terminal draws and answers')
  else fail(`the terminal did not answer: ${await webkit.script(`return [...document.querySelectorAll('.xterm-rows > div')].map((row) => row.textContent.trim()).filter(Boolean).join(' | ')`)}`)
  await look('a terminal')

  // --- The app's own window has no title bar: its buttons lie over the page, at the top right, or on a Mac at the top left.
  // Nothing of the page is under them, however narrow the window is, and those that the app draws are in reach whatever
  // lies over the page. ---
  const wrongs = await webkit.script('return window.wrong') // the page is loaded anew for each system
  for (const os of ['linux', 'darwin']) {
    await webkit.script('location.reload()')
    await wait(500)
    await until(() => webkit.script(`return !!document.querySelector('[data-slot=page-header]')`), 30)
    await askHowLong()
    await webkit.script(`window._wails = { invoke() {}, environment: { OS: arguments[0] } }; dispatchEvent(new Event('wails:runtime-config-ready'))`, os)
    const under = new Set()
    const lost = new Set()
    for (const width of [640, 1000, 1440]) {
      await webkit.size(width, 800)
      for (const address of ['#/home', `#/runs/${newest}/tasks`, '#/library/harnesses/marketplace']) {
        await go(address)
        for (const one of await webkit.script(UNDER_THE_BUTTONS)) under.add(`${one} (${address}, ${width} wide)`)
        for (const one of await webkit.script(LOST_NAMES)) lost.add(`${one} (${address}, ${width} wide)`)
        await webkit.picture(`window-${os}-${width}-${address.split('/')[1]}`)
      }
    }
    if (under.size) fail(`in the app's own window on ${os} this lies under the window's buttons: ${[...under].join(', ')}`)
    else step(`the app's own window, as on ${os}: nothing lies under its buttons`)
    if (lost.size) fail(`in the app's own window on ${os} these names of where one is cannot be read: ${[...lost].join(', ')}`)

    // The mouse there is a program's and no web page's (lib/own-mouse.ts). Whether the engine may show its menu is asked last of
    // all, and none opens here: it would hold the driver.
    await go('#/extensions/manage?get=new')
    await webkit.script(`addEventListener('contextmenu', (e) => { window.mayShow = !e.defaultPrevented; e.preventDefault() })`)
    const menuAt = async (...spot) => {
      await webkit.script('window.mayShow = null')
      await webkit.click(...spot, 2)
      return webkit.script('return window.mayShow')
    }
    const pulled = async (...way) => {
      await webkit.pull(...way)
      return webkit.script('return String(getSelection())')
    }
    // The heading of a form, the sentence under it (its first line) and a field to write in: where their words begin and end.
    const [heading, sentence, field] = await webkit.script(`const field = [...document.querySelectorAll('textarea')].find((e) => e.checkVisibility({ visibilityProperty: true }))
      const over = (tag) => [...document.querySelectorAll(tag)].filter((e) => e.compareDocumentPosition(field) & 4).at(-1)
      return [over('h2'), over('p'), field].map((e) => {
        const words = document.createRange()
        words.selectNodeContents(e)
        const { left, right, top, height } = e === field ? e.getBoundingClientRect() : words.getClientRects()[0]
        return { left, right, y: top + height / 2 }
      })`)
    const wrongly = []
    if (await menuAt(heading.left + 20, heading.y)) wrongly.push('a right click on a heading shows a web page\'s menu')
    if (!(await menuAt(field.left + 60, field.y))) wrongly.push('a right click in a field shows no menu to paste with')
    const beside = await pulled(heading.right + 60, heading.y, heading.right + 60, sentence.y)
    if (beside) wrongly.push(`a pull beside a heading marks "${beside.trim()}"`)
    if (!(await pulled(sentence.left + 4, sentence.y, sentence.left + 124, sentence.y))) wrongly.push('the words of a sentence cannot be marked')
    else if (!(await menuAt(sentence.left + 40, sentence.y))) wrongly.push('a right click on marked words shows no menu to copy with')
    for (const one of wrongly) fail(`in the app's own window on ${os} ${one}`)
    if (!wrongly.length) step(`the app's own window, as on ${os}: a menu only where words can be copied or pasted, and no press marks what it is not on`)
    if (os === 'darwin') continue // the system draws its buttons over everything
    await press('[data-slot=page-header] button', 'Search or go to')
    if (!(await until(() => webkit.script(`return !!document.querySelector('[data-slot=dialog-content][data-open]')`)))) fail('the palette did not open')
    const covered = await webkit.script(`return [...document.querySelectorAll('[data-window-control]')].filter((key) => {
      const { left, top, width, height } = key.getBoundingClientRect()
      return document.elementFromPoint(left + width / 2, top + height / 2)?.closest('[data-window-control]') !== key
    }).map((key) => key.getAttribute('aria-label'))`)
    if (covered.length) fail(`with the palette open these buttons of the window cannot be pressed: ${covered.join(', ')}`)
    else step("with the palette open the window's own buttons are in reach")
  }

  // The page waits for its typefaces, which are on this computer, and a second and a half at most (main.tsx). When they were
  // asked for too early for this engine they never came: it showed nothing for all that time, and nothing in the app's own window
  // could take the window along.
  const shortest = Math.min(...empty)
  if (!empty.length) step('the engine does not say when the page first showed something')
  else if (shortest > 1200) fail(`the page shows nothing for ${shortest} ms after it is read`)
  else step(`the page shows something ${shortest} ms after it is read`)

  // That a size is told a frame later than it could be is no error, though the engine says it as one.
  for (const wrong of wrongs) if (!wrong.startsWith('ResizeObserver loop')) fail(`an error on the page: ${wrong}`)
} catch (error) {
  fail(`the pass stopped: ${error.stack ?? error}`)
  await webkit?.picture('failure').catch(() => {})
} finally {
  await webkit?.close()
  spawnSync(bin, ['stop', '--force'], { env, cwd: root, timeout: 30_000 })
}

step(failures.length ? `${failures.length} failure(s)` : 'passed')
if (failures.length) {
  console.error(`\nThe pass failed; its folder is kept: ${box}`)
  process.exit(1)
}
rmSync(box, { recursive: true, force: true })
