// The end-to-end pass (#347, #312): the real forge-dash binary, forge-ui's demo runs and a real Chrome.
// It opens a run, a confirm dialog and a terminal through the page, then visits every page at its
// address in both themes: a panel that fails to draw, an error on the page, or a critical or serious axe
// finding fails the pass.
//
//   npm run e2e                     after `make -C dash` (the binary with the page in it)
//
// FORGE_DASH_E2E_BIN names another binary, FORGE_DASH_E2E_CHROME another Chrome (by default the
// installed Google Chrome, through Playwright's `chrome` channel), PYTHON another Python,
// FORGE_DASH_E2E_PAGES the pages to visit and FORGE_DASH_E2E_THEMES the themes (all of each by
// default), comma-separated, and FORGE_DASH_E2E_SHOTS a folder for a picture of each page, to set
// beside its board. FORGE_DASH_E2E_SLOW is how many times slower the page runs: with 4 to 6 it shows here what
// only GitHub's machines show else. The pass keeps everything it makes in one temporary folder: its HOME, its
// XDG folders and its demo runs.
import { spawnSync } from 'node:child_process'
import { mkdirSync, mkdtempSync, readdirSync, readFileSync, realpathSync, rmSync, writeFileSync, existsSync, chmodSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import axe from 'axe-core'
import { chromium } from 'playwright-core'
import { appLog } from './app-log.mjs'
import { desk as deskPart } from './desk.mjs'
import { askApp, closing, oneStepBehind, soonOver, still, tipOver, uneven, until, wordsUnder } from './hands.mjs'
import { ownSkills } from './skill-list.mjs'
import { wayIn } from './way-in.mjs'

const windows = process.platform === 'win32'
const linux = process.platform === 'linux'
const mac = process.platform === 'darwin'
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const bin = process.env.FORGE_DASH_E2E_BIN || join(root, 'dash', 'bin', windows ? 'forge-dash.exe' : 'forge-dash')
const python = process.env.PYTHON || (windows ? 'python' : 'python3')
// The pages, by the name the pass gives them: every panel the app has is on one of them, as a tab, in
// the detail pane or in the drawer. A run's and a project's pages name the pass's own. Home comes twice: with its widgets shut,
// and with all of them open.
const PAGES = (process.env.FORGE_DASH_E2E_PAGES || 'home,widgets,chats,runs,run,terminals,projects,project,models,skills,agents,harnesses,extensions,workspaces,settings')
  .split(',')
  .filter(Boolean)
const ADDRESSES = {
  home: () => '#/home',
  widgets: () => '#/home',
  chats: () => '#/chats',
  runs: () => '#/runs/all',
  run: ({ run }) => `#/runs/${run}/tasks`,
  terminals: () => '#/terminals',
  projects: () => '#/projects/all',
  project: ({ project }) => (project ? `#/projects/${project}` : '#/projects'),
  models: () => '#/library/models',
  skills: () => '#/library/skills',
  agents: () => '#/library/agents',
  harnesses: () => '#/library/harnesses',
  extensions: () => '#/extensions/manage',
  workspaces: () => '#/workspaces',
  settings: () => '#/settings',
}
// The panels that the palette opens beside a page (Ctrl Enter), each by the name of its area.
const OUTSIDE = ['Chats', 'Settings']
const WIDGETS = ['needs', 'work', 'chats', 'results', 'projects', 'harnesses'] // of Home, which are shut until one opens them
const THEMES = (process.env.FORGE_DASH_E2E_THEMES || 'dark,light').split(',').filter(Boolean)
const AXE_TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa']
const started = Date.now()
const failures = []

function step(text) {
  console.log(`[${((Date.now() - started) / 1000).toFixed(1).padStart(5)}s] ${text}`)
}

function fail(text) {
  failures.push(text)
  console.error(`  FAIL ${text}`)
}

function run(program, args, options = {}) {
  const result = spawnSync(program, args, { encoding: 'utf8', timeout: 120_000, ...options })
  if (result.error) throw new Error(`${program} ${args.join(' ')}: ${result.error.message}`)
  if (result.status !== 0) {
    throw new Error(`${program} ${args.join(' ')} exited ${result.status}:\n${result.stdout}\n${result.stderr}`)
  }
  return result.stdout
}

if (!existsSync(bin)) {
  console.error(`No forge-dash at ${bin}: build it with \`make -C dash\`, or name one in FORGE_DASH_E2E_BIN.`)
  process.exit(2)
}

// --- A machine of its own: HOME, the XDG folders, three demo runs in forge's run registry. ---
const box = realpathSync(mkdtempSync(join(tmpdir(), 'forge-dash-e2e-')))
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
}
for (const name of ['FORGE_DASH_TOKEN', 'FORGE_UI_TOKEN', 'FORGE_DASH_BROWSER', 'FORGE_DASH_READONLY', 'FORGE_DASH_BIN']) delete env[name]
if (env.USERPROFILE === undefined) delete env.USERPROFILE

step('making three demo runs')
const runDirs = run(python, ['-X', 'utf8', '-I', join(root, 'ui', 'tools', 'demo_runs.py'), dirs.runs, '--runs', '3'], { env })
  .split(/\r?\n/)
  .filter(Boolean)
// Registered as forge registers a run: a file of run folders, one a line, in <config home>/forge/runs
// (scripts/forge_registry.py). Written here and not through `forge_registry.py register`, which files
// a run under the repository its `repo` file names: the demo runs name /home/dev/code/…, which Windows
// does not count as an absolute path, so it would register none there.
mkdirSync(join(dirs.config, 'forge', 'runs'), { recursive: true })
writeFileSync(join(dirs.config, 'forge', 'runs', 'e2e.txt'), `# the end-to-end pass's demo runs\n${runDirs.join('\n')}\n`)
const skills = ownSkills(root, (args) => run(python, args, { env }))
// Each of their tasks has pictures of its page, as forge takes them when a dwarf asks to see its work: one grey point, which
// the app draws as large as the page.
const POINT = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAIAAACQd1PeAAAADElEQVR42mN48eYFAAV8Ar0aDqV7AAAAAElFTkSuQmCC', 'base64')
const images = [1280, 390].map((width) => ({ file: `start-${width}.png`, route: '/', width, state: 'default', notes: ['A click on “Buy” does not reach it.'] }))
for (const tasks of runDirs.map((dir) => join(dir, 'tasks'))) {
  for (const id of readdirSync(tasks)) {
    const shots = join(tasks, id, 'capture-request')
    mkdirSync(shots)
    for (const { file } of images) writeFileSync(join(shots, file), POINT)
    writeFileSync(join(shots, 'index.json'), JSON.stringify({ status: 'ok', images }))
  }
}

// The app's settings: no update checks (they would ask npm and GitHub), no first-launch setup, and a
// shell whose output the pass knows.
const shell = windows ? process.env.ComSpec || 'C:\\Windows\\System32\\cmd.exe' : '/bin/sh'
const typed = windows ? { line: 'echo e2e-%OS%', output: 'e2e-Windows_NT' } : { line: 'echo e2e-$((40+2))', output: 'e2e-42' }
// A command that goes on. On Windows the app cannot tell what a shell runs, and counts every one as at work.
const busy = windows ? null : 'sleep 300'
mkdirSync(join(dirs.config, 'forge', 'dash'), { recursive: true })
writeFileSync(
  join(dirs.config, 'forge', 'dash', 'prefs.json'),
  JSON.stringify({ 'harnesses.checks': 'off', 'setup.done': true, 'terminal.shell': shell }),
)

// --- Open the app as `forge dash open` does. On Linux the launcher gives a stand-in browser the page
// it writes, and the pass opens that page: the way a person's browser gets there. `--tab` keeps the
// launcher from opening a window of a Chrome it finds (the window has tests of its own). ---
let target
const open = ['open']
if (linux) {
  const recorder = join(box, 'browser.sh')
  writeFileSync(recorder, '#!/bin/sh\nprintf "%s\\n" "$1" > "${0%/*}/browser.txt"\n')
  chmodSync(recorder, 0o700)
  env.BROWSER = recorder
  open.push('--tab')
} else {
  open.push('--no-browser')
}
step(`starting ${bin}`)
const printed = run(bin, open, { env, cwd: root })
const link = printed.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=\S+/)?.[0]
if (!link) throw new Error(`forge-dash open printed no link:\n${printed}`)
if (linux) {
  for (let i = 0; i < 50 && !existsSync(join(box, 'browser.txt')); i++) await new Promise((r) => setTimeout(r, 100))
  target = readFileSync(join(box, 'browser.txt'), 'utf8').trim()
  if (!target.startsWith('file://')) fail(`the launcher gave the browser ${target}, not its page`)
} else {
  target = link
}

