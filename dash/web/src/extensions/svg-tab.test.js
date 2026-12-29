// SVG Studio in a tab of its own, for one drawing: it has that one alone before the person, stays with it when it gets
// another name, says when it is gone and has it again; and of several pages the tools of an AI hear of the last one.
import { beforeEach, expect, it, vi } from 'vitest'
import * as acts from '../../../internal/extensions/builtin/svg/doc/acts.js'
import { Library } from '../../../internal/extensions/builtin/svg/doc/library.js'
import { moveTo, remove } from '../../../internal/extensions/builtin/svg/view/files.js'
import { goBack, remembered } from '../../../internal/extensions/builtin/svg/view/left.js'
import { drawingsMenu } from '../../../internal/extensions/builtin/svg/view/menu.js'
import { YOU } from '../../../internal/extensions/builtin/svg/view/studio.js'
import { tabOf } from '../../../internal/extensions/builtin/svg/view/tab.js'
import { Theirs } from '../../../internal/extensions/builtin/svg/view/theirs.js'
import { Marks, Wall } from '../../../internal/extensions/builtin/svg/view/wall.js'
import { render } from '../../../internal/extensions/kit/html.js'
import { Steps } from '../../../internal/extensions/kit/steps.js'
import { fakeBridge } from './fake-bridge.js'
import { studioOn } from './svg-studio.js'

