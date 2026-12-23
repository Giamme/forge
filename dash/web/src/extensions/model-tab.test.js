// Model in a tab of its own, for one model or one 3D file: it has that one alone before the person, stays with it when it
// gets another name, says when it is gone and has it again; and of several pages the tools of an AI hear of the last one.
import { afterEach, expect, it, vi } from 'vitest'
import { change } from '../../../extensions/model/doc/edit.js'
import { remove, rename } from '../../../extensions/model/doc/acts.js'
import { Library } from '../../../extensions/model/doc/library.js'
import { Steps } from '../../../extensions/model/doc/steps.js'
import { fileMenu, modelMenu } from '../../../extensions/model/view/menu.js'
import { Studio, YOU } from '../../../extensions/model/view/studio.js'
import { tabOf } from '../../../extensions/model/view/tab.js'
import { Theirs } from '../../../extensions/model/view/theirs.js'
import { Wall } from '../../../extensions/model/view/wall.js'
import { project, serve, worker } from './model-kit.js'

const SHOP = { id: 'shop', name: 'Shop', root: '/home/ada/shop' }
const of = (...names) => `${JSON.stringify({ forge_model: 1, objects: names.map((name) => ({ name, shape: 'box' })) }, null, 2)}\n`
const FILES = { 'models/desk-lamp/scene.json': of('Foot'), 'models/robot/scene.json': of('Head'), 'assets/crate.obj': 'v 0 0 0\nv 1 0 0\nv 0 1 0\no Crate\nf 1 2 3\n' }
const [LAMP, ROBOT, CRATE] = ['models/desk-lamp', 'models/robot', 'assets/crate.obj']
afterEach(() => vi.unstubAllGlobals())

const stage = () => ({
  ...Object.fromEntries(['begin', 'end', 'update', 'changed', 'fit'].map((name) => [name, vi.fn()])),
  told: { turn: 34, lift: 22 },
  world: { nodes: new Map() },
})

// page is one of Model's pages on a project: the one that has the wall, or with a path the tab of that one.
async function page(lab, path) {
  const studio = Object.assign(new Studio(lab.bridge), { stage: stage() })
  if (path) studio.tab = tabOf(studio, path)
  await studio.start(SHOP)
  await studio.tab?.show()
  return studio
}
const shop = () => {
  const lab = project(FILES)
  serve(lab)
  lab.bridge.ui.toast = vi.fn(async () => {})
  Object.assign(lab.bridge, { worker })
  return lab
}
const other = async (lab) => {
  const [library, steps] = [new Library(lab.bridge), new Steps(lab.bridge)]
  await Promise.all([library.load(), steps.load()])
  return { library, steps }
}
const said = ({ strings, values }) => strings.reduce((all, one, i) => `${all}${one}${typeof values[i] === 'string' ? values[i] : ''}`, '')

it('opens one model or file, and has every other one and the wall in pages of their own', async () => {
  const lab = shop()
  const studio = await page(lab, LAMP)
  expect([studio.place, studio.doc.folder]).toEqual(['edit', LAMP])
  expect(await studio.open(ROBOT)).toBeNull()
  studio.go('wall')
  expect(lab.opened).toEqual([
    { panel: 'studio', document: ROBOT, title: 'Robot' },
    { panel: 'studio', context: { home: true } },
  ])
  expect([studio.place, studio.doc.folder]).toEqual(['edit', LAMP])
  const file = await page(lab, CRATE)
  expect([file.doc.path, file.doc.fixed]).toEqual([CRATE, true])
  // The menus offer a tab for what is on the wall, and for the open model, but not where it has one.
  const on = { rename() {}, ask() {} }
  const titles = (items) => items.map((one) => one?.title)
  const wall = await page(lab)
  const [entry] = modelMenu(wall, [wall.library.model(ROBOT)], on).filter((one) => one?.title === 'Open in a new tab')
  expect(entry.keys).toBe('Ctrl Enter')
  lab.opened.length = 0
  await entry.run()
  await fileMenu(wall, wall.library.file(CRATE)).find((one) => one.title === 'Open in a new tab').run()
  expect(lab.opened).toEqual([
    { panel: 'studio', document: ROBOT, title: 'Robot' },
    { panel: 'studio', document: CRATE, title: 'crate.obj' },
  ])
  const open = modelMenu(wall, [wall.library.model(ROBOT)], { ...on, open: true })
  expect([titles(open)[0], titles(open).includes('Open'), open.filter((one) => one?.keys).map((one) => one.title)]).toEqual(['Open in a new tab', false, ['Rename']])
  expect(titles(modelMenu(studio, [studio.library.model(LAMP)], { ...on, open: true }))[0]).toBe('Make a copy')
})

it('stays with its model under another name, also when it opens after that', async () => {
  const lab = shop()
  const studio = await page(lab, LAMP)
  await rename(await other(lab), LAMP, 'Reading light', YOU)
  await studio.reload()
  expect([studio.doc.folder, studio.tab.name]).toEqual(['models/reading-light', 'models/reading-light'])
  const late = await page(lab, LAMP)
  expect([late.doc.folder, late.tab.name]).toEqual(['models/reading-light', 'models/reading-light'])
})