const browser = await chromium.launch({
  ...(process.env.FORGE_DASH_E2E_CHROME ? { executablePath: process.env.FORGE_DASH_E2E_CHROME } : { channel: 'chrome' }),
  // WebGL with no GPU, for forge-ui's 3D stage.
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
// Wide enough that no dock hides a tab behind its overflow menu.
const page = await (await browser.newContext({ viewport: { width: 1920, height: 1080 } })).newPage()
page.setDefaultTimeout(30_000)
const slow = Number(process.env.FORGE_DASH_E2E_SLOW || 1)
if (slow > 1) await (await page.context().newCDPSession(page)).send('Emulation.setCPUThrottlingRate', { rate: slow })
// The page's errors, each with when it came and the address the page was at.
const pageErrors = []
const erred = (text) => pageErrors.push(`${text} (after ${((Date.now() - started) / 1000).toFixed(1)}s, at ${page.url().split('#')[1] ?? 'no address'})`)
// forge-ui answers 404 for a project with no triage yet, and the page says so in words.
const noTriage = /\/api\/projects\/[0-9a-f]+\/triage/
page.on('pageerror', (error) => erred(`page error: ${String(error).slice(0, 300)}`))
page.on('console', (message) => {
  if (message.type() !== 'error') return
  const where = message.location()?.url ?? ''
  if (noTriage.test(where)) return
  erred(`console error: ${message.text().slice(0, 300)} ${where}`)
})
// What the page asked for and has no answer to yet: a step that saw too little on a slow machine says so.
const asked = new Map()
page.on('request', (request) => asked.set(request, Date.now()))
for (const over of ['requestfinished', 'requestfailed']) page.on(over, (request) => asked.delete(request))
const waitsFor = () => {
  const late = [...asked].map(([request, at]) => `${new URL(request.url()).pathname} (${((Date.now() - at) / 1000).toFixed(1)} s)`)
  return late.length ? `; still waits for ${late.join(', ')}` : ''
}
// What the app said with each answer that is an error: the console tells only its number.
const refusals = []
page.on('response', (response) => {
  const { pathname } = new URL(response.url())
  if (response.status() < 400 || noTriage.test(pathname)) return
  refusals.push(response.text().then((text) => `${pathname} answered ${response.status()}: ${text.trim().slice(0, 400)}`, () => ''))
})

// drawn waits until the page has drawn a frame. Only then does it take in a box's new size, hear that a box
// was scrolled, and show a terminal's lines; a slow machine (macOS on CI) can go for seconds without one.
async function drawn() {
  const waited = await page.evaluate(
    () =>
      new Promise((done, stop) => {
        const from = performance.now()
        setTimeout(() => stop(new Error('the page drew no frame in 30 s')), 30_000)
        requestAnimationFrame(() => setTimeout(() => done(performance.now() - from)))
      }),
  )
  if (waited > 500) step(`(the page drew no frame for ${Math.round(waited)} ms)`)
}

// pause gives the page some time, and a frame after it.
async function pause(ms) {
  await page.waitForTimeout(ms)
  await drawn()
}

const put = (key, value) => askApp(page, `/app/prefs/${key}`, 'PUT', value)

const brokenSeen = new Set()

// brokenPanels fails the pass for each panel that shows its error instead of itself, once per place.
async function brokenPanels(where, place = where) {
  const broken = await page.$$eval('[data-slot=panel-error]', (nodes) => nodes.map((node) => node.textContent.slice(0, 200)))
  for (const text of broken) {
    if (brokenSeen.has(`${place}|${text}`)) continue
    brokenSeen.add(`${place}|${text}`)
    fail(`${where}: a panel failed to draw: ${text}`)
  }
}

const reported = new Set()

// axeCheck runs axe over the page once nothing on it fades, which axe would read half drawn: a tooltip the
// pointer left open after a click closes with the pointer off the keys, and a notice goes by itself after
// 5 s. With notices, axe reads them too: they stay while the pointer is on one.
async function axeCheck(where, { notices = false, of = page } = {}) {
  if (notices) await of.locator('[data-slot=toast]').first().hover({ timeout: 2000 }).catch(() => {})
  else await of.mouse.move(1, 1)
  const fading = notices ? '[data-slot=tooltip-content]' : '[data-slot=tooltip-content], [data-slot=toast]'
  await of.waitForFunction((what) => !document.querySelector(what), fading, { timeout: 8000 }).catch(() => {})
  await still(of)
  await of.evaluate(axe.source)
  const violations = await of.evaluate(
    async (tags) =>
      (await window.axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations'] })).violations
        .filter((v) => v.impact === 'critical' || v.impact === 'serious')
        .map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.slice(0, 4).map((n) => `${n.target.join(' ')}: ${n.html.slice(0, 160)}`) })),
    AXE_TAGS,
  )
  for (const v of violations) {
    // A finding in the header or a dock shows on every tab: it is told once, where it was first seen.
    const key = `${v.id} ${v.nodes.join('|')}`
    if (reported.has(key)) continue
    reported.add(key)
    fail(`${where}: axe ${v.impact} ${v.id} (${v.help})\n      ${v.nodes.join('\n      ')}`)
  }
  await clearOfTheEdge(where, of)
}

// clearOfTheEdge: the words of a question, a sheet or a card stand clear of the edge of their box. A title without its
// padding is no fault to axe, and a test of the part has no pixels to see it by.
async function clearOfTheEdge(where, of) {
  const stuck = await of.evaluate(() => {
    const shown = (one) => one.checkVisibility({ visibilityProperty: true, opacityProperty: true })
    const box = [...document.querySelectorAll('[data-slot=alert-dialog-content], [data-slot=dialog-content], [data-slot=popover-content]')].filter(shown).at(-1)
    if (!box) return []
    const edge = box.getBoundingClientRect()
    const words = document.createTreeWalker(box, NodeFilter.SHOW_TEXT)
    const out = []
    for (let text; (text = words.nextNode()); ) {
      if (!text.data.trim() || !shown(text.parentElement) || text.parentElement.closest('.sr-only')) continue
      const range = document.createRange()
      range.selectNode(text)
      const at = range.getBoundingClientRect()
      const [left, top] = [at.left - edge.left, at.top - edge.top]
      if (left < 6 || top < 6) out.push(`“${text.data.trim().slice(0, 40)}” is ${Math.round(left)} from the left and ${Math.round(top)} from the top`)
    }
    return out
  })
  if (stuck.length) fail(`${where}: words at the edge of their box: ${stuck.slice(0, 4).join('; ')}`)
}

// oneColumn: the words of the menu that is open begin in one line, whatever stands in front of them.
async function oneColumn(where) {
  const starts = await page.evaluate(() =>
    [...[...document.querySelectorAll('[role=menu]')].at(-1).querySelectorAll('[role=menuitem], [role=menuitemcheckbox], [role=menuitemradio]')].map((entry) => {
      const range = document.createRange()
      range.selectNode(document.createTreeWalker(entry, NodeFilter.SHOW_TEXT).nextNode())
      return { at: range.getBoundingClientRect().left, says: entry.textContent.trim() }
    }),
  )
  const off = starts.filter(({ at }) => Math.abs(at - starts[0].at) > 1)
  if (off.length) fail(`${where}: ${off.map(({ at, says }) => `“${says}” by ${Math.round(at - starts[0].at)}`).join(', ')} beside the words of “${starts[0].says}”`)
}

const unringed = new Set()
let focusStops = 0

// atFocus names the element with the focus, where it is inside `scope`, and says whether it shows the app's ring: an
// outline of two pixels of the screen, a shadow or an edge in the ring's colour, on it, on the box that draws it for it
// (data-focus-ring="within", the chat composer: the text and its keys in one box), on the thumb or card around a native
// control, on the card that a name opens (data-opens), on a table's picked row, or over the box that a table is seen
// through while it has none. The line and the shadow of a tile that is on are no ring: it shows one as well.
const atFocus = (scope) =>
  page.evaluate((scope) => {
    const node = document.activeElement
    if (!node || node === document.body || !node.closest(scope) || node.closest('.xterm')) return null
    // The ring's colour as the browser writes it, whole and with some of it let through.
    const probe = document.body.appendChild(document.createElement('span'))
    probe.style.color = 'var(--fd-route)'
    probe.style.backgroundColor = 'color-mix(in oklab, var(--fd-route) 50%, transparent)'
    const colours = [getComputedStyle(probe).color.replace(')', ''), getComputedStyle(probe).backgroundColor.split(' /')[0]]
    probe.remove()
    const inRoute = (value) => colours.some((colour) => value.includes(colour))
    const zoom = Number.parseFloat(getComputedStyle(document.documentElement).getPropertyValue('--fd-zoom')) || 1
    const shows = (element, part) => {
      const style = getComputedStyle(element, part)
      const outline = style.outlineStyle !== 'none' && parseFloat(style.outlineWidth) * zoom > 1.5 && inRoute(style.outlineColor)
      return outline || inRoute(style.boxShadow) || (style.borderTopStyle !== 'none' && parseFloat(style.borderTopWidth) > 0 && inRoute(style.borderTopColor)) || (element.matches('[role=separator]') && inRoute(style.backgroundColor))
    }
    const around = [node.closest('[data-focus-ring="within"]'), ...(node.matches('input') ? [node.parentElement, node.closest('label')] : [])]
    const inTable = () => {
      const [box, row] = [node.closest('[data-slot="data-grid"]'), node.querySelector('[data-row][aria-selected="true"]')]
      if (!box || !row) return !!box && shows(box, '::after')
      const [over, at] = [box.getBoundingClientRect(), row.getBoundingClientRect()]
      return shows(row) && at.bottom > over.top && at.top < over.bottom
    }
    const label = node.getAttribute('aria-label') || node.textContent?.trim().slice(0, 40) || node.getAttribute('placeholder') || ''
    const slot = node.closest('[data-slot]')?.getAttribute('data-slot') ?? ''
    return { name: `<${node.tagName.toLowerCase()}${node.getAttribute('role') ? ` role=${node.getAttribute('role')}` : ''}> “${label}” in ${slot || 'no slot'}`, visible: shows(node) || around.some((box) => box && shows(box)) || (node.matches('[data-opens]') && shows(node, '::after')) || (node.matches('table') && inTable()) }
  }, scope)

