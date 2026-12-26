// run.mjs OUT PART: SVG Studio's small model, the real one, on this Mac: in forge's own window (window), in Safari (safari) or in
// Chrome (chrome). It is fetched as a person gets it, and asked for drawings through the tool that an AI has, or by presses.
import { spawn, spawnSync } from 'node:child_process'
import { chmodSync, copyFileSync, cpSync, existsSync, linkSync, mkdirSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { totalmem } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const mac = process.platform === 'darwin'
const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(process.cwd())
const [out, part] = process.argv.slice(2)
const asked = (process.env.DRAW ?? 'key house map').split(' ')
// Which extension, its model, its page, and a quick thing to ask it.
const ext = process.env.EXT || 'svg'
const [MODEL, PAGE, QUICK] = { svg: ['unlimited-svg', 'studio', 'svg__drawings'], imagine: ['bonsai-image', 'imagine', 'imagine__looks'] }[ext]
const bin = join(root, 'dash/bin/forge-dash')
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const began = Date.now()
const clock = () => `[${((Date.now() - began) / 1000).toFixed(1).padStart(6)}s]`
const say = (...words) => console.log(clock(), ...words.map((one) => (typeof one === 'string' ? one : JSON.stringify(one))))
const until = async (ask, seconds = 10, every = 250) => {
  for (const end = Date.now() + seconds * 1000; ; await wait(every)) {
    const answer = await ask()
    if (answer || Date.now() > end) return answer
  }
}

const box = resolve(out)
const dirs = Object.fromEntries(['home', 'config', 'state', 'data', 'cache', 'bin', 'shop', 'pictures'].map((name) => [name, join(box, name)]))
for (const dir of Object.values(dirs)) mkdirSync(dir, { recursive: true })
const env = { ...process.env, XDG_CONFIG_HOME: dirs.config, XDG_STATE_HOME: dirs.state, XDG_DATA_HOME: dirs.data, XDG_CACHE_HOME: dirs.cache,
  PATH: `${dirs.bin}${delimiter}${process.env.PATH}`, FORGE_DASH_FORGE: root, FORGE_DASH_PORT: '0' }
for (const name of ['FORGE_DASH_TOKEN', 'FORGE_UI_TOKEN', 'FORGE_DASH_BROWSER', 'FORGE_DASH_READONLY', 'FORGE_DASH_BIN']) delete env[name]
const run = (program, args, options) => {
  const { status, stdout, stderr, error } = spawnSync(program, args, { env, encoding: 'utf8', timeout: 300_000, maxBuffer: 1 << 26, ...options })
  if (status !== 0) throw new Error(`${program} ${args.slice(0, 4).join(' ')}: ${error ?? `${stdout}\n${stderr}`}`.slice(0, 900))
  return stdout
}
for (const name of ['claude', 'codex', 'gh']) {
  writeFileSync(join(dirs.bin, name), '#!/bin/sh\necho "0.0.0 (the trial)"\n')
  chmodSync(join(dirs.bin, name), 0o755)
}
// A project with the pictures in it.
for (const name of readdirSync(join(here, 'pictures'))) copyFileSync(join(here, 'pictures', name), join(dirs.shop, name))
copyFileSync(join(root, 'ui/docs/media/map.png'), join(dirs.shop, 'map.png'))
const git = (...args) => run('git', ['-C', dirs.shop, '-c', 'user.name=T', '-c', 'user.email=t@example.invalid', '-c', 'commit.gpgsign=false', ...args])
git('init', '-q')
git('add', '.')
git('commit', '-q', '-m', 'pictures')
mkdirSync(join(dirs.config, 'forge/dash'), { recursive: true })
writeFileSync(join(dirs.config, 'forge/dash/prefs.json'), JSON.stringify({ 'harnesses.checks': 'off', 'setup.done': true, 'app.close-noticed': true, 'terminal.shell': '/bin/sh' }))

if (ext !== 'svg') cpSync(join(root, 'dash/extensions', ext), join(dirs.config, 'forge/dash/extensions', ext), { recursive: true })
// Here the model's files are there already: SEED is the folder that has them, ENGINE the runtime's.
if (process.env.SEED && ext === 'svg') {
  const store = join(dirs.data, 'forge/dash/models')
  mkdirSync(store, { recursive: true })
  const { models } = JSON.parse(readFileSync(join(root, 'dash/internal/extensions/builtin/svg/forge-extension.json'), 'utf8'))
  for (const { path, sha256 } of models[0].files) {
    mkdirSync(join(store, sha256.slice(0, 2)), { recursive: true })
    linkSync(path.endsWith('.wasm') ? process.env.ENGINE : join(process.env.SEED, path), join(store, sha256.slice(0, 2), sha256))
  }
}

let link
const openApp = () => {
  link = run(bin, ['open', '--no-browser'], { cwd: dirs.shop }).match(/http:\/\/127\.0\.0\.1:\d+\/\?token=\S+/)?.[0]
  if (!link) throw new Error('no link')
}
openApp()
const app = async (method, path, body) => {
  const headers = { 'X-Forge-Dash-Token': new URL(link).searchParams.get('token'), 'Content-Type': 'application/json' }
  const answer = await fetch(new URL(link).origin + path, { method, headers, body: body && JSON.stringify(body) })
  return answer.json().catch(() => ({ status: answer.status }))
}
say(`${process.platform} ${process.arch}, ${Math.round(totalmem() / 2 ** 30)} GB`)
const all = (await app('GET', '/app/extensions')).extensions
for (const { key, digest, state } of all) if (state === 'consent' || state === 'changed' || key.startsWith('built-in:')) await app('POST', '/app/extensions/allow', { key, digest })
const extensions = (await app('GET', '/app/extensions')).extensions
say('extensions:', extensions.map(({ id, state }) => `${id} ${state}`).join(', '))
if (extensions.find(({ id }) => id === ext)?.state !== 'on') {
  console.log(JSON.stringify(extensions.find(({ id }) => id === ext)).slice(0, 1500))
  spawnSync(bin, ['stop'], { env })
  process.exit(1)
}
say('the folder as a project:', await app('POST', '/app/projects/open', { path: dirs.shop }))
const project = await until(async () => (await app('GET', '/api/projects')).projects?.find((one) => one.root === dirs.shop || one.root.endsWith(dirs.shop))?.id, 20)
say('project', String(project))
await app('PUT', '/app/prefs/projects.picked', project)

if (process.env.DRY) {
  spawnSync(bin, ['stop'], { env })
  process.exit(0)
}
// The model, as a person gets it.
{
  const { key } = extensions.find((one) => one.id === ext)
  const state = async () => (await app('GET', '/app/extensions/models')).models.find((one) => one.id === MODEL || one.model === MODEL)
  if ((await state())?.state !== 'ready') {
    await app('POST', '/app/extensions/models', { key, model: MODEL, do: 'get' })
    let last
    await until(async () => ['ready', 'failed', 'wrong'].includes((last = await state())?.state), 900, 1000)
    say(`the model is ${last?.state}`, last?.error ?? '')
    if (last?.state !== 'ready') process.exit(1)
  }
}

// What the extension's page notes while it works (note.js, in this trial only).
const kept = join(dirs.state, `forge/dash/extensions/${ext}/store.json`)
const told = new Map()
const notes = () => {
  try {
    const list = JSON.parse(readFileSync(kept, 'utf8')).probe ?? []
    for (const [page, n, at, ...words] of list) {
      if (n < (told.get(page) ?? 0)) continue
      if (!told.has(page)) console.log(`   | page ${page}`)
      told.set(page, n + 1)
      console.log(`   | ${(at / 1000).toFixed(1).padStart(7)} ${words.join(' ').slice(0, 900)}`)
    }
  } catch {}
}
setInterval(notes, 2000).unref()
const memory = () => {
  if (!mac) return ''
  const top = run('sh', ['-c', "sysctl -n vm.swapusage | sed 's/ (.*//; s/total = //; s/ *used = / /; s/ *free = / /'; sysctl -n kern.memorystatus_vm_pressure_level; memory_pressure -Q 2>/dev/null | tail -1 | sed 's/.*percentage: //'; df -m / | tail -1 | awk '{print $4 \" MB of disk\"}'; top -l 1 -o mem -n 5 -stats mem,cmprs,command | tail -5"])
  return top.replace(/\s*\n\s*/g, ' | ').slice(0, 330)
}

let given = () => {}
const tool = (name, fields, seconds) =>
  new Promise((done, failed) => {
    const child = spawn(bin, ['ext', 'call', name, '--fields', JSON.stringify(fields), '--by', 'Trial'], { env, cwd: dirs.shop })
    let said = ''
    given = (why) => (child.kill(), failed(new Error(why)))
    const over = setTimeout(() => (child.kill(), failed(new Error(`no answer in ${seconds} s: ${said}`))), seconds * 1000)
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => (said += data))
    child.on('close', (code) => (clearTimeout(over), code ? failed(new Error(said.slice(0, 1200))) : done(said)))
  })
