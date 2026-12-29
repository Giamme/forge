// Where Imagine draws: the line of what is wanted, the library that keeps what came of it, and the door between the page
// that draws and those that a person has open.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Door } from '../../../extensions/imagine/engine/door.js'
import { Room, said, share } from '../../../extensions/imagine/engine/room.js'
import { Library } from '../../../extensions/imagine/library/library.js'
import { headOf } from '../../../extensions/imagine/pictures/head.js'
import { Background } from '../../../internal/extensions/kit/background.js'
import { drawing, imagineWorld, later, Painter, until } from './imagine-world.js'

const WANTED = { words: 'A red kettle on a table', sent: 'A red kettle on a table. Ink line', look: 'Ink line', width: 256, height: 128, count: 1, seed: 7, engine: null, by: 'You', project: { id: 'shop', name: 'Shop' } }

let world, painter
beforeEach(() => {
  drawing()
  world = imagineWorld()
  painter = new Painter()
})
afterEach(() => vi.useRealTimers())

const readsOf = async (library) => new Library(library.bridge).load()

describe('the line', () => {
  it('draws one after the other, and keeps each picture as soon as it is there', async () => {
    const { room, library } = world.unseen([painter])
    const [first, second] = [room.order({ ...WANTED, count: 2 }), room.order({ ...WANTED, words: 'A blue cup', sent: 'A blue cup', look: undefined, by: 'Claude' })]
    expect(room.orders.map(({ stage }) => stage)).toEqual(['waits', 'waits'])
    expect(await first.done).toEqual({ drawing: first.id, refs: [`${first.id}-1`, `${first.id}-2`], why: null })
    await second.done
    expect(room.orders).toEqual([])
    expect(painter.asked).toEqual([
      { words: WANTED.sent, width: 256, height: 128, seed: 7 },
      { words: WANTED.sent, width: 256, height: 128, seed: 8 },
      { words: 'A blue cup', width: 256, height: 128, seed: 7 },
    ])
    // Another page reads the same from the file.
    const { drawings } = await readsOf(library)
    expect(drawings.map(({ words, look, by, model, pictures }) => [words, look, by, model, pictures.map(({ seed }) => seed)])).toEqual([
      ['A blue cup', null, 'Claude', 'Bonsai Image 4B', [7]],
      ['A red kettle on a table', 'Ink line', 'You', 'Bonsai Image 4B', [7, 8]],
    ])
    const [picture] = drawings[1].pictures
    const month = new Date().toISOString().slice(0, 7)
    expect(picture).toMatchObject({ n: 1, width: 256, height: 128, path: `pictures/${month}/red-kettle-table-${first.id}-1.png`, small: `pictures/${month}/red-kettle-table-${first.id}-1-s.webp` })
    const file = (await world.own.bridge.files.read({ folder: 'own', path: picture.path })).data
    expect([headOf(file), file.length]).toEqual([{ kind: 'png', width: 256, height: 128, moves: false }, picture.bytes])
  })

  it('draws with the first that can, or with the one that is asked for', async () => {
    const [comfy, own] = [new Painter('comfyui'), painter]
    const { room, library } = world.unseen([comfy, own])
    comfy.lacks = 'ComfyUI does not run on this computer.'
    await room.order(WANTED).done
    comfy.lacks = null
    await room.order(WANTED).done
    await room.order({ ...WANTED, engine: 'bonsai' }).done
    expect(library.drawings.map(({ engine }) => engine)).toEqual(['bonsai', 'comfyui', 'bonsai'])
    comfy.lacks = 'ComfyUI does not run on this computer.'
    await expect(room.order({ ...WANTED, engine: 'comfyui' }).done).rejects.toThrow(/^ComfyUI does not run on this computer\.$/)
    own.lacks = 'The model is not on this computer.'
    await expect(room.order(WANTED).done).rejects.toThrow('ComfyUI does not run on this computer. The model is not on this computer.')
    // The line goes on after one that came to nothing.
    own.lacks = null
    expect((await room.order(WANTED).done).refs).toHaveLength(1)
  })

  it('stops what waits, and what is drawn, which keeps the pictures that are there', async () => {
    const { room, library } = world.unseen([painter])
    painter.hold = async (_words, step) => {
      if (painter.asked.length === 2 && step === 1) room.stop(first.id)
    }
    const first = room.order({ ...WANTED, count: 3 })
    const second = room.order(WANTED)
    room.stop(second.id)
    expect(await first.done).toEqual({ drawing: first.id, refs: [`${first.id}-1`], why: 'stopped' })
    expect(await second.done).toEqual({ drawing: null, refs: [], why: 'stopped' })
    expect(painter.asked).toHaveLength(2)
    expect((await readsOf(library)).pictures).toHaveLength(1)
    // Whoever asked can go away, or have only so much time.
    const gone = new AbortController()
    painter.hold = () => later()
    const third = room.order(WANTED, { signal: gone.signal })
    gone.abort()
    expect(await third.done).toMatchObject({ refs: [], why: 'stopped' })
    expect(await room.order({ ...WANTED, count: 9 }, { until: performance.now() + 60 }).done).toMatchObject({ why: 'late' })
  })

  it('lets go at once of what is stopped or late before it is drawn, whatever is drawn in front of it', async () => {
    const { room } = world.unseen([painter])
    let go
    painter.hold = () => new Promise((done) => (go = done))
    const first = room.order(WANTED)
    await until(() => expect(go).toBeDefined())
    const over = [room.order(WANTED), room.order(WANTED, { until: performance.now() + 20 }), room.order(WANTED, { signal: AbortSignal.abort() })]
    const last = room.order({ ...WANTED, seed: 9 })
    room.stop(over[0].id)
    expect(await Promise.all(over.map((one) => one.done))).toEqual(['stopped', 'late', 'stopped'].map((why) => ({ drawing: null, refs: [], why })))
    expect(room.orders).toEqual([first, last])
    painter.hold = null
    go()
    await last.done
    expect(painter.asked.map(({ seed }) => seed)).toEqual([7, 9])
  })

  it('keeps what was drawn when the next one fails, and has the engine begin anew', async () => {
    const { room } = world.unseen([painter])
    painter.hold = () => painter.asked.length === 2 && (painter.wrong = 'The graphics card went away.')
    expect(await room.order({ ...WANTED, count: 2 }).done).toMatchObject({ refs: [expect.stringMatching(/-1$/)], why: null, wrong: 'The graphics card went away.' })
    expect(painter.closed).toBe(1)
    await expect(room.order(WANTED).done).rejects.toThrow('The graphics card went away.')
  })

  it('gives the card its memory back after a rest, and not while it draws', async () => {
    const { room } = world.unseen([painter], { rest: 30 })
    painter.hold = () => new Promise((done) => setTimeout(done, 15))
    await room.order({ ...WANTED, count: 1 }).done
    await room.order(WANTED).done
    expect(painter.closed).toBe(0)
    await until(() => expect(painter.closed).toBe(1))
  })

  it('shows itself in the app’s status bar, whose key stops it', async () => {
    const { room } = world.unseen([painter])
    painter.hold = async (_words, step) => step === 2 && world.emit('jobs.stop', { id: 1 })
    expect(await room.order({ ...WANTED, count: 2 }).done).toMatchObject({ why: 'stopped' })
    expect(world.jobs).toEqual([expect.objectContaining({ title: 'Drawing A red kettle on a table', over: true })])
    // Where another job is in the bar, it draws all the same.
    painter.hold = null
    world.bridge.jobs.start = async () => {
      throw new Error('Another job runs.')
    }
    expect((await room.order(WANTED).done).refs).toHaveLength(1)
  })

  it('shows a picture as it is becoming, and learns how long one takes', async () => {
    const seen = []
    const { room, library } = world.unseen([painter], { show: (one) => seen.push(one) })
    painter.hold = later
    const order = room.order(WANTED)
    await order.done
    await until(() => expect(seen).toHaveLength(3))
    expect(seen.map(({ id, n, step }) => [id === order.id, n, step])).toEqual([[true, 1, 1], [true, 1, 2], [true, 1, 3]])
    expect(seen[0].src).toMatch(/^data:image\/webp;base64,/)
    const { draws, at } = library.pace.bonsai
    expect(draws).toBeGreaterThan(0)
    expect(Date.now() - at).toBeLessThan(5000)
  })

  it('says how far it is', () => {
    const at = (fields) => Math.round(share({ count: 1, n: 1, ...fields }) * 100) / 100
    expect([at({ stage: 'waits' }), at({ stage: 'reads', read: 0.5 }), at({ stage: 'words' }), at({ stage: 'draws', step: 2, steps: 4 }), at({ stage: 'ends' })]).toEqual([0, 0.04, 0.08, 0.53, 0.95])
    expect(at({ stage: 'ends', count: 2, n: 2 })).toBe(0.98)
    expect(at({ stage: 'reads', read: 1, count: 2, n: 2 })).toBe(0.54) // it goes on where the first picture ended
    expect([said({ stage: 'waits' }), said({ stage: 'reads' }), said({ stage: 'draws', count: 1, n: 1 }), said({ stage: 'draws', count: 3, n: 2 })]).toEqual(['Waits for its turn', 'Reading the model', 'Drawing', '2 of 3'])
  })
})

