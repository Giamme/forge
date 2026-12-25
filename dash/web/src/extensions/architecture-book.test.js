// The map's own file: what people and the AI say of the project. It is read however somebody wrote it, written so
// that its diffs stay small, and every change is a step that can be taken back.
import { beforeEach, describe, expect, it } from 'vitest'
import { Book, idFor, put, tidy, written } from '../../../internal/extensions/builtin/architecture/map/book.js'
import { fakeBridge } from './fake-bridge.js'

const PATH = 'map.json'
let project
let bridge
beforeEach(() => {
  project = fakeBridge()
  bridge = { ...project.bridge }
})
const text = () => JSON.parse(project.text(PATH))
// storeOf is the store with some of its ways done otherwise: a value is changed over them too, as the kit does it.
const storeOf = (how) => {
  const store = { ...bridge.store, ...how }
  const update = async (place, change) => {
    const { value, version } = await store.get(place)
    const next = await change(value)
    try {
      await store.set({ ...place, value: next, version })
      return next
    } catch (error) {
      if (error.kind !== 'changed') throw error
      return update(place, change)
    }
  }
  return { ...store, update }
}

describe('the file', () => {
  it('is read with what makes sense of it', () => {
    expect(tidy('no')).toEqual(tidy({}))
    const book = tidy({
      about: 5,
      parts: { web: { title: ' Pages ', color: 'red', about: '' }, core: 'no' },
      layers: [{ id: 'top' }, { title: 'no id' }, 3],
      rules: [{ id: 'a', from: 'web', never: 'store' }, { id: 'b', only: 'core', to: 'store' }, { id: 'c', from: 'web' }],
      links: [{ from: 'a', to: 'b' }, { from: 'a' }],
      flows: [{ id: 'f', title: 'Buy', steps: [{ from: 'a', to: 'b', says: 'x', where: 'a.js:3' }, { from: 'a' }] }, { id: 'g' }],
      notes: { 'a..b': { text: 'Hi', by: 'Me' }, 'c..d': { text: '' } },
      aliases: { '~kit/': 'kit', bad: 4 },
      hidden: ['x', 4, ''],
      accepted: { 'rule a': 'fine', no: null },
    })
    expect(book).toMatchObject({ about: '', parts: { web: { title: 'Pages' } }, layers: [{ id: 'top', title: 'top' }], aliases: { '~kit/': 'kit' }, hidden: ['x'], accepted: { 'rule a': 'fine' }, notes: { 'a..b': { text: 'Hi', by: 'Me' } } })
    expect([book.rules.map(({ id }) => id), book.links.length, book.flows.length, book.flows[0].steps.length]).toEqual([['a', 'b'], 1, 1, 1])
  })
  it('is always written in the same order, without what is empty', () => {
    const one = written(tidy({ parts: { b: { title: 'B' }, a: { about: 'A' }, c: {} }, hidden: ['z', 'y'] }))
    expect(one).toBe('{\n  "forge_architecture": 1,\n  "parts": {\n    "a": {\n      "about": "A"\n    },\n    "b": {\n      "title": "B"\n    }\n  },\n  "hidden": [\n    "y",\n    "z"\n  ]\n}\n')
    expect(written(tidy(JSON.parse(one)))).toBe(one)
  })
})

describe('edits', () => {
  const book = tidy({ parts: { web: { title: 'Pages' } }, layers: [{ id: 'a', title: 'A' }, { id: 'b', title: 'B' }], hidden: ['x'] })
  it.each([
    ['a word of a part', [[['parts', 'web', 'title'], 'Site'], [['parts', 'core', 'about'], 'New']]],
    ['one of a list, by its id', [[['layers', 'a', 'title'], 'Top'], [['layers', 'b'], undefined]]],
    ['a new one in its place', [[['layers', 'c'], { id: 'c', title: 'C' }, 1]]],
    ['a plain word of a list', [[['hidden', 'y'], 'y'], [['hidden', 'x'], undefined]]],
    ['a folder called as something every object has', [[['parts', 'constructor', 'title'], 'Builders'], [['parts', 'toString'], { about: 'New' }]]],
  ])('change %s, and back', (_, edits) => {
    const { book: next, back } = put(book, edits)
    expect(written(tidy(next))).not.toBe(written(book))
    expect(written(tidy(put(next, back).book))).toBe(written(book))
  })
  it('put a thing where it was told to stand', () => {
    expect(put(book, [[['layers', 'c'], { id: 'c' }, 1]]).book.layers.map(({ id }) => id)).toEqual(['a', 'c', 'b'])
  })
})

