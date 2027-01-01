// forge-kit.js: the dashboard app's kit for an extension's pages, served to every frame at ./~kit/.
//
//   import { forge } from './~kit/forge-kit.js'    (from a page at the extension's root)
//   const hello = await forge.hello
//   const { runs } = await forge.runs.list()
//   forge.on('runs.changed', ({ runs }) => draw(runs))
//
// One import gives the page the app's look (forge-kit.css: the theme's tokens as --fd-* variables, the
// type styles as classes, the fd-* elements of elements.js and controls.js) and the bridge: a promise
// per call, events by name. The theme follows the app's: the tokens are set again at each change. A key
// chord the page does not use (Ctrl K, the layout keys) goes to the app, so the workbench's keys work
// from the frame. Beside it are modules a page imports when it needs them: html.js (templates),
// stage.js (a surface that pans and zooms), history.js (undo and redo), picture.js (an element as a picture).
// The types are in forge-kit.d.ts; the method table is api.js.
import { LIMITS, METHODS } from './api.js'
import './elements.js'
import './controls.js'
import { beatAsOne } from './beat.js'
import { comeIn } from './come-in.js'
import { mendDrags } from './drags.js'
import { bringsFiles, mendDrops } from './drops.js'
import { unfit } from './fit.js'
import { growBoxes } from './grows.js'
import { mendMenuKey } from './menu-key.js'
import { readOn } from './page-keys.js'
import { mendPastes } from './pastes.js'
import { toBlob } from './picture.js'
import { mendPinches } from './pinches.js'

// The stylesheet, linked once, before anything shows (a page may link it in its <head> itself).
const sheet = new URL('./forge-kit.css', import.meta.url).href
if (![...document.querySelectorAll('link[rel=stylesheet]')].some((link) => link.href === sheet)) {
  const link = document.createElement('link')
  link.rel = 'stylesheet'
  link.href = sheet
  document.head.prepend(link)
}

let connected

// connect asks the app for the hello and its port, once; forge uses it, and a page rarely needs it.
export function connect() {
  connected ??= new Promise((resolve) => {
    // One name for this page's request: the app answers it once, however often it is asked.
    const nonce = Math.random().toString(36).slice(2) + Date.now().toString(36)
    let asking
    function receive(event) {
      // From the app's page: the frame's parent, or the window that opened it (a panel moved to a window
      // of its own is still served by the app's main page).
      const from = event.source
      if ((from !== window.parent && from !== window.parent.opener) || !event.ports || event.ports.length !== 1) return
      const data = event.data
      if (!data || data.jsonrpc !== '2.0' || data.method !== 'hello' || data.params?.nonce !== nonce) return
      window.removeEventListener('message', receive)
      clearInterval(asking)
      resolve({ hello: data.params, port: event.ports[0] })
    }
    window.addEventListener('message', receive)
    // Asked until answered: the app may not be listening yet where the frame now is (a panel that just
    // moved to its own window).
    const ask = () => window.parent.postMessage({ forge: 'ready', nonce }, '*')
    ask()
    let tries = 0
    asking = setInterval(() => {
      if (++tries > 150) clearInterval(asking)
      else ask()
    }, 200)
  })
  return connected
}

// ForgeError is a call the app refused or could not carry out: kind is one of permission, invalid,
// unavailable, cancelled, too_large, timeout, busy, changed.
export class ForgeError extends Error {
  constructor(kind, message) {
    super(message)
    this.name = 'ForgeError'
    this.kind = kind
  }
}

// ---- the theme

let worn = '' // the last theme, as words

// applyTheme sets the app's tokens on the page: every --fd-* variable, and whether it is dark or light.
export function applyTheme(theme) {
  if (!theme || typeof theme !== 'object') return
  worn = JSON.stringify(theme)
  const root = document.documentElement
  for (const [name, value] of Object.entries(theme.tokens ?? {})) {
    if (/^[a-z0-9-]+$/.test(name) && typeof value === 'string') root.style.setProperty(`--fd-${name}`, value)
  }
  if (theme.mode === 'dark' || theme.mode === 'light') root.dataset.theme = theme.mode
  if (typeof theme.palette === 'string') root.dataset.palette = theme.palette
  if (theme.scale > 0) scale = theme.scale
}

// A page that loads itself again finds the theme as its name, as the app gives it at first (internal/server/watch.js),
// unless it keeps something of its own there.
window.addEventListener('beforeunload', () => (window.name ||= worn))

// What the app itself draws this page smaller by: 1 where the browser hands the interface size on.
let scale = 1

// dots says how many dots of the screen a px of this page is. A canvas is sharp with that many for each of its px:
// canvas.width = Math.round(canvas.clientWidth * dots()). Look again on theme.changed: the interface size may be another, or
// the window has come to a screen with other dots.
export const dots = () => (window.devicePixelRatio || 1) * scale

// countDots says how many dots of the screen a px of this page is: less than one at the app's usual interface size. Words
// stand in the middle of their line where it is made of whole dots, which the stylesheet counts with this. A canvas has to be
// drawn anew when there are others, as after a change of the look, so the page hears of it in the same way.
function countDots() {
  const dots = window.devicePixelRatio || 1
  document.documentElement.style.setProperty('--fd-zoom', String(+dots.toFixed(4)))
  window.matchMedia?.(`(resolution: ${dots}dppx)`)?.addEventListener?.(
    'change',
    () => {
      countDots()
      if (worn) emit('theme.changed', JSON.parse(worn))
    },
    { once: true },
  )
}
countDots()

// ---- the bridge

const listeners = new Map()
const pending = new Map()
const heard = new Map() // the calls that hear of something before their answer, by id
const queue = []
let port = null
let next = 0
let running = 0

function emit(event, params) {
  for (const listener of [...(listeners.get(event) ?? [])]) {
    try {
      listener(params)
    } catch (error) {
      failed(error, event)
    }
  }
}

function receive(message) {
  if (!message || message.jsonrpc !== '2.0') return
  if (message.id !== undefined && typeof message.method === 'string') {
    void answerApp(message)
    return
  }
  if (message.id !== undefined && pending.has(message.id)) {
    const { resolve, reject, from } = over(message.id)
    pump()
    if (message.error) reject(refused(message.error, from))
    else resolve(message.result)
    return
  }
  if (typeof message.method === 'string') {
    if (message.method === 'theme.changed') applyTheme(message.params)
    if (message.method === 'keys.changed') appKeys = message.params.keys
    if (message.method === 'press.passed') passPress(message.params)
    if (message.method === 'visible.changed') behind = !message.params.visible
    if (message.method === 'page.left') return void leave()
    if (message.method === 'panel.action' || message.method === 'opened') leaveField()
    if (message.method === 'cancel') asked.get(message.params?.id)?.abort()
    // A section whose page does not follow what it is about starts again, about the new thing.
    if (message.method === 'context.changed' && !listeners.get('context.changed')?.size) location.reload()
    heard.get(message.params?.call)?.(message.method, message.params)
    if (BEGINS.has(message.method)) inHand(() => begin(message.method, message.params))
    else emit(message.method, message.params)
  }
}

