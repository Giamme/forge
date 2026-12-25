// The SVG studio's pages where new drawings are made, without their pictures: which order of the tracer counts, what a
// drawing becomes where it goes, and what is made of a picture.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Drawing } from '../../../internal/extensions/builtin/svg/doc/drawing.js'
import { trace } from '../../../internal/extensions/builtin/svg/trace/trace.js'
import { Several } from '../../../internal/extensions/builtin/svg/view/bring.js'
import { FromPicture } from '../../../internal/extensions/builtin/svg/view/make-picture.js'
import { Tracing } from '../../../internal/extensions/builtin/svg/view/tracing.js'
import { Where } from '../../../internal/extensions/builtin/svg/view/where.js'
import { fakeBridge } from './fake-bridge.js'
import { studioOn } from './svg-studio.js'

// A worker that answers when it is told to.
const worker = () => ({ postMessage: vi.fn(), terminate: vi.fn(), says(data) { this.onmessage({ data }) } })

describe('the tracer in its thread', () => {
  let made
  let tracing
  const pixels = { width: 1, height: 1, data: new Uint8ClampedArray(4) }
  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['performance'] })
    vi.advanceTimersByTime(1000)
    made = []
    tracing = new Tracing(() => (made.push(worker()), made.at(-1)))
  })
  afterEach(() => vi.useRealTimers())

  it('answers the newest order only, and is given the same picture once', async () => {
    const first = tracing.trace(pixels, { detail: 1 })
    const second = tracing.trace(pixels, { detail: 2 })
    expect(await first).toBeNull()
    made[0].says({ id: 1, late: true })
    made[0].says({ id: 2, done: { text: 'two' } })
    expect(await second).toEqual({ text: 'two' })
    expect(made).toHaveLength(1)
    expect(made[0].postMessage.mock.calls.map(([{ id, settings, pixels }]) => [id, settings.detail, !!pixels])).toEqual([[1, 1, true], [2, 2, false]])
  })

  it('gives up one that is long at work for a newer one', async () => {
    const first = tracing.trace(pixels, {})
    vi.advanceTimersByTime(600)
    const second = tracing.trace(pixels, {})
    expect(await first).toBeNull()
    expect(made[0].terminate).toHaveBeenCalled()
    // The new thread knows nothing of the picture yet.
    expect(made[1].postMessage.mock.calls[0][0].pixels).toBeTruthy()
    made[1].says({ id: 2, done: { text: 'two' } })
    expect((await second).text).toBe('two')
  })

  it('says how far it is, and what went wrong', async () => {
    const heard = []
    tracing.tell = (...said) => heard.push(said)
    const order = tracing.trace(pixels, {})
    made[0].says({ id: 1, stage: 'Its colours', share: 0.2 })
    made[0].says({ id: 1, wrong: 'There is nothing in the picture' })
    await expect(order).rejects.toThrow('There is nothing in the picture')
    expect(heard).toEqual([['Its colours', 0.2]])
  })
})

