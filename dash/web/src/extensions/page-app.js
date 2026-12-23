// The app around an extension's page, for the tests that run the page from its own main.js: the bridge it talks over,
// what jsdom lacks, and a person's eyes and hands.
import { vi } from 'vitest'
import { lineOf, ownFile } from './github-world.js'

// app is what the page told the app, and what the app tells the page: shop is the GitHub its project is on
// (github-world.js), hello what the page is opened with, scope what a tab on a run's page is about.
export const app = { shop: null, hello: {}, scope: { scope: null }, openers: [], heard: {}, menu: null, title: null, badge: null, actions: [], commands: [], chat: [], state: null }
export const emit = async (event, detail) => Promise.all((app.heard[event] ?? []).map((does) => does(detail)))

const pass = (area) => new Proxy({}, { get: (_all, name) => (...args) => app.shop.bridge[area][name](...args) })
export const forge = {
  get hello() {
    return Promise.resolve({ read_only: false, context: null, ...app.hello })
  },
  on: (event, does) => (app.heard[event] ??= []).push(does),
  act: async (action, fields) => {
    const { manifest, project, bridge } = app.shop
    const answer = await bridge.act(action, fields)
    if (lineOf(manifest, action, fields).changes) emit('action.ended', { action, fields: fields ?? {}, project: project.root, code: answer.code }) // before the page has its answer
    return answer
  },
  store: pass('store'),
  project: pass('project'),
  runs: pass('runs'),
  bus: pass('bus'),
  pieces: pass('pieces'),
  ui: new Proxy({}, { get: (_all, name) => (name === 'openers' ? async () => ({ openers: app.openers }) : (...args) => app.shop.bridge.ui[name](...args)) }),
  state: { get: async () => ({ state: null }), set: async ({ state }) => (app.state = state) },
  scope: { get: async () => app.scope },
  panel: { set: async ({ title, badge = null }) => Object.assign(app, { title, badge }), actions: async ({ actions }) => (app.actions = actions) },
  commands: { set: async ({ commands }) => (app.commands = commands) },
  chat: { context: async ({ items }) => (app.chat = items), open: vi.fn(async () => {}) },
  terminal: { open: vi.fn(async () => {}) },
  selection: { pick: vi.fn(async () => {}) },
  net: { fetch: async () => ({}) },
  menu: (_at, items) => (app.menu = items),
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
  HTMLElement.prototype.showPopover = function () { shows(this, true) }
  HTMLElement.prototype.hidePopover = function () { shows(this, false) }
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