// refused is the error of a call: its stack says who made the call (from), not the message that answered it.
function refused({ data, message }, from) {
  const error = new ForgeError(data?.kind ?? 'unavailable', message)
  const callers = from.stack?.split('\n').slice(1).join('\n')
  if (callers) error.stack = `${error}\n${callers}`
  return error
}

// What the user begins from outside may have the page put the focus on a field of its own. Chrome lets it do that only
// while it has the keys. The app gives them to it first, but the browser can bring this message sooner: so it waits for
// them, a moment at most. A page that nobody sees never has them.
const BEGINS = new Set(['opened', 'command.run', 'focus.entered'])
let unseen = false

function begin(event, params) {
  if (event === 'focus.entered') enterFocus(params?.from)
  emit(event, params)
}

function inHand(then) {
  if (unseen || document.hasFocus()) return then()
  const on = () => {
    clearTimeout(late)
    window.removeEventListener('focus', on)
    then()
  }
  const late = setTimeout(on, 200)
  window.addEventListener('focus', on)
}

// leaveField ends the typing in a field, whose value counts from then on: a press on a key of the page's
// header leaves the focus where it is, and is about what the person sees. What opens something else in the page
// would have their words be about that.
function leaveField() {
  const el = focused()
  if (el?.matches('input, textarea, [contenteditable]')) el.blur()
}

function focused() {
  let el = document.activeElement
  while (el?.shadowRoot?.activeElement) el = el.shadowRoot.activeElement
  return el
}

// pump sends queued calls while fewer than the app's limit are on their way: a page that asks for many
// at once waits instead of being refused.
function pump() {
  while (port && running < LIMITS.calls && queue.length) {
    const { id, method, params, within, project, transfer } = queue.shift()
    running++
    try {
      port.postMessage({ jsonrpc: '2.0', id, method, params, ...(within === undefined ? {} : { for: within }), ...(project ? { project } : {}) }, transfer ?? [])
    } catch (error) {
      // What cannot be sent, such as a function, ends its own call and holds no place of another.
      const { reject, from } = over(id)
      reject(refused({ data: { kind: 'invalid' }, message: `the parameters of a ${method} call cannot be sent: ${error.message}` }, from))
    }
  }
}

// over takes a sent call off the list, for its answer: the next one has its place.
function over(id) {
  const call = pending.get(id)
  pending.delete(id)
  heard.delete(id)
  running--
  answered = performance.now()
  return call
}

// ---- the page is left
//
// Its panel was closed, or another page of the app came in its place. Nobody sees it any more, and it lives on until it
// has written what there is to write, a few seconds at most. The field is left, as if the person had gone to another one,
// and what waits for the hands to rest does so. A page need not know of it, but for what has no use now, such as a sound:
// forge.on('page.left', ...).
const RESTS = 1000 // ms after the last key or press by which a page has begun to write what came of it
const BETWEEN = 100 // ms between two calls of one change, at most
let touched = -Infinity // when the person last typed or pressed something in the page
let answered = -Infinity // when the app last answered a call
let unsaved = false // the page says so of its panel (panel.set)

// A key with Ctrl, Alt or Cmd is a command, such as the one that brings another page.
const touch = ({ ctrlKey, altKey, metaKey }) => {
  if (!ctrlKey && !altKey && !metaKey) touched = performance.now()
}
for (const type of ['input', 'keydown', 'pointerup']) window.addEventListener(type, touch, { capture: true })

const hasMore = () => unsaved || running + queue.length + asked.size > 0 || performance.now() < Math.max(touched + RESTS, answered + BETWEEN)

async function leave() {
  // What the page asks for, but for what it writes, is refused as cancelled from now on. Nobody has to catch that. In a
  // script that still waits for its first answers it is an error, not a promise.
  window.addEventListener('unhandledrejection', (event) => event.reason?.kind === 'cancelled' && event.preventDefault())
  window.addEventListener('error', (event) => event.error?.kind === 'cancelled' && event.preventDefault())
  behind = true
  leaveField()
  emit('page.left', {})
  const told = {}
  for (;;) {
    const more = hasMore()
    if (more !== told.more || unsaved !== told.unsaved) port.postMessage({ jsonrpc: '2.0', method: 'left', params: Object.assign(told, { more, unsaved }) })
    if (!more) return
    await new Promise((done) => setTimeout(done, 50))
  }
}

// ---- what the app asks of the page: a live tool's call, the marks of a slot

const asked = new Map() // the app's requests not answered yet, by id
const handlers = new Map() // 'tool add_frame' -> the function
const awaited = new Map() // the same names, asked for before the page's script got to them

function handle(kind, name, handler) {
  const all = typeof name === 'object' ? Object.entries(name) : [[name, handler]]
  for (const [one, run] of all) {
    const key = `${kind} ${one}`
    handlers.set(key, run)
    for (const tell of awaited.get(key) ?? []) tell(run)
    awaited.delete(key)
  }
}

// handlerOf is the handler of a name, waiting a while for a page whose script still loads.
function handlerOf(kind, name) {
  const key = `${kind} ${name}`
  if (handlers.has(key)) return handlers.get(key)
  return new Promise((resolve) => {
    awaited.set(key, [...(awaited.get(key) ?? []), resolve])
    setTimeout(() => resolve(null), 10_000)
  })
}