const icon = (body, line = 2) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="${line}" stroke-linecap="round" stroke-linejoin="round">${body}</svg>`
const SET = Object.fromEntries(['M4 12h16', 'M12 4v16', 'M4 4l16 16', 'M20 4L4 20'].map((d, i) => [`src/icons/${i}.svg`, icon(`<path d="${d}"/>`)]))
let studio
let disk
beforeEach(async () => {
  const { bridge } = (disk = fakeBridge(SET))
  studio = studioOn({ ...bridge, ui: { ...bridge.ui, toast: vi.fn(async () => {}) } })
  await studio.start({ id: 'p', name: 'Shop', root: '/' })
  await Promise.all(studio.library.entries.map((entry) => studio.library.facts(entry)))
})
const root = (text) => Object.fromEntries(new Drawing(text).root.attrs.map((one) => [one.name, one.value]))

describe('where a new drawing goes', () => {
  const art = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 96 96"><path d="M8 48h80" fill="none" stroke="#dc2828" stroke-width="6"/></svg>'

  it('is made one of the others when its folder was chosen, and not before that', () => {
    const where = new Where(studio)
    expect(where.join).toBe(false)
    expect(where.fit(art)).toBe(art)
    where.to = 'src/icons'
    expect(where.join).toBe(true)
    const text = where.fit(art)
    expect(root(text).viewBox).toBe('0 0 24 24')
    // Its line runs over the room that an icon has, two wide, in the colour of the text.
    expect(text).toMatch(/d="M3 12h18"/)
    expect(text).toMatch(/stroke="currentColor"/)
    expect(text).toMatch(/stroke-width="2"/)
    expect(text).toMatch(/stroke-linecap="round"/)
    // A photo is hardly one of a set, unless a person says so.
    where.apart = true
    expect(where.join).toBe(false)
    where.joins = true
    expect(where.join).toBe(true)
  })

  it('can be cut to what is drawn, or scaled to a size', () => {
    const where = new Where(studio)
    where.size = 'tight'
    expect(root(where.fit(art)).viewBox).toBe('8 45 80 6')
    where.size = 48
    expect(root(where.fit(art)).viewBox).toBe('0 0 48 48')
    expect(where.fit(art)).toMatch(/stroke-width="3"/)
  })
})

describe('a drawing from a picture', () => {
  // A red square on nothing, and a blue one beside it.
  const data = new Uint8ClampedArray(40 * 40 * 4)
  for (let y = 0; y < 40; y++) for (let x = 0; x < 40; x++) if (y > 9 && y < 30 && (x < 15 || x > 24) && x > 4 && x < 35) data.set(x < 20 ? [220, 40, 40, 255] : [30, 90, 220, 255], (y * 40 + x) * 4)
  const pixels = { width: 40, height: 40, data }
  const picture = { name: 'two squares.png', path: 'art/two squares.png', size: 900, width: 40, height: 40, address: 'blob:x', kind: 'drawing', read: new Map([[40, pixels]]) }
  let way
  let tracer
  beforeEach(async () => {
    studio.bridge.worker = () => {
      const one = worker()
      one.postMessage = ({ id, settings }) => queueMicrotask(() => one.says({ id, done: trace(pixels, settings) }))
      return one
    }
    way = new FromPicture(studio)
    ;({ tracer } = way.drawers)
    tracer.measure = vi.fn()
    Object.assign(way, { picture, name: 'two squares' })
    await tracer.begin()
  })

  it('is of the picture that was asked for last, also when one before it is read later', async () => {
    const reads = new Map()
    const closed = []
    vi.stubGlobal('createImageBitmap', (blob) => new Promise((done) => reads.set(blob.name, () => done({ width: 1, height: 1, close: () => closed.push(blob.name) }))))
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:it', revokeObjectURL: () => {} }))
    tracer.begin = async () => {}
    way.picture = null
    const [large, small] = ['large.png', 'small.png'].map((name) => way.begin(new File(['x'], name)))
    reads.get('small.png')()
    await small
    reads.get('large.png')()
    await large
    expect([way.picture.name, way.name, closed]).toEqual(['small.png', 'small', ['large.png']])
  })

  it('is what the tracer makes of it, in other colours when a person gives it some', async () => {
    expect(way.text).toMatch(/fill="#dc2828"/)
    tracer.swaps.set('#dc2828', '#111111')
    way.finish()
    expect(way.text).toMatch(/fill="#1{3,6}"/)
    // They stay when it is drawn again.
    tracer.set('smooth', 0.8)
    await vi.waitFor(() => expect(tracer.busy).toBeNull())
    expect(way.result.settings.smooth).toBe(0.8)
    expect(way.text).not.toMatch(/#dc2828/)
  })

  it('lies on the ground it can be seen on, until one turns it', () => {
    const { compared } = way
    const grounds = () => [compared.ground, studio.ground]
    studio.ground = 'dark'
    expect(grounds()).toEqual(['dark', 'dark'])
    // Ink that is as dark as the ground of all drawings.
    for (const color of ['#dc2828', '#1e5adc']) tracer.swaps.set(color, '#14141e')
    way.finish()
    expect(grounds()).toEqual(['light', 'dark'])
    compared.turn()
    expect(grounds()).toEqual(['dark', 'dark'])
    // It stays there while one tries what else the tracer can make of it.
    way.finish()
    expect(grounds()).toEqual(['dark', 'dark'])
    compared.turn()
    expect(grounds()).toEqual(['light', 'dark'])
    // Where it is seen, the ground is that of all drawings, and each turn is one that shows.
    studio.ground = 'light'
    expect(grounds()).toEqual(['light', 'light'])
    compared.turn()
    expect(grounds()).toEqual(['dark', 'dark'])
    compared.turn()
    expect(grounds()).toEqual(['light', 'dark'])
  })

  it('goes into the project as a file, or waits among the results with what made it', async () => {
    way.where.to = 'art'
    await way.put(false)
    expect(disk.text('art/two-squares.svg')).toBe(`${way.text.trimEnd()}\n`)
    expect(studio.marked).toEqual(new Set(['art/two-squares.svg']))
    tracer.settings = { ...tracer.settings, detail: 0.9 }
    await tracer.trace()
    await way.keep()
    expect(studio.takes.list[0]).toMatchObject({ title: 'two squares', engine: 'tracer', from: 'art/two squares.png', settings: { detail: 0.9 } })
    expect(studio.takes.list[0].picture).toBeUndefined()
  })

  describe('while its folder is still being looked over', () => {
    // An icon of the folder has just changed, so that nobody knows yet what the icons there share.
    beforeEach(async () => {
      way.where.to = 'src/icons'
      await disk.bridge.files.write({ folder: '.', path: 'src/icons/0.svg', text: icon('<path d="M4 13h16"/>') })
      await studio.library.load()
      way.finish()
    })

    it('becomes one of the icons there as soon as it is known what they share', async () => {
      expect([way.where.join, root(way.text).viewBox]).toEqual([false, '0 0 40 40'])
      await studio.library.learn('src/icons')
      expect([way.where.join, root(way.text).viewBox]).toEqual([true, '0 0 24 24'])
    })

    it('waits for that when a person puts it there at once', async () => {
      await way.put(false)
      expect(root(disk.text('src/icons/two-squares.svg')).viewBox).toBe('0 0 24 24')
    })
  })
})

describe('several pictures at once', () => {
  let studio
  let several
  let toast
  let answers // what the tracer makes of each picture
  const picture = (name) => new File([name], name, { type: 'image/png' })
  beforeEach(async () => {
    // What a page of a browser has: pictures of one colour, whose size is that of their name.
    vi.stubGlobal('createImageBitmap', async (blob) => {
      const name = await blob.text()
      if (name.startsWith('broken')) throw new Error('not one')
      return { width: name.length, height: 4, close: vi.fn() }
    })
    URL.createObjectURL = () => 'blob:x'
    URL.revokeObjectURL = () => {}
    vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockImplementation(function () {
      return { drawImage: () => {}, getImageData: () => ({ width: this.width, height: this.height, data: new Uint8ClampedArray(this.width * this.height * 4).fill(200) }) }
    })
    vi.spyOn(HTMLCanvasElement.prototype, 'toBlob').mockImplementation((done) => done(new Blob(['copy'])))
    toast = vi.fn(async () => {})
    answers = []
    const { bridge } = fakeBridge({ 'icons/a.svg': '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24"/>\n' })
    bridge.worker = () => {
      const made = worker()
      made.postMessage = ({ id, pixels }) => {
        const n = pixels.width - '.png'.length
        answers.push(n)
        queueMicrotask(() => made.says({ id, done: { text: `<svg xmlns="http://www.w3.org/2000/svg"><path d="M${n} 0h2"/></svg>`, shapes: n === 5 ? 0 : 1, kind: 'drawing' } }))
      }
      return made
    }
    studio = studioOn({ ...bridge, ui: { ...bridge.ui, toast } })
    await studio.start({ id: 'p', name: 'Shop', root: '/' })
    several = studio.several = new Several(studio)
  })
  afterEach(() => vi.unstubAllGlobals())
  const told = () => toast.mock.calls.map(([{ title, description }]) => [title, description])

  it('are drawn one after another, wait under Results in their order, and are marked there', async () => {
    const work = several.draw(['a.png', 'bb.png', 'ccc.png'].map(picture))
    expect([studio.place, studio.shelf.kind, several.all]).toEqual(['gallery', 'takes', 3])
    await expect(several.draw([picture('d.png')])).rejects.toThrow('still being drawn')
    await work
    expect(answers).toEqual([3, 2, 1])
    expect(studio.takes.list.map(({ title, from, copied }) => [title, from, copied])).toEqual([['a', 'a.png', true], ['bb', 'bb.png', true], ['ccc', 'ccc.png', true]])
    expect([...studio.marked]).toEqual(studio.takes.list.map((take) => take.id))
    expect(several.all).toBe(0)
    expect(toast).not.toHaveBeenCalled()
  })

  it('leave out the ones with nothing in them, and say which', async () => {
    await several.draw(['a.png', 'empty.png', 'broken.png', 'bb.png'].map(picture))
    expect(studio.takes.list.map((take) => take.title)).toEqual(['a', 'bb'])
    expect(told()).toEqual([['2 pictures were left out', 'There is nothing to draw in empty.png. broken.png does not read as a picture.']])
  })

  it('stop when somebody says so, or goes to another project, and leave a person where they went', async () => {
    const work = several.draw(['a.png', 'bb.png', 'ccc.png'].map(picture))
    several.stop()
    await work
    expect(studio.takes.list).toHaveLength(0)
    const again = several.draw(['a.png', 'bb.png'].map(picture))
    studio.shelf = { kind: 'all' }
    await again
    expect(studio.shelf.kind).toBe('all')
    expect(told()).toEqual([['2 drawings made', 'They wait under Results.']])
    const { takes } = studio
    const third = several.draw(['a.png', 'bb.png', 'ccc.png'].map(picture))
    await studio.start({ id: 'q', name: 'Other', root: '/other' })
    await third
    expect(takes.list.length).toBeLessThan(5)
    expect(studio.marked.size).toBe(0)
  })
})
