// The SVG studio's page that makes drawings from words: what is asked of the AI, what stands on the page while it draws,
// and what becomes of the results.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { Asks, messageOf } from '../../../internal/extensions/builtin/svg/doc/asks.js'
import { Takes } from '../../../internal/extensions/builtin/svg/doc/takes.js'
import { Details } from '../../../internal/extensions/builtin/svg/view/details.js'
import { keep, openTake } from '../../../internal/extensions/builtin/svg/view/files.js'
import { Make } from '../../../internal/extensions/builtin/svg/view/make.js'
import { FromWords } from '../../../internal/extensions/builtin/svg/view/make-words.js'
import { fakeBridge, serveFiles } from './fake-bridge.js'
import { studioOn } from './svg-studio.js'

const icon = (body) => `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2">${body}</svg>\n`
const SET = Object.fromEntries(['M4 12h16', 'M12 4v16', 'M4 4l16 16', 'M20 4L4 20'].map((d, i) => [`src/icons/${i}.svg`, icon(`<path d="${d}"/>`)]))

describe('a request', () => {
  const ask = { id: 'k3fz', words: 'a delivery van, seen from the side.', many: 4, folder: 'src/icons', like: true, size: null }

  it('is a sentence that says it all and names the request', () => {
    expect(messageOf(ask)).toBe('Draw “a delivery van, seen from the side”: 4 different ideas, for src/icons, like the others there. Request k3fz.')
    expect(messageOf({ ...ask, many: 1, like: false, size: 48, folder: '' })).toBe('Draw “a delivery van, seen from the side”, for the project’s own folder, 48 × 48. Request k3fz.')
  })

  it('can ask for more of it, or for a result to be drawn again', () => {
    expect(messageOf(ask, { more: 2 })).toBe('Draw 2 more ideas for “a delivery van, seen from the side”, other ones than are there already, for src/icons, like the others there. Request k3fz.')
    expect(messageOf(ask, { more: 1 })).toMatch(/^Draw one more idea for /)
    expect(messageOf({ ...ask, many: 1, words: ' rounder ', of: { id: 'mf1', title: 'van' } })).toBe('Draw “van” (result mf1) again, for src/icons, like the others there: rounder. Request k3fz.')
  })

  it('is kept with the project, the newest first, and no more of them than one goes back to', async () => {
    const { bridge } = fakeBridge()
    const asks = new Asks(bridge)
    const first = await asks.add({ words: 'one' })
    for (let i = 0; i < 41; i++) await asks.add({ words: `${i}` })
    const again = await new Asks(bridge).load()
    expect(again).toHaveLength(40)
    expect(again[0].words).toBe('40')
    expect(again.some((one) => one.id === first.id)).toBe(false)
    expect(new Set(again.map((one) => one.id)).size).toBe(40)
    await asks.remove(again[0].id)
    expect((await new Asks(bridge).load())[0].words).toBe('39')
  })
})

