// gl.mjs LINK-FILE OUT RUN-KEY: the 3D views in the browser that has the window's engine (Safari on a Mac), asked what its
// graphics say: a plain drawing first, then a run's map and the cloud of all runs. The link is never printed.
import { spawn } from 'node:child_process'
import { existsSync, readFileSync, readdirSync, writeFileSync } from 'node:fs'
import { createServer } from 'node:net'
import { join } from 'node:path'

const [, , linkFile, out, key] = process.argv
const link = readFileSync(linkFile, 'utf8').trim().replace(/#.*$/, '')
const mac = process.platform === 'darwin'
const wait = (ms) => new Promise((done) => setTimeout(done, ms))
const say = (name, what) => console.log(`  ${name}: ${JSON.stringify(what).replace(/token=[\w-]*/g, 'token=…')}`)

const port = await new Promise((done) => {
  const server = createServer().listen(0, '127.0.0.1', () => {
    const { port } = server.address()
    server.close(() => done(port))
  })
})
const driver = mac
  ? spawn('safaridriver', ['-p', String(port)], { stdio: 'ignore' })
  : spawn('WebKitWebDriver', [`--port=${port}`], { stdio: 'ignore', env: { ...process.env, GDK_BACKEND: 'x11', LIBGL_ALWAYS_SOFTWARE: '1' } })
const call = async (method, path, body) => {
  const answer = await fetch(`http://127.0.0.1:${port}${path}`, { method, headers: { 'Content-Type': 'application/json' }, body: body && JSON.stringify(body) })
  const { value } = await answer.json()
  if (value?.error) throw new Error(`${path.replace(/^\/session\/[^/]+/, '')}: ${value.error}: ${value.message}`.slice(0, 600).replace(/token=[\w-]*/g, 'token=…'))
  return value
}
for (let n = 0; n < 100; n++) {
  if (await call('GET', '/status').then(() => true, () => false)) break
  await wait(100)
}
const libraries = mac ? [] : readdirSync('/usr/lib', { withFileTypes: true }).filter((one) => one.isDirectory() && one.name.endsWith('-linux-gnu'))
const browser = libraries.map((one) => join('/usr/lib', one.name, 'webkit2gtk-4.1', 'MiniBrowser')).find(existsSync)
const session = () => call('POST', '/session', { capabilities: { alwaysMatch: mac ? { browserName: 'safari' } : { 'webkitgtk:browserOptions': { binary: browser, args: ['--automation'] } } } })
const { sessionId, capabilities } = await session().catch(session).catch(session)
const at = `/session/${sessionId}`
const script = (body, ...args) => call('POST', `${at}/execute/sync`, { script: body, args })
const later = (body, ...args) => call('POST', `${at}/execute/async`, { script: body, args })
const picture = async (name) => {
  writeFileSync(join(out, `${name}.png`), Buffer.from(await call('GET', `${at}/screenshot`), 'base64'))
  console.log(`  picture ${name}`)
}

// What the page's typefaces say, and which of the ways to wait for them comes to an end.
const FACES = `
  const done = arguments[arguments.length - 1], began = performance.now(), told = {}
  const race = (name, promise) => Promise.race([Promise.resolve().then(promise).then((l) => 'came: ' + (Array.isArray(l) ? l.map((f) => f.family + ' ' + f.status).join(', ') : l?.family ? l.family + ' ' + l.status : typeof l), (e) => 'refused: ' + e), new Promise((r) => setTimeout(r, 2500, 'HANGS'))]).then((answer) => { told[name] = answer + ' at ' + Math.round(performance.now() - began) })
  const style = getComputedStyle(document.documentElement), sans = style.getPropertyValue('--fd-font-sans'), mono = style.getPropertyValue('--fd-font-mono')
  told.lists = [sans, mono]
  told.status = document.fonts.status; told.size = document.fonts.size
  told.faces = [...document.fonts].map((f) => [f.family, f.weight, f.display, f.unicodeRange, f.status].join(' '))
  told.checks = ['600 12px Inter', '600 12px "JetBrains Mono"', '600 12px ' + sans, '600 12px ' + mono].map((q) => document.fonts.check(q))
  told.paint = performance.getEntriesByType('paint').map((e) => [e.name, Math.round(e.startTime)])
  told.stage = [document.querySelectorAll('[data-slot=stage]').length, document.querySelectorAll('.forge-stage').length, JSON.stringify(document.querySelector('[data-slot=stage]')?.getBoundingClientRect() ?? null)]
  told.fetched = performance.getEntriesByType('resource').filter((r) => /woff|stage|scene|three|model|icons/i.test(r.name)).map((r) => [r.name.replace(/.*\\//, '').replace(/\\?.*/, ''), Math.round(r.startTime), Math.round(r.responseEnd)].join(' '))
  Promise.all([
    race('sans alone', () => document.fonts.load('600 12px Inter')), race('mono alone', () => document.fonts.load('600 12px "JetBrains Mono"')),
    race('sans 400', () => document.fonts.load('400 13px Inter')), race('mono 400', () => document.fonts.load('400 13px "JetBrains Mono"')), race('d-din', () => document.fonts.load('700 12px "D-DIN Condensed"')),
    race('sans list', () => document.fonts.load('600 12px ' + sans)), race('mono list', () => document.fonts.load('600 12px ' + mono)),
    ...performance.getEntriesByType('resource').filter((r) => /(stage|runmodel|cloudmodel|icons|scene3d)-[^/]*\\.js/.test(r.name)).map((r) => race('code ' + r.name.replace(/.*\\//, ''), () => import(r.name).then((m) => Object.keys(m).length))),
    race('ready', () => document.fonts.ready), ...[...document.fonts].map((f) => race('face ' + f.family, () => f.load())),
  ]).then(() => done(told))`

// The plain drawing: straight on the canvas, then as the app's 3D engine does it, into a buffer of half floats with four
// samples, which is turned into a texture and drawn on the canvas.
const PLAIN = `
  const began = performance.now()
  const canvas = document.createElement('canvas'); canvas.width = canvas.height = 64
  const gl = canvas.getContext('webgl2', { antialias: true })
  if (!gl) return 'no webgl2'
  const info = gl.getExtension('WEBGL_debug_renderer_info')
  const told = {
    made: Math.round(performance.now() - began), renderer: gl.getParameter(info ? info.UNMASKED_RENDERER_WEBGL : gl.RENDERER), version: gl.getParameter(gl.VERSION),
    samples: gl.getParameter(gl.MAX_SAMPLES), half: !!gl.getExtension('EXT_color_buffer_half_float'), float: !!gl.getExtension('EXT_color_buffer_float'), attributes: gl.getContextAttributes(),
  }
  const program = (fragment) => {
    const p = gl.createProgram()
    for (const [kind, source] of [[gl.VERTEX_SHADER, '#version 300 es\\nin vec2 a; out vec2 uv; void main() { uv = a * .5 + .5; gl_Position = vec4(a, 0., 1.); }'], [gl.FRAGMENT_SHADER, '#version 300 es\\nprecision highp float; in vec2 uv; uniform sampler2D t; out vec4 c; void main() { ' + fragment + ' }']]) {
      const s = gl.createShader(kind); gl.shaderSource(s, source); gl.compileShader(s)
      if (!gl.getShaderParameter(s, gl.COMPILE_STATUS)) told.shader = gl.getShaderInfoLog(s)
      gl.attachShader(p, s)
    }
    gl.linkProgram(p)
    if (!gl.getProgramParameter(p, gl.LINK_STATUS)) told.link = gl.getProgramInfoLog(p)
    return p
  }
  const points = gl.createBuffer(); gl.bindBuffer(gl.ARRAY_BUFFER, points)
  gl.bufferData(gl.ARRAY_BUFFER, new Float32Array([-1, -1, 3, -1, -1, 3]), gl.STATIC_DRAW)
  const draw = (p) => { gl.useProgram(p); const a = gl.getAttribLocation(p, 'a'); gl.enableVertexAttribArray(a); gl.vertexAttribPointer(a, 2, gl.FLOAT, false, 0, 0); gl.drawArrays(gl.TRIANGLES, 0, 3) }
  const read = () => { const b = new Uint8Array(4); gl.readPixels(32, 32, 1, 1, gl.RGBA, gl.UNSIGNED_BYTE, b); return [...b] }
  const orange = program('c = vec4(1., .5, 0., 1.);'), copy = program('c = texture(t, uv);')
  gl.viewport(0, 0, 64, 64); gl.clearColor(0, 0, 0, 1); gl.clear(gl.COLOR_BUFFER_BIT); draw(orange)
  told.straight = read(); told.error1 = gl.getError()
  const texture = gl.createTexture(); gl.bindTexture(gl.TEXTURE_2D, texture)
  gl.texImage2D(gl.TEXTURE_2D, 0, gl.RGBA16F, 64, 64, 0, gl.RGBA, gl.HALF_FLOAT, null)
  gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MIN_FILTER, gl.LINEAR); gl.texParameteri(gl.TEXTURE_2D, gl.TEXTURE_MAG_FILTER, gl.LINEAR)
  const plain = gl.createFramebuffer(), many = gl.createFramebuffer(), buffer = gl.createRenderbuffer()
  gl.bindFramebuffer(gl.FRAMEBUFFER, plain); gl.framebufferTexture2D(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.TEXTURE_2D, texture, 0)
  told.plain = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE
  gl.bindRenderbuffer(gl.RENDERBUFFER, buffer); gl.renderbufferStorageMultisample(gl.RENDERBUFFER, 4, gl.RGBA16F, 64, 64)
  gl.bindFramebuffer(gl.FRAMEBUFFER, many); gl.framebufferRenderbuffer(gl.FRAMEBUFFER, gl.COLOR_ATTACHMENT0, gl.RENDERBUFFER, buffer)
  told.many = gl.checkFramebufferStatus(gl.FRAMEBUFFER) === gl.FRAMEBUFFER_COMPLETE; told.error2 = gl.getError()
  gl.clear(gl.COLOR_BUFFER_BIT); draw(orange)
  gl.bindFramebuffer(gl.READ_FRAMEBUFFER, many); gl.bindFramebuffer(gl.DRAW_FRAMEBUFFER, plain)
  gl.blitFramebuffer(0, 0, 64, 64, 0, 0, 64, 64, gl.COLOR_BUFFER_BIT, gl.NEAREST); told.error3 = gl.getError()
  gl.bindFramebuffer(gl.FRAMEBUFFER, null); gl.clear(gl.COLOR_BUFFER_BIT); draw(copy)
  told.throughTheBuffer = read(); told.error4 = gl.getError(); told.took = Math.round(performance.now() - began)
  return told`

// From here on the page's own drawings are counted, with what goes wrong in them and what the last pass left on the canvas.
const WATCH = `
  const seen = (window.__gl = { contexts: [], errors: [], calls: {}, last: null })
  const make = HTMLCanvasElement.prototype.getContext
  HTMLCanvasElement.prototype.getContext = function (kind, options) {
    const began = performance.now(), context = make.call(this, kind, options)
    if (/webgl/.test(kind) && seen.context !== context) {
      seen.contexts.push([kind, !!context, Math.round(performance.now() - began), Math.round(began)])
      if (context) { seen.context = context; this.addEventListener('webglcontextlost', (e) => seen.errors.push('lost: ' + e.statusMessage)) }
    }
    return context
  }
  const own = WebGL2RenderingContext.prototype
  for (const name of ['compileShader', 'linkProgram', 'getProgramParameter', 'getShaderInfoLog', 'getProgramInfoLog', 'drawElements', 'drawArrays', 'drawElementsInstanced', 'drawArraysInstanced', 'blitFramebuffer', 'texImage2D', 'renderbufferStorageMultisample']) {
    const was = own[name]
    own[name] = function (...args) {
      const began = performance.now(), answer = was.apply(this, args), took = performance.now() - began
      const one = (seen.calls[name] ??= { n: 0, ms: 0, most: 0 })
      one.n++; one.ms = Math.round(one.ms + took); one.most = Math.max(one.most, Math.round(took))
      if (name === 'getProgramParameter' && args[1] === this.LINK_STATUS && !answer) seen.errors.push('link: ' + this.getProgramInfoLog(args[0]))
      if (/^draw/.test(name) && !this.getParameter(this.DRAW_FRAMEBUFFER_BINDING) && this === seen.context) {
        const { drawingBufferWidth: w, drawingBufferHeight: h } = this, b = new Uint8Array(4), read = []
        for (const [x, y] of [[.5, .5], [.4, .5], [.6, .5], [.5, .4], [.1, .1]]) { this.readPixels(Math.floor(w * x), Math.floor(h * y), 1, 1, this.RGBA, this.UNSIGNED_BYTE, b); read.push([...b].join(' ')) }
        seen.last = { at: Math.round(began), of: [w, h], read, error: this.getError(), n: (seen.last?.n ?? 0) + 1 }
      }
      return answer
    }
  }
  const complain = console.error
  console.error = (...words) => { seen.errors.push(words.map(String).join(' ').slice(0, 700)); complain(...words) }
  addEventListener('error', (e) => seen.errors.push('error: ' + e.message)); addEventListener('unhandledrejection', (e) => seen.errors.push('rejected: ' + (e.reason?.stack ?? e.reason)))
  return { visible: document.visibilityState, focus: document.hasFocus(), size: [innerWidth, innerHeight, devicePixelRatio], now: Math.round(performance.now()) }`
const TELL = `
  const { contexts, errors, calls, last, context } = window.__gl, canvas = document.querySelector('.stage-canvas')
  return {
    now: Math.round(performance.now()), contexts, calls, last, errors: errors.slice(0, 12), lost: context?.isContextLost(), canvas: canvas && [canvas.width, canvas.height, getComputedStyle(canvas).visibility, getComputedStyle(canvas).opacity],
    parts: [...document.querySelectorAll('.forge-stage > *')].map((e) => e.className + (e.hidden ? ' (hidden)' : '')), panel: document.querySelector('[data-slot=panel-error]')?.textContent, address: location.hash,
  }`

try {
  say('browser', [capabilities.browserName, capabilities.browserVersion])
  await call('POST', `${at}/window/rect`, { width: 1180, height: 820 }).catch(() => {})
  await call('POST', `${at}/url`, { url: `${link}#/home` })
  await wait(3000)
  for (const old of ['1', '', '1']) {
    await script("if (arguments[0]) localStorage.setItem('probe.old', arguments[0]); else localStorage.removeItem('probe.old'); location.hash = '#/home'; setTimeout(() => location.reload(), 50)", old)
    await wait(4000)
    say('start', await script("return performance.getEntriesByType('paint').map((e) => [e.name, Math.round(e.startTime)])"))
    await script('location.hash = arguments[0]', `#/runs/${key}/map`)
    await wait(6000)
    say(old ? 'the map, waiting the old way' : 'the map, waiting the new way', await script("return window.__steps"))
    say('page', await script("return document.querySelector('#probe').lastChild.textContent.replace(/.*\\|\\| drawn/, 'drawn')"))
  }
} catch (error) {
  console.log('  it stopped:', String(error.message).slice(0, 700))
} finally {
  await call('DELETE', at).catch(() => {})
  driver.kill()
}