async function answerApp({ id, method, params }) {
  if (method === 'page.find') return answerFind(id, params ?? {})
  const controller = new AbortController()
  asked.set(id, controller)
  const tool = method === 'tool.call'
  try {
    let given
    // What the handler calls through this goes to the project the app asks for: the one the AI works in,
    // the one the rows are of.
    const scoped = bridge((name, asks, options) => call(name, asks, { ...options, within: id }))
    if (tool) {
      const run = await handlerOf('tool', params.tool)
      if (!run) throw new ForgeError('unavailable', `the background page answers no tool ${params.tool}${firstProblem && `: ${firstProblem}`}`)
      given = await run(params.input ?? {}, { ...scoped, by: params.by ?? '', talk: params.talk ?? '', changes: !!params.changes, signal: controller.signal })
    } else if (method === 'piece.state') {
      const run = await handlerOf('piece', params.piece)
      if (!run) throw new ForgeError('unavailable', `the background page answers no piece ${params.piece}`)
      given = await run(params.rows ?? [], { ...scoped, signal: controller.signal })
    } else throw new ForgeError('unavailable', `this kit answers no ${method}`)
    const why = unfit(given, LIMITS)
    if (why) throw new ForgeError('invalid', why === 'deep' ? `the answer nests over ${LIMITS.depth} levels deep` : 'the answer holds too much')
    const result = tool ? { content: contentOf(given) } : { states: given ?? [] }
    if (!controller.signal.aborted) port?.postMessage({ jsonrpc: '2.0', id, result })
  } catch (error) {
    failed(error, tool ? `the tool ${params.tool}` : `the piece ${params.piece}`, tool)
    port?.postMessage({ jsonrpc: '2.0', id, error: { code: -32000, message: String(error?.message ?? error).slice(0, 2000), data: { kind: error?.kind ?? 'invalid' } } })
  } finally {
    asked.delete(id)
  }
}

// The search within the page, in the app's own window (find.js). A page with a search of its own, over more than it shows
// at a time perhaps, takes the key for it, and has it when the search comes from the app's menu bar too.
let offered = false

async function answerFind(id, params) {
  if (params.open) await new Promise(inHand) // a field of its own takes the keys only once the page has them
  const result = params.open ? { own: takesFind() } : (await import('./find.js')).answerFind(params)
  port?.postMessage({ jsonrpc: '2.0', id, result })
}

function takesFind() {
  const onMac = /^(Mac|iP)/.test(navigator.platform)
  const press = new KeyboardEvent('keydown', { key: 'f', code: 'KeyF', ctrlKey: !onMac, metaKey: onMac, bubbles: true, cancelable: true })
  offered = true
  const left = (focused() ?? document.body).dispatchEvent(press)
  offered = false
  return !left
}

// contentOf is a tool's answer as the app takes it: texts and pictures.
function contentOf(value) {
  if (value === undefined || value === null) return [{ type: 'text', text: 'Done.' }]
  if (typeof value === 'string') return [{ type: 'text', text: value }]
  if (Array.isArray(value.content)) return value.content.map((block) => (typeof block === 'string' ? { type: 'text', text: block } : block))
  return [{ type: 'text', text: JSON.stringify(value) }]
}

// picture turns a canvas, a Blob or a data: address into a block a tool may answer with.
async function picture(source, { type = 'image/png', quality } = {}) {
  let blob = source
  if (typeof source === 'string') blob = await (await fetch(source)).blob()
  else if (source instanceof HTMLCanvasElement) blob = await toBlob(source, type, quality)
  else if (typeof OffscreenCanvas !== 'undefined' && source instanceof OffscreenCanvas) blob = await source.convertToBlob({ type, quality })
  if (!(blob instanceof Blob)) throw new ForgeError('invalid', 'a picture is a canvas, a Blob or a data: address')
  return { type: 'image', mime: blob.type, data: await base64(blob) }
}

function base64(blob) {
  return new Promise((resolve, reject) => {
    const reader = new FileReader()
    reader.onload = () => resolve(String(reader.result).slice(String(reader.result).indexOf(',') + 1))
    reader.onerror = () => reject(reader.error)
    reader.readAsDataURL(blob)
  })
}

// A script error or a promise nobody caught goes to the app's Problems list for the extension (ten per
// page at most), so its author, or their AI, sees it without the browser's console. watch.js hears them, which the app
// puts at the head of the page; a page that came from elsewhere has none, so the kit listens itself.
const problems = []
let toldProblems = 0
let firstProblem = '' // said again by a tool nobody answers: it is likely why

function tellProblem({ message, where }) {
  if (toldProblems >= 10) return
  toldProblems++
  const problem = { message: String(message ?? 'an error').slice(0, 300), where: String(where ?? '').slice(0, 200) }
  firstProblem ||= [problem.where, problem.message].filter(Boolean).join(': ')
  problems.push(problem)
  flushProblems()
}

// failed is for a mistake of the page in what the app called: a listener, a tool, a piece. The browser tells nobody of it,
// since the kit has caught it. What a tool throws on purpose is its answer to the AI, and no mistake (said).
const MISTAKES = [TypeError, ReferenceError, RangeError, SyntaxError]
function failed(error, what, said = false) {
  if (error instanceof ForgeError) return
  console.error(error)
  if (said && !MISTAKES.some((kind) => error instanceof kind)) return
  const at = /([\w-]+\.m?js):(\d+):\d+\)?$/m.exec(String(error?.stack ?? ''))
  tellProblem({ message: `${what}: ${error}`, where: at ? `${at[1]}:${at[2]}` : '' })
}

function flushProblems() {
  while (port && problems.length) port.postMessage({ jsonrpc: '2.0', method: 'problem', params: problems.shift() })
}

if (typeof window !== 'undefined' && window.forgeWatch) window.forgeWatch(tellProblem)
else if (typeof window !== 'undefined') {
  window.addEventListener('error', (event) => {
    if (event.error?.kind === 'cancelled') return // as in watch.js
    const file = typeof event.filename === 'string' ? event.filename.split('/').pop() : ''
    tellProblem({ message: event.message, where: file ? `${file}:${event.lineno}` : '' })
  })
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason
    if (reason?.kind === 'cancelled') return
    tellProblem({ message: `a promise nobody caught: ${reason?.kind ? `${reason.kind}: ` : ''}${reason?.message ?? reason}` })
  })
}

const ready = connect().then(({ hello, port: given }) => {
  port = given
  port.onmessage = (event) => receive(event.data)
  applyTheme(hello.theme)
  appKeys = hello.keys ?? appKeys
  unseen = hello.panel === 'background'
  pump()
  flushProblems()
  if (hello.piece?.fit) fitSection()
  return hello
})

// What a page opens with, where the app has it at hand. A program, the network, a model or the person takes a while: the
// page shows meanwhile, and says what it waits for.
const AT_HAND = /^(runs\.(list|get)|(project|selection|scope|state|settings)\.get|store\.(get|keys)|files\.(list|read))$/
const opens = () => !port || [...pending.values()].some(({ method }) => AT_HAND.test(method))
comeIn(opens)

const EMPTY = 4000 // ms after which a section's page with nothing in it is not one that still reads

