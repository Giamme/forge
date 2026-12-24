// The search within the page: what it goes through and in which order, and what it takes from an extension's page, whose
// kit is played here.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { MOST_FOUND } from '@/lib/finder'
import { PageSearch, type Front } from './page-search'
import type { FindAsked } from './panel-find'

let search: PageSearch
let front: Front
let root: HTMLElement

// A panel's box is "left top width height"; one without any has no room, as in a drawer that is put away.
const panel = (id: string, box: string, html: string) => `<div class="dv-content-container" id="${id}" data-box="${box}">${html}</div>`
const rows = (...words: string[]) => words.map((word) => `<p>${word}</p>`).join('')
const byId = (id: string) => document.getElementById(id)

function open(html: string, inUse: Partial<Front> & { id?: string } = {}) {
  document.body.innerHTML = `<div id="root">${html}</div>`
  root = byId('root')!
  front = { box: inUse.id ? byId(inUse.id) : null, ask: inUse.ask ?? null }
  search = new PageSearch()
  search.within(root, () => front)
}

// where is the panel that has the match one is at: without a way to draw them (jsdom has none) it is marked.
const where = () => document.getSelection()?.anchorNode?.parentElement?.closest('[id]')?.id
const said = () => [search.found.at, search.found.count]

// extension is a page with so many places for each word, that goes through them as the kit does.
function extension(has: Record<string, number>, own = false) {
  const asked: FindAsked[] = []
  let [words, at] = ['', -1]
  const ask = vi.fn(async (what: FindAsked) => {
    asked.push(what)
    if (what.open) return { own }
    if (what.over) return {}
    if (what.words !== words) [words, at] = [what.words ?? '', -1]
    const count = has[words] ?? 0
    const to = { here: Math.max(at, 0), next: at + 1, before: at < 0 ? count - 1 : at - 1, first: 0, last: count - 1 }[what.to ?? '']
    const went = to !== undefined && to >= 0 && to < count
    if (went) at = to
    if (what.to === 'none') at = -1
    return { count, at, went, spot: went ? { left: 0.5, right: 0.75, top: 0, bottom: 0.1 } : null }
  })
  return { ask, asked, has }
}

beforeEach(() => {
  vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function (this: Element) {
    const [left, top, width, height] = (this.getAttribute('data-box') ?? '0 0 0 0').split(' ').map(Number)
    return new DOMRect(left, top, width, height)
  })
  Range.prototype.getBoundingClientRect = () => new DOMRect(10, 20, 30, 10)
})
afterEach(() => {
  search.within(null, () => front)
  Reflect.deleteProperty(Range.prototype, 'getBoundingClientRect')
  vi.restoreAllMocks()
  vi.useRealTimers()
  document.body.replaceChildren()
})

const THREE = panel('left', '0 40 100 200', rows('a run')) + panel('away', '0 240 0 0', rows('a run')) + panel('front', '100 40 100 200', rows('a run', 'a run')) + panel('right', '200 40 100 200', rows('a plan', 'a run'))

describe('the search within the page', () => {
  it('goes through the panel in use, then the others from the left, and round, and not through one that is put away', async () => {
    open(THREE, { id: 'front' })
    await search.show()
    expect(search.found).toMatchObject({ open: true, words: '', count: 0, at: -1 })
    await search.look('run')
    const way = [[...said(), where()]]
    for (let i = 0; i < 4; i++) {
      await search.step(1)
      way.push([...said(), where()])
    }
    expect(way).toEqual([[0, 4, 'front'], [1, 4, 'front'], [2, 4, 'left'], [3, 4, 'right'], [0, 4, 'front']])
    await search.step(-1)
    expect([...said(), where()]).toEqual([3, 4, 'right'])
    expect(search.found.spot).toEqual(new DOMRect(10, 20, 30, 10))
  })

  it('begins with the words that are marked, else with the last ones, and stays where one is with more letters', async () => {
    open(THREE, { id: 'front' })
    const plan = byId('right')!.querySelector('p')!.firstChild!
    document.getSelection()!.setBaseAndExtent(plan, 2, plan, 6)
    await search.show()
    expect([search.found.words, ...said(), where()]).toEqual(['plan', 0, 1, 'right'])
    await search.look('run')
    expect([...said(), where()]).toEqual([3, 4, 'right']) // the one after "a plan"
    search.close()
    expect(search.found).toMatchObject({ open: false, words: 'run', count: 0, at: -1 })
    document.getSelection()!.removeAllRanges()
    await search.show()
    expect([search.found.words, ...said(), where()]).toEqual(['run', 0, 4, 'front'])
  })

  it('goes on with the last words when it is closed, and asks for its field once more when it is open', async () => {
    open(THREE, { id: 'front' })
    await search.show()
    await search.look('run')
    search.close()
    document.getSelection()!.removeAllRanges()
    await search.step(-1)
    expect([search.found.open, ...said()]).toEqual([true, 3, 4])
    const { asked } = search.found
    await search.show()
    expect(search.found).toMatchObject({ asked: asked + 1, at: 3, words: 'run' })
  })

  it('has nothing to look in once the page is gone', async () => {
    open(THREE)
    await search.show()
    search.within(null, () => front)
    expect(search.found.open).toBe(false)
    await search.show()
    expect(search.found.open).toBe(false)
  })
})