// picture prints one as text, small: the log is what comes back from here.
function picture(name, file, width = 1200) {
  if (!existsSync(file)) return
  const small = join(dirs.pictures, `${name}.small.jpg`)
  const { status } = mac
    ? spawnSync('sips', ['-Z', String(width), '-s', 'format', 'jpeg', '-s', 'formatOptions', '50', file, '--out', small])
    : spawnSync('convert', [file, '-resize', `${width}x${width}>`, '-quality', '50', small])
  if (status !== 0) return say(`no small ${name}`)
  const text = readFileSync(small).toString('base64')
  console.log(`PICTURE ${name} ${text.length}`)
  for (let i = 0; i < text.length; i += 8000) console.log(`P>${name}>${text.slice(i, i + 8000)}`)
}
const screen = (name) => {
  const file = join(dirs.pictures, `${name}.png`)
  if (mac) spawnSync('screencapture', ['-x', file])
  picture(name, file)
}

// journal prints what the computer wrote down in the last seconds about the browser's programs and what ended them.
const WORDS = ['gpuProcess', 'GPU process', 'terminat', 'webgpu', 'memory limit', 'jetsam', 'unresponsive', 'didClose', 'crash', 'exited', 'memorystatus', 'killing', 'low swap', 'swap file', 'compressor', 'processDid', 'SIGKILL']
function journal(seconds) {
  if (!mac) return
  const of = `(process BEGINSWITH "com.apple.WebKit" OR process BEGINSWITH[c] "forge" OR process == "Safari" OR process == "kernel" OR process == "launchd" OR process == "ReportCrash" OR process == "runningboardd") AND (${WORDS.map((word) => `eventMessage CONTAINS[c] "${word}"`).join(' OR ')})`
  const { stdout, stderr } = spawnSync('sudo', ['log', 'show', '--last', `${seconds}s`, '--style', 'compact', '--info', '--predicate', of], { encoding: 'utf8', maxBuffer: 1 << 27, timeout: 60_000 })
  const lines = `${stdout}${stderr}`.split('\n').filter((line) => !/sandboxd|TCC|AMFI/.test(line))
  say(`journal: ${lines.length} lines`)
  for (const line of lines.length > 90 ? [...lines.slice(0, 45), '…', ...lines.slice(-45)] : lines) console.log('   ~', line.slice(0, 420))
}

