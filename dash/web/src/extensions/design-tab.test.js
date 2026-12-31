// Design in a tab of its own, for one board, from its own main.js: it has that one alone before the person, begins as the
// page that opened it, says when the board is gone and has it again; and of several pages an AI hears of the last one.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { newBoard } from '../../../internal/extensions/builtin/design/doc/begin.js'
import { drawsInJsdom } from './design-desk.js'
import { fakeBridge, serveFiles } from './fake-bridge.js'
import { $, $$, button, drawn, press, stage, type, until, words } from './page-app.js'

const kit = vi.hoisted(() => ({ forge: null }))
vi.mock('../../../internal/extensions/kit/forge-kit.js', () => ({ get forge() { return kit.forge } }))

const SCREEN = { title: 'Home', width: 390, height: 844 }
// The pages of a test share a document, which takes the page's own elements once.
const define = customElements.define.bind(customElements)
customElements.define = (name, of) => customElements.get(name) ?? define(name, of)

// jsdom lays nothing out: here all there is has the size of a page.
Object.defineProperties(HTMLElement.prototype, { clientWidth: { get: () => 900 }, clientHeight: { get: () => 700 } })

const LOOK = { left: 300, right: 240, away: ['right'], tab: 'tokens', scheme: 'dark', rulers: true, grids: false, follows: false }
let lab // the project's files, and what the app says: every page sees them

beforeEach(async () => {
  serveFiles()
  drawsInJsdom()
  for (const name of ['ResizeObserver', 'IntersectionObserver']) vi.stubGlobal(name, class { observe() {} unobserve() {} disconnect() {} })
  vi.stubGlobal('requestAnimationFrame', (does) => setTimeout(does))
  vi.stubGlobal('cancelAnimationFrame', clearTimeout)
  lab = fakeBridge()
  for (const title of ['Tea', 'Coffee']) await newBoard(lab.bridge, { title, about: '', frame: SCREEN })
})
afterEach(() => vi.unstubAllGlobals())

// page loads Design's page as the app does, with a document in the tab of that board, and answers {studio, app}: app is what
// it told the app. Pages that were loaded before go on out of sight, as in other tabs. All of them share one document here,
// which is the last one's, so the others draw nothing: one that reads its files again a moment later would draw over it.
async function page(hello = {}, state = null) {
  if (window.studio) window.studio.paint = () => {}
  vi.resetModules()
  stage('design')
  const { bridge } = lab
  const app = { toasts: [], menu: null }
  const tell = async (now) => void Object.assign(app, now)
  kit.forge = {
    ...bridge,
    hello: Promise.resolve({ read_only: false, context: null, visible: true, ...hello }),
    state: { get: async () => ({ state }), set: tell },
    panel: { set: tell, actions: async () => {} },
    commands: { set: tell },
    chat: { context: tell },
    files: { ...bridge.files, watch: async () => {} },
    ui: { ...bridge.ui, toast: async (one) => void app.toasts.push(one) },
    menu: (_at, items) => void (app.menu = items),
    for() { return this },
  }
  await import('../../../internal/extensions/builtin/design/main.js')
  return { studio: window.studio, app }
}
const choose = ({ app }, title) => app.menu.find((one) => one?.title === title).run()
const titles = ({ app }) => app.menu.map((one) => one?.title ?? '-')
const open = ({ studio }) => studio.board?.name ?? null
const said = () => ['heading', 'description'].map((name) => $('#nothing fd-empty')?.getAttribute(name))
const picked = async () => (await lab.bridge.store.get({ key: 'picked', scope: 'project' })).value

it('has its board alone: every other one, and all of them, are at pages of their own', async () => {
  const tab = await page({ document: 'tea' }, LOOK)
  await until(() => expect([open(tab), tab.app.title, tab.app.document]).toEqual(['tea', 'Tea', 'tea']))
  press('The board Tea')
  expect(titles(tab)).toEqual(['Coffee', 'Tea', '-', 'All boards', 'New board', 'Bring in your app', '-', 'Bring in more screens of your app', '-', 'Its tokens and components as a page', '-', 'Make its look the design system', '-', 'Rename this board', 'Copy where it is'])
  await choose(tab, 'Coffee')
  await choose(tab, 'All boards')
  expect(lab.opened).toEqual([
    { panel: 'design', document: 'coffee', title: 'Coffee', context: { look: LOOK } },
    { panel: 'design', context: { home: true } },
  ])
  expect(open(tab)).toBe('tea')
})

