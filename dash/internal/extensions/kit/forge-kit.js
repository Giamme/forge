// forge-kit.js: the dashboard app's kit for an extension's pages, served to every frame at ./~kit/.
//
//   import { forge } from './~kit/forge-kit.js'    (from a page at the extension's root)
//   const hello = await forge.hello
//   const { runs } = await forge.runs.list()
//   forge.on('runs.changed', ({ runs }) => draw(runs))
//
// One import gives the page the app's look (forge-kit.css: the theme's tokens as --fd-* variables, the
// type styles as classes, the fd-* elements of elements.js) and the bridge: a promise per call, events
// by name. The theme follows the app's: the tokens are set again at each change. A key chord the page
// does not use (Ctrl K, the layout keys) goes to the app, so the workbench's keys work from the frame.
// The types are in forge-kit.d.ts; the method table is api.js.
import { LIMITS, METHODS } from './api.js'
import './elements.js'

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
// unavailable, cancelled, too_large, timeout, busy.
export class ForgeError extends Error {
  constructor(kind, message) {
    super(message)
    this.name = 'ForgeError'
    this.kind = kind
  }
}

// ---- the theme

// applyTheme sets the app's tokens on the page: every --fd-* variable, and whether it is dark or light.
export function applyTheme(theme) {
  if (!theme || typeof theme !== 'object') return
  const root = document.documentElement
  for (const [name, value] of Object.entries(theme.tokens ?? {})) {
    if (/^[a-z0-9-]+$/.test(name) && typeof value === 'string') root.style.setProperty(`--fd-${name}`, value)
  }
  if (theme.mode === 'dark' || theme.mode === 'light') root.dataset.theme = theme.mode
  if (typeof theme.palette === 'string') root.dataset.palette = theme.palette
}

// ---- the bridge

const listeners = new Map()
const pending = new Map()
const queue = []
let port = null
let next = 0
let running = 0

function emit(event, params) {
  for (const listener of [...(listeners.get(event) ?? [])]) {
    try {
      listener(params)
    } catch (error) {
      console.error(error)
    }
  }
}

function receive(message) {
  if (!message || message.jsonrpc !== '2.0') return
  if (message.id !== undefined && pending.has(message.id)) {
    const { resolve, reject } = pending.get(message.id)
    pending.delete(message.id)
    running--
    pump()
    if (message.error) reject(new ForgeError(message.error.data?.kind ?? 'unavailable', message.error.message))
    else resolve(message.result)
    return
  }
  if (typeof message.method === 'string') {
    if (message.method === 'theme.changed') applyTheme(message.params)
    if (message.method === 'focus.entered') enterFocus(message.params?.from)
    emit(message.method, message.params)
  }
}

// pump sends queued calls while fewer than the app's limit are on their way: a page that asks for many
// at once waits instead of being refused.
function pump() {
  while (port && running < LIMITS.calls && queue.length) {
    const { id, method, params } = queue.shift()
    running++
    port.postMessage({ jsonrpc: '2.0', id, method, params })
  }
}

// A script error or a promise nobody caught goes to the app's Problems list for the extension (ten per
// page at most), so its author, or their AI, sees it without the browser's console.
const problems = []
let toldProblems = 0

function tellProblem(message, where) {
  if (toldProblems >= 10) return
  toldProblems++
  problems.push({ message: String(message ?? 'an error').slice(0, 300), where: String(where ?? '').slice(0, 200) })
  flushProblems()
}

function flushProblems() {
  while (port && problems.length) port.postMessage({ jsonrpc: '2.0', method: 'problem', params: problems.shift() })
}

if (typeof window !== 'undefined') {
  window.addEventListener('error', (event) => {
    const file = typeof event.filename === 'string' ? event.filename.split('/').pop() : ''
    tellProblem(event.message, file ? `${file}:${event.lineno}` : '')
  })
  window.addEventListener('unhandledrejection', (event) => {
    const reason = event.reason
    tellProblem(`a promise nobody caught: ${reason?.kind ? `${reason.kind}: ` : ''}${reason?.message ?? reason}`, '')
  })
}