describe('the page that draws from words', () => {
  let studio
  let page
  let chat
  let on
  let disk
  beforeEach(async () => {
    document.body.innerHTML = '<div id="ways"></div><div id="make"></div><div id="right"></div>'
    vi.stubGlobal('ResizeObserver', class { observe() {} })
    disk = fakeBridge(SET)
    chat = { send: vi.fn(async () => {}), open: vi.fn(async () => {}) }
    studio = studioOn({ ...disk.bridge, chat, ui: { ...disk.bridge.ui, toast: vi.fn(async () => {}) } })
    await studio.start({ id: 'p', name: 'Shop', root: '/' })
    await Promise.all(studio.library.entries.map((entry) => studio.library.facts(entry)))
    on = { look: vi.fn(), menu: vi.fn(), open: vi.fn(), take: vi.fn(() => 'one'), takes: vi.fn(() => 'some'), away: vi.fn(), pane: vi.fn(), tellChat: vi.fn(async () => {}) }
    page = new FromWords(studio, on)
    studio.place = 'make'
  })
  const kinds = () => page.items.map(({ kind, group }) => `${kind} ${group === '/' ? 'chat' : 'asked'}`)
  const draws = (request, ...titles) => studio.takes.add(...titles.map((title) => ({ title, text: icon('<path d="M1 1h2"/>'), engine: 'ai', by: 'Illustrator', ...(request ? { request, folder: 'src/icons' } : {}) })))
  const say = (running) => ((studio.running = running), page.tell(running))

  it('is one of the ways to make a drawing, and each of them can be opened from any other', async () => {
    serveFiles()
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:look', revokeObjectURL: () => {} }))
    const [left, middle, right] = ['ways', 'make', 'right'].map((id) => document.getElementById(id))
    const making = new Make(studio, { left, middle, right }, on)
    studio.draw = () => making.draw()
    await studio.asks.add({ words: 'a van', many: 2 })
    await draws(null, 'a fox')
    for (const [way, says] of [['words', /What to draw/], ['pack', /App icons/], ['words', /What to draw/], ['icons', /What to make it from/], ['picture', /picture/i], ['words', /What to draw/]]) {
      await making.open(way)
      expect(left.innerHTML).toMatch(says)
    }
  })

  it('asks the chat’s agent, and waits for as many as were asked for', async () => {
    say(false)
    page.words = 'a van.'
    await page.ask()
    const [ask] = studio.asks.list
    expect(ask).toMatchObject({ words: 'a van.', many: 4, folder: 'src/icons', like: true, size: null })
    expect(chat.send).toHaveBeenCalledExactlyOnceWith({ chat: 'illustrator', text: messageOf(ask) })
    expect(on.tellChat).toHaveBeenCalledBefore(chat.send) // what was marked a moment ago does not go along
    expect(page.words).toBe('')
    expect(kinds()).toEqual(Array(4).fill('waits asked'))
    say(true)
    await draws(ask.id, 'van', 'truck')
    expect(kinds()).toEqual(['waits asked', 'waits asked', 'take asked', 'take asked'])
    say(false)
    expect(kinds()).toEqual(['take asked', 'take asked'])
  })

  it('asks once for a key that is pressed twice, and leaves what is typed next', async () => {
    page.words = 'a van'
    const asked = [page.ask(), page.ask()]
    page.words = 'a truck'
    await Promise.all(asked)
    expect(chat.send).toHaveBeenCalledOnce()
    expect(studio.asks.list.map((ask) => ask.words)).toEqual(['a van'])
    expect(page.words).toBe('a truck')
  })

  it('has the words back when they did not get to the agent', async () => {
    chat.send.mockRejectedValue(new Error('No AI is set up'))
    page.words = 'a van'
    await page.ask()
    expect([page.words, studio.asks.list]).toEqual(['a van', []])
    const asked = page.ask()
    page.words = 'a truck'
    await asked
    expect(page.words).toBe('a truck')
  })

  it('leaves the folder and the drawings of a project behind when the next one comes', async () => {
    serveFiles()
    const making = new Make(studio, { left: document.getElementById('ways'), middle: document.getElementById('make'), right: document.getElementById('right') }, on)
    await making.open('pack', { path: 'src/icons/0.svg' })
    const { pack, words, icons, picture } = making.ways
    for (const { where } of [words, icons, picture]) where.to = 'src/icons'
    words.words = 'a van'
    await making.open('words')
    await making.open('pack')
    expect([pack.of.path, words.where.folder]).toEqual(['src/icons/0.svg', 'src/icons'])
    await studio.start({ id: 'q', name: 'Garden', root: '/' })
    await making.open('pack')
    expect(pack.of).toBeNull()
    for (const { where } of [words, icons, picture]) expect(where.to).toBeNull()
    expect(words.words).toBe('a van') // what one typed goes along
  })

  it('keeps what should be different about a result until somebody is told, once', async () => {
    serveFiles()
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:look', revokeObjectURL: () => {} }))
    const again = vi.fn(async () => {})
    const [van, truck] = await draws(null, 'van', 'truck')
    const details = new Details(studio, document.getElementById('right'), { again })
    studio.draw = () => details.draw()
    Object.assign(studio, { place: 'gallery', shelf: { kind: 'takes' } })
    const field = () => document.querySelector('#right textarea')
    const type = (words) => {
      field().value = words
      field().dispatchEvent(new Event('input'))
    }
    const enter = () => field().dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', cancelable: true }))
    studio.mark([van.id])
    type('rounder')
    studio.mark([truck.id])
    expect(field().value).toBe('')
    studio.mark([van.id])
    expect(field().value).toBe('rounder')
    enter()
    enter()
    type('and red')
    await vi.waitFor(() => expect(again).toHaveBeenCalled())
    expect(again.mock.calls.map(([take, words]) => [take.id, words])).toEqual([[van.id, 'rounder']])
    expect(field().value).toBe('and red')
    again.mockRejectedValue(new Error('The Illustrator is still answering'))
    enter()
    expect(field().value).toBe('')
    await vi.waitFor(() => expect(field().value).toBe('and red'))
  })

  it('says what most drawings of a folder share, and marks the one that does not', async () => {
    serveFiles()
    vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:look', revokeObjectURL: () => {} }))
    disk.put('src/icons/thin.svg', icon('<path d="M4 8h16"/>').replace('stroke-width="2"', 'stroke-width="1"'))
    await studio.library.load()
    await Promise.all(studio.library.entries.map((entry) => studio.library.facts(entry)))
    const details = new Details(studio, document.getElementById('right'), {})
    studio.draw = () => details.draw()
    Object.assign(studio, { place: 'gallery', shelf: { kind: 'folder', path: 'src/icons' } })
    studio.mark([])
    const lines = () => [...document.querySelectorAll('#right dt')].find((one) => one.textContent === 'Lines').nextElementSibling
    expect(lines().textContent).toBe('2all but one')
    lines().querySelector('button').click()
    expect([...studio.marked]).toEqual(['src/icons/thin.svg'])
  })

  it('says that nothing came of a request, and asks again', async () => {
    page.words = 'a van'
    await page.ask()
    say(true)
    say(false)
    expect(kinds()).toEqual(['none asked'])
    await page.send(studio.asks.list[0])
    expect(kinds()).toEqual(Array(4).fill('waits asked'))
    expect(chat.send).toHaveBeenCalledTimes(2)
  })

  it('waits for more ideas beside those there', async () => {
    page.words = 'a van'
    await page.ask()
    const [ask] = studio.asks.list
    say(true)
    await draws(ask.id, 'van', 'truck', 'cart', 'bike')
    say(false)
    await page.send(ask, { more: 2 })
    say(true)
    await draws(ask.id, 'plane')
    expect(page.items.filter((item) => item.kind === 'waits')).toHaveLength(1)
    expect(chat.send.mock.lastCall[0].text).toMatch(/^Draw 2 more ideas/)
  })

  it('knows what an agent is at that was at work before the page was opened, and no more once it has ended', async () => {
    await studio.asks.add({ words: 'a van', many: 2, folder: 'src/icons' })
    say(true)
    expect(kinds()).toEqual(['waits asked', 'waits asked'])
    say(false)
    say(true) // at something else, which somebody asked in the chat
    expect(kinds()).toEqual(['none asked'])
  })

  it('gives up waiting for an agent that does not begin', async () => {
    vi.useFakeTimers()
    try {
      page.words = 'a van'
      await page.ask()
      vi.advanceTimersByTime(21_000)
      expect(kinds()).toEqual(['none asked'])
      say(true)
      expect(kinds()).toEqual(Array(4).fill('waits asked'))
    } finally {
      vi.useRealTimers()
    }
  })

  it('keeps the words, and no request, when the chat does not take them', async () => {
    chat.send.mockRejectedValueOnce(new Error('the user hid this chat'))
    page.words = 'a van'
    await page.ask()
    expect(page.words).toBe('a van')
    expect(studio.asks.list).toEqual([])
    expect(studio.bridge.ui.toast).toHaveBeenCalledWith({ title: 'the user hid this chat', lamp: 'red' })
    say(true)
    await page.ask()
    expect(chat.send).toHaveBeenCalledTimes(1) // it is still answering
    expect(studio.asks.list).toEqual([])
  })

  it('has a result drawn again for the place it was drawn for', async () => {
    page.words = 'a van'
    page.where.joins = false
    page.where.size = 48
    await page.ask()
    const [ask] = studio.asks.list
    const [van] = await draws(ask.id, 'van')
    say(true)
    say(false)
    await page.again(van, 'rounder')
    expect(studio.asks.list[0]).toMatchObject({ words: 'rounder', many: 1, folder: 'src/icons', like: false, size: 48, of: { id: van.id, title: 'van' } })
    // One that nobody asked for here goes where new ones go.
    say(true)
    say(false)
    const [own] = await draws(null, 'leaf')
    await page.again(own, 'greener')
    expect(studio.asks.list[0]).toMatchObject({ folder: 'src/icons', like: true, size: null, of: { id: own.id, title: 'leaf' } })
  })

  it('goes on to the new one of a result that is drawn again, unless the person went on themselves', async () => {
    const [leaf, tree] = await draws(null, 'leaf', 'tree')
    for (const mark of [leaf, tree]) {
      page.mark([leaf.id])
      await page.again(leaf, 'greener')
      page.mark([mark.id])
      say(true)
      const [came] = await draws(studio.asks.list[0].id, 'leaf')
      page.drawn()
      expect([...studio.marked]).toEqual([mark === leaf ? came.id : tree.id])
      page.mark([leaf.id])
      page.drawn()
      expect([...studio.marked]).toEqual([leaf.id])
      say(false)
    }
  })

  it('shows what an AI drew by itself under the requests, and marks only what is drawn', async () => {
    const [leaf] = await draws(null, 'leaf')
    await studio.takes.add({ title: 'traced', text: icon(''), engine: 'tracer' })
    page.words = 'a van'
    await page.ask()
    expect(kinds()).toEqual([...Array(4).fill('waits asked'), 'take chat'])
    page.mark(page.items.map((item) => item.id))
    expect([...studio.marked]).toEqual([leaf.id])
    expect(page.right()).toBe('one')
    expect(on.take).toHaveBeenCalledWith(leaf)
  })
})

