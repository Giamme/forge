// A step that goes to several files, whose page goes while they are written, as with its window or with the whole computer:
// whoever opens the board next does the rest of it (doc/steps.js).
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { refreshAll } from '../../../internal/extensions/builtin/design/doc/components.js'
import { deskOf, drawsInJsdom } from './design-desk.js'
import { studioOf } from './drawn-frame.js'
import { fakeBridge } from './fake-bridge.js'

const IDS = ['home', 'bag', 'help', 'news', 'tea']
const COPY = /<b>([^<]*)<\/b>/
const page = (words, copy = '') => `<!doctype html>\n<html>\n  <body>\n    <button class="buy"${copy}><b>Buy</b></button>\n    <p>${words}</p>\n  </body>\n</html>\n`
const FILES = {
  'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', frames: IDS.map((id, i) => ({ id, title: id, file: `frames/${id}.html`, x: i * 400, y: 0, width: 390, height: 844 })) }),
  'shop/components/buy.html': page('A button'),
  ...Object.fromEntries(IDS.map((id) => [`shop/frames/${id}.html`, page(`What ${id} says`, ' data-component="buy"')])),
}
const ALL = IDS.length + 1 // the files that say what the component does

let project
beforeEach(() => {
  vi.useFakeTimers({ toFake: ['Date'], now: 1_798_000_000_000 })
  project = fakeBridge(FILES, { now: Date.now })
})
afterEach(() => {
  vi.useRealTimers()
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

const later = (ms = 5000) => vi.setSystemTime(Date.now() + ms)
const said = () => Object.keys(FILES).flatMap((path) => COPY.exec(project.text(path))?.[1] ?? [])
const files = () => Object.fromEntries(project.paths().map((path) => [path, project.text(path)]))
const kept = async () => (await project.bridge.store.get({ key: 'steps:shop', scope: 'project' })).value

// until is the bridge of a page that has so many files written, and then waits for an answer until go() is called: for good
// when it is gone.
function until(n) {
  const { bridge } = project
  const waiting = []
  let left = n
  const held = (work) => (left > 0 ? work() : new Promise((done) => waiting.push(done)).then(work))
  const one = {
    ...bridge,
    files: { ...bridge.files, write: (what) => held(() => (left--, bridge.files.write(what))) },
    store: { ...bridge.store, update: (place, change) => held(() => bridge.store.update(place, change)) },
  }
  const go = () => {
    left = Infinity
    for (const done of waiting.splice(0)) done()
  }
  return { bridge: one, go }
}

// says has the component say something else, and its copies with it.
function says(board, words, title = `It says ${words}`) {
  const draft = board.draft()
  draft.write('components/buy.html', draft.text('components/buy.html').replace(COPY, `<b>${words}</b>`))
  refreshAll(draft)
  return board.commit(draft, { title, by: 'You' })
}
const reaches = (n, words) => vi.waitFor(() => expect(said().filter((one) => one === words)).toHaveLength(n))
const open = () => Board.open(project.bridge, 'shop')

describe('a step that was cut short', () => {
  it('has the rest of it done by the next page, and can be taken back as a whole', async () => {
    says(await Board.open(until(3).bridge, 'shop'), 'Bag')
    await reaches(3, 'Bag')
    later()
    const next = await open()
    expect((await next.goOn()).done.map(({ step }) => step.title)).toEqual(['It says Bag'])
    expect(said()).toEqual(Array(ALL).fill('Bag'))
    expect(next.steps).toMatchObject({ at: 1, going: [] })
    expect(Object.keys(await kept())).toEqual(['list', 'at'])
    await next.undo()
    expect(files()).toEqual(FILES)
  })

  it('is so when it was being taken back, or done again', async () => {
    for (const [back, was, is] of [[true, 'Bag', 'Buy'], [false, 'Buy', 'Bag']]) {
      const first = await open()
      if (back) await says(first, 'Bag').saved
      const gone = await Board.open(until(4).bridge, 'shop')
      void (back ? gone.undo() : gone.redo())
      await reaches(4, is)
      expect(said()).toContain(was)
      later()
      const next = await open()
      expect((await next.goOn()).done.map((note) => note.back)).toEqual([back])
      expect(said()).toEqual(Array(ALL).fill(is))
      expect([next.undoes?.title, next.redoes?.title]).toEqual(back ? [undefined, 'It says Bag'] : ['It says Bag', undefined])
      later()
    }
    await (await open()).undo()
    expect(files()).toEqual(FILES)
  })

  it('is a step also when all of its files had it, and only the list did not', async () => {
    says(await Board.open(until(ALL).bridge, 'shop'), 'Bag')
    await reaches(ALL, 'Bag')
    expect((await kept()).list).toEqual([])
    later()
    const next = await open()
    await next.goOn()
    expect(next.undoes.files).toHaveLength(ALL)
    await next.undo()
    expect(files()).toEqual(FILES)
  })

  it('does not take the one after it along', async () => {
    const gone = await Board.open(until(3).bridge, 'shop')
    says(gone, 'Bag')
    says(gone, 'Basket')
    await reaches(3, 'Bag')
    later()
    await (await open()).goOn()
    expect(said()).toEqual(Array(ALL).fill('Bag'))
  })

  it('is left to a page that may still be at it, and is there once when that one was only slow', async () => {
    const slow = until(3)
    const { saved } = says(await Board.open(slow.bridge, 'shop'), 'Bag')
    await reaches(3, 'Bag')
    later(1500)
    const next = await open()
    expect(await next.goOn()).toEqual({ done: [], isLater: true })
    expect(said()).toContain('Buy')
    // The computer slept, and both go on.
    later()
    expect((await next.goOn()).done).toHaveLength(1)
    slow.go()
    await saved
    await next.loadSteps()
    expect(next.steps).toMatchObject({ at: 1, going: [], list: [{ title: 'It says Bag' }] })
    await next.undo()
    expect(files()).toEqual(FILES)
  })

  it('is forgotten where its files were put back meanwhile, as with git', async () => {
    says(await Board.open(until(3).bridge, 'shop'), 'Bag')
    await reaches(3, 'Bag')
    for (const [path, text] of Object.entries(FILES)) project.put(path, text)
    later()
    const next = await open()
    expect(await next.goOn()).toEqual({ done: [], isLater: false })
    expect(files()).toEqual(FILES)
    expect([next.steps.list, await kept()]).toEqual([[], { list: [], at: 0 }])
  })

  it('leaves what somebody wrote in a file since', async () => {
    says(await Board.open(until(3).bridge, 'shop'), 'Bag')
    await reaches(3, 'Bag')
    const all = Object.keys(FILES).filter((path) => COPY.test(project.text(path)))
    const [has] = all.filter((path) => project.text(path).includes('Bag'))
    const [misses, own] = all.filter((path) => project.text(path).includes('Buy'))
    for (const path of [has, misses]) project.put(path, project.text(path).replace('</p>', ', and more</p>'))
    project.put(own, project.text(own).replace('Buy', 'Take it'))
    later()
    await (await open()).goOn()
    expect([has, misses].map((path) => /<b>Bag<\/b>[^]*, and more</.test(project.text(path)))).toEqual([true, true])
    expect(said().filter((one) => one !== 'Bag')).toEqual(['Take it'])
  })

  it('is told of before the first of its files is written, unless it has only one', async () => {
    const board = await open()
    const update = vi.spyOn(project.bridge.store, 'update')
    await board.change('Another word', 'You', (draft) => draft.write('frames/home.html', draft.text('frames/home.html').replace('What', 'All that')))
    expect(update).toHaveBeenCalledTimes(1)
    update.mockImplementationOnce(async (place, change) => {
      expect(said()).toEqual(Array(ALL).fill('Buy'))
      expect(change(await kept()).going).toMatchObject([{ step: { title: 'It says Bag' }, back: null }])
      throw new Error('the disk is full')
    })
    await says(board, 'Bag').saved // the note could not be written, and the files have it all the same
    expect(said()).toEqual(Array(ALL).fill('Bag'))
    expect(board.steps.list.map((step) => step.title)).toEqual(['Another word', 'It says Bag'])
  })
})

it('is brought to its end before an AI reads the board', async () => {
  drawsInJsdom()
  const desk = deskOf(FILES)
  ;({ project } = desk)
  says(await Board.open(until(3).bridge, 'shop'), 'Bag')
  await reaches(3, 'Bag')
  later()
  await desk.use('read', { board: 'shop' })
  expect(said()).toEqual(Array(ALL).fill('Bag'))
})

describe('the page', () => {
  const PAGES = Object.fromEntries(['home', 'bag', 'help'].map((id) => [id, [`<p>${id}</p>`]]))
  const words = (draft) => {
    for (const id of Object.keys(PAGES)) draft.write(`frames/${id}.html`, draft.text(`frames/${id}.html`).replace('<p>', '<p>All of '))
  }

  it('does the rest of what another one left, and says so', async () => {
    const { studio, project: shop } = await studioOf(PAGES)
    project = shop
    const gone = await Board.open(until(2).bridge, 'shop')
    const draft = gone.draft()
    words(draft)
    gone.commit(draft, { title: 'More words', by: 'You' })
    await vi.waitFor(() => expect(project.log.filter((line) => line.startsWith('write'))).toHaveLength(2))
    later()
    await studio.board.loadSteps()
    studio.bridge.ui.toast = vi.fn(async () => {})
    await studio.goOn()
    expect(studio.bridge.ui.toast.mock.calls).toEqual([[{ title: '"More words" is in all its files now', description: 'It was cut short when its page closed.' }]])
    for (const id of Object.keys(PAGES)) expect(studio.board.text(`frames/${id}.html`)).toContain(`<p>All of ${id}`)
    // There is nothing more to do, and nothing to say.
    await studio.goOn()
    expect(studio.bridge.ui.toast).toHaveBeenCalledTimes(1)
  })

  it('says that it is not saved while a change takes long, and no longer once it is there', async () => {
    const { studio } = await studioOf(PAGES)
    vi.useFakeTimers()
    let done
    const saved = studio.sends(new Promise((resolve) => (done = resolve)))
    vi.advanceTimersByTime(200)
    expect(studio.unsaved.size).toBe(0)
    vi.advanceTimersByTime(200)
    expect(studio.unsaved.size).toBe(1)
    done('step')
    expect([await saved, studio.unsaved.size]).toEqual(['step', 0])
  })
})