// fitSection keeps a section of one of the app's panels as high as its page: the app follows the height
// told, up to a section's most, and past it the page scrolls. While the page opens, has nothing in it yet, or something in
// it has aria-busy, the section keeps its room: what is below it would move for as long as the page reads, and back again.
// One with nothing in it yet tells no height: the app says that it loads.
function fitSection() {
  const root = document.documentElement
  root.dataset.fdFit = ''
  let told = ''
  let later = 0
  let empty = 0 // since when there is nothing in the page
  const tell = () => {
    clearTimeout(later)
    later = 0
    const box = document.body.getBoundingClientRect()
    if (!box.width) return // out of sight, where nothing has a size: this is told again when it shows
    const style = getComputedStyle(document.body)
    const [margin, padding] = ['margin', 'padding'].map((side) => parseFloat(style[`${side}Top`]) + parseFloat(style[`${side}Bottom`]))
    empty = box.height > padding ? 0 : empty || performance.now()
    const waits = empty > 0 && performance.now() - empty < EMPTY
    const busy = waits || !('fdThere' in root.dataset) || opens() || !!document.querySelector('[aria-busy="true"]')
    if (busy) later = setTimeout(tell, 250)
    const height = waits ? 0 : Math.ceil(box.height + margin)
    if (told === `${height} ${busy}`) return
    told = `${height} ${busy}`
    call('pieces.resize', busy ? { height, busy } : { height }).catch(() => {})
  }
  new ResizeObserver(tell).observe(document.body)
  // The end of what is busy may leave the page as high as it is, and with it the section takes the room for what is there now.
  new MutationObserver(() => later && tell()).observe(document.body, { subtree: true, childList: true, attributeFilter: ['aria-busy'] })
  tell()
}

// call asks one method of the app. signal ends it, transfer is what of params the app takes over, and parts hears
// the events that come before its answer (local.stream).
function call(method, params = {}, { signal, within, project, transfer, parts } = {}) {
  return new Promise((resolve, reject) => {
    if (signal?.aborted) return reject(new ForgeError('cancelled', 'the call was cancelled'))
    // Bytes go beside the words: the app knows which methods take them.
    const why = unfit(Object.values(params ?? {}).filter((one) => !ArrayBuffer.isView(one)), LIMITS)
    if (why === 'deep') return reject(new ForgeError('invalid', `the parameters of a ${method} call nest over ${LIMITS.depth} levels deep`))
    if (why) return reject(new ForgeError('too_large', `a ${method} call over 1 MB`))
    if (method === 'panel.set' && 'dirty' in Object(params)) unsaved = params.dirty === true
    const id = ++next
    pending.set(id, { resolve, reject, method, from: new Error() })
    if (parts) heard.set(id, parts)
    queue.push({ id, method, params, within, project, transfer })
    signal?.addEventListener('abort', () => {
      const queued = queue.findIndex((q) => q.id === id)
      if (queued >= 0) {
        queue.splice(queued, 1)
        pending.delete(id)
        heard.delete(id)
        reject(new ForgeError('cancelled', 'the call was cancelled'))
      } else if (pending.has(id)) port?.postMessage({ jsonrpc: '2.0', method: 'cancel', params: { id } })
    })
    pump()
  })
}

function on(event, listener) {
  if (!listeners.has(event)) listeners.set(event, new Set())
  listeners.get(event).add(listener)
  return () => listeners.get(event)?.delete(listener)
}

const camel = (name) => name.replace(/_([a-z])/g, (_m, c) => c.toUpperCase())

// bridge is the groups of methods over one way of calling: <group>.<method>(params) for each method of
// the table (ui.toast, store.set ...), with camelCase names beside snake_case ones (ui.startRun), and
// act(name, fields, { base64 }).
function bridge(send) {
  const out = {}
  for (const { name } of METHODS) {
    const [group, member] = name.split('.')
    if (!member) {
      if (name === 'act') out.act = (action, fields = {}, { base64, ...options } = {}) => send('act', { name: action, fields, ...(base64 && { base64 }) }, options)
      else if (name !== 'hello') out[name] = (params, options) => send(name, params, options)
      continue
    }
    out[group] ??= {}
    out[group][member] = (params, options) => send(name, params, options)
    out[group][camel(member)] = out[group][member]
  }
  // forge.local('ollama') is that program, with fetch, json and stream; the methods stay on it.
  out.local = Object.assign((program) => localProgram(send, program), out.local)
  out.store.update = updating(
    async (place) => {
      const { value, version } = await out.store.get(place)
      return [value, version]
    },
    (place, value, version) => out.store.set({ ...place, value, version }),
  )
  out.files.update = updating(
    async (place) => {
      try {
        const { text, version } = await out.files.read(place)
        if (text === undefined) throw new ForgeError('invalid', `${place.path} is not a text`)
        return [text, version]
      } catch (error) {
        if (error.kind !== 'unavailable') throw error
        return [undefined, ''] // there is none yet
      }
    },
    (place, text, version) => out.files.write({ ...place, text, version }),
  )
  return out
}

// updating changes something that other pages and programs change too, as it is at that moment:
//   await forge.store.update({ key: 'list' }, (list = []) => [...list, item])
//   await forge.files.update({ folder: 'notes', path: 'today.md' }, (text = '') => `${text}- ${line}\n`)
// change gets what is there and answers what is to be there, or undefined to leave it. When somebody else was faster it is
// asked again, about what they left. It answers what is there now.
function updating(read, write) {
  return async (place, change) => {
    for (;;) {
      const [there, version] = await read(place)
      const next = await change(there)
      if (next === undefined || (next === there && typeof next === 'string')) return there
      try {
        await write(place, next, version)
        return next
      } catch (error) {
        if (error.kind !== 'changed') throw error
      }
    }
  }
}

// ---- the programs of this computer

// localProgram is one program of the manifest's local, to talk to as with fetch:
//   const ollama = forge.local('ollama')
//   const { models } = await ollama.json('/api/tags')
//   for await (const part of ollama.stream('/api/chat', { body: { model, messages } })) add(part.message.content)
function localProgram(send, program) {
  const ask = async (path, init) => {
    const { params, options } = await localAsk(program, path, init)
    const { status, headers, body } = await send('local.fetch', params, options)
    // A Response holds no body with these.
    return new Response([204, 205, 304].includes(status) ? null : body, { status, headers })
  }
  return {
    status: () => send('local.status', { program }),
    fetch: ask,
    async json(path, init) {
      const response = await ask(path, init)
      const text = await response.text()
      if (!response.ok) throw localError(text, response.status)
      try {
        return JSON.parse(text)
      } catch (cause) {
        throw Object.assign(new ForgeError('invalid', `the program answered no JSON to ${path}`), { cause })
      }
    },
    stream: (path, init) => localStream(send, program, path, init),
  }
}