const icon = (id) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path id="${id}" d="M5 12h12v5H5z"/></svg>\n`
const SHOP = { id: 'shop', name: 'Shop', root: '/home/ada/shop' }
const [CUP, PAN, LOGO] = ['icons/cup.svg', 'icons/pan.svg', 'brand/logo.svg']
let lab

beforeEach(() => {
  lab = fakeBridge({ [CUP]: icon('cup'), [PAN]: icon('pan'), [LOGO]: icon('logo') })
  lab.bridge.ui.toast = vi.fn(async () => {})
})

// page is one of the studio's pages on the project: the one that has them all, or with a path the tab of that one.
async function page(path, at) {
  const studio = studioOn(lab.bridge)
  const stage = { place: { middle: { x: 12, y: 12 }, zoom: 1 } }
  studio.canvas = { stage, points: { pick() {} }, pen: {}, back: (place) => (stage.place = place) }
  if (path) studio.tab = tabOf(studio, path)
  await studio.start(SHOP)
  await goBack(studio, at)
  return studio
}
const other = async () => {
  const [library, steps] = [new Library(lab.bridge), new Steps(lab.bridge)]
  await Promise.all([library.load(), steps.load()])
  return { library, steps }
}
const heading = (studio) => (render(studio.tab.page(), document.body), document.querySelector('fd-empty')?.getAttribute('heading'))
const undo = async (studio) => (await studio.back()).title

it('has its drawing alone: the others, the gallery and the results are at pages of their own', async () => {
  const studio = await page(CUP)
  expect([studio.place, studio.doc.path]).toEqual(['edit', CUP])
  expect(await studio.open(PAN)).toBeNull()
  studio.go('gallery')
  studio.show([PAN, LOGO])
  studio.showTakes(['t1'])
  expect(lab.opened).toEqual([
    { panel: 'studio', document: PAN, title: 'pan' },
    { panel: 'studio', context: { home: true } },
    { panel: 'studio', context: { files: [PAN, LOGO] } },
    { panel: 'studio', context: { takes: ['t1'] } },
  ])
  expect([studio.place, studio.doc.path]).toEqual(['edit', CUP])
  // A tab begins as the page that it is opened from is set up.
  lab.opened.length = 0
  studio.setUp = () => ({ left: 300, grid: true })
  await studio.open(PAN)
  expect(lab.opened).toEqual([{ panel: 'studio', document: PAN, title: 'pan', context: { look: { left: 300, grid: true } } }])
})

it('is offered by the menu of a drawing, but not in the tab that it has', async () => {
  const on = { rename() {}, ask() {} }
  const titles = (menu) => menu.map((one) => one?.title)
  const studio = await page()
  const entry = (path) => studio.library.entry(path)
  const menu = drawingsMenu(studio, [entry(PAN)], on)
  expect([titles(menu).slice(0, 3), menu[1].keys]).toEqual([['Edit', 'Open in a new tab', undefined], 'Ctrl Enter'])
  await menu[1].run()
  expect(lab.opened).toEqual([{ panel: 'studio', document: PAN, title: 'pan' }])
  expect(titles(drawingsMenu(studio, [entry(PAN), entry(CUP)], on))).not.toContain('Open in a new tab')
  // The gallery's keys are none of the canvas's.
  const open = drawingsMenu(studio, [entry(PAN)], { ...on, open: true })
  expect([titles(open)[0], open.filter((one) => one?.keys).map((one) => one.title)]).toEqual(['Open in a new tab', ['Rename']])
  const tab = await page(CUP)
  expect(titles(drawingsMenu(tab, [entry(CUP)], { ...on, open: true }))[0]).toBe('Copy the SVG')
})

it('stays with its drawing under another name, whoever gave it that, and with what is picked in it', async () => {
  const [studio, wall] = [await page(CUP), await page()]
  await wall.open(CUP)
  const picked = () => studio.nodes.map((node) => studio.doc.drawing.source(node))
  studio.pick([studio.doc.drawing.byId('cup').key])
  await studio.renameFile('mug')
  await wall.reload()
  const at = (one) => [one.place, one.doc?.path]
  expect([at(studio), studio.tab.name, at(wall)]).toEqual([['edit', 'icons/mug.svg'], 'icons/mug.svg', ['edit', 'icons/mug.svg']])
  await acts.moveTo(await other(), ['icons/mug.svg'], 'brand', 'Illustrator')
  await studio.reload()
  expect([at(studio), studio.tab.name, picked()]).toEqual([['edit', 'brand/mug.svg'], 'brand/mug.svg', ['<path id="cup" d="M5 12h12v5H5z"/>']])
  // Its own steps and those of others are taken back here, and it goes along.
  await studio.steps.load()
  expect([await undo(studio), at(studio)]).toEqual(['Move mug', ['edit', 'icons/mug.svg']])
  expect([await undo(studio), at(studio), studio.tab.name, picked()]).toEqual(['Rename cup', ['edit', CUP], CUP, ['<path id="cup" d="M5 12h12v5H5z"/>']])
  expect(lab.bridge.ui.toast).not.toHaveBeenCalled()
  // One that is moved from its own menu says where to: nothing else shows it.
  await moveTo(studio, [CUP], 'brand')
  expect([at(studio), lab.opened, lab.bridge.ui.toast.mock.calls[0][0].title]).toEqual([['edit', 'brand/cup.svg'], [], 'Moved to brand'])
  // A tab that opens after that knows it too.
  expect((await page(CUP)).doc.path).toBe('brand/cup.svg')
})

it('says that its drawing is gone, and an undo there brings back that one and nothing else', async () => {
  const studio = await page(CUP)
  await studio.takes.add({ text: icon('one'), title: 'One', engine: 'ai', by: 'Illustrator' })
  await remove(studio, [studio.library.entry(CUP)])
  await acts.removeAll(await other(), [LOGO], YOU)
  await studio.takes.remove(studio.takes.list[0].id) // an undo in the gallery would bring that back
  await studio.steps.load()
  expect([studio.place, studio.doc, heading(studio), studio.marked.size]).toEqual(['gallery', null, 'cup is not there any more', 0])
  expect([studio.canBack, lab.bridge.ui.toast.mock.calls]).toEqual([{ undo: true, redo: false }, []])
  expect(await undo(studio)).toBe('Delete cup')
  expect([studio.place, studio.doc.path, studio.tab.empty, lab.paths()]).toEqual(['edit', CUP, null, [CUP, PAN]])
})

it('is as it was left: as near, with the same things picked', async () => {
  const one = await page(CUP)
  one.pick([one.doc.drawing.byId('cup').key])
  one.canvas.stage.place = { middle: { x: 6, y: 4 }, zoom: 30 }
  const kept = JSON.parse(JSON.stringify(remembered(null, one)))
  const two = await page(CUP, kept.shop)
  expect([two.doc.path, two.canvas.stage.place.zoom, two.nodes.length]).toEqual([CUP, 30, 1])
  // What it says of another drawing is not for this one.
  const pan = await page(PAN, kept.shop)
  expect([pan.doc.path, pan.canvas.stage.place.zoom, pan.nodes.length]).toEqual([PAN, 1, 0])
})

it('says what is before the person from the page alone that they came to last', async () => {
  const [wall, cup] = [await page(), await page(CUP)]
  const said = async () => (await lab.bridge.store.get({ key: 'picked', scope: 'project' })).value
  cup.here(true)
  wall.here(false)
  wall.mark([PAN])
  wall.sayPicked()
  expect(await said()).toMatchObject({ place: 'edit', open: CUP })
  wall.here(true)
  cup.here(false)
  cup.sayPicked()
  expect(await said()).toMatchObject({ place: 'gallery', marked: [PAN] })
})

it('leaves what an AI does elsewhere to a press: the view is of its own drawing', async () => {
  const studio = await page(CUP)
  const theirs = (studio.theirs = new Theirs(studio))
  await theirs.take({ project: 'shop', by: 'Illustrator', title: 'drew pan', marks: [{ path: PAN, refs: [] }] })
  expect([studio.doc.path, theirs.more().title, lab.opened]).toEqual([CUP, 'Open', []])
  await theirs.more().run()
  expect(lab.opened).toEqual([{ panel: 'studio', document: PAN, title: 'pan' }])
  await remove(studio, [studio.library.entry(CUP)])
  lab.opened.length = 0
  await theirs.take({ project: 'shop', by: 'Illustrator', title: 'drew pan again', marks: [{ path: PAN, refs: [] }] })
  expect([studio.doc, lab.opened]).toEqual([null, []])
  theirs.done()
})

it('is asked for in the gallery with the middle button and with Ctrl Enter, as a link is', () => {
  vi.stubGlobal('ResizeObserver', class { observe() {} })
  document.body.innerHTML = '<div id="host"></div>'
  const host = document.getElementById('host')
  const [tabs, opened] = [[], []]
  const items = ['cup', 'pan'].map((name) => ({ id: name, name }))
  const marks = new Marks(() => wall.lay())
  const on = { items: () => items, size: () => 68, look: ({ name }) => ({ ground: '', name, label: name }), open: ({ id }) => opened.push(id), tab: ({ id }) => tabs.push(id) }
  const wall = new Wall(host, marks, on)
  render(wall.view({ label: 'Drawings', ground: 'light' }), host)
  for (const side of ['clientWidth', 'clientHeight']) Object.defineProperty(wall.el, side, { value: 300 })
  wall.lay()
  const press = (at, type, how) => at.dispatchEvent(new (type === 'keydown' ? KeyboardEvent : MouseEvent)(type, { bubbles: true, cancelable: true, ...how }))
  const tile = wall.el.querySelector('.tile')
  expect(press(tile, 'mousedown', { button: 1 })).toBe(false) // no wheel to scroll with
  press(tile, 'auxclick', { button: 1 })
  press(tile, 'auxclick', { button: 2 })
  marks.mark(['pan'])
  press(wall.list, 'keydown', { key: 'Enter', ctrlKey: true })
  press(wall.list, 'keydown', { key: 'Enter', metaKey: true })
  press(wall.list, 'keydown', { key: 'Enter' })
  expect([tabs, opened, [...marks.marked]]).toEqual([['cup', 'pan', 'pan'], ['pan'], ['pan']])
  vi.unstubAllGlobals()
})