describe('steps', () => {
  const title = (value) => [[['parts', 'web', 'title'], value]]
  it('are taken back and brought again', async () => {
    const book = await Book.open(bridge)
    expect([book.there, book.canUndo]).toEqual([false, false])
    expect(await book.change({ title: 'Name it', edits: title('Pages') })).toBe(true)
    expect(await book.change({ title: 'Again', edits: title('Pages') })).toBe(false)
    await book.change({ title: 'Rename', edits: title('Site') })
    expect(text().parts.web.title).toBe('Site')
    expect((await book.undo()).title).toBe('Rename')
    expect(text().parts.web.title).toBe('Pages')
    expect([book.canUndo, book.canRedo]).toEqual([true, true])
    expect((await book.redo()).title).toBe('Rename')
    await book.undo()
    await book.undo()
    expect(await book.undo()).toBeNull()
    // With the first word taken back the project is as it was: without the file.
    expect([project.text(PATH), book.there]).toEqual([null, false])
    await book.redo()
    expect(text()).toEqual({ forge_architecture: 1, parts: { web: { title: 'Pages' } } })
  })
  it('that made or dropped several things of one list are taken back, also once the page was opened again', async () => {
    const book = await Book.open(bridge)
    const rule = (id) => [['rules', id], { id, from: 'web', never: id }]
    await book.change({ title: 'Rules', edits: [rule('store'), rule('mail')] })
    await book.change({ title: 'Drop them', edits: [[['rules', 'store'], undefined], [['rules', 'mail'], undefined]] })
    // The store keeps them as JSON, which has no undefined.
    const again = await Book.open(bridge)
    expect((await again.undo()).title).toBe('Drop them')
    expect(text().rules.map(({ id }) => id)).toEqual(['store', 'mail'])
    expect((await again.undo()).title).toBe('Rules')
    expect(project.text(PATH)).toBeNull()
    await again.redo()
    await again.redo()
    expect(project.text(PATH)).toBeNull()
  })
  it('of an AI are only its own to take back', async () => {
    const book = await Book.open(bridge)
    await book.change({ title: 'One', by: 'Architect', edits: title('A') })
    await book.change({ title: 'Two', edits: title('B') })
    expect(await book.undo('Architect')).toBeNull()
    await book.undo()
    expect((await book.undo('Architect')).title).toBe('One')
  })
  it('of two pages at once keep what both wrote', async () => {
    const [one, two] = [await Book.open(bridge), await Book.open(bridge)]
    await Promise.all([one.change({ title: 'One', edits: title('A') }), one.change({ title: 'Two', edits: [[['parts', 'core', 'title'], 'C']] })])
    await two.change({ title: 'Three', edits: [[['parts', 'store', 'title'], 'S']] })
    expect(text().parts).toEqual({ core: { title: 'C' }, store: { title: 'S' }, web: { title: 'A' } })
    expect(two.steps.list.map((step) => step.title)).toEqual(['One', 'Two', 'Three'])
  })
  it('of two pages at the same moment keep what both wrote, and are taken back once', async () => {
    // Whoever asks waits a while, and never as long as the other.
    let turn = 0
    const slow = (of) => Object.fromEntries(Object.entries(of).map(([name, ask]) => [name, async (asked) => {
      await new Promise((done) => setTimeout(done, (turn++ * 7) % 5))
      return ask(asked)
    }]))
    const late = { ...bridge, files: slow(bridge.files), store: storeOf(slow({ get: bridge.store.get, set: bridge.store.set })) }
    const pages = [await Book.open(late), await Book.open(late)]
    const names = [...'ABCDEFGH']
    await Promise.all(names.map((name, i) => pages[i % 2].change({ title: name, edits: [[['parts', name, 'title'], name]] })))
    expect(Object.keys(text().parts)).toEqual(names)
    const { list, at } = (await Book.open(bridge)).steps
    expect([list.map(({ title }) => title).sort(), at]).toEqual([names, 8])
    await Promise.all([pages[0].undo(), pages[1].undo()])
    const left = (await Book.open(bridge)).steps
    expect(left.at).toBeLessThan(8)
    expect(Object.keys(text().parts)).toEqual(left.list.slice(0, left.at).map(({ title }) => title).sort())
  })
  it('stay in their order on a slow disk, and a look at the file in between takes no word back', async () => {
    let wait = 40 // each answer comes sooner than the one before: what was read first is heard last
    const late = (of) => Object.fromEntries(Object.entries(of).map(([name, ask]) => [name, async (asked) => {
      const said = await ask(asked)
      await new Promise((done) => setTimeout(done, (wait = Math.max(0, wait - 4))))
      return said
    }]))
    const { get, set } = late(bridge.store)
    const book = await Book.open({ ...bridge, files: late(bridge.files), store: storeOf({ get, set }) })
    const looks = [book.read()]
    const named = book.change({ title: 'One', edits: title('A') })
    looks.push(book.read())
    const steps = [named, book.change({ title: 'Two', edits: title('B') }), book.undo(), book.redo(), book.undo()]
    expect((await Promise.all(steps)).map((one) => one.title ?? one)).toEqual([true, true, 'Two', 'Two', 'Two'])
    // Nobody but this page wrote the file.
    expect(await Promise.all(looks)).toEqual([false, false])
    expect([book.data.parts.web.title, text().parts.web.title, book.steps.at]).toEqual(['A', 'A', 1])
  })
  it('are as many as the store has room for, the last ones', async () => {
    const full = (room) => storeOf({ set: async (said) => {
      if (JSON.stringify(said.value).length > room) throw Object.assign(new Error('5 MB at most'), { kind: 'too_large' })
      return bridge.store.set(said)
    } })
    const book = await Book.open(bridge)
    for (const name of 'ABCDEFGH') await book.change({ title: name, edits: title(name) })
    const tight = await Book.open({ ...bridge, store: full(700) })
    await tight.change({ title: 'I', edits: title('I') })
    expect(tight.steps.list.map((step) => step.title)).toEqual(['F', 'G', 'H', 'I'])
    expect([(await tight.undo()).title, tight.data.parts.web.title, tight.steps.at]).toEqual(['I', 'H', 3])
    // Where nothing goes in at all the word stands, and it says what is wrong.
    const none = await Book.open({ ...bridge, store: full(5) })
    await expect(none.change({ title: 'J', edits: title('J') })).rejects.toThrow('5 MB at most')
    expect(text().parts.web.title).toBe('J')
  })
  it('are not written over a file that is broken', async () => {
    const book = await Book.open(bridge)
    await book.change({ title: 'One', edits: title('A') })
    project.put(PATH, '{ "parts": {')
    await expect(book.change({ title: 'Two', edits: title('B') })).rejects.toThrow(/is not valid JSON/)
    expect(book.data.parts.web.title).toBe('A')
    expect(project.text(PATH)).toBe('{ "parts": {')
    project.put(PATH, '{ "about": "Mended" }')
    expect(await book.read()).toBe(true)
    expect([book.broken, book.data.about]).toEqual(['', 'Mended'])
  })
})

describe('an id', () => {
  it('is made of words, and is the only one', () => {
    expect(idFor('Starting a rün!', [])).toBe('starting-a-run')
    expect(idFor('Buy', [{ id: 'buy' }, { id: 'buy-2' }])).toBe('buy-3')
    expect(idFor('Приём заказа', [])).toBe('приём-заказа')
    expect(idFor('…', [])).toBe('one')
  })
})