// While a page is at work: its program is looked for again and again. When it is another one, the page had ended, and what the
// computer wrote down about it is printed at once.
const pages = () => {
  const { stdout } = spawnSync('ps', ['-axo', 'pid=,rss=,comm='], { encoding: 'utf8' })
  return new Map(stdout.split('\n').filter((line) => /com\.apple\.WebKit\.(WebContent|GPU)/.test(line)).map((line) => line.trim().split(/\s+/)).map(([pid, rss, comm]) => [pid, [Math.round(rss / 1024), comm.split('.').at(-1)]]))
}
function watchPages(ended) {
  if (!mac) return () => {}
  let had = pages()
  const timer = setInterval(() => {
    const now = pages()
    for (const [pid, [size, what]] of had) {
      if (now.has(pid)) continue
      say(`the browser's ${what} ${pid} is gone, it had ${size} MB in the memory`)
      notes()
      if (size < 100 && what !== 'GPU') continue
      journal(14)
      say('   ', memory())
      ended?.(what)
    }
    had = now
  }, 1500)
  return () => clearInterval(timer)
}

// footprints says every few seconds how much memory the browser's programs have, by the number that the system goes by when it
// ends one, and now and then what the page's is made of.
function footprints() {
  if (!mac) return () => {}
  let n = 0
  let busy = false
  const timer = setInterval(() => {
    if (busy) return
    busy = true
    const pids = [...pages()].filter(([, [size, what]]) => what === 'GPU' || size > 60).map(([pid]) => pid)
    const child = spawn('sudo', ['footprint', ...pids.flatMap((pid) => ['-p', pid])], { stdio: ['ignore', 'pipe', 'ignore'] })
    let said = ''
    child.stdout.on('data', (data) => (said += data))
    child.on('close', () => {
      busy = false
      const totals = [...said.matchAll(/com\.apple\.WebKit\.(\w+)[^\n]*\[(\d+)\][^\n]*Footprint: ([\d.]+ \w+)/g)].map(([, what, pid, size]) => `${what} ${pid} ${size}`)
      say('  mem', totals.join(', ') || said.slice(0, 200))
      if (n++ % 6 === 5) for (const line of said.split('\n').filter((line) => /[1-9]\d* MB|\d GB/.test(line)).slice(0, 14)) console.log('   @', line.trim().replace(/\s+/g, ' ').slice(0, 160))
    })
  }, 5000)
  return () => clearInterval(timer)
}

