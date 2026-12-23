// look.mjs: makes a machine with a project of five models, starts the app on it with Model on, and has the native
// program (look.m) go through the steps in the Mac's own web view.  node probe/look.mjs FOLDER PROGRAM
// With CHROME in place of PROGRAM the steps run in Chrome (to try them where there is no Mac).
import { spawnSync } from 'node:child_process'
import { cpSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'

const [folder, program] = process.argv.slice(2)
mkdirSync(folder, { recursive: true })
const root = process.cwd()
const box = realpathSync(mkdtempSync(join(tmpdir(), 'model-look-')))
const dirs = Object.fromEntries(['home', 'config', 'state', 'data', 'cache', 'runs', 'shop'].map((name) => [name, join(box, name)]))
for (const dir of Object.values(dirs)) mkdirSync(dir, { recursive: true })
const env = { ...process.env, HOME: dirs.home, XDG_CONFIG_HOME: dirs.config, XDG_STATE_HOME: dirs.state, XDG_DATA_HOME: dirs.data, XDG_CACHE_HOME: dirs.cache, FORGE_RUN_REGISTRY: 'on', FORGE_DASH_FORGE: root, FORGE_DASH_PORT: '0', FORGE_DASH_EXTENSIONS_INDEX: join(box, 'index.json') }
for (const name of ['FORGE_DASH_TOKEN', 'FORGE_UI_TOKEN', 'FORGE_DASH_BROWSER', 'FORGE_DASH_READONLY', 'FORGE_DASH_BIN']) delete env[name]
const dash = join(dirs.config, 'forge', 'dash')
mkdirSync(join(dash, 'extensions'), { recursive: true })
mkdirSync(join(dirs.config, 'forge', 'runs'), { recursive: true })
cpSync(join(root, 'dash/extensions/model'), join(dash, 'extensions/model'), { recursive: true })
const made = spawnSync('python3', ['-I', join(root, 'ui/tools/demo_runs.py'), dirs.runs, '--runs', '5'], { env, encoding: 'utf8' })
const runs = made.stdout.split('\n').filter(Boolean)
if (!runs.length) throw new Error(`no demo runs: ${made.stderr}`)
writeFileSync(join(dirs.config, 'forge/runs/look.txt'), `${runs.join('\n')}\n`)
writeFileSync(join(dash, 'prefs.json'), JSON.stringify({ 'harnesses.checks': 'off', 'setup.done': true }))
writeFileSync(join(runs[0], 'repo'), `${dirs.shop}\n`)
writeFileSync(join(runs[0], 'repo.identity'), JSON.stringify({ root: dirs.shop, branch: 'fix/login' }))
for (const name of ['lamp', 'robot', 'rocket', 'cup', 'island']) {
  mkdirSync(join(dirs.shop, 'models', name), { recursive: true })
  cpSync(join(root, `dash/extensions/model/starter/${name}.json`), join(dirs.shop, 'models', name, 'scene.json'))
}

const bin = join(root, 'dash/bin/forge-dash')
const link = spawnSync(bin, ['open', '--no-browser'], { env, encoding: 'utf8', timeout: 60_000 }).stdout.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=\S+/)?.[0]
if (!link) throw new Error('the app did not start')
const { origin, searchParams } = new URL(link)
const app = async (method, path, body) => (await fetch(origin + path, { method, headers: { 'X-Forge-Dash-Token': searchParams.get('token'), 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })).json()
try {
  for (const one of (await app('GET', '/app/extensions')).extensions) {
    if (one.id === 'model') console.log('Model is', (await app('POST', '/app/extensions/allow', { key: one.key, digest: one.digest })).state ?? 'on')
  }
  spawnSync('node', [join(import.meta.dirname, 'steps.mjs'), join(folder, 'steps.json'), ...(process.env.FEW ? ['few'] : [])], { stdio: 'inherit' })
  if (program !== 'CHROME') spawnSync(resolve(program), [link, join(folder, 'steps.json'), folder], { stdio: 'inherit', timeout: 300_000 })
  else {
    const { chromium } = createRequire(join(root, 'dash/web/package.json'))('playwright-core')
    const browser = await chromium.launch({ executablePath: '/usr/bin/google-chrome', args: ['--use-angle=swiftshader', '--enable-unsafe-swiftshader'] })
    const page = await (await browser.newContext({ viewport: { width: 1440, height: 900 } })).newPage()
    page.on('pageerror', (e) => console.log('    a page says: ERROR', e.message))
    await page.goto(link)
    for (const step of JSON.parse(readFileSync(join(folder, 'steps.json'), 'utf8'))) {
      let frame = page
      for (let i = 0; step.in && i < 300; i++) {
        frame = page.frames().find((one) => one.url().includes(step.in) && one.url().split(/[?#]/)[0].endsWith('index.html'))
        if (frame) break
        await page.waitForTimeout(100)
      }
      if (step.dark) await page.emulateMedia({ colorScheme: 'dark' })
      const began = Date.now()
      const got = frame ? await frame.evaluate((words) => new (Object.getPrototypeOf(async () => {}).constructor)(words)(), step.js).catch((e) => `WRONG: ${e.message}`) : 'NO SUCH PAGE'
      console.log(`  ${step.name}: ${got}  (${((Date.now() - began) / 1000).toFixed(1)} s)`)
      if (step.rest) await page.waitForTimeout(step.rest * 1000)
      if (step.shot) await page.screenshot({ path: join(folder, `${step.shot}.png`) })
    }
    await browser.close()
  }
} finally {
  spawnSync(bin, ['stop', '--force'], { env, timeout: 30_000 })
}
