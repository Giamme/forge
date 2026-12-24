// Pictures that a person brings: on a page, in the place of another, or beside the pages in frames of their own.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { bringPictures, pictureOf, placePictures } from '../../../internal/extensions/builtin/design/view/pictures.js'
import { drawnFrame, studioOf } from './drawn-frame.js'

const SIZES = { 'cup.png': [320, 200], 'wide.png': [2880, 900] }
let on
const file = (name, type = 'image/png') => new File([name], name, { type })
const frames = () => on.board.frames.map(({ title, x, y, width, height }) => [title, x, y, width, height])
const text = async (frame) => (await on.board.busy, on.text(frame))

beforeEach(async () => {
  on = await studioOf({ home: ['<p id="p">Tea</p>', ''], tea: ['', ''] })
  on.studio.canvas = {
    el: document.createElement('div'),
    viewOf: (id) => drawnFrame(on.board, id).view,
    usesOf: () => null,
    show: vi.fn(),
    stage: { seen: () => ({ x: 0, y: 2000, width: 800, height: 600 }), world: ({ clientX, clientY }) => ({ x: clientX, y: clientY }) },
    at: () => ({}), // the pointer is over no page
  }
  // A browser shows those whose size is known here, by the name in their address or by the file behind it.
  const behind = new Map()
  vi.stubGlobal('URL', Object.assign(class extends URL {}, { createObjectURL: (one) => (behind.set(`blob:${behind.size}`, one.name), `blob:${behind.size - 1}`), revokeObjectURL: () => {} }))
  vi.stubGlobal('Image', class {
    async decode() {
      const size = SIZES[behind.get(this.src) ?? /([^/]+?)(\?|$)/.exec(this.src)[1]]
      if (!size) throw new Error('no picture')
      ;[this.naturalWidth, this.naturalHeight] = size
    }
  })
})
afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

it('go after what is picked, as large as they are', async () => {
  on.pick(['p'])
  await placePictures(on.studio, [file('cup.png')])
  expect(await text()).toMatch(/<p id="p">Tea<\/p>\s*<img src="..\/assets\/cup.png" alt="" width="320" height="200" style="[^"]*height: auto/)
})

it('get frames of their own beside the pages, in one step', async () => {
  on.pick(['p'])
  await placePictures(on.studio, [file('cup.png'), file('wide.png')], { clientX: 200, clientY: 1200 })
  expect(frames().slice(2)).toEqual([['cup', 40, 1100, 320, 200], ['wide', 440, 1100, 1440, 450]])
  expect(await text()).not.toContain('<img')
  expect(await text('cup')).toContain('<img src="../assets/cup.png" alt="" style="position: absolute; inset: 0; width: 100%; height: 100%; object-fit: cover" />')
  expect(on.studio.frames.map((one) => one.id)).toEqual(['cup', 'wide'])
  await on.board.undo()
  expect(frames()).toHaveLength(2)
  expect(on.project.has('shop/assets/cup.png')).toBe(false)
})

it('do so too from the assets, and with several pages of which none is picked', async () => {
  on.studio.pick([])
  await placePictures(on.studio, [file('cup.png')])
  expect(frames().at(-1)).toEqual(['cup', 240, 2200, 320, 200])
  await pictureOf(on.studio, 'assets/cup.png').alone({ x: 0, y: 5000 })
  expect(frames().at(-1)).toEqual(['cup', -160, 4900, 320, 200])
  expect(on.board.assets.map((one) => one.path)).toEqual(['assets/cup.png'])
})

it('of the same name are all kept, pasted one right after the other, and beside one that another page just brought', async () => {
  on.studio.pick([])
  const clipped = (words) => new File([words], 'cup.png', { type: 'image/png' })
  // Another page's, of which this one has not heard yet.
  await on.project.bridge.files.put({ folder: 'design/boards', path: 'shop/assets/cup.png', data: await clipped('theirs').arrayBuffer() })
  await Promise.all([placePictures(on.studio, [clipped('first')]), placePictures(on.studio, [clipped('second')])])
  const says = (path) => on.project.text(`shop/${path}`)
  expect(on.board.assets.map(({ path }) => [path, says(path)])).toEqual([['assets/cup-2.png', 'first'], ['assets/cup-3.png', 'second'], ['assets/cup.png', 'theirs']])
  await on.board.undo()
  expect(on.board.assets.map(({ path }) => path)).toEqual(['assets/cup-2.png', 'assets/cup.png'])
})

it('are none when a browser cannot show them', async () => {
  const broken = file('broken.png')
  await expect(bringPictures(on.studio, [file('cup.png'), broken])).rejects.toThrow('broken.png is no picture that a browser can show')
  expect(on.board.assets).toEqual([])
  expect(on.board.steps.list).toEqual([])
})

it('go nowhere once the person left the board', async () => {
  on.pick(['p'])
  const { board } = on
  const done = placePictures(on.studio, [file('cup.png')])
  on.studio.board = null
  await done
  expect(board.steps.list).toEqual([])
})