it('begins as the page that opens it is, and where the person was on the board', async () => {
  const from = await page({ context: { board: 'tea' } }, LOOK)
  const { canvas } = from.studio
  canvas.back({ middle: { x: 120, y: 80 }, zoom: 0.5 })
  from.studio.pick([{ frame: 'home', key: null }])
  press('The board Tea')
  expect(titles(from).slice(-4)).toEqual(['-', 'Open this board in a new tab', 'Rename this board', 'Copy where it is'])
  await choose(from, 'Open this board in a new tab')
  const [{ context, ...asked }] = lab.opened
  expect(asked).toEqual({ panel: 'design', document: 'tea', title: 'Tea' })
  expect(context.look).toMatchObject({ ...LOOK, views: { 'shop/tea': canvas.stage.place }, picks: { board: 'shop/tea' } })
  const tab = await page({ document: 'tea', context: JSON.parse(JSON.stringify(context)) })
  expect([open(tab), tab.studio.tab, tab.studio.scheme, tab.studio.rulers, tab.studio.picked]).toEqual(['tea', 'tokens', 'dark', true, [{ frame: 'home', key: null }]])
  expect(tab.studio.canvas.stage.place).toEqual({ middle: { x: 120, y: 80 }, zoom: 0.5 })
  // Once it was open, it is as it was left there.
  const again = await page({ document: 'tea', context }, { ...LOOK, tab: 'notes', views: {}, picks: null })
  expect([again.studio.tab, again.studio.picked]).toEqual(['notes', []])
})

it('is asked for on a card with the middle button or with Ctrl, as a link is, and in its menu', async () => {
  const home = await page()
  await until(() => expect($$('.board .open')).toHaveLength(2))
  const card = button('Open Coffee')
  const at = (type, how) => card.dispatchEvent(new MouseEvent(type, { bubbles: true, cancelable: true, ...how }))
  expect([at('mousedown', { button: 1 }), at('mousedown', { button: 0 })]).toEqual([false, true]) // no wheel to scroll with
  at('auxclick', { button: 1 })
  at('auxclick', { button: 2 })
  at('click', { ctrlKey: true })
  at('click', { metaKey: true })
  press('More about Coffee')
  expect(titles(home).slice(0, 2)).toEqual(['Open', 'Open in a new tab'])
  await choose(home, 'Open in a new tab')
  await until(() => expect(lab.opened.map(({ document }) => document)).toEqual(['coffee', 'coffee', 'coffee', 'coffee']))
  expect(open(home)).toBeNull()
  at('click', {})
  await until(() => expect(open(home)).toBe('coffee'))
  expect(lab.opened).toHaveLength(4)
})

it('gives a board that is made there a tab too, with its name', async () => {
  const tab = await page({ document: 'tea' })
  press('The board Tea')
  choose(tab, 'New board')
  await type($('dialog.ask input'), 'Hot chocolate')
  $('dialog.ask form').requestSubmit()
  await until(() => expect(lab.opened).toHaveLength(1))
  expect(lab.opened[0]).toMatchObject({ document: 'hot-chocolate', title: 'Hot chocolate' })
  expect([open(tab), $('dialog.ask')]).toEqual(['tea', null])
})

it('says that its board is gone, puts it back as it was here, and has it again when somebody else does', async () => {
  const tab = await page({ document: 'tea' })
  const { files } = lab.bridge
  const changed = () => lab.emit('files.changed', { paths: ['tea/board.json'] })
  const goes = async () => {
    const { trash } = await files.remove({ path: 'tea' })
    await changed()
    await until(() => expect(said()).toEqual(['Tea is not there any more', 'Its folder is gone: it was deleted, or another branch is checked out.']))
    return trash
  }
  let trash = await goes()
  expect($$('#nothing button').map(words)).toEqual(['Put it back', 'All boards'])
  press('All boards')
  expect(lab.opened).toEqual([{ panel: 'design', context: { home: true } }])
  await files.restore({ path: 'tea', trash })
  await changed()
  await until(() => expect(open(tab)).toBe('tea'))
  trash = await goes()
  press('Put it back')
  await until(() => expect(open(tab)).toBe('tea'))
  expect(lab.has('tea/board.json')).toBe(true)
  // A tab that comes back with the app may find no such board, or one that does not read.
  await files.remove({ path: 'tea' })
  const later = await page({ document: 'tea' })
  await until(() => expect([open(later), said()[0], $$('#nothing button').map(words)]).toEqual([null, 'tea is not there any more', ['All boards']]))
  await files.restore({ path: 'tea', trash })
  await changed()
  await until(() => expect(open(later)).toBe('tea'))
  expect(later.app.toasts).toEqual([])
})