// walkRings presses Tab, or another key, from where the focus is and fails for each stop that shows no ring: a keyboard
// user must see where the focus is. It stops where the focus leaves `scope`, comes round, or enters a terminal, which
// keeps Tab.
async function walkRings(where, scope, most, key = 'Tab') {
  const seen = new Set()
  for (let i = 0; i < most; i++) {
    await page.keyboard.press(key)
    let stop = await atFocus(scope)
    if (!stop || seen.has(stop.name)) break
    if (!stop.visible) {
      await pause(200) // a ring that comes with the key's own movement
      await still(page) // and one that fades in, which on a slow computer takes many times its 150 ms
      stop = (await atFocus(scope)) ?? stop
    }
    seen.add(stop.name)
    focusStops++
    if (stop.visible || unringed.has(stop.name)) continue
    unringed.add(stop.name)
    fail(`${where}: no focus ring on ${stop.name}`)
  }
  return seen.size
}

// focusRings walks a panel, from its tab, or what stands in place of panels: the page of all workspaces.
async function focusRings(where) {
  const started = await page.evaluate(() => {
    document.querySelectorAll('[data-e2e-group]').forEach((node) => node.removeAttribute('data-e2e-group'))
    const group = document.querySelector('.dv-groupview.dv-active-group') ?? document.querySelector('.dv-watermark-container')
    if (!group) return false
    group.setAttribute('data-e2e-group', '')
    // The page's tabs group has no tabs of its own (the page header draws them): the walk starts at the
    // group itself.
    const tab = group.querySelector('.dv-tab.dv-active-tab')
    if (tab && tab.offsetParent) tab.focus()
    else {
      const content = group.querySelector('.dv-content-container') ?? group
      content.setAttribute('tabindex', '-1')
      content.focus()
    }
    return true
  })
  if (started) await walkRings(where, '[data-e2e-group]', 40)
}

// frameRings walks what stands around the panels, from the top of the bar: the bar with the open area's tile, the
// sidebar with the open item's row, the header and its tabs. The bar and the sidebar's list are one stop of Tab each, at
// what is open, and the arrow keys go through them.
async function frameRings(where) {
  await page.evaluate(() => document.querySelector('[data-slot=area-bar] a')?.focus())
  await walkRings(where, '[data-slot=area-bar], [data-slot=sidebar], [data-slot=page-header]', 80)
  for (const [list, what] of [
    ['[data-slot=area-bar]', 'the bar'],
    ['[data-slot=sidebar] nav', "the sidebar's list"],
  ]) {
    const stops = await page.evaluate((list) => {
      const keys = [...document.querySelectorAll(`${list} :is(a[href], button)`)].filter((key) => key.tabIndex === 0)
      keys[0]?.focus()
      return keys.map((key) => key.getAttribute('aria-label') || key.textContent.trim().slice(0, 40))
    }, list)
    if (stops.length !== 1) fail(`${where}: Tab stops ${stops.length} times in ${what}, not once: ${stops.join(', ')}`)
    await page.keyboard.press('Home')
    const rows = await walkRings(`${where}, ${what}`, list, 60, 'ArrowDown')
    if (rows < 3) fail(`${where}: the arrow keys do not go through ${what} (${rows + 1} rows)`)
    else step(`${what} is one stop of Tab, at ${stops[0]}, and the arrow keys go through its ${rows + 1} rows`)
  }
}

// go shows an address, as a link or the palette would: the page follows the location's hash.
async function go(address) {
  await page.evaluate((a) => (window.location.hash = a), address)
  await page.waitForFunction((a) => window.location.hash.startsWith(a.replace(/\/[^/]*$/, '')), address)
  await pause(300)
}

// The seven areas of the bar, in the order of their keys (Alt Shift 1 to 7), with where each goes.
const AREAS = [
  ['Home', '#/home'],
  ['Runs', '#/runs'],
  ['Projects', '#/projects'],
  ['Terminals', '#/terminals'],
  ['Library', '#/library'],
  ['Extensions', '#/extensions'],
  ['Workspaces', '#/workspaces'],
]

const hash = () => page.evaluate(() => window.location.hash)

// reached waits for the location's hash to start with prefix.
async function reached(prefix) {
  return page.waitForFunction((p) => window.location.hash.startsWith(p), prefix, { timeout: 5000 }).then(
    () => true,
    () => false,
  )
}

// tabTo presses Tab until the focus is on an element that matches selector, at most max times.
async function tabTo(selector, max = 80) {
  for (let i = 0; i <= max; i++) {
    if (await page.evaluate((s) => !!document.activeElement?.matches(s), selector)) return true
    if (i < max) await page.keyboard.press('Tab')
  }
  return false
}

// arrangement is where the page's groups sit, as text: two arrangements are the same when it is. It waits
// for the dock to settle: a frame drawn, and two reads 250 ms apart that agree.
async function arrangement() {
  const read = () =>
    page.evaluate(() =>
      [...document.querySelectorAll('.dv-groupview')]
        .map((g) => g.getBoundingClientRect())
        .filter((r) => r.width > 0 && r.height > 0)
        .map((r) => `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)},${Math.round(r.height)}`)
        .join(' '),
    )
  await drawn()
  let last = await read()
  for (let i = 0; i < 12; i++) {
    await pause(250)
    const now = await read()
    if (now === last) return now
    last = now
  }
  return last
}

// regionsOpen opens the page's detail pane and drawer, so that their panels show too.
async function regionsOpen() {
  for (const name of ['Show the detail pane', 'Show the drawer']) {
    const toggle = page.getByRole('button', { name, exact: true })
    if ((await toggle.count()) && (await toggle.getAttribute('aria-pressed')) === 'false') await toggle.click()
  }
}

// evenBars: what stands in one bar is equally high.
async function evenBars(where) {
  for (const pair of await uneven(page)) fail(`${where}: ${pair}`)
}

// everyTab shows each panel of the page in turn: the page header's tabs, then the tabs of the other
// groups (a group draws only its active panel). The one panel of a page with no row of tabs is looked at
// as the page stands.
async function everyTab(where, { focus = false } = {}) {
  await regionsOpen()
  const tabs = page.locator('[data-slot=page-tabs] [role=tab], .dv-tab')
  const count = await tabs.count()
  let shown = 0
  if (!(await page.locator('[data-slot=page-tabs]').count())) {
    await brokenPanels(where, where)
    await axeCheck(where)
    await evenBars(where)
    if (focus) await focusRings(where)
    shown++
  }
  for (let i = 0; i < count; i++) {
    const tab = tabs.nth(i)
    if (!(await tab.isVisible())) continue
    const name = (await tab.textContent()).trim()
    await tab.click()
    await pause(400)
    await brokenPanels(`${where}, ${name}`, where)
    await axeCheck(`${where}, ${name}`)
    await evenBars(`${where}, ${name}`)
    if (focus) await focusRings(`${where}, ${name}`)
    shown++
  }
  return shown
}