describe('the library', () => {
  const many = async (room, count) => (await room.order({ ...WANTED, count }).done).refs

  it('finds a picture by what it is called', async () => {
    const { room, library } = world.unseen([painter])
    const [one, two] = await many(room, 2)
    const [id] = one.split('-')
    expect([library.find(two).picture.n, library.find(id).ref, library.find(` ${two.toUpperCase()} `).ref, library.find('last').ref]).toEqual([2, one, two, one])
    expect([library.find(`${id}-9`), library.find('none'), library.find('../x')]).toEqual([null, null, null])
  })

  it('takes changes one after the other, however many come at once', async () => {
    const { room, library } = world.unseen([painter])
    const refs = await many(room, 3)
    await Promise.all(refs.map((ref) => library.set([ref], (picture) => (picture.star = true))))
    expect((await readsOf(library)).pictures.map(({ picture }) => picture.star)).toEqual([true, true, true])
  })

  it('has a picture once, also where two pages drew it', async () => {
    const { room, library } = world.unseen([painter])
    const [ref] = await many(room, 2)
    await library.set([ref], (picture) => (picture.star = true))
    const { drawing, picture } = library.find(ref)
    const { pictures: _, ...known } = drawing
    await library.add(known, { n: 1, seed: picture.seed, path: 'pictures/other.png' })
    expect((await readsOf(library)).drawings.map(({ pictures }) => pictures.map(({ n, path, star }) => [n, path === 'pictures/other.png', star]))).toEqual([[[1, true, true], [2, false, undefined]]])
  })

  it('brings back what was deleted, where it was', async () => {
    const { room, library } = world.unseen([painter])
    const [one, two] = await many(room, 2)
    const [third] = await many(room, 1)
    expect(await library.remove([two, one, 'none-1'])).toBe(2)
    expect(library.pictures.map(({ ref }) => ref)).toEqual([third])
    expect(world.own.paths().filter((path) => path.endsWith('.png'))).toHaveLength(1)
    expect(await library.back()).toEqual([two, one])
    expect(library.pictures.map(({ ref }) => ref)).toEqual([third, one, two])
    expect(world.own.paths().filter((path) => path.endsWith('.png'))).toHaveLength(3)
    expect(await library.back()).toEqual([])
    // What is not in the trash any more stays gone.
    await library.remove([one])
    world.own.bridge.files.restore = async () => {
      throw new Error('It is not in the trash.')
    }
    expect(await library.back()).toEqual([])
    expect(library.pictures.map(({ ref }) => ref)).toEqual([third, two])
  })

  it('is empty at first, and never written over when it cannot be read', async () => {
    const library = new Library(world.bridge)
    expect((await library.load()).drawings).toEqual([])
    const { read } = world.bridge.files
    world.bridge.files.read = async () => {
      throw Object.assign(new Error('The disk does not answer.'), { kind: 'internal' })
    }
    await expect(library.set(['a-1'], () => {})).rejects.toThrow('The disk does not answer.')
    expect(world.own.paths()).toEqual([])
    world.bridge.files.read = read
    await library.change((all) => (all.pace.x = { draws: 1 }))
    expect((await readsOf(library)).pace).toEqual({ x: { draws: 1 } })
  })
})