describe('results', () => {
  let studio
  let disk
  beforeEach(async () => {
    disk = fakeBridge(SET)
    studio = studioOn({ ...disk.bridge, ui: { ...disk.bridge.ui, toast: vi.fn(async () => {}) } })
    await studio.start({ id: 'p', name: 'Shop', root: '/' })
    await studio.takes.add({ title: 'van', text: icon(''), folder: 'src/icons' }, { title: 'fox', text: icon(''), folder: 'art' }, { title: 'leaf', text: icon('') })
  })

  it('go each into the folder they were drawn for, and are files from then on', async () => {
    const [van, fox, leaf] = studio.takes.list
    studio.place = 'make'
    expect(await keep(studio, [van, fox, leaf])).toEqual(['src/icons/van.svg', 'art/fox.svg', 'src/icons/leaf.svg'])
    expect(studio.place).toBe('make')
    expect(studio.bridge.ui.toast.mock.lastCall[0]).toMatchObject({ title: '3 drawings added', description: 'In 2 folders.' })
    expect(studio.takes.list.map((take) => take.kept)).toEqual(['src/icons/van.svg', 'art/fox.svg', 'src/icons/leaf.svg'])
    expect(studio.fileOf(studio.takes.list[1])?.path).toBe('art/fox.svg')
    // One whose file is gone can be put there again.
    await studio.act((at) => studio.acts.removeAll(at, ['art/fox.svg'], 'you'))
    expect(studio.fileOf(studio.takes.list[1])).toBeNull()
  })

  it('open as the file they become', async () => {
    await openTake(studio, studio.takes.list[1])
    expect(studio.doc.path).toBe('art/fox.svg')
    studio.go('gallery')
    await openTake(studio, studio.takes.list[1])
    expect(disk.paths().filter((path) => path.startsWith('art/'))).toEqual(['art/fox.svg'])
  })

  it('come back with undo when they were thrown away last', async () => {
    const [van, fox, leaf] = studio.takes.list
    await studio.takes.remove(leaf.id)
    await new Promise((done) => setTimeout(done, 2))
    await studio.takes.remove(van.id, fox.id)
    expect(studio.takes.list).toEqual([])
    expect(studio.canBack.undo).toBe(true)
    await studio.back()
    expect(studio.takes.list.map((take) => take.title)).toEqual(['van', 'fox'])
    expect([...studio.marked]).toEqual([van.id, fox.id])
    await studio.back()
    expect(studio.takes.list.map((take) => take.title)).toEqual(['van', 'fox', 'leaf'])
    // What was done to a file since goes first.
    await studio.takes.remove(leaf.id)
    await new Promise((done) => setTimeout(done, 2))
    await keep(studio, [van])
    await studio.back()
    expect(disk.has('src/icons/van.svg')).toBe(false)
    expect(studio.takes.list).toHaveLength(2)
    await studio.back()
    expect(studio.takes.list).toHaveLength(3)
  })

  it('make room by what was thrown away, then by the oldest', async () => {
    const takes = new Takes(disk.bridge)
    await takes.load()
    await takes.remove(takes.list[0].id)
    await takes.add(...Array.from({ length: 58 }, (_, i) => ({ title: `${i}`, text: 'x' })))
    expect(takes.all).toHaveLength(60)
    expect(takes.list).toHaveLength(60)
    expect(takes.thrown).toBe(0)
    await takes.add({ title: 'new', text: 'x' })
    expect(takes.list.map((take) => take.title)).not.toContain('leaf')
  })
})