// localAsk is a call as the bridge takes it: a plain object goes as JSON, any other body as fetch sends it.
async function localAsk(program, path, { method, query, headers, body, signal } = {}) {
  const [at, asked] = path.split(/\?(.*)/s)
  const given = Object.fromEntries(new Headers(headers))
  const params = { program, method: method ?? (body === undefined || body === null ? 'GET' : 'POST'), path: at, query: asked ?? new URLSearchParams(query).toString(), headers: given }
  if (body === undefined || body === null) return { params, options: { signal } }
  const plain = Array.isArray(body) || [Object.prototype, null].includes(Object.getPrototypeOf(body))
  const packed = new Response(plain ? JSON.stringify(body) : body)
  const type = plain ? 'application/json' : packed.headers.get('content-type')
  if (type && !given['content-type']) given['content-type'] = type
  params.body = await packed.arrayBuffer()
  return { params, options: { signal, transfer: [params.body] } }
}

// localError is what a program says went wrong, in the words it has for it: {error: '…'} or {error: {message}}.
function localError(text, status) {
  let said = text.trim().slice(0, 2000)
  try {
    const { error, message } = JSON.parse(text)
    said = [error?.message, error, message].find((one) => typeof one === 'string') ?? said
  } catch {
    // Its words are plain.
  }
  return Object.assign(new ForgeError('unavailable', said || `the program answered ${status}`), { status })
}

// localStream yields what a program says as it says it. Leaving the loop, or the signal, ends the call.
async function* localStream(send, program, path, init = {}) {
  const over = new AbortController()
  const { params, options } = await localAsk(program, path, init)
  const signal = init.signal ? AbortSignal.any([init.signal, over.signal]) : over.signal
  const came = [] // what the loop has not taken yet
  let wake
  const ended = { done: false, error: null }
  const tell = () => wake?.()
  send('local.stream', params, { ...options, signal, parts: (name, part) => (came.push([name, part]), tell()) })
    .catch((error) => (ended.error = error))
    .then(() => ((ended.done = true), tell()))
  let status = 200
  let type = ''
  let refused = '' // what it says to a call that it does not take
  try {
    for (;;) {
      while (!came.length && !ended.done) await new Promise((resolve) => (wake = resolve))
      if (!came.length) break
      const [name, part] = came.shift()
      if (name === 'local.answer') {
        status = part.status
        type = (part.headers['content-type'] ?? '').split(';')[0].trim().toLowerCase()
      } else if (status < 200 || status > 299) refused += part.text ?? ''
      else yield* localPart(part, type)
    }
    if (ended.error) throw ended.error
    if (status < 200 || status > 299) throw localError(refused, status)
  } finally {
    over.abort()
  }
}

// localPart is a part as a page wants it: JSON read, bytes as numbers. One that says only that it went wrong is thrown.
function* localPart({ text, bytes, event, id }, type) {
  if (bytes) {
    yield new Uint8Array(bytes)
    return
  }
  const events = type === 'text/event-stream'
  if (events && text === '[DONE]') return // the last word of an OpenAI-like stream
  let data = text
  if (events || type.includes('json')) {
    try {
      data = JSON.parse(text)
    } catch {
      // It stays a text.
    }
  }
  if (event === 'error' || (data?.error && Object.keys(data).every((name) => name === 'error' || name === 'type'))) throw localError(text, 200)
  yield events ? { event: event || 'message', data, ...(id ? { id } : {}) } : data
}

// forge is the bridge, and what the kit adds to it.
export const forge = { hello: ready, call, on, ...bridge(call), picture, worker, menu }

// forge.for(project) is the bridge for one project, as project.get answers it. A change of a file takes a moment, and should
// another project be picked meanwhile, the rest of it still goes to this one, for ten minutes:
//   const own = forge.for(await forge.project.get())
//   await own.files.update({ folder: 'notes', path: 'today.md' }, add)
forge.for = (project) => bridge((name, params, options) => call(name, params, { ...options, project: project?.id }))

// forge.tools.handle(name, async (input, call) => answer), on the background page, answers a live tool
// (handler page). The answer is a text, an object, or {content: [text or a picture (forge.picture)]};
// an error thrown is what the AI reads. call.files, call.store and the rest work in the AI's project;
// call.by is who asks, call.talk the chat of the app it was asked in (its key, '' outside of one), and call.signal ends
// when it no longer waits.
forge.tools = { handle: (name, handler) => handle('tool', name, handler) }

// forge.pieces.handle(id, async (rows, call) => states), on the background page, says what a piece with a
// state shows in the app's panels: one {lamp, text, title} per row, with disabled for a key that cannot be
// pressed now, or null to show nothing there (a section too). The rows are of one project, which call.act, call.files and
// the rest work in. After a change, forge.pieces.changed({piece}) has the app ask again.
forge.pieces.handle = (id, handler) => handle('piece', id, handler)

// menu opens the app's own menu at an event, an element or a point, and runs the picked entry's run:
//   forge.menu(event, [{ title: 'Rename', icon: 'pencil', keys: 'F2', run: rename }, null, { … }])
// null is a line between entries, and { paste: true, run } the app's own Paste (the capability clipboard): its run gets
// the text of the clipboard, which no page may read by itself. It answers the picked entry, or null.
async function menu(at, entries) {
  const byId = new Map()
  const plain = (list) =>
    list.filter((entry) => entry !== undefined && entry !== false).map((entry) => {
      if (entry === null) return { separator: true }
      const id = String(byId.size)
      byId.set(id, entry)
      const { title, icon, keys, checked, disabled, danger, paste, items } = entry
      if (paste) return { id, paste, disabled }
      return { id, title, icon, keys, checked, disabled, danger, ...(items ? { items: plain(items) } : {}) }
    })
  let { x, y } = at ?? {}
  if (at instanceof Event) {
    at.preventDefault()
    x = at.clientX
    y = at.clientY
    if (!x && !y) at = at.currentTarget ?? at.target
  }
  if (at instanceof Element) {
    const box = at.getBoundingClientRect()
    x = box.left
    y = box.bottom + 4
  }
  const { picked, text } = await call('ui.menu', { x: Math.round(x), y: Math.round(y), items: plain(entries) })
  const entry = picked === null || picked === undefined ? null : (byId.get(picked) ?? null)
  if (entry?.run) await entry.run(entry.paste ? text : entry)
  return entry
}