it('says that its model is gone, and an undo there brings back that one and nothing else', async () => {
  const lab = shop()
  const studio = await page(lab, LAMP)
  const there = await other(lab)
  await remove(there, [LAMP], 'Modeller')
  const robot = await page(lab, ROBOT)
  await robot.commit(change(robot.scene, 'Head', { hidden: true }), 'Hide Head')
  await studio.reload()
  await studio.steps.load()
  expect([studio.place, studio.doc, studio.tab.empty.heading]).toEqual(['wall', null, 'Desk lamp is not there any more'])
  expect(said(studio.tab.page())).toContain('Undo brings back what was deleted here')
  expect(lab.bridge.ui.toast).not.toHaveBeenCalled() // the page says it
  expect(studio.canBack).toEqual({ undo: true, redo: false })
  expect((await studio.back()).title).toBe('Delete desk-lamp')
  expect([studio.place, studio.doc.folder, studio.tab.empty]).toEqual(['edit', LAMP, null])
  expect(lab.scene('robot').objects[0].hidden).toBe(true)
})

it('says why its file does not open, until it does', async () => {
  const lab = shop()
  const { read } = lab.bridge.files
  lab.bridge.files.read = async (what) => {
    if (what.path.endsWith('crate.obj')) throw new Error('The disk does not answer')
    return read(what)
  }
  const studio = await page(lab, CRATE)
  expect([studio.doc, studio.tab.empty]).toEqual([null, { heading: 'crate.obj does not open', description: expect.stringContaining('The disk does not answer') }])
  lab.bridge.files.read = read
  await studio.reload()
  expect([studio.doc.path, studio.tab.empty]).toEqual([CRATE, null])
})

it('shows what an AI wants seen where it is the one and in sight, and tells of the rest', async () => {
  const lab = shop()
  const studio = await page(lab, LAMP)
  let visible = true
  const seen = vi.fn()
  const theirs = (studio.theirs = new Theirs(studio, { seen, visible: () => visible }))
  const ask = (path) => theirs.take({ project: 'shop', by: 'Modeller', title: 'has something to show', path, names: ['Foot'], show: true, ask: `ask ${path}` })
  await ask(ROBOT)
  expect([seen.mock.calls, theirs.told, studio.picked]).toEqual([[], null, []])
  await ask(LAMP)
  expect([seen.mock.calls, studio.picked]).toEqual([[[`ask ${LAMP}`]], ['Foot']])
  visible = false
  await ask(LAMP)
  expect(seen).toHaveBeenCalledTimes(1)
  // Another model that is made meanwhile stays out of here: the line offers a tab for it.
  await theirs.take({ project: 'shop', by: 'Modeller', title: 'made Robot', path: ROBOT, show: true })
  expect([studio.doc.folder, theirs.more().title, lab.opened]).toEqual([LAMP, 'Open', []])
  await theirs.more().run()
  expect(lab.opened).toEqual([{ panel: 'studio', document: ROBOT, title: 'Robot' }])
  theirs.done()
})

it('says what is before the person from the page alone that they came to last', async () => {
  const lab = shop()
  const [wall, lamp] = [await page(lab), await page(lab, LAMP)]
  const picked = async () => (await lab.bridge.store.get({ key: 'picked', scope: 'project' })).value
  lamp.here(true)
  wall.here(false)
  lamp.sayPicked()
  wall.mark([ROBOT])
  wall.sayPicked()
  expect(await picked()).toMatchObject({ place: 'edit', open: LAMP })
  wall.here(true)
  lamp.here(false)
  wall.sayPicked()
  expect(await picked()).toEqual({ place: 'wall', marked: [ROBOT], many: 1 })
})

it('is asked for on the wall with the middle button and with Ctrl Enter, as a link is', async () => {
  vi.stubGlobal('IntersectionObserver', class { observe() {} })
  document.body.innerHTML = '<div id="wall"></div>'
  const lab = shop()
  const [apart, opened] = [[], []]
  const studio = new Studio(lab.bridge, { draw: () => wall.draw() })
  studio.stage = stage()
  const el = document.getElementById('wall')
  const wall = new Wall(studio, el, { of: () => null }, { starters: [], apart: (path) => apart.push(path), open: ({ path }) => opened.push(path), file: ({ path }) => opened.push(path), menu() {} })
  await studio.start(SHOP)
  studio.now()
  const [model, file] = [LAMP, CRATE].map((path) => el.querySelector(`[data-path="${path}"]`))
  const press = (at, type, how) => at.dispatchEvent(new (type === 'keydown' ? KeyboardEvent : MouseEvent)(type, { bubbles: true, cancelable: true, ...how }))
  for (const at of [model.querySelector('b'), file]) {
    expect(press(at, 'mousedown', { button: 1 })).toBe(false) // no wheel to scroll with
    press(at, 'auxclick', { button: 1 })
    press(at, 'auxclick', { button: 2 })
    press(at, 'keydown', { key: 'Enter', ctrlKey: true })
  }
  press(file, 'click', { metaKey: true })
  press(el.querySelector('h2'), 'auxclick', { button: 1 })
  expect([apart, opened]).toEqual([[LAMP, LAMP, CRATE, CRATE, CRATE], []])
  press(model, 'keydown', { key: 'Enter' })
  press(file, 'click')
  expect(opened).toEqual([LAMP, CRATE])
})
