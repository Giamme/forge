// run.mjs OUT PART…: what this machine's windows can do for an extension. Parts: window (forge's own), webkit (Safari on a
// Mac, WebKitGTK here), chrome, and draw (Imagine's own model in Chrome).
import { spawn, spawnSync } from 'node:child_process'
import { chmodSync, existsSync, mkdirSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createRequire } from 'node:module'
import { createServer } from 'node:net'
import { totalmem, tmpdir } from 'node:os'
import { delimiter, dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const mac = process.platform === 'darwin'
const here = dirname(fileURLToPath(import.meta.url))
const root = resolve(process.env.ROOT ?? process.cwd())
const [out, ...parts] = process.argv.slice(2)
const bin = join(root, 'dash/bin/forge-dash')
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const began = Date.now()
const say = (...words) => console.log(`[${((Date.now() - began) / 1000).toFixed(1).padStart(6)}s]`, ...words.map((one) => (typeof one === 'string' ? one : JSON.stringify(one))))
const until = async (ask, seconds = 10, every = 250) => {
  for (const end = Date.now() + seconds * 1000; ; await wait(every)) {
    const answer = await ask()
    if (answer || Date.now() > end) return answer
  }
}

const box = resolve(out)
const dirs = Object.fromEntries(['home', 'config', 'state', 'data', 'cache', 'runs', 'bin', 'shop', 'pictures'].map((name) => [name, join(box, name)]))
for (const dir of Object.values(dirs)) mkdirSync(dir, { recursive: true })
const env = { ...process.env, XDG_CONFIG_HOME: dirs.config, XDG_STATE_HOME: dirs.state, XDG_DATA_HOME: dirs.data, XDG_CACHE_HOME: dirs.cache, PATH: `${dirs.bin}${delimiter}${process.env.PATH}`,
  FORGE_RUN_REGISTRY: 'on', FORGE_DASH_FORGE: root, FORGE_DASH_PORT: '0', FORGE_DASH_EXTENSIONS_INDEX: join(box, 'index.json') }
for (const name of ['FORGE_DASH_TOKEN', 'FORGE_UI_TOKEN', 'FORGE_DASH_BROWSER', 'FORGE_DASH_READONLY', 'FORGE_DASH_BIN']) delete env[name]
const run = (program, args, options) => {
  const { status, stdout, stderr, error } = spawnSync(program, args, { env, encoding: 'utf8', timeout: 660_000, maxBuffer: 1 << 26, ...options })
  if (status !== 0) throw new Error(`${program} ${args.slice(0, 4).join(' ')}: ${error ?? `${stdout}\n${stderr}`}`.slice(0, 900))
  return stdout
}
const runDirs = run('python3', ['-I', join(root, 'ui/tools/demo_runs.py'), dirs.runs, '--runs', '3']).split('\n').filter(Boolean)
mkdirSync(join(dirs.config, 'forge/runs'), { recursive: true })
writeFileSync(join(dirs.config, 'forge/runs/e2e.txt'), `${runDirs.join('\n')}\n`)
writeFileSync(join(runDirs[0], 'repo'), `${dirs.shop}\n`)
writeFileSync(join(runDirs[0], 'repo.identity'), JSON.stringify({ root: dirs.shop, branch: 'fix/login' }))
mkdirSync(join(dirs.config, 'forge/dash'), { recursive: true })
writeFileSync(join(dirs.config, 'forge/dash/prefs.json'), JSON.stringify({ 'harnesses.checks': 'off', 'setup.done': true, 'terminal.shell': '/bin/sh' }))
for (const name of ['claude', 'codex', 'gh']) {
  writeFileSync(join(dirs.bin, name), '#!/bin/sh\necho "0.0.0 (the probe)"\n')
  chmodSync(join(dirs.bin, name), 0o755)
}
if (process.env.SEED) {
  mkdirSync(join(dirs.data, 'forge'))
  spawnSync('cp', ['-r', process.env.SEED, join(dirs.data, 'forge')])
}
const kept = (id) => join(dirs.state, 'forge/dash/extensions', id, 'store.json')
mkdirSync(dirname(kept('speak')), { recursive: true })
writeFileSync(kept('speak'), JSON.stringify({ aloud: { ended: true, needs: true, ai: true, voice: 'd03' } }))

const link = run(bin, ['open', '--no-browser'], { cwd: root }).match(/http:\/\/127\.0\.0\.1:\d+\/\?token=\S+/)?.[0]
if (!link) throw new Error('no link')
const app = async (method, path, body) => {
  const headers = { 'X-Forge-Dash-Token': new URL(link).searchParams.get('token'), 'Content-Type': 'application/json' }
  const answer = await fetch(new URL(link).origin + path, { method, headers, body: body && JSON.stringify(body) })
  return answer.json().catch(() => ({ status: answer.status }))
}
for (const folder of [join(here, 'ext'), join(root, 'dash/extensions/speak'), join(root, 'dash/extensions/imagine')]) run(bin, ['ext', 'add', folder])
const allow = async () => {
  const all = (await app('GET', '/app/extensions')).extensions
  for (const { key, digest, state } of all) if (state === 'consent' || state === 'changed' || key.startsWith('built-in:')) await app('POST', '/app/extensions/allow', { key, digest })
  return (await app('GET', '/app/extensions')).extensions
}
const extensions = await allow()
say('extensions:', extensions.map(({ id, state }) => `${id} ${state}`).join(', '))
const project = await until(async () => (await app('GET', '/api/projects')).projects?.find((one) => one.root === dirs.shop || one.root.endsWith(dirs.shop))?.id, 20)
await app('PUT', '/app/prefs/projects.picked', project)
const model = async (id, name, seconds) => {
  const { key } = extensions.find((one) => one.id === id)
  const state = async () => (await app('GET', '/app/extensions/models')).models.find((one) => one.id === name || one.model === name)
  const first = await state()
  if (first?.state === 'ready') return first
  say(`fetching ${id}/${name}`)
  await app('POST', '/app/extensions/models', { key, model: name, do: 'get' })
  let last
  await until(async () => ['ready', 'failed', 'wrong'].includes((last = await state())?.state), seconds, 1000)
  say(`${id}/${name} is ${last?.state}`, last?.error ?? '')
  return last
}

// --- What the probe found
let before = {}
const facts = () => {
  try {
    return JSON.parse(readFileSync(kept('zz-probe'), 'utf8'))
  } catch {
    return {}
  }
}
// seen waits for what the probe's two pages have found since a moment.
async function seen(since, seconds = 60) {
  let all
  const whole = (one) => one && one.at >= since - 1000 && one.tries
  await until(() => ((all = facts()), whole(all.page) && whole(all.background)), seconds)
  return all
}
function tell(part, all, since) {
  for (const where of ['page', 'background']) {
    const one = all[where]
    if (!one || one.at < since - 1000) {
      say(`${part} ${where}: nothing`)
      continue
    }
    const { tries, ...rest } = one
    const other = before[part]
    const only = Object.fromEntries(Object.entries(rest).filter(([key, value]) => !other || JSON.stringify(other[key]) !== JSON.stringify(value)))
    before[part] ??= rest
    say(`${part} ${where}:`, only)
  }
}
const line = (tries, marks) =>
  (tries ?? []).map((one) => {
    const mark = marks.filter(([, at]) => at <= one.at).at(-1)
    return `${mark ? `${mark[0]}+${((one.at - mark[1]) / 1000).toFixed(1)}` : 'before'} ${[one.fresh, one.pooled].map((x) => (x === 'heard' ? 'heard' : String(x).split(':')[0])).join('/')}/${one.context}${one.active ? ' (pressed)' : ''}`
  })
// tool calls one of an extension's tools. It must not hold this process up: Playwright lets each worker of a page start.
const tool = (name, fields, seconds) =>
  new Promise((done, failed) => {
    const child = spawn(bin, ['ext', 'call', name, '--fields', JSON.stringify(fields), '--by', 'Probe'], { env })
    let said = ''
    const over = setTimeout(() => (child.kill(), failed(new Error(`no answer in ${seconds} s: ${said}`))), seconds * 1000)
    for (const stream of [child.stdout, child.stderr]) stream.on('data', (data) => (said += data))
    child.on('close', (code) => (clearTimeout(over), code ? failed(new Error(said.slice(0, 800))) : done(said)))
  })
const aloud = async (words) => {
  const since = Date.now()
  const how = await tool('speak__tell', { text: words }, 60).catch((error) => error.message)
  return `${((Date.now() - since) / 1000).toFixed(1)} s: ${how.trim().slice(0, 300)}`
}
// picture prints one as text, small: the log is what comes back from here.
function picture(name, file, width = 1100) {
  if (!process.env.PICTURES || !existsSync(file)) return
  const small = join(dirs.pictures, `${name}.small.jpg`)
  const { status } = mac
    ? spawnSync('sips', ['-Z', String(width), '-s', 'format', 'jpeg', '-s', 'formatOptions', '45', file, '--out', small])
    : spawnSync('convert', [file, '-resize', `${width}x${width}>`, '-quality', '45', small])
  if (status !== 0) return say(`no small ${name}`)
  const text = readFileSync(small).toString('base64')
  console.log(`PICTURE ${name} ${text.length}`)
  for (let i = 0; i < text.length; i += 8000) console.log(`P>${name}>${text.slice(i, i + 8000)}`)
}

const page = '#/extensions/zz-probe/probe'

async function ownWindow(draws) {
  const since = Date.now()
  const child = spawn(`${bin}-window`, ['--state', join(box, 'window'), '--ready-file', join(box, 'ready')], { env, stdio: ['pipe', 'inherit', 'inherit'] })
  child.stdin.end(`${link}${page}\n`)
  const up = await until(() => existsSync(join(box, 'ready')), 40)
  say('own window: up', !!up)
  if (draws) {
    const all = await seen(since)
    if (!all.background?.graphics?.compute?.right) return say('own window: no graphics card for a model', all.background?.graphics), child.kill()
    await paint('own window', 420)
    spawnSync('screencapture', ['-x', join(dirs.pictures, 'own-draw.png')])
    picture('own-draw', join(dirs.pictures, 'own-draw.png'))
    child.kill()
    return wait(1500)
  }
  tell('own window', await seen(since), since)
  await wait(6000)
  const all = facts()
  say('own window, nobody pressed anything: a new element / one of sound.js / AudioContext')
  say('  page', line(all.page?.tries, []))
  say('  background', line(all.background?.tries, []))
  say('  an AI tells something:', await aloud('The tests are green, and the change is ready for you to look at.'))
  if (!mac) {
    spawnSync('xdotool', ['mousemove', '800', '560', 'click', '1'])
    await wait(700)
    say('  and after a click in the window:', await aloud('The tests are green, and the change is ready for you to look at.'))
  }
  if (mac) spawnSync('screencapture', ['-x', join(dirs.pictures, 'own.png')])
  else spawnSync('import', ['-window', 'root', join(dirs.pictures, 'own.png')])
  picture('own', join(dirs.pictures, 'own.png'))
  child.kill()
  await wait(1500)
}

const FIND = `const [text, css] = args; const seen = (e) => { const r = e.getBoundingClientRect(); return r.width > 0 && r.height > 0 && e.checkVisibility() }
  const all = []; const walk = (root) => { for (const e of root.querySelectorAll('*')) { if (e.shadowRoot) walk(e.shadowRoot); if (e.matches(css) && seen(e)) all.push(e) } }; walk(document)
  const name = (e) => (e.getAttribute('aria-label') ?? e.innerText ?? e.textContent ?? '').replace(/\\s+/g, ' ').trim()
  const e = text ? all.find((e) => name(e) === text) ?? all.find((e) => name(e).startsWith(text)) : all[0]; if (!e) return null
  e.scrollIntoView({ block: 'nearest' }); await new Promise((d) => setTimeout(d, 60)); const r = e.getBoundingClientRect(); return [r.x + r.width / 2, r.y + r.height / 2]`
const LARGEST = `[...document.querySelectorAll('[data-slot=extension-frame]')].filter((e) => e.getBoundingClientRect().width > 0).sort((a, b) => b.getBoundingClientRect().width - a.getBoundingClientRect().width)[0]`

async function webkit() {
  const port = await new Promise((done) => {
    const server = createServer().listen(0, '127.0.0.1', () => {
      const { port } = server.address()
      server.close(() => done(port))
    })
  })
  const driver = mac
    ? spawn('safaridriver', ['-p', String(port)], { stdio: 'ignore' })
    : spawn('WebKitWebDriver', [`--port=${port}`], { stdio: 'ignore', env: { ...process.env, GDK_BACKEND: 'x11', LIBGL_ALWAYS_SOFTWARE: '1', WEBKIT_DISABLE_SANDBOX_THIS_IS_DANGEROUS: '1' } })
  const call = async (method, path, body) => {
    const { value } = await (await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })).json()
    if (value?.error) throw new Error(`${method} ${path.replace(/^\/session\/[^/]+/, '')}: ${value.error}: ${value.message}`.slice(0, 400))
    return value
  }
  await until(() => call('GET', '/status').then(() => true, () => false), 20)
  const { sessionId, capabilities } = await call('POST', '/session', { capabilities: { alwaysMatch: mac ? { browserName: 'safari' } : { 'webkitgtk:browserOptions': { binary: '/usr/lib/x86_64-linux-gnu/webkit2gtk-4.1/MiniBrowser', args: ['--automation'] } } } })
  const s = `/session/${sessionId}`
  try {
    say('engine:', capabilities.browserName, capabilities.browserVersion, capabilities.platformName ?? '')
    await call('POST', `${s}/timeouts`, { script: 60000 })
    await call('POST', `${s}/window/rect`, { width: 1440, height: 940 }).catch((error) => say(String(error)))
    const script = async (body, ...args) => {
      const { v, e } = await call('POST', `${s}/execute/async`, { script: `const done = arguments[arguments.length - 1], args = [...arguments].slice(0, -1);
        (async () => { ${body} })().then((v) => done({ v }), (e) => done({ e: String(e && e.stack || e).slice(0, 600) }))`, args })
      if (e) throw new Error(e)
      return v
    }
    const frame = async (ask) => {
      await call('POST', `${s}/frame`, { id: await call('POST', `${s}/execute/sync`, { script: `return ${LARGEST}`, args: [] }) })
      try {
        return await ask()
      } finally {
        await call('POST', `${s}/frame`, { id: null })
      }
    }
    const click = async (x, y) => {
      const at = Date.now()
      await call('POST', `${s}/actions`, { actions: [{ type: 'pointer', id: 'mouse', parameters: { pointerType: 'mouse' }, actions: [{ type: 'pointerMove', duration: 40, x: Math.round(x), y: Math.round(y), origin: 'viewport' }, { type: 'pointerDown', button: 0 }, { type: 'pause', duration: 30 }, { type: 'pointerUp', button: 0 }] }] })
      return at
    }
    const keys = (words) => call('POST', `${s}/actions`, { actions: [{ type: 'key', id: 'keyboard', actions: [...words].flatMap((value) => [{ type: 'keyDown', value }, { type: 'keyUp', value }]) }] })
    const press = async (text, css, inside = false) => {
      let spot = await until(() => (inside ? frame(() => script(FIND, text, css)) : script(FIND, text, css)), 12)
      if (!spot) throw new Error(`nothing to press: ${text} ${css}`)
      if (inside) {
        const [x, y, zoom] = await script(`const f = ${LARGEST}, r = f.getBoundingClientRect(); return [r.x, r.y, r.width / f.clientWidth]`)
        spot = [x + spot[0] * zoom, y + spot[1] * zoom]
      }
      return click(...spot)
    }
    const shot = async (name) => {
      writeFileSync(join(dirs.pictures, `${name}.png`), Buffer.from(await call('GET', `${s}/screenshot`), 'base64'))
      picture(name, join(dirs.pictures, `${name}.png`))
    }
    const since = Date.now()
    await call('POST', `${s}/url`, { url: `${link}${page}` })
    if (!(await until(() => script(`return !!document.querySelector('[data-slot=page-header]')`).catch(() => false), 40))) throw new Error('the app did not start')
    const name = mac ? 'Safari' : 'WebKitGTK'
    // The app's own page tries the same: could it lend an extension a sound?
    await script(`const rate = 24000, n = 6000, b = new DataView(new ArrayBuffer(44 + n * 2)); const t = (at, w) => [...w].forEach((c, i) => b.setUint8(at + i, c.charCodeAt(0)))
      t(0, 'RIFF'); b.setUint32(4, 36 + n * 2, true); t(8, 'WAVEfmt '); b.setUint32(16, 16, true); b.setUint16(20, 1, true); b.setUint16(22, 1, true); b.setUint32(24, rate, true); b.setUint32(28, rate * 2, true); b.setUint16(32, 2, true); b.setUint16(34, 16, true); t(36, 'data'); b.setUint32(40, n * 2, true)
      for (let i = 0; i < n; i++) b.setInt16(44 + i * 2, 120 * Math.sin(i / 8), true)
      const address = URL.createObjectURL(new Blob([b], { type: 'audio/wav' })), pool = new Audio(); let loaded = false
      for (const kind of ['click', 'keydown']) document.addEventListener(kind, () => { if (!loaded) { loaded = true; pool.load() } }, true)
      const heard = async (element) => { element.src = address; const over = new Promise((d) => (element.onended = () => d('heard'))); try { await Promise.race([element.play(), new Promise((_, no) => setTimeout(() => no(new Error('no answer')), 3000))]) } catch (e) { return e.name + ': ' + e.message } return Promise.race([over, new Promise((d) => setTimeout(() => d('never over'), 3000))]) }
      let lent; const own = () => { lent ??= new AudioContext(); if (lent.state !== 'running') lent.resume().catch(() => {}) }
      for (const kind of ['click', 'keydown']) document.addEventListener(kind, own, true)
      const lend = async () => { if (!lent) return 'no press yet'; await Promise.race([lent.resume(), new Promise((d) => setTimeout(d, 1000))]); if (lent.state !== 'running') return lent.state
        const sound = await lent.decodeAudioData(b.buffer.slice(0)), node = new AudioBufferSourceNode(lent, { buffer: sound }); node.connect(lent.destination); const over = new Promise((d) => (node.onended = () => d('heard'))); node.start()
        const how = await Promise.race([over, new Promise((d) => setTimeout(() => d('never over'), 3000))]); await lent.suspend(); return how }
      window.tries = []
      setTimeout(() => setInterval(async () => { const at = Date.now(); const c = new AudioContext(); await new Promise((d) => setTimeout(d, 150)); const context = c.state; c.close(); const lending = await lend().catch(String); window.tries.push({ at, fresh: await heard(new Audio()), pooled: lending, context, active: navigator.userActivation?.hasBeenActive }) }, 2500), 100)`)
    const first = await seen(since)
    tell(name, first, since)
    await wait(6000)
    const marks = []
    const told = [['before any press', await aloud('Nobody has pressed anything yet.')]]
    // A press beside the frame, in the app's own page: its header has room without a key.
    marks.push(['app', await press('', '[data-slot=page-header]')])
    await wait(9000)
    told.push(['after a press in the app', await aloud('Somebody has pressed something in the app.')])
    marks.push(['frame', await press('Press', '#press', true)])
    await wait(9000)
    told.push(['after a press in the extension', await aloud('Somebody has pressed something in the extension.')])
    const all = facts()
    say(`${name}: a new element / one of sound.js / AudioContext, seconds after the last press`)
    say('  the app’s page (the second is an AudioContext that was let on at a press)', line(await script('return window.tries'), marks))
    say('  extension’s page', line(all.page?.tries, marks))
    say('  its background page', line(all.background?.tries, marks))
    for (const [when, how] of told) say(`  an AI tells something ${when}: ${how}`)
    await shot('webkit-probe')
    const notices = () => script(`return [...document.querySelectorAll('[data-slot^=toast], [role=status], [role=alert]')].map((e) => e.innerText.replace(/\\s+/g, ' ').trim()).filter(Boolean).slice(0, 6)`)
    // Speak, as a person has it: words, Play.
    try {
      await script('location.hash = args[0]', '#/extensions/speak/speak')
      await wait(2500)
      await press('What should be said', '.words', true)
      await keys('Good morning. This is Speak in Safari, on a Mac.')
      await press('Play', 'button.fd-key', true)
      const states = []
      const until60 = Date.now() + 60_000
      while (Date.now() < until60) {
        const now = await frame(() => script(`return [...document.querySelectorAll('button.fd-key')].filter((e) => e.checkVisibility()).map((e) => (e.getAttribute('aria-label') ?? e.innerText).trim()).slice(0, 4).join(', ')`))
        if (states.at(-1)?.[1] !== now) states.push([((Date.now() - began) / 1000).toFixed(1), now])
        if (states.length > 2 && now.endsWith('Play')) break
        await wait(250)
      }
      say(`${name}, Speak’s Play:`, states, 'notices:', await notices())
      await shot('webkit-speak')
    } catch (error) {
      say(`${name}, Speak: ${error.message}`)
    }
    for (const id of ['imagine', 'svg', 'design', 'architecture', 'github', 'ci']) {
      try {
        const folder = join(root, id === 'imagine' ? 'dash/extensions' : 'dash/internal/extensions/builtin', id, 'forge-extension.json')
        const panel = JSON.parse(readFileSync(folder, 'utf8')).panels.find(({ role }) => role === 'main').id
        await script('location.hash = args[0]', `#/extensions/${id}/${panel}`)
        await wait(3500)
        const words = await frame(() => script('return document.body.innerText.replace(/\\s+/g, " ").trim().slice(0, 160)'))
        say(`${name}, ${id}:`, words, await notices())
        await shot(`webkit-${id}`)
      } catch (error) {
        say(`${name}, ${id}: ${error.message}`)
      }
    }
  } finally {
    await call('DELETE', s).catch(() => {})
    driver.kill()
  }
}