// A frame's origin is opaque, so the browser starts no worker from an address there, and Chrome none that is a module. So
// a worker begins with this: it imports the module at url, and keeps what comes until the module listens. The workers that
// the module starts itself begin the same way: a WebAssembly library has its threads so.
function thread(url) {
  const early = []
  const keep = (event) => early.push(event)
  self.addEventListener('message', keep)
  self.Worker = class extends Worker {
    constructor(address, { type, ...options } = {}) {
      super(type === 'module' ? threadOf(address) : address, options)
    }
  }
  import(url).then(
    () => {
      self.removeEventListener('message', keep)
      for (const { data, ports } of early) self.dispatchEvent(new MessageEvent('message', { data, ports }))
    },
    (error) => setTimeout(() => { throw error }),
  )
}

// threadOf is the address of the script that does so: the two functions as text, for a worker to have them too.
function threadOf(url) {
  const script = `${thread}\n${threadOf}\nthread(${JSON.stringify(url)})`
  const address = URL.createObjectURL(new Blob([script], { type: 'text/javascript' }))
  setTimeout(() => URL.revokeObjectURL(address), 10_000)
  return address
}

// worker starts a Web Worker from a module of the extension (the capability workers).
function worker(path, { name } = {}) {
  return new Worker(threadOf(new URL(path, document.baseURI).href), { name })
}

// forge.models.open(id) answers a model that is ready as { url, file(path) }: fetch(model.file('x.onnx'))
// reads it, with ranges. forge.models.device() says what this frame can run one on, and how many GB of memory the
// computer has: a page cannot ask how much its graphics card has. Its name is a sentence's, after "the" or "your": "NVIDIA
// graphics card", or all of it where the browser tells ("NVIDIA GeForce RTX 3070").
forge.models.open = async (id) => {
  const { models } = await forge.models.list()
  const model = models.find((m) => m.id === id)
  if (!model) throw new ForgeError('invalid', `there is no model ${id} in the manifest`)
  if (model.state !== 'ready') throw new ForgeError('unavailable', `the model ${model.title} is not here yet: forge.models.get({ model: '${id}' }) asks the user for it`)
  const url = new URL(model.url, document.baseURI).href
  return { ...model, url, file: (path) => new URL(path, url).href }
}
// WebGPU writes the makers of graphics cards small, and one capital does for those that are not here. Safari makes "intelr"
// of Intel(R), and has the maker again where the card would be described.
const MAKERS = { amd: 'AMD', intelr: 'Intel', nvidia: 'NVIDIA', 'img-tec': 'Imagination' }
forge.models.device = async () => {
  // Several threads need memory that they share, which only a page with the capability threads has, in Chrome and Edge.
  const processor = { wasm: typeof WebAssembly === 'object', threads: window.crossOriginIsolated ? navigator.hardwareConcurrency : 1 }
  const none = { gpu: false, ...processor }
  if (!navigator.gpu) return { ...none, reason: 'This window has no WebGPU. Chrome and Edge have it; on a Mac so have Safari and Forge’s own window, from macOS 26 on.' }
  const adapter = await navigator.gpu.requestAdapter({ powerPreference: 'high-performance' }).catch(() => null)
  if (!adapter) return { ...none, reason: 'The browser found no graphics card it can use for WebGPU.' }
  const { vendor, description } = adapter.info ?? {}
  const maker = vendor && (MAKERS[vendor] ?? vendor[0].toUpperCase() + vendor.slice(1))
  const { memory } = await forge.models.list().catch(() => ({})) // the app may be away: the card is there all the same
  return {
    gpu: true,
    ...processor,
    software: !!adapter.info?.isFallbackAdapter,
    name: description && description !== vendor ? description : maker ? `${maker} graphics card` : 'graphics card',
    half: adapter.features.has('shader-f16'),
    buffer: adapter.limits.maxBufferSize,
    binding: adapter.limits.maxStorageBufferBindingSize,
    ...(memory && { memory }),
  }
}

// ---- keys

// A key that somebody composes a word with (Japanese, Chinese, Korean, an accent) is the word's: the Enter that takes it,
// the Escape that gives it up. The field has it, and nothing of the page hears of it, or it would send or close. Safari
// says that the word is done before it tells of its key, which has the old number then (webkit.org/b/165004).
window.addEventListener('keydown', (event) => (event.isComposing || event.keyCode === 229) && event.stopImmediatePropagation(), { capture: true })

// WebKit on Linux, which draws the app's own window there, does not know the name of Tab when Shift is held with it. It
// has it before anything hears of the key.
window.addEventListener(
  'keydown',
  (event) => event.key === 'Unidentified' && event.code === 'Tab' && Object.defineProperty(event, 'key', { value: 'Tab' }),
  { capture: true },
)

// A chord with Ctrl, Alt or Meta that the page let through goes to the app when that has a use for it (Ctrl K, the layout
// keys). Every other stays with the browser: it copies, reloads and finds with them and, on a Mac, quits.
let appKeys = [{ code: 'KeyK', ctrl: true }] // until the hello says which

// writes says whether a press is of the key of a letter or sign: by its place where the keyboard writes another alphabet.
const writes = ({ key, code }, letter, place) => (/^[!-~]$/.test(key) ? key.toLowerCase() === letter : code === place)

function isAppKey(event) {
  const { code, ctrlKey, metaKey, altKey, shiftKey } = event
  const at = event.composedPath()[0]
  if (at instanceof HTMLElement && (at.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(at.tagName))) {
    // On a Mac Option writes @ and [ on many keyboards and goes by words, and Control has the line's own keys.
    if (/^(Mac|iP)/.test(navigator.platform) && !metaKey) return false
    // Its steps back are its own, and what makes words bold, italic or underlined where they can be.
    if (!altKey && (writes(event, 'z', 'KeyZ') || writes(event, 'y', 'KeyY'))) return false
    if (at.isContentEditable && at.contentEditable !== 'plaintext-only' && !altKey && /^Key[BIU]$/.test(code)) return false
  }
  return appKeys.some(
    (chord) =>
      (chord.letter ? writes(event, chord.letter, chord.code) : code === chord.code) &&
      !!chord.ctrl === (ctrlKey || metaKey) &&
      !!chord.alt === altKey &&
      (!!chord.shift === shiftKey || chord.letter === '+'),
  )
}

