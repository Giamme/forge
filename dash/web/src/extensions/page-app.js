// The app around an extension's page, for the tests that run the page from its own main.js: the bridge it talks over,
// what jsdom lacks, and a person's eyes and hands.
import { afterEach, expect, vi } from 'vitest'
import { menuItems } from '@/lib/extension-menu'
import './clocks.js'
import { lineOf, ownFile } from './github-world.js'

// The letters that the app takes of a page (workbench/extension-methods.ts and extension-app-methods.ts). It refuses a
// call that has more as a whole, of which a person may see nothing at all. So here too such a call does not come through,
// and the test in which a page made it fails.
const TAKES = {
  'ui.toast': { title: 200, description: 400 },
  'ui.prompt': { title: 200, text: 2000, label: 80, value: 500, confirm: 40 },
  'ui.confirm': { title: 200, text: 2000, confirm: 40 },
  'ui.save': { name: 120 },
  'ui.startRun': { goal: 10_000, branch: 250 },
  'ui.openUrl': { url: 4096 },
  'ui.copy': { text: 1 << 20 },
  'terminal.open': { line: 1000, title: 80 },
  'chat.open': { text: 32_000 },
  'chat.send': { text: 32_000 },
  'panel.set': { title: 120 },
}
const ABOUT = { id: 128, title: 200, text: 8000 } // each thing that goes with a message, of which there are eight at most
const ASKS = { title: 300, text: 1000 } // each question of a chat's agent, sixteen at most, and each of its eight answers
const ANSWERS = { title: 200, text: 600 }
const refused = []
afterEach(() => expect(refused.splice(0), 'what the app refuses').toEqual([]))
const refuse = (what) => {
  refused.push(what)
  throw Object.assign(new Error(what), { kind: 'invalid' })
}
const fits = (name, given, most) => Object.entries(most).forEach(([field, n]) => given[field]?.length > n && refuse(`${name}: ${field} has ${given[field].length} characters, and may have ${n}`))
const taken = (name, does) => async (given = {}) => {
  fits(name, given, TAKES[name] ?? {})
  return does(given)
}
// plain is a menu as the kit sends it.
const plain = (list) => list.filter((entry) => entry !== undefined && entry !== false).map((entry, i) => (entry === null ? { separator: true } : { ...entry, id: String(i), ...(entry.items && { items: plain(entry.items) }) }))

// app is what the page told the app, and what the app tells the page: shop is the GitHub its project is on
// (github-world.js), hello what the page is opened with, scope what a tab on a run's page is about.
export const app = { shop: null, hello: {}, scope: { scope: null }, openers: [], heard: {}, menu: null, title: null, badge: null, actions: [], commands: [], chat: [], about: null, state: null }
export const emit = async (event, detail) => Promise.all((app.heard[event] ?? []).map((does) => does(detail)))

const pass = (area) => new Proxy({}, { get: (_all, name) => (...args) => app.shop.bridge[area][name](...args) })
export const forge = {
  get hello() {
    return Promise.resolve({ read_only: false, context: null, ...app.hello })
  },
  on: (event, does) => (app.heard[event] ??= []).push(does),
  for: () => forge, // there is one project
  act: async (action, fields, ...how) => {
    const { manifest, project, bridge } = app.shop
    const answer = await bridge.act(action, fields, ...how)
    if (lineOf(manifest, action, fields).changes) emit('action.ended', { action, fields: fields ?? {}, project: project.root, code: answer.code }) // before the page has its answer
    return answer
  },
  store: pass('store'),
  files: pass('files'),
  project: pass('project'),
  runs: pass('runs'),
  bus: pass('bus'),
  pieces: pass('pieces'),
  ui: new Proxy({}, { get: (_all, name) => (name === 'openers' ? async () => ({ openers: app.openers }) : taken(`ui.${name}`, (given) => app.shop.bridge.ui[name](given))) }),
  state: { get: async () => ({ state: null }), set: async ({ state }) => (app.state = state) },
  scope: { get: async () => app.scope },
  panel: { set: taken('panel.set', ({ title, badge = null }) => Object.assign(app, { title, badge })), actions: async ({ actions }) => (app.actions = actions) },
  commands: { set: async ({ commands }) => (app.commands = commands) },
  chat: {
    context: async (about) => {
      const { items, asks = [] } = about
      if (items.length > 8 || asks.length > 16) refuse(`chat.context: ${items.length} things and ${asks.length} questions, and it may have 8 and 16`)
      for (const one of items) fits('chat.context', one, ABOUT)
      for (const one of asks) {
        fits('a question in chat.context', one, ASKS)
        if (one.options.length > 8) refuse(`a question has ${one.options.length} answers, and may have 8`)
        for (const answer of one.options) fits('an answer in chat.context', answer, ANSWERS)
      }
      app.chat = items
      app.about = about
    },
    open: vi.fn(taken('chat.open', () => {})),
    send: vi.fn(taken('chat.send', () => {})),
  },
  terminal: { open: vi.fn(taken('terminal.open', () => {})) },
  selection: { pick: vi.fn(async () => {}) },
  net: { fetch: async () => ({}) },
  menu: (_at, items) => {
    app.menu = items
    try {
      menuItems(plain(items))
    } catch (error) {
      refuse(`a menu: ${error.message}`)
    }
  },
}