describe('the door between the pages', () => {
  it('has what a person does done by the page that draws', async () => {
    const told = []
    const { library } = world.unseen([painter])
    const asks = new Background(world.bridge, { told: (data) => told.push(data) })
    const id = await asks.ask('draw', { ...WANTED, count: 2 })
    await until(() => expect(library.drawings[0]?.pictures).toHaveLength(2))
    await until(() => expect(told.at(-1)).toEqual({ tells: 'now', orders: [] }))
    expect(told.find(({ orders }) => orders?.[0]?.stage === 'draws').orders[0]).toMatchObject({ id, words: WANTED.words, count: 2, n: 1, by: 'You' })
    expect(told.some(({ tells, src }) => tells === 'picture' && src)).toBe(true)
    await asks.ask('star', { refs: [`${id}-1`], on: true })
    for (const path of ['a/kettle.webp', 'a/kettle.webp', 'b/kettle.webp']) await asks.ask('kept', { ref: `${id}-1`, project: 'shop', path })
    expect(library.find(`${id}-1`).picture).toMatchObject({ star: true, kept: [{ project: 'shop', path: 'a/kettle.webp' }, { project: 'shop', path: 'b/kettle.webp' }] })
    expect(await asks.ask('remove', { refs: [`${id}-2`] })).toBe(1)
    expect(await asks.ask('back')).toEqual([`${id}-2`])
  })

  it('says what each engine lacks, and when an order came to nothing', async () => {
    const told = []
    const broken = new Painter('comfyui')
    broken.missing = async () => {
      throw new Error('It does not answer.')
    }
    world.unseen([broken, painter])
    const asks = new Background(world.bridge, { told: (data) => told.push(data) })
    expect(await asks.ask('stands')).toEqual({ engines: { comfyui: 'It does not answer.', bonsai: null }, orders: [] })
    painter.wrong = 'The graphics card went away.'
    const id = await asks.ask('draw', { ...WANTED, engine: 'bonsai' })
    await until(() => expect(told).toContainEqual({ tells: 'wrong', id, words: WANTED.words, wrong: 'The graphics card went away.' }))
    world.own.bridge.files.write = async () => {
      throw new Error('There is no room left.')
    }
    await expect(asks.ask('star', { refs: ['a-1'], on: true })).rejects.toThrow('There is no room left.')
  })

  it('asks again what was asked before the page that draws was there, which does it once', async () => {
    const asks = new Background(world.bridge)
    const early = asks.ask('draw', WANTED)
    await later()
    const { room, library } = world.unseen([painter])
    expect(await early).toMatch(/^[a-z0-9]{4}$/)
    // A second page that draws takes over in another window: what has an answer is not asked for again.
    new Door(world.bridge, { room, library })
    await until(() => expect(library.drawings).toHaveLength(1))
    await later()
    expect(painter.asked).toHaveLength(1)
  })
})