describe('an extension’s page', () => {
  const beside = panel('theirs', '100 100 200 400', '') + panel('chat', '300 100 100 400', rows('a run', 'my run'))

  it('answers for itself, before the app’s own', async () => {
    const { ask, asked } = extension({ run: 2 })
    open(beside, { id: 'theirs', ask })
    await search.show()
    await search.look('run')
    expect([...said(), search.found.spot]).toEqual([0, 4, { left: 200, right: 250, top: 100, bottom: 140 }])
    await search.step(1)
    expect(said()).toEqual([1, 4])
    await search.step(1)
    expect([...said(), where()]).toEqual([2, 4, 'chat'])
    await search.step(1)
    await search.step(1)
    expect(said()).toEqual([0, 4])
    await search.step(-1)
    expect([...said(), where()]).toEqual([3, 4, 'chat'])
    search.close()
    expect(asked[0]).toEqual({ open: true })
    expect(asked).toContainEqual({ words: 'run', to: 'none' })
    expect(asked.at(-1)).toEqual({ over: true })
  })

  it('opens the search that it has of its own, and is asked for no words then', async () => {
    const { ask, asked } = extension({}, true)
    open(beside, { id: 'theirs', ask })
    await search.show()
    expect(search.found.open).toBe(false)
    expect(asked).toEqual([{ open: true }])
  })

  it('is told nothing of what is marked beside it', async () => {
    const { ask, asked } = extension({})
    open(beside, { id: 'theirs', ask })
    document.getSelection()!.selectAllChildren(byId('chat')!.querySelector('p')!)
    await search.show()
    expect(search.found).toMatchObject({ open: true, words: '' })
    expect(asked.filter(({ words }) => words)).toEqual([])
  })

  it('hears of the last words only while one is typing', async () => {
    const { ask, asked } = extension({ run: 1 })
    open(beside, { id: 'theirs', ask })
    await search.show()
    asked.length = 0
    await Promise.all(['r', 'ru', 'run'].map((words) => search.look(words)))
    expect(new Set(asked.map(({ words }) => words))).toEqual(new Set(['run']))
    expect(said()).toEqual([0, 3])
  })

  it('that does not answer cannot be searched, and the app’s own can', async () => {
    open(beside, { id: 'theirs', ask: () => Promise.reject(new Error('no answer')) })
    await search.show()
    await search.look('their')
    expect(search.found).toMatchObject({ open: true, count: 0, silent: true })
    await search.look('my')
    expect([...said(), where()]).toEqual([0, 1, 'chat'])
  })

  it.each([
    [{ count: 1e9, at: 1e9, went: true, spot: { left: -4, right: 9, top: 'x', bottom: 0.5 } }, { count: MOST_FOUND, at: MOST_FOUND - 1, spot: { left: 100, right: 300, top: 100, bottom: 300 } }],
    [{ count: 2.7, at: 1.2, went: 'yes', spot: {} }, { count: 4, at: 1, spot: { left: 100, right: 100, top: 100, bottom: 100 } }],
    [{ count: NaN, at: 'last', went: true, spot: 7 }, { count: 2, at: 0 }], // the app's own
    ['<b>many</b>', { count: 2, silent: false }],
  ])('says %j, of which no more is taken than numbers that can be', async (answer, taken) => {
    open(beside, { id: 'theirs', ask: async ({ open: first }) => (first ? {} : answer) })
    await search.show()
    await search.look('run')
    expect(search.found).toMatchObject(taken)
  })

  it('is asked again as time goes by, and left for the next one that is in use', async () => {
    vi.useFakeTimers()
    const one = extension({ run: 1 })
    const other = extension({ run: 5 })
    open(beside, { id: 'theirs', ask: one.ask })
    await search.show()
    const looked = search.look('run')
    await vi.advanceTimersByTimeAsync(1)
    await looked
    expect(said()).toEqual([0, 3])
    one.has.run = 2 // the page has gone on
    await vi.advanceTimersByTimeAsync(1000)
    expect(said()).toEqual([0, 4])
    front = { box: byId('chat'), ask: other.ask }
    await vi.advanceTimersByTimeAsync(1000)
    expect(one.asked.at(-1)).toEqual({ over: true })
    expect(other.asked).toContainEqual({ words: 'run' })
    expect(search.found.count).toBe(7)
    front = { box: byId('chat'), ask: null }
    await vi.advanceTimersByTimeAsync(1000)
    expect(other.asked.at(-1)).toEqual({ over: true })
    expect(search.found.count).toBe(2)
    const heard = vi.fn()
    search.subscribe(heard)
    await vi.advanceTimersByTimeAsync(5000)
    expect(heard).not.toHaveBeenCalled() // nothing to ask
  })
})