try {
  // --- The page opens, with the demo runs. ---
  step(`opening ${linux ? 'the launcher’s page' : 'the link'}`)
  await page.goto(target)
  await page.waitForSelector('[data-slot=page-header]')
  const { runs } = await askApp(page, '/api/runs')
  if (runs.length !== runDirs.length) {
    const data = (await askApp(page, '/app/status')).data_server
    fail(`the app lists ${runs.length} runs, ${runDirs.length} were registered; its data server: ${JSON.stringify(data)}`)
  }
  const picked = runs.find((r) => (r.kind ?? 'plan') === 'plan') ?? runs[0]
  const firstLine = (picked.goal ?? '').split('\n')[0].trim()
  await page.getByRole('button', { name: 'Open all', exact: true }).click() // Home's widgets, which are shut until one opens them
  await page.getByText(firstLine, { exact: false }).first().waitFor()
  await wayIn(page, { step, fail, link, axeCheck })

  // --- The page that opens first has the keys, and no ring shows before one is pressed. Page Down reads on in a long page that
  // nobody has pressed on yet, and brings no ring either. ---
  const withKeys = () => page.evaluate(() => {
    const at = document.activeElement
    return { place: !!at?.closest('main'), ring: getComputedStyle(at).outlineStyle !== 'none', what: at?.outerHTML.slice(0, 160) }
  })
  const placed = await until(async () => (await withKeys()).place)
  const begins = await withKeys()
  if (!placed || begins.ring) fail(`at the start the keys are on ${begins.what}${begins.ring ? ', with a ring that nobody asked for' : ''}`)
  await go('#/settings/app')
  await page.locator('[data-slot=app-settings]').waitFor()
  await page.keyboard.press('PageDown')
  if (!(await until(() => page.locator('[data-slot=app-settings]').evaluate((el) => el.scrollTop > 200)))) fail(`Page Down did not scroll the settings: the keys are on ${(await withKeys()).what}`)
  else if ((await withKeys()).ring) fail('Page Down brought the ring of the keyboard up')
  else step('the page that opens has the keys, with no ring: Page Down reads on')

  // --- The arrow keys go into a table that is all of a page, to the row that is picked, and Tab leaves it where it is. ---
  const whole = page.viewportSize()
  await page.setViewportSize({ ...whole, height: 420 })
  await go('#/runs/all/table')
  const table = page.getByRole('grid', { name: 'All runs' })
  await table.locator('[data-row]').first().waitFor()
  const far = () => table.evaluate((el) => Math.round(el.parentElement.scrollTop))
  await page.keyboard.press('ArrowDown')
  await page.keyboard.press('End')
  const inIt = await until(async () => (await far()) > 0)
  await still(page)
  const [end, stop, passed] = [await far(), await atFocus('main'), []]
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press('Tab')
    passed.push(await far())
  }
  if (!inIt || !stop?.visible) fail(`Down and End did not go through the table of all runs: the keys are on ${stop?.name}, its last row ${stop?.visible ? 'has' : 'lacks'} the ring`)
  else if (passed.some((at) => at !== end)) fail(`Tab took the table of all runs from ${end} to ${passed.join(', ')}`)
  else step('the arrow keys go into a page’s table, and Tab leaves it where it is')
  await page.setViewportSize(whole)
  await go('#/home')
  await page.getByText(firstLine, { exact: false }).first().waitFor()

  // --- The key that a result has for its changes comes in the place of its age, and lies over none of its other words. ---
  const changes = page.getByRole('link', { name: /^Changes of / }).first()
  const under = await wordsUnder(page.locator('[data-slot=home] li').filter({ has: changes }).first(), changes)
  if (under) fail(`on Home the key for the changes of a run lies over ${under}`)
  else step('on Home the key for the changes of a run has a place of its own')

  // --- What a thing has only as its title shows in a tip of the app's (lib/tips.ts), as what the key for Back is for, which is off
  // as nobody has been anywhere yet, with its chord. A row of Home's widgets says more in one: of a project, where it is. ---
  const titled = page.getByRole('button', { name: 'Close all', exact: true })
  const [aTitle, aKey] = [await tipOver(page, titled), await tipOver(page, page.getByRole('button', { name: 'Back', exact: true }))]
  const aProject = await tipOver(page, page.locator('[data-slot=home] a[href^="#/projects/"]:not([href="#/projects/all"])').first())
  if (aTitle.says !== 'Close all' || !/^Back \S/.test(aKey.says) || aTitle.wrong || aKey.wrong) fail(`the tip of a title says ${aTitle.says} (${aTitle.wrong}), and that of Back, which is off, ${aKey.says} (${aKey.wrong})`)
  else if (!aProject.says.includes('/code/') || aProject.wrong) fail(`the tip of a project on Home says ${aProject.says} (${aProject.wrong})`)
  else step('a title, what a key that is off is for, and where a project is show in a tip of the app’s, and not in the browser’s')

  // --- Two notices, one above the other. What the pointer is on stays there when the lower one goes: a press that had begun on
  // the upper one came to the page beneath. It comes down once the pointer is off it. ---
  const notices = page.locator('[data-slot=toast]')
  for (const many of [1, 2]) {
    await page.locator('[data-slot=status-address]').click()
    await until(async () => (await notices.count()) === many)
  }
  await notices.first().hover()
  const top = () => notices.first().evaluate((el) => el.getBoundingClientRect().top)
  // It is still on its way up when the one below it has come: its place is the one where it stays for ten frames.
  const upper = await notices.first().evaluate((el) => new Promise((done) => {
    let last = NaN
    let still = 0
    const look = () => {
      const now = el.getBoundingClientRect().top
      still = now === last ? still + 1 : 0
      last = now
      if (still < 10) requestAnimationFrame(look)
      else done(now)
    }
    look()
  }))
  await notices.last().evaluate((el) => el.querySelector('[data-slot=toast-close]').click())
  const alone = await until(async () => (await notices.count()) === 1)
  const then = await top()
  await page.mouse.move(1, 1)
  const cameDown = await until(async () => (await top()) > upper)
  if (!alone || Math.abs(then - upper) >= 1 || !cameDown) fail(`a notice with the pointer on it is at ${upper}, with the one below it gone (${!!alone}) at ${then}, and with the pointer off it it ${cameDown ? 'came down' : 'stayed'}`)
  else step('a notice under the pointer stays in its place when the one below it goes, and comes down once the pointer is off it')

  // --- Open a run from Home's feed: each run is a link to its page. ---
  step(`opening the run “${firstLine.slice(0, 60)}”`)
  await page.locator('[data-slot=home]').getByRole('link', { name: firstLine.slice(0, 40) }).first().click()
  await page.getByRole('tab', { name: 'Controls' }).waitFor()
  if (!(await page.evaluate(() => window.location.hash)).startsWith(`#/runs/${picked.key}/`)) fail(`the run opened at ${await page.evaluate(() => window.location.hash)}`)
  const detail = await askApp(page, `/api/runs/${picked.key}`)
  const task = detail.tasks?.[0]?.id
  if (task) await page.getByText(task, { exact: true }).first().waitFor()
  await brokenPanels('the Run page')

  // --- From the bar to a task's diff in three clicks (Home's link was the first), no panel moving. ---
  if (task) {
    step(`a task's diff in three clicks: ${task}`)
    await drawn()
    const arranged = await page.evaluate(() => [...document.querySelectorAll('.dv-groupview')].map((g) => g.getBoundingClientRect()).map((r) => `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)}`).join(' '))
    await page.locator(`[data-slot=tasks-panel] [data-row="${task}"]`).first().click()
    await page.getByRole('tab', { name: 'Changes' }).click()
    const reached = await page
      .waitForFunction((t) => window.location.hash.includes('/changes') && window.location.hash.includes(`task=${t}`) && !!document.querySelector('[data-slot=run-changes] [data-slot=diff]'), task, { timeout: 10_000 })
      .then(() => true, () => false)
    const after = await page.evaluate(() => [...document.querySelectorAll('.dv-groupview')].map((g) => g.getBoundingClientRect()).map((r) => `${Math.round(r.x)},${Math.round(r.y)},${Math.round(r.width)}`).join(' '))
    if (!reached) fail(`the task's diff did not show: at ${await page.evaluate(() => window.location.hash)}`)
    else if (after !== arranged) fail(`a panel moved on the way to the diff: ${arranged} became ${after}`)
    else step(`the diff of ${task} shows, and nothing moved`)
    await page.getByRole('tab', { name: 'Tasks' }).click()
  }

  // --- Back walks the tabs seen to Home, Forward goes to the run again. ---
  step('going Back and Forward')
  const walked = []
  for (let i = 0; i < 6 && (await page.evaluate(() => window.location.hash)) !== '#/home'; i++) {
    await page.getByRole('button', { name: 'Back', exact: true }).click()
    await pause(150)
    walked.push(await page.evaluate(() => window.location.hash))
  }
  if (walked[walked.length - 1] !== '#/home') fail(`Back did not reach Home: ${walked.join(' ← ')}`)
  else step(`Back: ${walked.join(' ← ')}`)
  await page.getByRole('button', { name: 'Forward', exact: true }).click()
  await page.waitForFunction((key) => window.location.hash.startsWith(`#/runs/${key}/`), picked.key)

  // --- A confirm dialog: a handoff note, shown as the command it runs, then cancelled. ---
  // --- A menu of ticks with an entry that has none, then a dialog. ---
  await page.getByRole('tab', { name: 'Tasks' }).click()
  await page.getByRole('button', { name: /^Columns/ }).first().click()
  await page.getByRole('menuitem', { name: 'Reset columns' }).waitFor()
  await still(page)
  await oneColumn('the menu of the columns')
  await page.keyboard.press('Escape')
  await still(page)
  // --- A column's own key, which shows with the pointer on its head, leaves its name to be read. ---
  const heads = await page.locator('th[role=columnheader]').filter({ visible: true }).all()
  for (const head of heads) {
    const under = await wordsUnder(head, head.locator('[aria-haspopup]'))
    if (under) fail(`the key of the column ${await head.textContent()} lies over ${under}`)
  }
  step(`${heads.length} columns of the tasks: the key of each stands beside its name`)
  step('opening a confirm dialog')
  await page.getByRole('tab', { name: 'Controls' }).click()
  const noteField = page.getByPlaceholder('What the next session should know')
  await page.getByText('Notes for the next session', { exact: true }).waitFor()
  if (!(await noteField.isVisible())) await page.getByText('Notes for the next session', { exact: true }).click()
  await noteField.fill('A note from the end-to-end pass')
  const addNote = page.getByRole('button', { name: 'Add note' })
  await addNote.click()
  const dialog = page.getByRole('alertdialog').or(page.getByRole('dialog')).first()
  await dialog.locator('[data-slot=command-line]').first().waitFor()
  const said = await dialog.textContent()
  if (!said.includes('Leave this note for the next session?') || !said.includes('handoff note')) fail(`the dialog says: ${said.slice(0, 300)}`)
  await axeCheck('the confirm dialog')
  await page.keyboard.press('Escape')
  await dialog.waitFor({ state: 'hidden' })
  const focused = await page.evaluate(() => document.activeElement?.textContent?.trim())
  if (focused !== 'Add note') fail(`after the dialog closed, focus is on “${focused}”, not on Add note`)

  // --- The run as a file: the page asks for it, since a browser that follows a link has no token to show. ---
  await page.getByRole('button', { name: 'Export', exact: true }).click()
  const saving = page.waitForEvent('download')
  await page.getByRole('alertdialog').getByRole('button', { name: 'Export', exact: true }).click()
  const file = await saving
  if (!file.suggestedFilename().endsWith('.html') || !readFileSync(await file.path(), 'utf8').includes(firstLine)) fail(`the export of the run is ${file.suggestedFilename()}, without its goal`)
  else step(`the run is saved as ${file.suggestedFilename()}`)
  await page.getByRole('alertdialog').waitFor({ state: 'detached' })

  // --- Moving between panels with the keyboard: Alt Shift and an arrow, to the detail pane, the drawer and
  // the sidebar too. ---
  await regionsOpen()
  await page.locator('[data-slot=page-tabs] [aria-current=page]').focus()
  const way = []
  for (const key of ['ArrowRight', 'ArrowLeft', 'ArrowDown', 'ArrowUp', 'ArrowLeft', 'ArrowRight']) {
    await page.keyboard.press(`Alt+Shift+${key}`)
    way.push(
      await page.evaluate(() => {
        const node = document.activeElement
        if (node?.closest('[data-slot=sidebar]')) return 'the sidebar'
        if (node?.closest('[data-slot=page-tabs]')) return 'the page'
        if (!node?.matches('.dv-tab')) return `no tab (${node?.tagName})`
        // The drawer is in the page's column of the dock, the detail pane beside it, a panel of the page in the grid.
        if (node.closest('.dv-branch-node')) return 'a panel of the page'
        return node.closest('.dv-shell-middle-column') ? 'the drawer' : 'the detail pane'
      }),
    )
  }
  if (way.join(', ') !== 'the detail pane, the page, the drawer, the page, the sidebar, the page') fail(`Alt Shift and → ← ↓ ↑ ← → went to: ${way.join(', ')}`)
  else step('Alt Shift and an arrow goes from the page to the detail pane, the drawer and the sidebar, and back')

  // --- A terminal: open it, type, read the answer. ---
  step('opening a terminal')
  await page.getByRole('navigation', { name: 'Areas' }).getByRole('link', { name: 'Terminals' }).click()
  await page.waitForFunction(() => window.location.hash.startsWith('#/terminals'))
  await page.getByRole('region', { name: 'Open a session' }).getByRole('button', { name: 'New terminal' }).click()
  const screen = page.locator('.xterm').first()
  await screen.waitFor()
  await screen.click()
  await pause(500) // the shell's prompt
  await page.keyboard.type(typed.line)
  await page.keyboard.press('Enter')
  try {
    await page.waitForFunction(
      (want) => [...document.querySelectorAll('.xterm-rows > div')].some((row) => row.textContent.trim() === want),
      typed.output,
      { timeout: 20_000 },
    )
  } catch {
    const rows = await page.$$eval('.xterm-rows > div', (nodes) => nodes.map((n) => n.textContent).filter((t) => t.trim()))
    fail(`the terminal did not answer ${typed.output}:\n      ${rows.join('\n      ')}`)
  }
  await brokenPanels('the Terminals area')

  // --- The question before the app quits: with something at work that would end, the keys are on Cancel. ---
  if (busy) {
    await page.keyboard.type(busy)
    await page.keyboard.press('Enter')
    await page.getByRole('complementary', { name: 'Terminals sidebar' }).getByText(busy).first().waitFor()
  }
  await page.getByRole('button', { name: /^Search or go to/ }).click()
  await page.getByRole('dialog', { name: 'Search or run a command' }).waitFor()
  await page.keyboard.type('quit the app')
  await page.getByRole('option', { name: /^Quit the app/ }).waitFor()
  await page.keyboard.press('Enter')
  const quitting = page.getByRole('alertdialog', { name: 'Quit the app?' })
  await quitting.waitFor()
  await quitting.getByRole('listitem').getByText(busy ?? /./).first().waitFor()
  await axeCheck('the question before the app quits')
  const first = await page.evaluate(() => document.activeElement?.textContent?.trim())
  if (first !== 'Cancel') fail(`as the app asks whether to quit, the keys are on “${first}”, not on Cancel`)
  await page.keyboard.press('Escape')
  await quitting.waitFor({ state: 'hidden' })
  if (busy) {
    await screen.click()
    await page.keyboard.press('Control+c')
  }

  // --- Twelve tiles in one view (Z20): each typed into, then retiled; no keystroke lost, none blank. ---
  step('twelve terminal tiles')
  const opened = []
  for (let i = 0; i < 11; i++) opened.push((await askApp(page, '/app/terminals', 'POST', { title: `tile ${i + 2}` })).id)
  const sidebar = page.getByRole('complementary', { name: 'Terminals sidebar' })
  for (let i = 0; i < 11; i++) {
    const row = sidebar.getByRole('group', { name: 'Other sessions' }).getByRole('link', { name: new RegExp(`tile ${i + 2}`) })
    await row.click()
  }
  // Each one, from the sidebar: its tile in front with the keys; what is typed comes back. A tile that
  // is a tab behind another is not in the page until it is in front: the sidebar lists them all.
  const rows = sidebar.getByRole('group', { name: 'In this view' }).getByRole('link')
  const tiles = await rows.count()
  if (tiles !== 12) fail(`the view holds ${tiles} tiles, not 12`)
  for (let i = 0; i < 12; i++) {
    await rows.nth(i).click()
    await pause(150)
    const word = windows ? `echo tile-${i}` : `echo tile-$((${i}+100))`
    const want = windows ? `tile-${i}` : `tile-${i + 100}`
    await page.keyboard.type(word)
    await page.keyboard.press('Enter')
    const answered = await page
      .waitForFunction((w) => [...document.querySelectorAll('.xterm-rows > div')].some((row) => row.textContent.trim() === w), want, { timeout: 15_000 })
      .then(() => true, () => false)
    if (!answered) fail(`tile ${i + 1} did not answer ${want}`)
  }
  for (const preset of ['Two by two', 'Three columns', 'One large, two stacked']) {
    await page.getByRole('button', { name: preset }).click()
    await pause(400)
    const blank = await page.$$eval('[data-slot="terminal-tile"]', (all) =>
      all.filter((tile) => tile.getBoundingClientRect().width > 0 && !tile.querySelector('.xterm-rows')?.textContent?.trim()).length,
    )
    if (blank) fail(`${blank} tile(s) blank after ${preset}`)
  }
  await axeCheck('the Terminals view with twelve tiles', { notices: true })
  for (const id of opened) await askApp(page, `/app/terminals/${id}`, 'DELETE')

  // --- The desk and its keys: tiles, the palette's dialogs, a locked page, the drawer, an empty workspace. ---
  await deskPart(page, { step, fail, go, drawn, run: picked.key })

  // --- A ready workspace, made from its picture, renamed, pinned to the bar, opened from it (Z24, Z25). ---
  step('a ready workspace, renamed and pinned to the bar')
  await go('#/workspaces')
  await page.getByRole('region', { name: 'New workspace' }).getByRole('button', { name: 'Review desk' }).click()
  await page.waitForFunction(() => /^#\/workspaces\/u-/.test(window.location.hash))
  const desk = await page.evaluate(() => window.location.hash.replace(/\?.*$/, ''))
  const deskTabs = await page.locator('.dv-tab').count()
  if (deskTabs < 3) fail(`the Review desk holds ${deskTabs} panels`)
  await brokenPanels('the Review desk')
  await axeCheck('the Review desk')
  await page.getByRole('button', { name: 'More for this page' }).click()
  await page.getByRole('menuitem', { name: 'Rename…' }).waitFor()
  await still(page)
  await oneColumn("the page's menu")
  await page.getByRole('menuitem', { name: 'Rename…' }).click()
  const naming = page.getByRole('alertdialog', { name: 'Rename' })
  await naming.getByRole('textbox', { name: 'Name' }).fill('E2E desk')
  // The page's menu fades out behind the dialog: axe would read its text half faded.
  const menuGone = () => page.waitForFunction(() => !document.querySelector('[role=menu]'), null, { timeout: 3000 }).catch(() => {})
  await menuGone()
  await axeCheck('the dialog that names a workspace')
  await naming.getByRole('button', { name: 'Rename' }).click()
  await naming.waitFor({ state: 'hidden' })
  await page.getByRole('button', { name: 'More for this page' }).click()
  await page.getByRole('menuitem', { name: 'Pin to the bar…' }).click()
  const adding = page.getByRole('dialog', { name: 'Add a view to the bar' })
  await adding.waitFor()
  await menuGone()
  await axeCheck('the Add a view to the bar dialog')
  await adding.getByRole('button', { name: 'Add to the bar' }).click()
  await go('#/home')
  await page.getByRole('navigation', { name: 'Areas' }).getByRole('link', { name: 'E2E desk' }).click()
  await pause(300)
  const opened2 = await page.evaluate(() => window.location.hash.replace(/\?.*$/, ''))
  if (opened2 !== desk) fail(`the view on the bar opened ${opened2}, not ${desk}`)
  else step(`the view on the bar opens ${desk}`)

  // --- Every area from the bar, and a place from its sidebar (Z31). ---
  step('every area from the bar, and a place from its sidebar')
  const bar = page.getByRole('navigation', { name: 'Areas' })
  for (const [title, root] of AREAS) {
    // Home's name says how many runs wait for you ("Home, 2 waiting").
    await bar.getByRole('link', { name: new RegExp(`^${title}`) }).first().click()
    if (!(await reached(root))) {
      fail(`the bar's ${title} went to ${await hash()}`)
      continue
    }
    if (title !== 'Home' && !(await page.getByRole('complementary', { name: `${title} sidebar` }).isVisible())) fail(`${title} shows no sidebar`)
  }
  for (const [title, row, address] of [
    ['Runs', firstLine.slice(0, 40), `#/runs/${picked.key}/`],
    ['Projects', null, '#/projects/'],
    ['Library', null, '#/library/skills'],
    ['Extensions', null, '#/extensions/manage/'],
    ['Workspaces', 'E2E desk', desk],
  ]) {
    await bar.getByRole('link', { name: title, exact: true }).click()
    const items = page.getByRole('navigation', { name: `${title}: items` })
    const link = row ? items.getByRole('link', { name: row }).first() : items.locator(`a[href^="${address}"]`).first()
    if (!(await link.count())) {
      fail(`the ${title} sidebar has no row for ${row ?? address}`)
      continue
    }
    await link.click()
    if (!(await reached(address))) fail(`the ${title} sidebar's row went to ${await hash()}, not ${address}`)
  }

  // --- The marketplace shows the list of this pass: were it GitHub's, the pass would hang on GitHub's answer. ---
  await go('#/library/skills/marketplace')
  const cards = page.getByRole('list', { name: 'Marketplace skills' }).getByRole('listitem')
  const offered = () => cards.evaluateAll((all) => all.map((card) => card.getAttribute('aria-label')).join(', '))
  if (await until(async () => (await offered()) === skills.join(', '))) step(`the marketplace lists ${skills.length} skills of this pass`)
  else fail(`the marketplace lists ${(await offered()) || 'nothing'}, not the skills of this pass: ${skills.join(', ')}`)

  // --- The keyboard alone: each area by its key, a run from the sidebar, a split, Undo (Z31). ---
  step('the keyboard alone: each area, a run from the sidebar, a split, Undo')
  await go('#/home')
  await page.evaluate(() => document.activeElement?.blur())
  for (const [index, [title, root]] of AREAS.entries()) {
    await page.keyboard.press(`Alt+Shift+Digit${index + 1}`)
    if (!(await reached(root))) fail(`Alt Shift ${index + 1} went to ${await hash()}, not ${title}`)
  }
  await page.keyboard.press('Alt+Shift+KeyN')
  if (!(await reached('#/home')) || !(await until(() => page.evaluate(() => document.activeElement?.localName === 'textarea')))) fail(`a new chat begins at ${await hash()} with the keys on ${await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 160))}`)
  if (mac) await page.keyboard.press('Tab') // in a field there, Option writes a sign, so one leaves it first
  await page.keyboard.press('Alt+Shift+Digit2')
  if (!(await reached('#/runs'))) fail(`Alt Shift 2 went from the goal to ${await hash()}, not to the runs`)
  let keyed = await tabTo('input[aria-label="Filter runs"]')
  if (keyed) {
    await page.keyboard.type(picked.key)
    await page.keyboard.press('ArrowDown')
    for (let i = 0; i < 6 && !(await page.evaluate((k) => !!document.activeElement?.getAttribute('href')?.startsWith(`#/runs/${k}/`), picked.key)); i++) {
      await page.keyboard.press('ArrowDown')
    }
    await page.keyboard.press('Enter')
    keyed = await reached(`#/runs/${picked.key}/`)
  }
  if (!keyed) fail(`Tab, the filter, ↓ and Enter did not open the run from the Runs sidebar: at ${await hash()}`)
  else {
    // A split: the drawer hidden (Alt Shift J), the active tab moves below (Ctrl Alt Shift ↓) into a group
    // of its own; the page menu's Undo puts it back. From the sidebar into the page first (Alt Shift →): a run comes
    // back with the panel that had the keys last, and one of the detail pane has nothing below it to go to.
    const keysAt = () => page.evaluate(() => (document.activeElement?.closest('[data-slot=page-tabs]') ? 'page' : document.activeElement?.closest('.dv-groupview') ? 'dock' : null))
    await page.keyboard.press('Alt+Shift+ArrowRight')
    if ((await until(keysAt)) === 'dock') await page.keyboard.press('Alt+Shift+ArrowLeft')
    if (!(await until(async () => (await keysAt()) === 'page'))) fail(`Alt Shift → from the sidebar did not go to the page's tabs: ${await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 200))}`)
    if ((await page.getByRole('button', { name: 'Show the drawer', exact: true }).getAttribute('aria-pressed')) === 'true') {
      await page.keyboard.press('Alt+Shift+KeyJ')
      await pause(300)
    }
    const before = await arrangement()
    await page.keyboard.press('Control+Alt+Shift+ArrowDown')
    await pause(400)
    const split = await arrangement()
    if (split.split(' ').length <= before.split(' ').length) fail(`Ctrl Alt Shift ↓ made no new group: ${before} became ${split}, with the keys at ${await page.evaluate(() => document.activeElement?.outerHTML.slice(0, 200))}`)
    else if (!(await tabTo('button[aria-label="More for this page"]', 120))) fail('Tab did not reach the page menu')
    else {
      await page.keyboard.press('Enter')
      const undo = page.getByRole('menuitem', { name: /^Undo: / })
      await undo.waitFor()
      const label = (await undo.textContent()).trim()
      // The menu moves the focus in the frame after a key: on a machine that draws none for a while, twenty keys would go
      // by before the first of them shows.
      await drawn()
      for (let i = 0; i < 20 && !(await page.evaluate(() => /^Undo: /.test(document.activeElement?.textContent?.trim() ?? ''))); i++) {
        await page.keyboard.press('ArrowDown')
        await drawn()
      }
      await page.keyboard.press('Enter')
      await pause(400)
      const after = await arrangement()
      if (after !== before) fail(`${label} left ${after}, not ${before}`)
      else step(`split with Ctrl Alt Shift ↓, then “${label}” from the page menu: as it was`)
    }
  }

  // --- A floating panel: sized by its corner, where the user left it once its page is back. The page's
  // arrangement is held on its way to the app, as on a slow disk: what the app tells of the settings
  // meanwhile is older than the corner. ---
  step('a floating panel: its corner dragged, then another page and back')
  await go(`#/runs/${picked.key}/tasks`)
  await pause(600)
  const late = (route) => new Promise((sent) => setTimeout(sent, 800)).then(() => route.continue())
  await page.route('**/app/prefs/page.*', late)
  const box = () => page.evaluate(() => {
    const r = document.querySelector('.dv-resize-container')?.getBoundingClientRect()
    return r ? [r.x, r.y, r.width, r.height].map(Math.round) : null
  })
  await page.locator('.dv-tab', { hasText: 'Inspector' }).first().click()
  // The tab that shows has its tile wherever it stands in its row, not only as the first.
  const tile = await page.locator('.dv-tab.dv-active-tab', { hasText: 'Inspector' }).first().evaluate((tab) => parseFloat(getComputedStyle(tab, '::before').width) / tab.offsetWidth)
  if (!(tile > 0.8)) fail(`the Inspector's tab shows on a tile ${tile} times as wide as the tab`)
  await page.keyboard.press('Alt+Shift+KeyF')
  await page.waitForSelector('.dv-resize-container', { timeout: 5000 }).catch(() => {})
  const floats = await box()
  if (!floats) fail('Alt Shift F did not float the Inspector')
  else {
    const corner = await page.locator('.dv-resize-container > .dv-resize-handle-bottomright').boundingBox()
    const [cx, cy] = [corner.x + corner.width / 2, corner.y + corner.height / 2]
    await page.mouse.move(cx, cy)
    await page.mouse.down()
    await page.mouse.move(cx - 1, cy - 1) // the first move sets where the edge is held
    await page.mouse.move(cx - 60, cy - 40, { steps: 5 })
    await page.mouse.up()
    const sized = await box()
    if (Math.abs(floats[2] - 60 - sized[2]) > 2 || Math.abs(floats[3] - 40 - sized[3]) > 2) fail(`its corner dragged by -60, -40, the floating panel went from ${floats} to ${sized}`)
    await go('#/home')
    await go(`#/runs/${picked.key}/tasks`)
    await page.waitForSelector('.dv-resize-container', { timeout: 5000 }).catch(() => {})
    const back = await box()
    if (!back || back.some((n, i) => Math.abs(n - sized[i]) > 1)) fail(`with its page shown again, the floating panel went from ${sized} to ${back}`)
    await page.getByRole('button', { name: 'Reset', exact: true }).click()
    await page.waitForFunction(() => !document.querySelector('.dv-resize-container'), null, { timeout: 5000 }).catch(() => fail('Reset left the floating panel'))
  }
  await page.unrouteAll({ behavior: 'wait' })

  // --- A tab dragged with the mouse: the place it would land at is drawn over the panel it is for, whatever the interface
  // size (90% here), and says in words what comes of it. ---
  step('a page tab dragged over the detail pane, then dropped on the right of Tasks')
  const zoneAt = () =>
    page.evaluate(() => {
      const zone = document.querySelector('.dv-drop-target-anchor')
      const pane = [...document.querySelectorAll('.dv-groupview')].find((group) => [...group.querySelectorAll('.dv-tab')].some((tab) => tab.textContent.includes('Inspector')))
      const [at, over] = [zone, pane].map((element) => element?.getBoundingClientRect())
      if (!zone || zone.style.visibility === 'hidden' || !over) return { words: null }
      const beside = Math.max(...['left', 'top', 'right', 'bottom'].map((side) => Math.abs(at[side] - over[side])))
      return { words: JSON.parse(getComputedStyle(zone, '::after').content), beside: Math.round(beside) }
    })
  // held keeps the tab over a place until the zone there says `words` and has come to rest.
  async function held(x, y, words, rests = () => true) {
    let zone
    for (let i = 0; i < 25; i++) {
      await page.mouse.move(x + (i % 2), y)
      await pause(150)
      zone = await zoneAt()
      if (zone.words === words && rests(zone)) return
    }
    fail(`held at ${Math.round(x)}, ${Math.round(y)}, the tab lands with ${JSON.stringify(zone)}, not “${words}”`)
  }
  const boxOf = (name) =>
    page.evaluate((name) => {
      const group = [...document.querySelectorAll('.dv-groupview')].find((g) => [...g.querySelectorAll('.dv-tab')].some((tab) => tab.textContent.includes(name)))
      const r = group?.getBoundingClientRect()
      return r && { x: r.x, y: r.y, width: r.width, height: r.height }
    }, name)
  const [paneBox, tasksBox] = [await boxOf('Inspector'), await boxOf('Tasks')]
  const carried = await page.locator('[data-slot=page-tabs] [role=tab]', { hasText: 'Conversation' }).boundingBox()
  if (!paneBox || !tasksBox || !carried) fail(`no detail pane, no Tasks or no tab to drag: ${JSON.stringify({ paneBox, tasksBox, carried })}`)
  else {
    const before = await arrangement()
    await page.mouse.move(carried.x + 12, carried.y + 10)
    await page.mouse.down()
    await page.mouse.move(carried.x + 30, carried.y + 40, { steps: 4 })
    await held(paneBox.x + paneBox.width / 2, paneBox.y + paneBox.height / 2, 'Conversation, in the detail pane', (zone) => zone.beside <= 2)
    await held(tasksBox.x + tasksBox.width * 0.86, tasksBox.y + tasksBox.height / 2, 'Conversation, right of Tasks')
    await page.mouse.up()
    await pause(400)
    const after = await arrangement()
    if (after.split(' ').length !== before.split(' ').length + 1) fail(`dropped on the right of Tasks, Conversation made no place of its own: ${before} became ${after}`)
    await page.getByRole('button', { name: 'Reset', exact: true }).click()
    await pause(300)
  }

  // --- Dragged from another program: words and a link go into a field that stands in a panel, and a file let go of beside
  // the fields changes nothing. ---
  step('words, a link and a file dragged onto Home from another program')
  await go('#/home')
  const goal = page.locator('[data-slot=composer] textarea').first()
  await goal.waitFor()
  const hand = await page.context().newCDPSession(page)
  const letGo = async (over, data) => {
    const { x, y, width, height } = await over.boundingBox()
    for (const type of ['dragEnter', 'dragOver', 'drop']) await hand.send('Input.dispatchDragEvent', { type, x: x + width / 2, y: y + height / 2, data: { items: [], dragOperationsMask: 1, ...data } })
    await pause(150)
  }
  const address = 'https://example.com/a'
  for (const [what, types] of [['Add a filter', ['text/plain']], [address, ['text/uri-list', 'text/plain']]]) {
    await letGo(goal, { items: types.map((mimeType) => ({ mimeType, data: what })) })
    if ((await goal.inputValue()) !== what) fail(`“${what}” let go of in the message box is “${await goal.inputValue()}” there`)
    await goal.fill(what === address ? 'Not saved yet' : '')
  }
  await letGo(page.locator('[data-slot=page-header] h1').first(), { files: [fileURLToPath(import.meta.url)] })
  if ((await goal.inputValue()) !== 'Not saved yet') fail(`a file let go of beside the message box left “${await goal.inputValue()}” in it`)
  await goal.fill('')
  await hand.detach()

  // --- A panel scrolled: another tab, another run and another page later, it is where the user left it. ---
  step('a diff scrolled, then another tab, another run and Home: back at its place; a log is at its end')
  const diffAt = `#/runs/${picked.key}/changes${task ? `?task=${task}` : ''}`
  await go(diffAt)
  const diffBox = '[data-slot=diff] [role=region]'
  await page.waitForSelector(diffBox, { timeout: 10_000 }).catch(async () => {
    const says = await page.evaluate(() => [...document.querySelectorAll('[data-slot=diff]')].map((panel) => panel.innerText.replace(/\s+/g, ' ').slice(0, 300)).join(' | '))
    fail(`the diff did not show at ${new URL(page.url()).hash}, which says “${says}”${waitsFor()}`)
  })
  const scrolled = await page.evaluate((s) => {
    const el = document.querySelector(s)
    if (el) el.scrollTop = 180
    return el?.scrollTop ?? 0
  }, diffBox)
  if (scrolled < 100) fail(`the diff scrolls no further than ${scrolled}`)
  const otherRun = runs.find((r) => r.key !== picked.key)
  for (const away of [diffAt.replace('/changes', '/tasks'), ...(otherRun ? [`#/runs/${otherRun.key}/changes`] : []), '#/home']) {
    await pause(150) // the page hears that the diff was scrolled
    await go(away)
    await go(diffAt)
    const back = await page
      .waitForFunction(([s, top]) => Math.abs((document.querySelector(s)?.scrollTop ?? 0) - top) <= 1, [diffBox, scrolled], { timeout: 5000 })
      .then(() => true, () => false)
    if (!back) fail(`back from ${away}, the diff is at ${await page.evaluate((s) => document.querySelector(s)?.scrollTop, diffBox)}, not at ${scrolled}`)
  }
  await go(`#/runs/${picked.key}/tasks${task ? `?task=${task}` : ''}`)
  for (const name of ['Terminals', 'Session']) {
    await page.locator('.dv-tab', { hasText: name }).first().click()
    await pause(400)
  }
  const fromEnd = await page.evaluate(() => {
    const el = document.querySelector('[data-slot=session] [role=log]')
    return el ? el.scrollHeight - el.scrollTop - el.clientHeight : null
  })
  if (fromEnd === null || fromEnd > 24) fail(`behind another tab and back, the session's log is ${fromEnd} px from its end`)

  // --- Two windows, each on the page of a project: what the one shows does not go along when the other goes elsewhere. ---
  const { projects = [] } = await askApp(page, '/api/projects')
  const [mine, another] = projects.filter((project) => project.runs)
  const runsOf = (where, project) => where.getByLabel(`Runs in ${project.name}`, { exact: true })
  await go(`#/projects/${mine.id}/runs`)
  await runsOf(page, mine).waitFor()
  const second = await page.context().newPage()
  await second.goto(`${new URL(page.url()).origin}/#/projects/${another.id}/runs`)
  await runsOf(second, another).waitFor()
  await second.close()
  await pause(500) // where the other one went comes in
  if (await runsOf(page, mine).isVisible()) step('a project’s page stays about that project when a second window goes to another one')
  else fail(`the page of ${mine.name} lists the runs of ${another.name}, which a second window went to`)

  // --- Every panel of every page, in both themes; then the panels no page holds. ---
  await put('selection', { run: picked.key, task: task ?? null })
  const params = { run: picked.key, project: projects[0]?.id }
  for (const theme of THEMES) {
    await put('theme', theme)
    for (const name of PAGES) {
      const address = ADDRESSES[name]?.(params)
      if (!address) {
        fail(`no page is named ${name}`)
        continue
      }
      if (address === '#/home') await put('home.open', name === 'widgets' ? WIDGETS : [])
      await go(address)
      await page.reload()
      await page.waitForSelector('[data-slot=page-header]')
      await pause(1500) // the panels' first reads
      if (process.env.FORGE_DASH_E2E_SHOTS) await page.screenshot({ path: join(process.env.FORGE_DASH_E2E_SHOTS, `${name}-${theme}.png`) })
      const closed = await page.evaluate(() =>
        [...document.querySelectorAll('.dv-view:not(.visible) :is(a[href], button, input, select, textarea, [tabindex="0"])')]
          .filter((key) => key.checkVisibility({ visibilityProperty: true }))
          .map((key) => key.getAttribute('aria-label') || key.textContent.trim().slice(0, 30)),
      )
      if (closed.length) fail(`${address}: Tab reaches what a closed dock holds: ${closed.join(', ')}`)
      // The focus rings are the same in both themes: the first theme walks them.
      const shown = await everyTab(`${address} (${theme})`, { focus: theme === THEMES[0] })
      if (name === 'run' && theme === THEMES[0]) await frameRings(`${address}, the frame`)
      step(`${address}, ${theme}: ${shown} panels`)
    }
    // The models of a chat, with one line of the list picked.
    await go('#/home')
    await page.getByRole('button', { name: /^Model/ }).last().click()
    await page.keyboard.type('s')
    await page.locator('[role=option][aria-selected=true]').first().waitFor()
    await axeCheck(`the models of a chat (${theme})`)
    await page.keyboard.press('Escape')
    // The panels no page holds, opened from the command palette beside the page, as a person would.
    await go('#/home')
    await page.reload()
    await page.waitForSelector('[data-slot=page-header]')
    for (const title of OUTSIDE) {
      await page.getByRole('button', { name: /^Search or go to/ }).click()
      await page.getByRole('combobox', { name: 'Search or run a command' }).fill(title.toLowerCase())
      await pause(300)
      await page.getByRole('option', { name: new RegExp(`(Open the ${title} panel|^${title}\\b)`) }).first().click({ modifiers: ['ControlOrMeta'] })
      await page.locator('[data-slot=page-tabs] [role=tab], .dv-tab:visible').filter({ hasText: title }).first().waitFor()
    }
    await pause(1500)
    const shown = await everyTab(`Home with ${OUTSIDE.join(', ')} (${theme})`, { focus: theme === THEMES[0] })
    step(`home with the panels no page holds, ${theme}: ${shown} panels`)
    await page.getByRole('button', { name: 'Reset', exact: true }).click()
  }
  // --- Less motion: no animation keeps going, whether the system asks for it or the app's setting. ---
  const looping = () =>
    page.evaluate(() => document.getAnimations().filter((a) => a.playState === 'running' && a.effect?.getComputedTiming().iterations === Infinity).length)
  const showRun = async () => {
    await page.reload()
    await page.waitForSelector('[data-slot=page-header]')
    await pause(1500)
  }
  await go(ADDRESSES.run(params))
  await showRun()
  const moving = await looping()
  await page.emulateMedia({ reducedMotion: 'reduce' })
  await showRun()
  const reduced = await looping()
  const behind = [await oneStepBehind(page, '[data-slot=page-header] *')]
  await page.emulateMedia({ reducedMotion: 'no-preference' })
  await put('app.motion', 'less')
  await showRun()
  const less = await looping()
  behind.push(await oneStepBehind(page, '[data-slot=page-header] *'))
  step(`animations that keep going: ${moving}; with reduced motion ${reduced}; with Less motion ${less}`)
  if (reduced || less) fail(`animations keep going with less motion: ${reduced} (the system's), ${less} (the app's)`)
  if (behind.some(Boolean)) fail(`with less motion what is set shows one step late: in ${behind[0]} parts of the page (the system's), ${behind[1]} (the app's)`)
  // The 3D map reads the page's colours: what is done is green there, with less motion too.
  const green = async () => {
    const picture = await page.locator('[data-slot=stage]').screenshot()
    return page.evaluate(async (src) => {
      const image = new Image()
      image.src = src
      await image.decode()
      const ink = new OffscreenCanvas(image.width, image.height).getContext('2d')
      ink.drawImage(image, 0, 0)
      const { data } = ink.getImageData(0, 0, image.width, image.height)
      let count = 0
      for (let i = 0; i < data.length; i += 4) if (data[i + 1] > data[i] + 25 && data[i + 1] > data[i + 2] + 15) count++
      return count
    }, `data:image/png;base64,${picture.toString('base64')}`)
  }
  await page.getByRole('tab', { name: 'Map', exact: true }).click()
  await page.waitForSelector('[data-slot=stage] canvas')
  const lit = await until(async () => {
    const seen = await green()
    return seen > 1000 && seen
  }, 150)
  if (lit) step(`the 3D map has its colours with Less motion: ${lit} points of it are green`)
  else fail(`the 3D map has no colours with Less motion: ${await green()} points of it are green`)
  await put('app.motion', 'system')

  // --- High contrast, which takes a page's fills and rings away: what is on has an outline, a lamp its colour. ---
  step('high contrast: what is on, and what the lamps say')
  await page.emulateMedia({ forcedColors: 'active' })
  const lost = await page.evaluate(() => {
    const all = (selector, shows, part) => {
      const found = [...document.querySelectorAll(selector)].filter((element) => element.checkVisibility())
      return found.length > 0 && found.every((element) => shows(getComputedStyle(element, part)))
    }
    const outlined = (style) => style.outlineStyle === 'solid' && parseFloat(style.outlineWidth) >= 1
    const says = {
      'the area that is open': all('[data-slot=area-bar] [data-current]', outlined),
      'the run in the sidebar': all('[data-slot=side-row][aria-current=page]', outlined),
      'the tab in front': all('[data-slot=page-tabs] .tab-shown', outlined),
      'the tab in front beside it': all('.dv-tab.dv-active-tab:not(:only-child)', outlined, '::before'),
      'the lamps': all('[data-slot=lamp]', (style) => style.forcedColorAdjust === 'none'),
    }
    return Object.keys(says).filter((name) => !says[name])
  })
  await page.emulateMedia({ forcedColors: 'none' })
  if (lost.length) fail(`high contrast does not show ${lost.join(', ')}`)

  // --- A setting by its name: the sidebar's filter leads to it. A theme being made. ---
  step('a setting found by another word for it, and the theme editor')
  await go('#/settings')
  await page.getByRole('searchbox', { name: 'Filter settings' }).fill('scrollback')
  await page.getByRole('link', { name: /^Lines kept/ }).click()
  const led = await page
    .waitForFunction(() => document.activeElement?.getAttribute('data-setting-name') === 'lines-kept', null, { timeout: 5000 })
    .then(() => true, () => false)
  if (!led) fail(`the setting found by “scrollback” does not have the focus at ${await hash()}`)
  await page.getByRole('searchbox', { name: 'Filter settings' }).fill('')
  await page.locator('[data-slot=app-settings]').evaluate((box) => box.scrollTo(0, box.scrollHeight))
  const last = page.getByRole('complementary', { name: 'Settings sidebar' }).locator('[aria-current=page]').filter({ hasText: 'About' })
  if (!(await last.waitFor({ timeout: 5000 }).then(() => true, () => false))) fail('at the end of the settings the sidebar does not mark About')
  await page.getByRole('button', { name: /^Customise / }).click()
  await page.getByRole('button', { name: 'Surprise me' }).click()
  await axeCheck('the theme editor')
  await page.getByRole('region', { name: 'Themes' }).getByRole('button', { name: 'Cancel', exact: true }).click()

  // --- The first launch, by the keyboard and in half the screen of a small laptop: Enter goes from step to step,
  // nothing is cut off, an extension comes on once its card is accepted, and a door of the last one leads out. ---
  step('the first launch: its five steps by the keyboard in a narrow window, and out of it')
  await page.setViewportSize({ width: 683, height: 700 })
  await put('setup.done', false)
  const cutOff = async (what) => {
    const cut = await page.locator('[data-slot=setup]').evaluate((setup) => [...setup.querySelectorAll('*')].filter((element) => element.getBoundingClientRect().right > innerWidth + 1).map((element) => element.textContent.trim().slice(0, 40)))
    if (cut.length) fail(`the first launch, ${what}: the window cuts off ${JSON.stringify(cut.slice(0, 3))}`)
  }
  for (const name of ['Look', 'Harnesses', 'Models', 'Extensions', 'Start']) {
    const there = page.getByRole('list', { name: 'Setup steps' }).locator('[aria-current=step]').filter({ hasText: name })
    if (!(await there.waitFor({ timeout: 10_000 }).then(() => true, () => false))) {
      fail(`the first launch did not come to ${name}`)
      break
    }
    await axeCheck(`the first launch, ${name}`)
    await cutOff(name)
    if (name === 'Extensions') {
      await page.getByRole('button', { name: 'Turn on Design', exact: true }).press('Enter')
      const card = page.getByRole('region', { name: 'Design asks to' })
      // Without its skill: where the agents of this computer have theirs may be told by the environment, and is not the pass's.
      await card.getByText('Looking where that would go').waitFor({ state: 'detached', timeout: 60_000 })
      const skill = card.getByRole('checkbox', { name: /Add its skill to your agents/ })
      if (await skill.count()) await skill.press('Space')
      await axeCheck('the first launch, the card of an extension')
      await cutOff('the card of an extension')
      await card.getByRole('button', { name: 'Allow and turn on' }).press('Enter')
      const on = page.getByRole('button', { name: 'Turn off Design', exact: true })
      if (!(await on.waitFor({ timeout: 15_000 }).then(() => true, () => false))) fail('the first launch did not turn an extension on')
    }
    if (name !== 'Start') await page.keyboard.press('Enter')
  }
  await page.setViewportSize({ width: 1920, height: 1080 })
  await page.getByRole('list', { name: 'What to do first' }).getByRole('button', { name: /^Find more extensions/ }).press('Enter')
  if (!(await reached('#/extensions'))) fail(`the first launch's door to the extensions went to ${await hash()}`)
  if (await page.locator('[data-slot=setup]').count()) fail('the first launch still shows after one of its doors')
  const design = page.getByRole('navigation', { name: 'Areas' }).getByRole('link', { name: 'Design' })
  if (!(await design.waitFor({ timeout: 10_000 }).then(() => true, () => false))) fail('an extension that the first launch turned on has no tile on the bar')
  step(`${focusStops} focus stops walked with Tab`)
  for (const error of pageErrors) fail(error)
  if (pageErrors.length) for (const said of await Promise.all(refusals)) if (said) console.error(`       ${said}`)
} catch (error) {
  fail(`the pass stopped: ${error.stack ?? error}`)
  try {
    await page.screenshot({ path: join(box, 'failure.png') })
    console.error(`  a screenshot: ${join(box, 'failure.png')}`)
  } catch {
    // no page to take
  }
} finally {
  await closing(browser)
  if (failures.length) console.error(appLog(bin, env))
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
  // Windows can hold a file of a process that just ended: the folder is temporary
}
soonOver()