let failed = false
// again opens the browser's window anew: what a person would do.
async function draw(where, shot, again) {
  await until(async () => (await tool(QUICK, {}, 30).then(() => true, (error) => (say('not yet:', error.message.slice(0, 200)), false))), 60, 2000)
  for (const name of asked) {
    const since = Date.now()
    if (name === 'lose') {
      // The browser's program for the graphics card ends while the model is at work, as when macOS ends it.
      const over = tool('svg__trace', { picture: 'house.png', by: 'model', as: 'results', look: false }, 240).then((said) => `drew all the same: ${said.trim().slice(0, 300)}`, (error) => `said: ${error.message}`)
      await wait(45_000)
      const { status } = spawnSync('pkill', ['-9', '-f', where === 'chrome' ? 'type=gpu-process' : 'com.apple.WebKit.GPU'])
      say(`${where}: the card is taken away (${status})`)
      say(`${where}: it`, await over, `after ${((Date.now() - since) / 1000).toFixed(1)} s`)
      journal(Math.ceil((Date.now() - since) / 1000) - 35)
      notes()
      await shot(`${where}-lost`)
      await wait(6000)
      const next = () => tool('svg__trace', { picture: 'key.png', by: 'model', as: 'results', look: false }, 400).then((said) => `draws again: ${said.trim().slice(0, 160)}`, (error) => `still not: ${error.message.slice(0, 300)}`)
      const first = await next()
      say(`${where}: the next drawing`, first)
      journal(12)
      notes()
      if (first.startsWith('still not') && again) {
        await again()
        say(`${where}: and in a new window`, await next())
        notes()
      }
      continue
    }
    say(`${where}: ${name}.png by the small model. Memory: ${memory()}`)
    const watch = setInterval(() => say('  ', memory()), 30_000)
    const foot = footprints()
    const looks = setTimeout(() => shot(`${where}-${name}-at-work`), 45_000)
    const rest = watchPages((what) => what === 'WebContent' && setTimeout(() => given('its page had ended'), 15_000))
    try {
      const answer = await (ext === 'svg' ? tool('svg__trace', { picture: `${name}.png`, by: 'model', as: 'results', look: false }, 1800) : tool('imagine__draw', { words: `A ${name} on a wooden table, in the light of a window`, width: 512, height: 512, seed: 7, engine: 'bonsai' }, 1800))
      say(`${where}: ${name} after ${((Date.now() - since) / 1000).toFixed(1)} s:`, answer.trim().slice(0, 1500))
    } catch (error) {
      failed = true
      say(`${where}: ${name} FAILED after ${((Date.now() - since) / 1000).toFixed(1)} s: ${error.message}`)
    }
    clearInterval(watch)
    foot()
    clearTimeout(looks)
    rest()
    await wait(2500)
    notes()
    await shot(`${where}-${name}`)
  }
}