window.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || offered || !(event.ctrlKey || event.altKey || event.metaKey)) return
  if (!isAppKey(event)) {
    // With Ctrl S the browser would keep the page as a file, and that is not what one wants to save here.
    if (!event.altKey && !event.shiftKey && writes(event, 's', 'KeyS')) event.preventDefault()
    return
  }
  event.preventDefault()
  const { key, code, ctrlKey: ctrl, altKey: alt, shiftKey: shift, metaKey: meta, repeat } = event
  call('ui.key', { key, code, ctrl, alt, shift, meta, repeat }).catch(() => {})
})

// The app hears of each press in this page, with any button and from its way down, and only by a message to the window:
// Chrome says with it whether there was one, for what needs a click or a key (ui.copy) or opens where it was (ui.menu),
// and while keys are typed here no question of an AI's comes up. And Safari, for which it is a press in this page alone,
// hands a click on with the message, so that the app's own page may be heard, which plays what a background page says
// (sound.play).
for (const name of ['pointerdown', 'click', 'keydown']) {
  window.addEventListener(name, (event) => event.isTrusted && window.parent.postMessage({ forge: 'pressed', key: name === 'keydown' }, { targetOrigin: '*', includeUserActivation: true }), true)
}

// On Linux the middle button pastes what was selected last, in whatever program. That is for a field: whoever moves a
// canvas about with it, or opens a drawing in a tab, would have those words in the drawing. Chrome and WebKit do it after
// the way up, whatever comes of the press, and Firefox after the press.
const FIELD = 'input, textarea, [contenteditable]:not([contenteditable="false"])'
for (const name of ['pointerup', 'auxclick']) {
  window.addEventListener(name, (event) => event.button === 1 && !event.composedPath()[0]?.closest?.(FIELD) && event.preventDefault(), true)
}

// ---- files

// A file or a link that is let go of where nothing takes it stays where it is: the browser would open it in the page's
// place, or in the app's. A link goes where words go. WebKit goes by the answer to dragenter until the pointer moves on, so
// that one refuses nothing: a file let go of right then is dropped, on what takes it or here.
for (const name of ['dragenter', 'dragover', 'drop']) {
  window.addEventListener(name, (event) => {
    const types = event.dataTransfer?.types ?? []
    const files = bringsFiles(types)
    if (event.defaultPrevented || !(files || types.includes('text/uri-list'))) return
    if (event.target instanceof Element && event.target.closest(files ? 'input[type=file]' : ':read-write')) return
    event.preventDefault()
    if (name !== 'dragenter') event.dataTransfer.dropEffect = 'none'
  })
}

// ---- focus

// The page sits in the app's Tab order where it shows: Tab past its last control (Shift+Tab before its
// first) goes back to the app, which moves on from there, and when Tab brings the focus in, it lands on
// the first control (or the last, coming back with Shift+Tab).
const TABBABLE =
  'a[href], button, input:not([type="hidden"]), select, textarea, iframe, summary, [contenteditable]:not([contenteditable="false"]), [tabindex]'

// Where one writes is a stop too, though its tabIndex says -1.
const isWriting = (el) => el.isContentEditable && !el.hasAttribute('tabindex') && !el.parentElement?.isContentEditable

// modal is the dialog that has the page to itself, while one is open.
const modal = () => [...document.querySelectorAll('dialog[open]')].findLast((dialog) => dialog.matches(':modal'))

// tabbables lists where Tab stops, in its order: what a small panel holds comes after the key that it was opened from,
// wherever it is written. from is where Tab starts, which it may pass over otherwise.
function tabbables(from) {
  const stops = [...(modal() ?? document).querySelectorAll(TABBABLE)].filter((el) => {
    if (el === from) return true
    if ((el.tabIndex < 0 && !isWriting(el)) || el.disabled) return false
    if (el.closest('[inert], [aria-hidden="true"], [hidden]')) return false
    if (el.tagName === 'SUMMARY' && el.parentElement?.tagName !== 'DETAILS') return false
    return el.getClientRects().length > 0
  })
  const after = Map.groupBy(stops, (el) => {
    const key = el.closest('[popover]')?.anchor
    return stops.includes(key) ? key : null
  })
  const inOrder = (key) => (after.get(key) ?? []).flatMap((el) => [el, ...inOrder(el)])
  return inOrder(null)
}

function enterFocus(from) {
  const stops = tabbables()
  const target = from === 'end' ? stops[stops.length - 1] : stops[0]
  delete document.documentElement.dataset.fdPressed // it came with a key, in the app's page
  target?.focus()
}

// ---- a press that the browser gave to the app

// Chrome gives the app a press that was in this page now and then, or only its way down, and makes no click of the way up
// that comes here (workbench/stray-press.ts). The app says what it heard, and the press is done at its place: once the app
// heard all of it, or once both its ways are known.
const NEAR = 4 // px between them: a pointer that went further dragged something
let down = null // its way down, which the app heard
let up = null // its way up, which came here alone
let ours = false // the way down of the press came here

window.addEventListener('mousedown', (event) => event.isTrusted && (ours = true), true)
window.addEventListener('mouseup', ({ isTrusted, button, clientX, clientY }) => {
  if (!isTrusted) return
  if (!ours && !button) {
    up = { clientX, clientY, at: performance.now() }
    meet()
  }
  ours = false
}, true)

function passPress({ type, button, times, x, y, ctrl, alt, shift, meta }) {
  const how = { button, detail: times, clientX: x * innerWidth, clientY: y * innerHeight, ctrlKey: ctrl, altKey: alt, shiftKey: shift, metaKey: meta }
  const press = { ...how, type, at: performance.now() }
  if (type === 'mousedown') {
    down = press
    return meet()
  }
  const dragged = type === 'click' && down && !near(down, press)
  down = null
  if (!dragged) doPress(press)
}

const near = (one, other) => Math.hypot(one.clientX - other.clientX, one.clientY - other.clientY) <= NEAR

// meet does a press whose ways went apart. On a busy computer the way down is heard after the way up.
function meet() {
  if (!down || !up || down.button || !near(down, up) || Math.abs(down.at - up.at) > 1000) return
  const press = down
  down = up = null
  doPress({ ...press, type: 'click' })
  if (press.detail === 2) doPress({ ...press, type: 'dblclick' })
}

function doPress({ type, at: _, ...how }) {
  const { clientX, clientY, button } = how
  let el = document.elementFromPoint(clientX, clientY)
  for (let inner = el; inner?.shadowRoot; el = inner) {
    inner = inner.shadowRoot.elementFromPoint(clientX, clientY)
    if (!inner || inner === el) break
  }
  if (!el || el.closest(':disabled:not(fieldset)')) return
  const tell = (Kind, name, more) => el.dispatchEvent(new Kind(name, { ...how, bubbles: true, cancelable: true, composed: true, view: document.defaultView, ...more }))
  if (type !== 'dblclick') {
    const [held, mouse] = [{ buttons: button || 1 }, { detail: 0, pointerId: 1, pointerType: 'mouse', isPrimary: true }]
    tell(PointerEvent, 'pointerdown', { ...held, ...mouse })
    if (tell(MouseEvent, 'mousedown', held)) focusAt(el)
    tell(PointerEvent, 'pointerup', mouse)
    tell(MouseEvent, 'mouseup')
  }
  tell(MouseEvent, type)
}

