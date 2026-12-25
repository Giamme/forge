// The speed check of the new shell (Z32): how long a change of page takes, on forge-ui's demo runs, in
// the real forge-dash binary and a real Chrome. Each address is shown twice from another page: the
// first visit loads the page's code, the second is what a person meets every day. Two times are taken
// for each visit, from the moment the location's hash changes:
//
//   shown    the first frame after the page header names the new page
//   settled  the last change to the page before it stays quiet for QUIET ms (its panels drawn, their
//            first reads answered)
//
// It also adds up the time the page's main thread was busy in long tasks (over 50 ms) during the
// change. It fails when the median of the second visits' `shown` is over the budget.
//
//   npm run e2e:speed               after `make -C dash`
//
// FORGE_DASH_E2E_BIN and FORGE_DASH_E2E_CHROME as for e2e/pass.mjs. FORGE_DASH_SPEED_BUDGET is the
// budget in ms (150, as Z32 asks), FORGE_DASH_SPEED_ROUNDS the visits of each address after the first
// (3), FORGE_DASH_SPEED_CPU a CPU slowdown for Chrome to apply (1: none; 4 is a slow laptop).
import { spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { askApp } from './hands.mjs'
import { ownSkills } from './skill-list.mjs'

const windows = process.platform === 'win32'
const linux = process.platform === 'linux'
const root = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const bin = process.env.FORGE_DASH_E2E_BIN || join(root, 'dash', 'bin', windows ? 'forge-dash.exe' : 'forge-dash')
const python = process.env.PYTHON || (windows ? 'python' : 'python3')
const BUDGET = Number(process.env.FORGE_DASH_SPEED_BUDGET || 150)
const ROUNDS = Math.max(1, Number(process.env.FORGE_DASH_SPEED_ROUNDS || 3))
const CPU = Math.max(1, Number(process.env.FORGE_DASH_SPEED_CPU || 1))
const QUIET = 400
const started = Date.now()
const step = (text) => console.log(`[${((Date.now() - started) / 1000).toFixed(1).padStart(5)}s] ${text}`)

function run(program, args, options = {}) {
  const result = spawnSync(program, args, { encoding: 'utf8', timeout: 120_000, ...options })
  if (result.error) throw new Error(`${program} ${args.join(' ')}: ${result.error.message}`)
  if (result.status !== 0) throw new Error(`${program} ${args.join(' ')} exited ${result.status}:\n${result.stdout}\n${result.stderr}`)
  return result.stdout
}

if (!existsSync(bin)) {
  console.error(`No forge-dash at ${bin}: build it with \`make -C dash\`, or name one in FORGE_DASH_E2E_BIN.`)
  process.exit(2)
}

// --- A machine of its own with the demo runs, as e2e/pass.mjs makes it. ---
const box = realpathSync(mkdtempSync(join(tmpdir(), 'forge-dash-speed-')))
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
mkdirSync(join(dirs.config, 'forge', 'runs'), { recursive: true })
writeFileSync(join(dirs.config, 'forge', 'runs', 'speed.txt'), `# the speed check's demo runs\n${runDirs.join('\n')}\n`)
ownSkills(root, (args) => run(python, args, { env }))
mkdirSync(join(dirs.config, 'forge', 'dash'), { recursive: true })
writeFileSync(join(dirs.config, 'forge', 'dash', 'prefs.json'), JSON.stringify({ 'harnesses.checks': 'off', 'setup.done': true }))

let target
const open = ['open']
if (linux) {
  const recorder = join(box, 'browser.sh')
  writeFileSync(recorder, `#!/bin/sh\nprintf '%s\\n' "$1" > '${join(box, 'browser.txt')}'\n`)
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
} else {
  target = link
}

const browser = await chromium.launch({
  ...(process.env.FORGE_DASH_E2E_CHROME ? { executablePath: process.env.FORGE_DASH_E2E_CHROME } : { channel: 'chrome' }),
  args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'],
})
const page = await browser.newPage({ viewport: { width: 1600, height: 1000 } })
page.setDefaultTimeout(30_000)

// visit shows an address and times it, in the page: see the top of this file.
async function visit(address) {
  return page.evaluate(
    ([address, quiet]) =>
      new Promise((resolve) => {
        const header = () => document.querySelector('[data-slot=page-header]')?.textContent ?? ''
        const before = header()
        const t0 = performance.now()
        let last = t0
        let shown = null
        let busy = 0
        const tasks = new PerformanceObserver((list) => {
          for (const entry of list.getEntries()) busy += entry.duration
        })
        tasks.observe({ type: 'longtask' })
        const watch = new MutationObserver(() => {
          last = performance.now()
          if (shown === null && header() !== before) {
            shown = -1
            // The frame that draws it, then the end of that frame's task.
            requestAnimationFrame(() => setTimeout(() => (shown = performance.now() - t0)))
          }
        })
        watch.observe(document.body, { subtree: true, childList: true, characterData: true, attributes: true })
        window.location.hash = address
        const done = () => {
          watch.disconnect()
          tasks.disconnect()
          resolve({ shown: shown === null || shown < 0 ? null : shown, settled: last - t0, busy, at: window.location.hash })
        }
        const check = () => (performance.now() - last > quiet || performance.now() - t0 > 10_000 ? done() : setTimeout(check, 50))
        setTimeout(check, 50)
      }),
    [address, QUIET],
  )
}

const median = (xs) => {
  const s = xs.filter((x) => typeof x === 'number').sort((a, b) => a - b)
  return s.length ? s[Math.floor((s.length - 1) / 2)] : null
}
const ms = (x) => (x === null || x === undefined ? '-' : `${Math.round(x)}`)

let failed
try {
  step('opening the app')
  await page.goto(target)
  await page.waitForSelector('[data-slot=page-header]')
  const { runs } = await askApp(page, '/api/runs')
  const { projects = [] } = await askApp(page, '/api/projects')
  const run = (runs.find((r) => (r.kind ?? 'plan') === 'plan') ?? runs[0])?.key
  const project = projects[0]?.id
  if (CPU > 1) {
    const cdp = await page.context().newCDPSession(page)
    await cdp.send('Emulation.setCPUThrottlingRate', { rate: CPU })
    step(`Chrome runs ${CPU} times slower`)
  }
  // The pages a person goes between, in an order where each is reached from another.
  const ADDRESSES = [
    '#/home',
    '#/runs/all',
    ...(run ? [`#/runs/${run}/tasks`, `#/runs/${run}/map`, `#/runs/${run}/changes`, `#/runs/${run}/controls`] : []),
    '#/new/describe',
    ...(project ? [`#/projects/${project}/runs`] : ['#/projects']),
    '#/terminals',
    '#/library/models',
    '#/library/skills',
    '#/extensions/manage',
    '#/settings',
  ]
  await page.waitForTimeout(1500)
  const times = Object.fromEntries(ADDRESSES.map((a) => [a, []]))
  for (let round = 0; round <= ROUNDS; round++) {
    step(round === 0 ? 'first visits (the pages load their code)' : `visits, round ${round} of ${ROUNDS}`)
    for (const a of ADDRESSES) times[a].push(await visit(a))
  }
  // A table: the first visit, then the medians of the others.
  const rows = ADDRESSES.map((a) => {
    const [first, ...rest] = times[a]
    return {
      address: a.replace(run ?? '\0', '<run>').replace(project ?? '\0', '<project>'),
      first: first.shown,
      shown: median(rest.map((t) => t.shown)),
      settled: median(rest.map((t) => t.settled)),
      busy: median(rest.map((t) => t.busy)),
    }
  })
  console.log('\n| Page | First visit, shown | Shown | Settled | Long tasks |\n|---|---:|---:|---:|---:|')
  for (const r of rows) console.log(`| \`${r.address}\` | ${ms(r.first)} | ${ms(r.shown)} | ${ms(r.settled)} | ${ms(r.busy)} |`)
  // A change the user makes to the arrangement (Ctrl Alt Shift and an arrow moves the panel in front),
  // on the run page with its detail pane and drawer open: each one also keeps an Undo step, a copy of
  // the arrangement taken before it.
  if (run) {
    await visit(`#/runs/${run}/tasks`)
    for (const name of ['Show the detail pane', 'Show the drawer']) {
      const toggle = page.getByRole('button', { name, exact: true })
      if ((await toggle.count()) && (await toggle.first().getAttribute('aria-pressed')) === 'false') await toggle.first().click()
    }
    await page.waitForTimeout(800)
    const panels = await page.evaluate(() => document.querySelectorAll('.dv-tab, [data-slot=page-tabs] [role=tab]').length)
    const moves = []
    // The panel in front of the page's tabs is the one that moves, right and back, and stays in front.
    await page.locator('[data-slot=page-tabs] [role=tab][aria-selected=true]').first().click()
    for (let i = 0; i < 2 * ROUNDS + 2; i++) {
      moves.push(
        await page.evaluate(
          ([key, quiet]) =>
            new Promise((resolve) => {
              const t0 = performance.now()
              let last = t0
              let busy = 0
              const tasks = new PerformanceObserver((list) => list.getEntries().forEach((e) => (busy += e.duration)))
              tasks.observe({ type: 'longtask' })
              const watch = new MutationObserver(() => (last = performance.now()))
              watch.observe(document.body, { subtree: true, childList: true, attributes: true })
              const init = { code: key, key, ctrlKey: true, altKey: true, shiftKey: true, bubbles: true }
              ;(document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', init))
              const check = () => {
                if (performance.now() - last < quiet && performance.now() - t0 < 5000) return setTimeout(check, 50)
                watch.disconnect()
                tasks.disconnect()
                resolve({ settled: last - t0, busy, groups: document.querySelectorAll('.dv-groupview').length })
              }
              setTimeout(check, 50)
            }),
          [i % 2 ? 'ArrowLeft' : 'ArrowRight', QUIET],
        ),
      )
    }
    const rest = moves.slice(2)
    if (new Set(moves.map((m) => m.groups)).size < 2) console.error('  The panel did not move: the keys found no panel in front.')
    console.log(`\nMoving a panel on the run page (${panels} tabs shown): settled ${ms(median(rest.map((m) => m.settled)))} ms, long tasks ${ms(median(rest.map((m) => m.busy)))} ms (medians of ${rest.length}).`)
  }
  const all = median(rows.map((r) => r.shown))
  console.log(`\nMedian of the pages' shown times: ${ms(all)} ms (budget ${BUDGET} ms${CPU > 1 ? `, CPU ${CPU}x slower` : ''}).`)
  const over = rows.filter((r) => r.shown === null || r.shown > BUDGET)
  for (const r of over) console.error(`  OVER ${r.address}: ${ms(r.shown)} ms`)
  failed = all === null || all > BUDGET
} catch (error) {
  console.error(error)
  failed = true
} finally {
  await browser.close()
  spawnSync(bin, ['stop', '--force'], { env, cwd: root, timeout: 30_000 })
  rmSync(box, { recursive: true, force: true, maxRetries: 5 })
}
process.exit(failed ? 1 : 0)