const parts = {
  async window() {
    let child
    const opened = async () => {
      openApp() // it ends with its last window
      child = spawn(`${bin}-window`, ['--state', join(box, 'window'), '--ready-file', join(box, 'ready')], { env, stdio: ['pipe', 'inherit', 'inherit'] })
      child.stdin.end(`${link}#/extensions/${ext}/${PAGE}\n`)
      say('own window: up', !!(await until(() => existsSync(join(box, 'ready')), 40)))
      await wait(4000)
    }
    await opened()
    await draw('window', screen, async () => {
      child.kill()
      await wait(4000)
      rmSync(join(box, 'ready'), { force: true })
      await opened()
      await until(async () => await tool(QUICK, {}, 30).then(() => true, () => false), 60, 2000)
    })
    child.kill()
    await wait(1500)
  },
  async chrome() {
    const { chromium } = createRequire(join(root, 'dash/web/package.json'))('playwright-core')
    const browser = await chromium.launch(mac ? { channel: 'chrome', headless: false } : { executablePath: '/opt/pw-browsers/chromium', args: ['--enable-unsafe-webgpu', '--use-webgpu-adapter=swiftshader', '--ignore-gpu-blocklist'] })
    const tab = await browser.newPage({ viewport: { width: 1400, height: 860 } })
    tab.on('console', (message) => ['error', 'warning'].includes(message.type()) && !message.text().includes('Permissions-Policy') && say('console:', message.text().slice(0, 500)))
    await tab.goto(`${link}#/extensions/${ext}/${PAGE}`)
    await wait(4000)
    await draw('chrome', async (name) => {
      const file = join(dirs.pictures, `${name}.png`)
      await tab.screenshot({ path: file })
      picture(name, file)
    })
    await browser.close()
  },
  async safari() {
    const port = await new Promise((done) => {
      const server = createServer().listen(0, '127.0.0.1', () => {
        const { port } = server.address()
        server.close(() => done(port))
      })
    })
    const driver = spawn('safaridriver', ['-p', String(port)], { stdio: 'ignore' })
    const call = async (method, path, body) => {
      const { value } = await (await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })).json()
      if (value?.error) throw new Error(`${method} ${path.replace(/^\/session\/[^/]+/, '')}: ${value.error}: ${value.message}`.slice(0, 400))
      return value
    }
    await until(() => call('GET', '/status').then(() => true, () => false), 20)
    const { sessionId, capabilities } = await call('POST', '/session', { capabilities: { alwaysMatch: { browserName: 'safari' } } })
    const s = `/session/${sessionId}`
    say('engine:', capabilities.browserName, capabilities.browserVersion, capabilities.platformName ?? '')
    await call('POST', `${s}/window/rect`, { width: 1440, height: 900 }).catch((error) => say(String(error)))
    await call('POST', `${s}/url`, { url: `${link}#/extensions/${ext}/${PAGE}` })
    await wait(6000)
    await draw('safari', async (name) => {
      screen(name)
    }).finally(() => call('DELETE', s).catch(() => {}))
    driver.kill()
  },
}
try {
  await parts[part]()
} catch (error) {
  say(`${part} stopped: ${error.stack?.slice(0, 900)}`)
}
notes()
// What was drawn, whole.
const drawn = spawnSync('sh', ['-c', `find '${dirs.state}' -name '*.json' -path '*svg*' -size +1k | head -20`], { encoding: 'utf8' }).stdout.split('\n').filter(Boolean)
for (const file of drawn) {
  const found = [...readFileSync(file, 'utf8').matchAll(/<svg.*?<\/svg>/gs)].map(([text]) => text.replace(/\\"/g, '"').replace(/\\n/g, '\n'))
  for (const text of found.slice(0, 6)) console.log(`DRAWN ${text.length} ${text.slice(0, 6000)}`)
}
spawnSync(bin, ['stop'], { env })
// Why a program of the browser ended, as the computer wrote it down.
if (mac) {
  // A report has a dot in front of its name for as long as it is being written.
  const folder = join(process.env.HOME, 'Library/Logs/DiagnosticReports')
  const names = () => run('sh', ['-c', `ls -A '${folder}' 2>/dev/null; true`]).split('\n').filter((name) => name.includes('com.apple.WebKit'))
  await wait(4000)
  if (failed) await until(() => names().some((name) => !name.startsWith('.')) && !names().some((name) => name.startsWith('.')), 170, 2000)
  say('reports:', names().join(' '))
  for (const folder of [join(process.env.HOME, 'Library/Logs/DiagnosticReports'), '/Library/Logs/DiagnosticReports']) {
    const { stdout } = spawnSync('sudo', ['ls', '-t', folder], { encoding: 'utf8' })
    for (const name of stdout.split('\n').filter((one) => /WebKit|Safari|forge|Chrome|Jetsam|GPU/i.test(one)).slice(0, 6)) {
      const text = spawnSync('sudo', ['cat', join(folder, name)], { encoding: 'utf8', maxBuffer: 1 << 27 }).stdout
      console.log(`REPORT ${folder}/${name} ${text.length}`)
      try {
        const report = JSON.parse(text.slice(text.indexOf('\n') + 1))
        const { procName, uptime, exception, termination, asi, faultingThread, threads, usedImages, largestProcess, memoryStatus, processes, vmSummary } = report
        console.log('  ', JSON.stringify({ procName, uptime, exception, termination, asi, largestProcess }).slice(0, 1500))
        if (vmSummary) console.log('  ', vmSummary.split('\n').slice(0, 14).join(' / ').slice(0, 900))
        if (threads) {
          const { frames, name: thread, queue } = threads[faultingThread] ?? {}
          console.log(`   thread ${faultingThread} ${thread ?? ''} ${queue ?? ''}`)
          for (const { symbol, symbolLocation, imageIndex, imageOffset } of (frames ?? []).slice(0, 45)) console.log(`     ${usedImages[imageIndex]?.name ?? '?'} ${symbol ?? imageOffset} ${symbolLocation ?? ''}`)
        }
        if (processes) for (const one of processes.filter(({ reason }) => reason).slice(0, 8)) console.log('  ', JSON.stringify(one).slice(0, 400))
        if (memoryStatus) console.log('  ', JSON.stringify(memoryStatus).slice(0, 600))
      } catch (error) {
        console.log('  ', String(error), text.slice(0, 700))
        const at = text.indexOf('"exception"')
        for (const line of text.slice(at, at + 9000).split('\n')) console.log('  %', line.slice(0, 600))
      }
    }
  }
}
say('done')
process.exit(0)