const ready = connect().then(({ hello, port: given }) => {
  port = given
  port.onmessage = (event) => receive(event.data)
  applyTheme(hello.theme)
  pump()
  flushProblems()
  return hello
})

function call(method, params = {}, { signal } = {}) {
  return new Promise((resolve, reject) => {
    const id = ++next
    pending.set(id, { resolve, reject })
    queue.push({ id, method, params })
    signal?.addEventListener('abort', () => {
      const queued = queue.findIndex((q) => q.id === id)
      if (queued >= 0) {
        queue.splice(queued, 1)
        pending.delete(id)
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

// forge is the bridge: forge.<group>.<method>(params) for each method of the table (forge.ui.toast,
// forge.store.set ...), with camelCase names beside snake_case ones (forge.ui.startRun), and
// forge.act(name, fields).
export const forge = { hello: ready, call, on }
for (const { name } of METHODS) {
  const [group, member] = name.split('.')
  if (!member) {
    if (name === 'act') forge.act = (action, fields = {}, options) => call('act', { name: action, fields }, options)
    else if (name !== 'hello') forge[name] = (params, options) => call(name, params, options)
    continue
  }
  forge[group] ??= {}
  forge[group][member] = (params, options) => call(name, params, options)
  forge[group][camel(member)] = forge[group][member]
}

// ---- keys

// A chord with Ctrl, Alt or Meta that the page let through goes to the app (Ctrl K, the layout keys);
// typing and the editing chords in a field stay with the page.
const EDITING = new Set(['a', 'c', 'v', 'x', 'y', 'z'])
window.addEventListener('keydown', (event) => {
  if (event.defaultPrevented || !(event.ctrlKey || event.altKey || event.metaKey)) return
  if (['Control', 'Alt', 'Meta', 'Shift'].includes(event.key)) return
  const target = event.target
  const editing = target instanceof HTMLElement && (target.isContentEditable || /^(INPUT|TEXTAREA|SELECT)$/.test(target.tagName))
  if (editing && !event.altKey && EDITING.has(event.key.toLowerCase())) return
  event.preventDefault()
  call('ui.key', { key: event.key, code: event.code, ctrl: event.ctrlKey, alt: event.altKey, shift: event.shiftKey, meta: event.metaKey }).catch(() => {})
})

// ---- focus

// The page sits in the app's Tab order where it shows: Tab past its last control (Shift+Tab before its
// first) goes back to the app, which moves on from there, and when Tab brings the focus in, it lands on
// the first control (or the last, coming back with Shift+Tab).
const TABBABLE =
  'a[href], button, input:not([type="hidden"]), select, textarea, iframe, summary, [contenteditable=""], [contenteditable="true"], [tabindex]'

function tabbables() {
  return [...document.querySelectorAll(TABBABLE)].filter((el) => {
    if (el.tabIndex < 0 || el.disabled) return false
    if (el.closest('[inert], [aria-hidden="true"], [hidden]')) return false
    if (el.tagName === 'SUMMARY' && el.parentElement?.tagName !== 'DETAILS') return false
    return el.getClientRects().length > 0
  })
}

function enterFocus(from) {
  const stops = tabbables()
  const target = from === 'end' ? stops[stops.length - 1] : stops[0]
  target?.focus()
}

window.addEventListener('keydown', (event) => {
  if (event.key !== 'Tab' || event.defaultPrevented || event.ctrlKey || event.altKey || event.metaKey) return
  const stops = tabbables()
  const active = document.activeElement
  const atEnd = event.shiftKey
    ? !stops.length || active === stops[0] || active === document.body || !active
    : !stops.length || active === stops[stops.length - 1]
  if (!atEnd) return
  event.preventDefault()
  call('ui.key', { key: 'Tab', code: event.code, ctrl: false, alt: false, shift: event.shiftKey, meta: false }).catch(() => {})
})
