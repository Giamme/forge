// openspec-hands.js: the page of the OpenSpec extension from its own main.js, on the made-up shop: how a test opens it, and
// what somebody sees on it and does there. Who uses it mocks the kit's forge with that of page-app.js.
import { readFileSync } from 'node:fs'
import { afterAll, beforeAll, beforeEach, vi } from 'vitest'
import '../../../internal/extensions/kit/controls.js'
import '../../../internal/extensions/kit/elements.js'
import { shopWorld } from './openspec-world.js'
import { $, $$, app, drawn, emit, forge, press, stage, type, until, words } from './page-app.js'

export let world // the shop that is open now
let n = 0
export const asked = (name) => world.bridge.ui[name].mock.calls.map(([what]) => what)
export const typed = () => forge.terminal.open.mock.calls.map(([what]) => what)
export const settled = () => until(() => {
  const { page, desk } = window
  if (!desk.ready || desk.looking || page.archiving || $$('.wait').some((el) => !el.closest('[hidden]'))) throw new Error('still reading')
})
// open has the page take up a shop of its own, changed by before, with what it was opened for.
export async function open({ before, context = null, ...options } = {}) {
  world?.end()
  app.shop = world = shopWorld(options)
  world.project = { ...world.project, id: `shop-${++n}` }
  await before?.(world)
  Object.assign(window.page.kept, { folded: {}, after: false })
  await (context ? emit('opened', { context, from: null }) : emit('project.changed', world.project))
  await settled()
}
export const again = async () => {
  emit('files.changed', { folder: 'openspec' })
  await new Promise((done) => setTimeout(done, 200)) // the page lets a few changes come together
  await settled()
}
export const show = async (one, how) => {
  window.page.open(one, how)
  await drawn()
  await settled()
}
export const change = (name, how) => show({ kind: 'change', name }, how)
export const heading = () => words($('#pane h1'))
export const column = () => words($('#reading .column'))
export const facts = () => Object.fromEntries($$('#reading .facts section').map((el) => [words($('h3', el)), words($('h3 + div', el))]))
export const rows = () => $$('#rows .row').map((el) => [words($('.row-title b', el)), words($('.row-end', el)), words($('.row-by', el))].filter(Boolean).join(' | '))
export const groups = () => $$('#rows .group').map(words)
export const tabs = () => $$('.tabs [role="tab"]').map(words)
export const tab = async (name) => {
  press($$('.tabs [role="tab"]').find((el) => words(el).startsWith(name)))
  await drawn()
  await settled()
}
export const find = async (text) => {
  await type($('#find input'), text)
  await drawn()
}

// onShop runs the page for the tests of a file.
export function onShop() {
  beforeAll(async () => {
    stage('openspec', readFileSync('../extensions/openspec/index.html', 'utf8'))
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    app.shop = world = shopWorld()
    world.project = null
    await import('../../../extensions/openspec/main.js')
  })
  beforeEach(() => {
    app.menu = null
    for (const one of [forge.terminal.open, forge.selection.pick, forge.chat.open, forge.chat.send]) one.mockClear()
    document.activeElement?.blur()
  })
  afterAll(() => world.end())
}