describe('what a person ordered', () => {
  const never = () => new Promise(() => {})
  const NOTE = 'wanted.json'
  const noted = () => (world.own.has(NOTE) ? JSON.parse(world.own.text(NOTE)) : null)
  const asked = ({ asked: some }) => some.map(({ words, seed }) => [words, seed])
  const stages = ({ room }) => room.orders.map(({ stage, n }) => [stage, n])
  // holdsAt has the painter come no further than the first step of its so many picture, and ends has the window of the page
  // close there, once that is noted.
  const holdsAt = (times) => void (painter.hold = () => painter.asked.length >= times && never())
  async function ends(page, times) {
    await until(() => expect(painter.asked).toHaveLength(times))
    await until(() => expect(noted().orders[0].stage).toBe('draws'))
    page.close()
  }
  const anotherDay = () => world.own.put(NOTE, JSON.stringify({ ...noted(), when: Date.now() - 86_400_000 }))

  it('goes on in the next page where one was at it a moment ago', async () => {
    holdsAt(2)
    const page = world.unseen([painter])
    const asks = new Background(world.bridge)
    const id = await asks.ask('draw', { ...WANTED, count: 3 })
    await asks.ask('draw', { ...WANTED, words: 'A blue cup', sent: 'A blue cup' })
    await ends(page, 2)
    const next = new Painter()
    let go
    next.hold = () => (next.hold = null, new Promise((done) => (go = done)))
    const { library } = world.unseen([next])
    // Whoever asks what is being drawn hears of them from the first word on.
    expect((await asks.ask('stands')).orders.map((one) => [one.id === id, one.n, one.refs])).toEqual([[true, 2, [`${id}-1`]], [false, 1, []]])
    go()
    await until(() => expect(library.drawings.map(({ words, pictures }) => [words, pictures.map(({ n, seed }) => [n, seed])])).toEqual([['A blue cup', [[1, 7]]], [WANTED.words, [[1, 7], [2, 8], [3, 9]]]]))
    expect(asked(next)).toEqual([[WANTED.sent, 8], [WANTED.sent, 9], ['A blue cup', 7]])
    expect(world.toasts).toEqual([])
    await until(() => expect(noted()).toBeNull())
  })

  it('waits for the person where the page ended longer ago, and says so once', async () => {
    holdsAt(2)
    const asks = new Background(world.bridge)
    let page = world.unseen([painter])
    const id = await asks.ask('draw', { ...WANTED, count: 2 })
    await ends(page, 2)
    anotherDay()
    const next = new Painter()
    for (const _ of [1, 2]) {
      page = world.unseen([next])
      await until(() => expect(stages(page)).toEqual([['left', 2]]))
      await later()
      expect(world.toasts).toEqual([{ title: '“A red kettle on a table” is not done', description: 'The window that drew went away. In Imagine, Go on draws the rest.', lamp: 'amber' }])
      page.close()
    }
    page = world.unseen([next])
    expect(next.asked).toEqual([])
    expect(await asks.ask('goOn', { id })).toBe(id)
    await until(() => expect(page.library.drawings[0].pictures).toHaveLength(2))
    expect(asked(next)).toEqual([[WANTED.sent, 8]])
    await until(() => expect([page.room.orders, noted()]).toEqual([[], null]))
    expect(await asks.ask('goOn', { id })).toBeNull()
  })

  it('stays where it is under a picture at which one page after the other ended', async () => {
    holdsAt(1)
    const asks = new Background(world.bridge)
    let page = world.unseen([painter])
    await asks.ask('draw', WANTED)
    await asks.ask('draw', { ...WANTED, words: 'A blue cup' })
    for (const times of [1, 2, 3]) {
      await ends(page, times)
      if (times === 3) painter.hold = null
      page = world.unseen([painter])
    }
    await until(() => expect(stages(page)).toEqual([['left', 1]]))
    await until(() => expect(page.library.drawings.map(({ words }) => words)).toEqual(['A blue cup']))
    expect(world.toasts.map(({ description }) => description)).toEqual(['The page that draws ended at it more than once: this computer may have too little memory for it. In Imagine, Go on draws the rest.'])
  })

  it('is taken up before anything else is done that a page asks for', async () => {
    holdsAt(1)
    const asks = new Background(world.bridge)
    let page = world.unseen([painter])
    await asks.ask('draw', WANTED)
    await ends(page, 1)
    // It is asked while no page draws, and once more as soon as the next one says that it is there.
    const early = asks.ask('draw', { ...WANTED, words: 'A blue cup', sent: 'A blue cup' })
    const { read } = world.own.bridge.files
    world.own.bridge.files.read = async (what) => (await later(), read(what))
    page = world.unseen([new Painter()])
    await early
    await until(() => expect(page.library.drawings.map(({ words }) => words)).toEqual(['A blue cup', WANTED.words]))
  })

  it('is noted again while it is drawn, and no longer once it is stopped', async () => {
    vi.useFakeTimers({ toFake: ['setInterval', 'clearInterval'] })
    const passes = () => vi.advanceTimersByTime(10_000)
    holdsAt(1)
    const { room } = world.unseen([painter])
    const asks = new Background(world.bridge)
    const id = await asks.ask('draw', WANTED)
    await until(() => expect(noted()?.orders[0].stage).toBe('draws'))
    anotherDay()
    passes()
    await until(() => expect(Date.now() - noted().when).toBeLessThan(5000))
    // The painter never hears of it.
    await asks.ask('stop', { id })
    await until(() => expect(noted()).toBeNull())
    passes()
    await later()
    expect([stages({ room }), noted()]).toEqual([[['draws', 1]], null])
  })

  it('is forgotten once the person says so', async () => {
    holdsAt(1)
    const asks = new Background(world.bridge)
    const page = world.unseen([painter])
    const [one, two] = [await asks.ask('draw', WANTED), await asks.ask('draw', WANTED)]
    await ends(page, 1)
    anotherDay()
    const { room } = world.unseen([new Painter()])
    await until(() => expect(room.orders).toHaveLength(2))
    expect(world.toasts[0].title).toBe('2 drawings are not done')
    await asks.ask('stop', { id: one })
    await until(() => expect(noted().orders.map(({ id }) => id)).toEqual([two]))
    await asks.ask('stop', { id: two })
    await until(() => expect([room.orders, noted()]).toEqual([[], null]))
  })

  it('has each picture drawn once, also where the note is older than the library', async () => {
    const { library } = world.unseen([painter])
    const asks = new Background(world.bridge)
    const id = await asks.ask('draw', { ...WANTED, count: 2 })
    await until(() => expect(library.drawings[0]?.pictures).toHaveLength(2))
    await until(() => expect(noted()).toBeNull())
    const note = (fields) => world.own.put(NOTE, JSON.stringify({ orders: [{ ...WANTED, id, at: library.drawings[0].at, count: 2, stage: 'ends', n: 1, tries: 0, ...fields }], when: Date.now() }))
    for (const fields of [{}, { n: 2 }]) {
      note(fields)
      const next = world.unseen([painter])
      await until(() => expect(noted()).toBeNull())
      expect(next.room.orders).toEqual([])
      next.close()
    }
    expect(painter.asked).toHaveLength(2)
    // One that the person deleted meanwhile does not come again either.
    await library.remove([`${id}-2`])
    note({ count: 3, n: 3 })
    const { library: now } = world.unseen([painter])
    await until(() => expect(now.drawings[0].pictures.map(({ n }) => n)).toEqual([1, 3]))
  })

  it('is noted for the person alone, and a note that does not read is as good as none', async () => {
    const page = world.unseen([painter])
    painter.hold = never
    page.room.order({ ...WANTED, by: 'Claude' }) // its call ends with the page
    await until(() => expect(painter.asked).toHaveLength(1))
    await later()
    expect(noted()).toBeNull()
    page.close()
    for (const text of ['{"orders":[{"id":"k3f9","wor', '{"orders":[null,{"id":"k3f9"}]}', 'null']) {
      world.own.put(NOTE, text)
      const next = world.unseen([painter])
      await next.door.opened
      expect([next.room.orders, world.toasts]).toEqual([[], []])
      next.close()
    }
  })

  it('goes on where nothing can be noted', async () => {
    world.own.bridge.files.write = async ({ path }) => {
      if (path === NOTE) throw new Error('There is no room left.')
    }
    const { room } = world.unseen([painter])
    expect((await room.order(WANTED, { lasts: true }).done).refs).toHaveLength(1)
  })
})

describe('a room without a world', () => {
  it('draws the same when nobody listens', async () => {
    const room = new Room(world.bridge, { engines: [painter], library: new Library(world.bridge) })
    expect((await room.order(WANTED).done).refs).toHaveLength(1)
  })
})