// stage puts the body of an extension's page into the document, with what jsdom has not: a layout, popovers, dialogs,
// the old way to type into a field. page is the whole page as HTML, for an extension that is not built in.
export function stage(id, page = ownFile(id, 'index.html')) {
  document.body.innerHTML = /<body[^>]*>([\s\S]*)<\/body>/.exec(page)[1]
  Element.prototype.scrollIntoView = () => {}
  document.execCommand = () => false
  const shows = (el, on) => {
    el.dataset.opened = on
    el.dispatchEvent(Object.assign(new Event('toggle'), { newState: on ? 'open' : 'closed' }))
  }
  // One that opens closes the others, and so does a press beside it. A tip closes none.
  const dismiss = (at) => $$('[popover="auto"][data-opened="true"]').filter((one) => !one.contains(at) && !one.anchor?.contains(at)).forEach((one) => one.hidePopover())
  HTMLElement.prototype.showPopover = function () {
    if (this.getAttribute('popover') === 'auto') dismiss(this)
    shows(this, true)
  }
  HTMLElement.prototype.hidePopover = function () { shows(this, false) }
  document.addEventListener('click', ({ target }) => dismiss(target), true)
  Object.defineProperty(customElements.get('fd-popover').prototype, 'opened', { get() { return this.dataset.opened === 'true' } })
  HTMLDialogElement.prototype.showModal = function () { this.setAttribute('open', '') }
  HTMLDialogElement.prototype.close = function () { this.removeAttribute('open'); this.dispatchEvent(new Event('close')) }
}

// ---- eyes and hands

export const $ = (selector, from = document) => from.querySelector(selector)
export const $$ = (selector, from = document) => [...from.querySelectorAll(selector)]
export const words = (el) => el?.textContent.replace(/\s+/g, ' ').trim()
export const button = (name, from = document) => $$('button', from).find((el) => (el.getAttribute('aria-label') ?? words(el)).startsWith(name))
export const press = (name, from) => {
  const el = typeof name === 'string' ? button(name, from) : name
  if (!el) throw new Error(`no button ${name}`)
  el.dispatchEvent(new MouseEvent('click', { bubbles: true, detail: 0 }))
}
// mouse is the same with the mouse, as the browser tells it, all in one turn; or a part of it.
export const mouse = (el, whats = ['pointerdown', 'pointerup', 'click'], more = {}) => {
  for (const what of whats) el.dispatchEvent(new PointerEvent(what, { bubbles: true, composed: true, cancelable: true, button: 0, detail: 1, ...more }))
}
export const drawn = () => new Promise((done) => setTimeout(done))
export const type = (el, text) => {
  el.value = text
  el.dispatchEvent(new Event('input', { bubbles: true }))
  return drawn()
}
export const key = (el, name, more = {}) => {
  el.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...more }))
  return drawn()
}
export const until = (does) => vi.waitFor(does, { timeout: 3000, interval: 5 })
export const item = (title) => app.menu.flatMap((one) => (one?.items ? [one, ...one.items] : [one])).find((one) => one && one.title.startsWith(title))
export const quiet = () => until(() => {
  if (!window.desk || window.desk.busy || $$('[data-wait], .wait').some((el) => !el.closest('[hidden]'))) throw new Error('still reading')
})
export const last = () => app.shop.asked.at(-1)

// nameless are the places Tab stops at that say nothing of what they are, to who hears the page and does not see it.
const named = (el) => el.getAttribute('aria-label') || (el.getAttribute('aria-labelledby') ?? '').split(' ').map((id) => words(document.getElementById(id))).join('') || words(el.labels?.[0]) || el.title || (/^(A|BUTTON)$/.test(el.tagName) && words(el))
export const nameless = () => $$('a[href], button, input, select, textarea, [tabindex]').filter((el) => !el.closest('[hidden]') && el.id !== 'main' && !named(el)).map((el) => el.outerHTML.slice(0, 160))

// slowly has the next answer to an action come late: only once the function it gives is called.
export function slowly(action) {
  const { act } = app.shop.bridge
  const does = act.getMockImplementation()
  let go
  const later = new Promise((done) => (go = done))
  act.mockImplementation(async (...args) => {
    if (args[0] !== action) return does(...args)
    act.mockImplementation(does)
    const answer = await does(...args)
    await later
    return answer
  })
  return async () => {
    go()
    await drawn()
    await drawn()
  }
}