async function chrome(draw) {
  const { chromium } = createRequire(join(root, 'dash/web/package.json'))('playwright-core')
  const browser = await chromium.launch(mac ? { channel: 'chrome', headless: false, args: ['--enable-logging=stderr'] } : { executablePath: '/usr/bin/google-chrome', args: ['--no-proxy-server', ...(process.env.CHROME_ARGS?.split(' ') ?? [])] })
  try {
    const tab = await browser.newPage({ viewport: { width: 1400, height: 860 } })
    const errors = []
    tab.on('console', (message) => {
      if (message.text().startsWith('PROBE')) say(message.text().slice(0, 500))
      else if (message.type() === 'error') errors.push(message.text().slice(0, 300))
    })
    const since = Date.now()
    await tab.goto(`${link}${page}`)
    tell('Chrome', await seen(since), since)
    await wait(3000)
    const at = Date.now()
    await tab.locator('[data-slot=page-header]').click()
    await wait(4000)
    const all = facts()
    say('Chrome: a new element / one of sound.js / AudioContext')
    say('  extension’s page', line(all.page?.tries, [['app', at]]))
    say('  its background page', line(all.background?.tries, [['app', at]]))
    say('  an AI tells something:', await aloud('This is Chrome.'))
    if (draw) {
      await tab.evaluate(() => (location.hash = '#/extensions/imagine/imagine'))
      await wait(2500)
      // How long the app's own page got no picture while the card was at work.
      await tab.evaluate(() => {
        window.gaps = []
        let last = performance.now()
        const tick = () => {
          const now = performance.now()
          if (now - last > 100) window.gaps.push(Math.round(now - last))
          last = now
          requestAnimationFrame(tick)
        }
        requestAnimationFrame(tick)
      })
      await paint('Chrome', 420, async () => {
        const gaps = await tab.evaluate(() => window.gaps.splice(0))
        say(`  the app's page: ${gaps.length} times over 100 ms without a picture, the longest ${gaps.toSorted((a, b) => b - a).slice(0, 8).join(', ')} ms`)
      })
      await tab.screenshot({ path: join(dirs.pictures, 'chrome-imagine.png') })
      picture('chrome-imagine', join(dirs.pictures, 'chrome-imagine.png'))
    }
    if (errors.length) say('Chrome’s errors:', errors.slice(0, 12))
  } finally {
    await browser.close()
  }
}