// focusAt puts the focus where a press on el does: on the control that it is in, or nowhere.
function focusAt(el) {
  while (el && !el.matches(TABBABLE)) el = el.parentElement ?? el.getRootNode().host
  if (el) el.focus({ preventScroll: true })
  else focused()?.blur()
}

window.addEventListener('keydown', (event) => {
  if (event.key !== 'Tab' || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return
  const active = document.activeElement
  const stops = tabbables(active)
  const next = stops[stops.indexOf(active) + (event.shiftKey ? -1 : 1)]
  const panel = (el) => el?.closest('[popover]') ?? null
  // The browser goes on to the next stop by itself, but across the edge of a small panel not every one goes this way.
  if (next && panel(next) === panel(active)) return
  event.preventDefault()
  if (next) return next.focus({ focusVisible: true })
  // Round in a dialog: nothing else can be used while it is open.
  if (modal()) return enterFocus(event.shiftKey ? 'end' : 'start')
  had = null
  call('ui.key', { key: 'Tab', code: event.code, ctrl: false, alt: false, shift: event.shiftKey, meta: false }).catch(() => {})
})

mendDrags(window)
mendDrops(window)
mendPastes(window)
mendPinches(window)
beatAsOne(window)
growBoxes()

// A menu or a question of the app takes the keyboard out of the page, and the browser forgets which element had it.
// That one has it again once the page does, unless the person let go of it: with Tab, or with a press beside it, which
// puts the keyboard where it lands.
let had = null
let wish = null // what the page gave the focus to, and what did not get it yet
const nothingHasIt = () => document.activeElement === document.body
document.addEventListener('focusin', ({ target }) => {
  had = { el: target, ring: target.matches(':focus-visible') }
  wish = null
})
window.addEventListener(
  'pointerdown',
  ({ target }) => {
    had = had?.el.contains(target) ? had : null
    wish = null
  },
  { capture: true },
)
// From a press until the next key the ring of the keyboard stays away (forge-kit.css), and from the start on too: the app
// gives a page the keys as somebody goes to it, mostly with a press.
const pressed = document.documentElement.dataset
let wasPressed = false
pressed.fdPressed = ''
window.addEventListener('pointerdown', () => (pressed.fdPressed = ''), { capture: true })
window.addEventListener(
  'keydown',
  () => {
    wasPressed = 'fdPressed' in pressed
    delete pressed.fdPressed
  },
  { capture: true },
)
mendMenuKey(window, () => 'fdPressed' in pressed)
// A key that only scrolls the page asks nothing about where the keys are.
readOn(window, {
  place: (at) => at.closest('[popover]') ?? modal() ?? document.body,
  taken: () => wasPressed && (pressed.fdPressed = ''),
})
document.addEventListener('focusout', () =>
  setTimeout(() => {
    if (document.hasFocus() && nothingHasIt()) had = null
  }),
)
window.addEventListener('focus', () => {
  lostAt = -Infinity
  const { el, how } = wish ?? {}
  wish = null
  el?.focus(...how)
  if (nothingHasIt() && had?.el.isConnected) had.el.focus({ preventScroll: true, focusVisible: had.ring })
})

// The page does not take the keyboard by itself: what the person types elsewhere by then would go into it. Chrome lets a
// page do so only for some seconds after a press in it, Firefox at any time, and WebKit once somebody pressed in it: there,
// what the page gives the focus to while nobody just pressed in it has it once the keyboard comes. A field that wants it
// back as soon as it loses it has it then too, and a page that nobody sees gives the focus to nothing. What a frame in the
// page itself has, it may take back, and a press brings the keyboard here at once.
const AT_ONCE = 300 // ms
const inChrome = () => 'userActivation' in MessageEvent.prototype
let lostAt = -Infinity // when the page lost the keyboard
let behind = false // its panel is behind another one, or it was left
window.addEventListener('blur', () => (lostAt = performance.now()))
window.addEventListener(
  'pointerdown',
  (event) => {
    lostAt = -Infinity
    // The browser brings it only where the page lets it follow the press up, which a canvas does not.
    if (event.isTrusted && !document.hasFocus()) window.focus()
  },
  { capture: true },
)
for (const { prototype } of [HTMLElement, SVGElement]) {
  const { focus } = prototype
  prototype.focus = function (...how) {
    if (behind) return
    const elsewhere = !document.hasFocus()
    const wantsItBack = elsewhere && performance.now() < lostAt + AT_ONCE && (this === had?.el || had?.el.shadowRoot?.contains(this))
    const byItself = elsewhere && !inChrome() && navigator.userActivation?.isActive === false
    if (!wantsItBack && !byItself) focus.apply(this, how)
    if (byItself || (!pressedYet && nothingHasIt())) wish = { el: this, how }
  }
}

// WebKit, which draws the app's own window on a Mac and on Linux, gives nothing in a page the focus before a key or a press
// in it, though the page has the keyboard: the name of a new board that was asked for from the palette went nowhere. So the
// first key takes the focus to what asked for it, or to the first control of a question that has the page to itself. It is
// often only let go of here, as the Enter of the palette is. A letter is written there, and is no shortcut of the page's;
// Tab goes no further, for nothing had shown where it was.
let pressedYet = false
window.addEventListener('pointerdown', ({ isTrusted }) => (pressedYet ||= isTrusted), { capture: true })
for (const name of ['keydown', 'keyup']) {
  window.addEventListener(
    name,
    (event) => {
      if (pressedYet || !event.isTrusted) return
      pressedYet = true
      const { el, how = [] } = wish ?? { el: nothingHasIt() && modal() && tabbables()[0] }
      wish = null
      if (!el) return
      el.focus(...how)
      if (name === 'keyup' || nothingHasIt()) return
      const { key, code, ctrlKey, metaKey } = event
      const isTab = code === 'Tab'
      if (isTab) event.preventDefault()
      if (isTab || (key.length === 1 && !ctrlKey && !metaKey && (el.isContentEditable || el.matches('input, textarea')))) event.stopImmediatePropagation()
    },
    { capture: true },
  )
}
