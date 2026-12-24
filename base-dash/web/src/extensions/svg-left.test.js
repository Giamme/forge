// Where a person was in SVG Studio, for when its page is opened again: the app drops it as soon as one goes to another page.
import { beforeEach, describe, expect, it } from 'vitest'
import { goBack, remembered, whereIs } from '../../../internal/extensions/builtin/svg/view/left.js'
import { fakeBridge } from './fake-bridge.js'
import { studioOn } from './svg-studio.js'

const KETTLE = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"><path id="pot" d="M5 12h12v5H5z"/><g><path d="M2 12h20"/><path d="M3 3h9"/></g></svg>\n'

let disk

beforeEach(() => {
  disk = fakeBridge({ 'icons/kettle.svg': KETTLE, 'icons/b.svg': KETTLE, 'brand/logo.svg': KETTLE })
})

// open is the page as it opens in a project, on a canvas that has its own idea of where to begin.
async function open(id = 'p') {
  const studio = studioOn(disk.bridge)
  const stage = { place: { middle: { x: 12, y: 12 }, zoom: 1 } }
  studio.canvas = { stage, back: (place) => (stage.place = place) }
  await studio.start({ id, name: 'Shop', root: '/' })
  return studio
}

describe('a page that is opened again', () => {
  it('has the same drawing on the canvas, the same things picked in it, and is as near', async () => {
    const one = await open()
    await one.open('icons/kettle.svg')
    const { drawing } = one.doc
    const line = [...drawing.elements.values()].find((node) => drawing.source(node).startsWith('<path d="M3 3h9'))
    one.pick([drawing.byId('pot').key, line.key])
    one.canvas.stage.place = { middle: { x: 6, y: 4 }, zoom: 30 }
    const kept = JSON.parse(JSON.stringify(remembered(null, one)))

    const two = await open()
    await goBack(two, kept.p)
    expect([two.place, two.doc.path, two.canvas.stage.place]).toEqual(['edit', 'icons/kettle.svg', { middle: { x: 6, y: 4 }, zoom: 30 }])
    expect(two.nodes.map((node) => two.doc.drawing.source(node))).toEqual(['<path id="pot" d="M5 12h12v5H5z"/>', '<path d="M3 3h9"/>'])
  })

  it('is at the same shelf, or in the gallery when what was open is gone', async () => {
    const one = await open()
    one.shelf = { kind: 'folder', path: 'icons' }
    const shelf = whereIs(one)
    await one.open('brand/logo.svg')
    const drawing = whereIs(one)
    await disk.bridge.files.remove({ folder: '.', path: 'brand/logo.svg', gone: true })

    const two = await open()
    await goBack(two, shelf)
    expect([two.place, two.shelf]).toEqual(['gallery', { kind: 'folder', path: 'icons' }])
    await goBack(two, { folder: 'gone' })
    await goBack(two, drawing)
    await goBack(two, undefined)
    expect([two.place, two.shelf, two.doc]).toEqual(['gallery', { kind: 'folder', path: 'icons' }, null])
  })

  it('leaves a person alone who went somewhere else meanwhile', async () => {
    const studio = await open()
    const back = goBack(studio, { open: 'icons/kettle.svg', picked: ['#pot'], view: { middle: { x: 9, y: 9 }, zoom: 9 } })
    studio.go('make')
    await back
    expect([studio.place, studio.doc, studio.canvas.stage.place.zoom]).toEqual(['make', null, 1])
  })

  it('knows it of each project, the last twelve', async () => {
    let kept
    for (let i = 0; i < 14; i++) kept = remembered(kept, await open(`p${i}`))
    expect(Object.keys(kept)).toHaveLength(12)
    expect(Object.keys(kept)[0]).toBe('p13')
    expect(kept.p13).toEqual({})
  })
})

describe('what the AI’s tools are told', () => {
  it('is another drawing at once, so that one that asks in the same moment works on that', async () => {
    const before = async () => (await disk.bridge.store.get({ key: 'picked', scope: 'project' })).value
    const studio = studioOn(disk.bridge)
    await studio.start({ id: 'p', name: 'Shop', root: '/' })
    await studio.open('icons/kettle.svg')
    expect(await before()).toMatchObject({ place: 'edit', open: 'icons/kettle.svg' })
    await studio.open('icons/b.svg')
    expect(await before()).toMatchObject({ open: 'icons/b.svg' })
    studio.go('gallery')
    expect(await before()).toMatchObject({ place: 'gallery', marked: ['icons/b.svg'] })
  })
})