// paint has Imagine draw with its own model: the first time it meets a graphics card.
async function paint(where, seconds, after = async () => {}) {
  if (process.env.FAKE_MODEL === undefined && (await model('imagine', 'bonsai-image', 500))?.state !== 'ready') return
  const memory = () => (mac ? run('sh', ['-c', 'sysctl -n vm.swapusage; memory_pressure -Q 2>/dev/null | tail -1; ps -axo rss,comm | sort -rn | head -4']).replace(/\s*\n\s*/g, ' | ').slice(0, 600) : '')
  say(`${where}: what can draw:`, (await tool('imagine__engines', {}, 60).catch(String)).toString().trim().slice(0, 700))
  say('memory before:', memory())
  const kettle = 'A red enamel kettle on a wooden table, morning light, plain wall'
  const lighthouse = 'A lighthouse on a cliff above a calm sea, flat illustration, three colours'
  const canal = 'Paper lanterns over a quiet canal at dusk, wide view, room above for a headline'
  for (const [width, height, words, seed] of [[512, 512, kettle, 7], [768, 512, lighthouse, 7], [768, 512, lighthouse, 8], [1024, 768, canal, 7], [1024, 1024, canal, 7]]) {
    const since = Date.now()
    try {
      const answer = await tool('imagine__draw', { words, width, height, count: 1, seed }, seconds)
      say(`${where}: Imagine drew ${width} × ${height} in ${((Date.now() - since) / 1000).toFixed(1)} s:`, answer.trim().slice(0, 900))
      const file = answer.match(/\S*forge-dash-picture-\S+\.(?:jpg|png)/)?.[0]
      if (file) picture(`${where.replace(' ', '-')}-${width}x${height}-${seed}`, file, 900)
    } catch (error) {
      say(`${where}: Imagine, ${width} × ${height}, after ${((Date.now() - since) / 1000).toFixed(1)} s: ${error.message}`)
    }
    await after()
    say('memory after:', memory())
    if (Date.now() - since > 400_000) break
  }
}

say(`${process.platform} ${process.arch}, ${Math.round(totalmem() / 2 ** 30)} GB, temporary files in ${tmpdir()}, folders ${readdirSync(root).length}`)
if (process.env.VOICES !== 'no') await model('speak', 'kale', 240)
for (const part of parts) {
  say(`=== ${part}`)
  try {
    await { window: () => ownWindow(false), windowdraw: () => ownWindow(true), webkit, chrome: () => chrome(false), draw: () => chrome(true) }[part]()
  } catch (error) {
    say(`${part} stopped: ${error.stack?.slice(0, 700)}`)
  }
}
spawnSync(bin, ['stop'], { env })
say('done')
process.exit(0)