it('looks at the files again once it is in front, and not while it waits behind another', async () => {
  const tab = await page({ document: 'tea' })
  const renamed = (name) => lab.put('tea/board.json', lab.text('tea/board.json').replace(/"name": "[^"]*"/, `"name": "${name}"`))
  await lab.emit('visible.changed', { visible: false })
  renamed('Green tea')
  const before = lab.log.length
  await lab.emit('files.changed', { paths: ['tea/board.json'] })
  await lab.emit('bus.message', { topic: 'done', data: { project: 'shop', board: 'tea', by: 'Claude Code', title: 'renamed it' } })
  await drawn()
  expect([lab.log.length, tab.studio.board.title]).toEqual([before, 'Tea'])
  await lab.emit('visible.changed', { visible: true })
  await until(() => expect([tab.studio.board.title, tab.app.title]).toEqual(['Green tea', 'Green tea']))
})

it('says what is before the person from the page alone that they came to last', async () => {
  const main = await page({ context: { board: 'coffee' } })
  expect(await picked()).toMatchObject({ board: 'coffee' })
  const tab = await page({ document: 'tea' })
  await lab.emit('bus.message', { topic: 'kit.came' }) // both hear it here: the app tells only the others
  main.studio.here(false)
  tab.studio.here(true)
  await until(async () => expect(await picked()).toMatchObject({ board: 'tea' }))
  main.studio.close()
  main.studio.sayPicked()
  expect(await picked()).toMatchObject({ board: 'tea' })
  // One that is about to open its board does not say for a moment that none is open.
  tab.studio.close()
  expect(await picked()).toBeUndefined()
  await tab.studio.open('tea')
  Object.assign(tab.studio, { board: null, opening: true })
  tab.studio.here(true)
  expect(await picked()).toMatchObject({ board: 'tea' })
})

it('goes at once to what an AI shows, and a tab only to what is on its own board', async () => {
  const sent = vi.spyOn(lab.bridge.bus, 'send')
  const answers = () => sent.mock.calls.filter(([{ topic }]) => topic === 'kit.shown').length
  const shows = (what) => lab.emit('bus.message', { topic: 'kit.show', data: { ask: 'a', what: { project: 'shop', by: 'Designer', title: 'shows Coffee', board: 'coffee', ...what } } })
  const tab = await page({ document: 'tea' })
  await shows({})
  expect([open(tab), answers()]).toEqual(['tea', 0])
  await shows({ board: 'tea', frame: 'home' })
  await until(() => expect([tab.studio.picked, words($('#strip'))]).toEqual([[{ frame: 'home', key: null }], expect.stringContaining('Designer shows Coffee')]))
  expect([answers(), lab.opened]).toEqual([1, []])
  // What is on another board comes up in the page that has them all, and in the project that it is about.
  tab.studio.project = { id: 'elsewhere' }
  const main = await page({ context: { board: 'tea' } })
  await shows({ project: 'another' })
  expect(answers()).toBe(1)
  await shows({})
  await until(() => expect([open(main), answers()]).toEqual(['coffee', 2]))
  // Who plays the prototype, or writes, is left there.
  main.studio.editing = { end() {} }
  await shows({ board: 'tea' })
  expect([open(main), answers()]).toEqual(['coffee', 2])
  main.studio.editing = null
})

it('takes along the pictures that wait for a board to be opened', async () => {
  lab.put('brand/logo.svg', '<svg xmlns="http://www.w3.org/2000/svg" width="40" height="40"/>')
  const home = await page({ context: { put: ['brand/logo.svg'], home: true } })
  await until(() => expect([home.app.toasts, button('More about Tea')]).toEqual([[{ title: 'Open the board that logo.svg should be on' }], expect.anything()]))
  press('More about Tea')
  await choose(home, 'Open in a new tab')
  expect(lab.opened[0].context.put).toEqual(['brand/logo.svg'])
  // They are for that one, and wait for no other.
  await window.openBoard('coffee')
  expect([open(home), home.studio.board.assets.length]).toEqual(['coffee', 0])
})
