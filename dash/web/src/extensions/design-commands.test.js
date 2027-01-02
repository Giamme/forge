// What a key, the menu or a control does to what is picked: the change in the page, and what is picked then.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { value } from '../../../internal/extensions/builtin/design/doc/markup.js'
import { target } from '../../../internal/extensions/builtin/design/view/adding.js'
import { copy, paste } from '../../../internal/extensions/builtin/design/view/clipboard.js'
import { align, atSize, COMMANDS, command, fitHeight, hide, hug, nudge, order, press, tidy, TOOLS } from '../../../internal/extensions/builtin/design/view/commands.js'
import { written } from '../../../internal/extensions/builtin/design/view/help.js'
import { Canvas, roomBeside, roomOver } from '../../../internal/extensions/builtin/design/view/canvas.js'
import { showAll } from '../../../internal/extensions/builtin/design/view/framing.js'
import { idle, soon } from '../../../internal/extensions/builtin/design/view/soon.js'
import { studioOf } from './drawn-frame.js'

// How large a page is, and what has too little room on it, shows only where it is drawn: a test says what gave way.
vi.mock('../../../internal/extensions/builtin/design/view/framing.js', async (load) => {
  const framing = await load()
  return { ...framing, showAll: vi.fn(framing.showAll) }
})

const HOME = [
  `<main id="main"><p id="a">A</p><p id="b">B</p><p id="c">C</p><i id="x" style="position: absolute; left: 10px; top: 10px">X</i><i id="y" style="position: absolute; left: 60px; top: 30px">Y</i><i id="z" style="position: absolute; left: 200px; top: 90px">Z</i></main>`,
  '      p { margin: 0; }\n',
]
const free = (left, top) => ({ position: 'absolute', left: `${left}px`, top: `${top}px` })
const SAID = {
  home: {
    styles: { x: free(10, 10), y: free(60, 30), z: free(200, 90) },
    boxes: { main: [0, 0, 400, 300], a: [0, 0, 400, 20], b: [0, 24, 400, 20], c: [0, 48, 400, 20], x: [10, 10, 20, 20], y: [60, 30, 40, 20], z: [200, 90, 20, 20] },
  },
}

let on
const run = (id) => command(id).run(on.studio)
const saved = () => Promise.resolve(on.studio.board.steps.list.at(-1)).then(() => new Promise((done) => setTimeout(done)))
const text = async (frame) => (await saved(), on.text(frame))
const tag = async (id) => (await text()).match(new RegExp(`<\\w+ id="${id}"[^>]*>`))?.[0]
const order3 = async () => [...(await text()).matchAll(/<p id="(\w)"/g)].map((m) => m[1]).join('')
const picked = () => on.studio.items.map(({ node }) => value(node, 'id') ?? node.tag)
const steps = () => on.studio.board.steps.list.map((step) => step.title)

beforeEach(async () => (on = await studioOf({ home: HOME, cart: ['<p id="p">Bag</p>', ''] }, structuredClone(SAID))))
afterEach(() => document.body.replaceChildren())

describe('elements', () => {
  it('go, and the one beside is picked, so that the keys go on', async () => {
    on.pick(['b'])
    run('delete')
    expect(picked()).toEqual(['c'])
    run('delete')
    expect(await order3()).toBe('a')
    await run('undo')
    expect(picked()).toEqual(['c'])
    await run('undo')
    expect(picked()).toEqual(['b'])
    expect(await order3()).toBe('abc')
  })
  it('that a person picks while an undo still ends stay picked', async () => {
    on.pick(['b'])
    run('delete')
    run('delete')
    const [one, other] = [run('undo'), run('undo')]
    on.pick(['a'])
    await Promise.all([one, other])
    expect([await order3(), picked()]).toEqual(['abc', ['a']])
    // And of two in a row, the last says what is picked.
    await Promise.all([run('redo'), run('redo')])
    expect([await order3(), picked()]).toEqual(['a', ['x']])
  })
  it('are copied beside themselves, a free one a little aside', async () => {
    on.pick(['a'])
    run('duplicate')
    expect(await text()).toMatch(/<p id="a">A<\/p>\s*<p(?: id="a[^"]*")?>A<\/p>/)
    on.pick(['x'])
    run('duplicate')
    expect(await text()).toContain('left: 26px; top: 26px')
    expect(on.studio.picked).toHaveLength(1)
  })
  it('come before or after their neighbours, by the arrows too', async () => {
    on.pick(['a'])
    order(on.studio, 1)
    expect(await order3()).toBe('bac')
    nudge(on.studio, 0, 1)
    expect(await order3()).toBe('bca')
    nudge(on.studio, 10, 0) // across the way they go: nothing
    expect(await order3()).toBe('bca')
    order(on.studio, -1, { far: true })
    expect(await order3()).toBe('abc')
  })
  it('come to the front each in its own box', async () => {
    on = await studioOf({ home: ['<main id="main"><p id="a">A</p><p id="b">B</p><div id="box"><p id="c">C</p><p id="d">D</p></div></main>', ''] }, { home: {} })
    on.pick(['a', 'c'])
    order(on.studio, 1, { far: true })
    expect((await text()).match(/<main[\s\S]*<\/main>/)[0].replace(/\s+/g, ' ')).toBe('<main id="main"><p id="b">B</p><div id="box"><p id="d">D</p><p id="c">C</p></div><p id="a">A</p></main>')
    expect(picked()).toEqual(['a', 'c'])
  })
  it('are asked about without harm while the canvas has not drawn them yet', () => {
    on.pick(['main'])
    on.studio.canvas.viewOf = () => null
    for (const { id, when } of COMMANDS) expect(() => when?.(on.studio), id).not.toThrow()
  })
  it('that stand free go by pixels, and many small steps are one', async () => {
    on.pick(['x', 'y'])
    nudge(on.studio, 1, 0)
    on.said.home.styles.x = free(11, 10)
    on.said.home.styles.y = free(61, 30)
    nudge(on.studio, 0, 10)
    expect(await tag('x')).toContain('left: 11px; top: 20px')
    expect(await tag('y')).toContain('left: 61px; top: 40px')
    expect(steps()).toEqual(['Move 2 things'])
  })
  it('go into a box and out of it', async () => {
    on.pick(['a', 'b'])
    run('group')
    expect(await text()).toMatch(/<main id="main">\s*<div>\s*<p id="a">A<\/p>\s*<p id="b">B<\/p>\s*<\/div>\s*<p id="c">/)
    expect(picked()).toEqual(['div'])
    run('ungroup')
    expect(picked()).toEqual(['a', 'b'])
    expect(await text()).not.toContain('<div')
    run('layout')
    expect(await text()).toContain('<div style="display: flex; flex-direction: column; gap: 4px">')
  })
  it('hide and show as they were', async () => {
    on.pick(['a'])
    hide(on.studio)
    expect(await tag('a')).toBe('<p id="a" style="display: none">')
    on.said.home.styles.a = { display: 'none' }
    hide(on.studio)
    expect(await tag('a')).toBe('<p id="a">')
  })
  it('take the size of what is in them', async () => {
    on.pick(['x'])
    hug(on.studio, 'e')
    expect(await tag('x')).toContain('width: fit-content')
  })
  it('are out of reach where the app only reads', () => {
    on.studio.readOnly = true
    on.pick(['a'])
    expect(COMMANDS.filter((c) => c.when(on.studio)).map((c) => c.id)).toEqual(expect.arrayContaining(['copy', 'play', 'zoom-in']))
    expect(['delete', 'group', 'left', 'undo', 'paste'].filter((id) => command(id).when(on.studio))).toEqual([])
    expect(() => run('delete')).toThrow('read-only')
  })
})

describe('lining up', () => {
  it('free things go to the edge or the middle of what they span', async () => {
    on.pick(['x', 'y', 'z'])
    align(on.studio, 'x', 'end')
    expect(await tag('x')).toContain('left: 200px')
    expect(await tag('y')).toContain('left: 180px')
    expect(await tag('z')).toContain('left: 200px')
  })
  it('one that stands in the flow is moved by the room beside it', async () => {
    on.pick(['a'])
    align(on.studio, 'x', 'center')
    expect(await tag('a')).toMatch(/margin-left: auto; margin-right: auto; width: fit-content/)
  })
  it('three things or frames stand the same way apart', async () => {
    on.pick(['x', 'y', 'z'])
    tidy(on.studio)
    expect(await tag('y')).toContain('left: 95px')
    on.studio.pick([{ frame: 'home' }, { frame: 'cart' }])
    expect(tidy(on.studio)).toBeUndefined()
    align(on.studio, 'x', 'start')
    expect(on.board.frame('cart').x).toBe(0)
  })
})

describe('copying', () => {
  const data = () => {
    const held = new Map()
    return { files: [], setData: (type, words) => held.set(type, words), getData: (type) => held.get(type) ?? '' }
  }
  it('goes through the clipboard: HTML for others, the rules too for another page', async () => {
    const clip = data()
    on.pick(['b'])
    expect(copy(on.studio, clip)).toBe(true)
    expect(clip.getData('text/plain')).toBe('<p id="b">B</p>')
    on.pick(['p'], 'cart')
    await paste(on.studio, clip)
    // What the first page says of every paragraph is said of this one.
    expect(await text('cart')).toMatch(/<p id="p">Bag<\/p>\s*<p id="b" style="margin: 0">B<\/p>/)
  })
  it('takes words, HTML and whole pages from elsewhere', async () => {
    const from = (words) => ({ files: [], getData: (type) => (type === 'text/plain' ? words : '') })
    on.pick(['c'])
    await paste(on.studio, from('Tea & <cake>\nfor two'))
    expect(await text()).toMatch(/<p id="c">C<\/p>\s*<p>Tea &amp; &lt;cake><br \/>for two<\/p>/)
    await paste(on.studio, from('<!doctype html><html><head><title>Terms</title></head><body><p>All</p></body></html>'))
    expect(on.board.frames.at(-1)).toMatchObject({ title: 'Terms', width: 1280, height: 800 })
    expect(on.studio.frames.map((f) => f.title)).toEqual(['Terms'])
  })
  it('copies frames with their pages', async () => {
    const clip = data()
    on.studio.pick([{ frame: 'cart' }])
    copy(on.studio, clip)
    await paste(on.studio, clip)
    expect(on.board.frames).toHaveLength(3)
    const made = on.board.frames.at(-1)
    expect(made.file).not.toBe('frames/cart.html')
    expect(on.board.text(made.file)).toBe(on.board.text('frames/cart.html'))
  })
})

describe('frames', () => {
  it('that are copied together lead to each other, and two sizes of a page stay that', async () => {
    on = await studioOf({ home: ['<a href="cart.html">Bag</a><a href="help.html">Help</a>', ''], cart: ['<a href="home.html?from=bag">Back</a>', ''], help: ['', ''] })
    atSize(on.studio, on.board.frame('home'), { title: 'Phone', width: 390, height: 844 })
    const phone = on.studio.frames[0].id
    on.studio.pick(['home', phone, 'cart'].map((frame) => ({ frame })))
    run('duplicate')
    const made = on.studio.frames
    expect(made.map(({ file, width }) => [file, width])).toEqual([['frames/home-copy.html', 400], ['frames/home-copy.html', 390], ['frames/cart-copy.html', 400]])
    expect(on.board.text('frames/home-copy.html')).toContain('<a href="cart-copy.html">Bag</a><a href="help.html">Help</a>')
    expect(on.board.text('frames/cart-copy.html')).toContain('<a href="home-copy.html?from=bag">Back</a>')
    expect(on.board.text('frames/home.html')).toContain('<a href="cart.html">')
  })
  it('get as high as their page, and a copy at another size of the same page', () => {
    on.studio.pick([{ frame: 'home' }])
    on.said.home.styles.body = { paddingBottom: '20px' }
    on.said.home.boxes.body = [0, 0, 400, 300]
    fitHeight(on.studio)
    expect(on.board.frame('home').height).toBe(320)
    atSize(on.studio, on.board.frame('home'), { title: 'Phone', width: 390, height: 844 })
    expect(on.studio.frames[0]).toMatchObject({ title: 'home, phone', file: 'frames/home.html', width: 390, height: 844 })
    run('delete')
    expect(on.board.frames).toHaveLength(2)
    expect(on.board.text('frames/home.html')).toBeTruthy()
  })
  it('for a phone say which components gave way too, as that holds on every page that has one', () => {
    const toast = vi.spyOn(on.studio.bridge.ui, 'toast')
    const phone = () => atSize(on.studio, on.board.frame('home'), { title: 'Phone', width: 390, height: 844 })
    phone()
    expect(toast).not.toHaveBeenCalled()
    vi.mocked(showAll).mockReturnValueOnce(['site-header']).mockReturnValueOnce(['site-header', 'card', 'tag'])
    phone()
    expect(toast).toHaveBeenLastCalledWith({ title: 'The component site-header gives way too', description: 'It holds for this width alone, on every page that has it.' })
    phone()
    expect(toast).toHaveBeenLastCalledWith({ title: 'The components site-header, card and tag give way too', description: 'It holds for this width alone, on every page that has them.' })
  })
})

describe('the keys that a sentence of the help names', () => {
  it('are those of this computer', () => {
    const words = 'With Shift by 15 degrees, with Ctrl by tenths of one; Ctrl U underlined, Ctrl Shift X struck out'
    expect(written(words, false)).toBe(words)
    expect(written(words, true)).toMatch(/^With ⇧ by 15 degrees, with ⌘ by tenths of one; ⌘U underlined, (⌘⇧|⇧⌘)X struck out$/)
  })
})

describe('what is picked', () => {
  it('goes from thing to thing by the keys', () => {
    on.pick(['c'])
    run('next')
    expect(picked()).toEqual(['x'])
    run('before')
    run('before')
    expect(picked()).toEqual(['b'])
    run('none')
    expect(picked()).toEqual(['main'])
    run('into')
    expect(picked()).toEqual(['a'])
    run('all')
    expect(on.studio.items).toHaveLength(6)
    run('none')
    expect(on.studio.picked).toEqual([])
    run('all')
    expect(on.studio.frames).toHaveLength(2)
  })
  it('says where the next thing goes', () => {
    expect(target(on.studio)).toBeNull()
    on.pick(['main'])
    expect(target(on.studio)).toMatchObject({ parent: on.key('main'), index: Infinity })
    on.pick(['b'])
    expect(target(on.studio)).toMatchObject({ parent: on.key('main'), index: 2 })
    on.studio.pick([{ frame: 'cart' }])
    expect(target(on.studio)).toMatchObject({ file: 'frames/cart.html', parent: on.key('body', 'cart') })
    // A page's things stand in its main box, so the next one does too.
    on.studio.pick([{ frame: 'home' }])
    expect(target(on.studio)).toMatchObject({ file: 'frames/home.html', parent: on.key('main'), index: Infinity })
  })
})

describe('the keys', () => {
  const event = (key, more = {}) => ({ key, code: /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : '', ...more })
  it('each do one thing', () => {
    const keys = [...COMMANDS.flatMap((c) => [c.keys, c.also]), ...TOOLS.map((t) => t.keys)].filter(Boolean)
    expect(keys.filter((one, i) => keys.indexOf(one) !== i)).toEqual([])
  })
  it('undo and redo one right after the other, while the first is still being written', async () => {
    on.pick(['b'])
    run('delete')
    expect(await order3()).toBe('ac')
    const { attempt } = on.studio
    const done = []
    on.studio.attempt = (does) => done.push(attempt.call(on.studio, does))
    press(on.studio, event('z', { ctrlKey: true }))
    press(on.studio, event('Z', { ctrlKey: true, shiftKey: true }))
    press(on.studio, event('z', { ctrlKey: true }))
    await Promise.all(done)
    expect(done).toHaveLength(3)
    expect(await order3()).toBe('abc')
    press(on.studio, event('z', { ctrlKey: true })) // nothing is left to take back
    expect(await done.at(-1)).toBeNull()
    expect(await order3()).toBe('abc')
  })
  it('of numbers say how much of a thing shows', async () => {
    vi.useFakeTimers({ toFake: ['Date'] })
    on.pick(['b'])
    const shows = async (...digits) => {
      for (const digit of digits) press(on.studio, event(digit))
      vi.advanceTimersByTime(5000)
      return /opacity: ([\d.]+)/.exec(await on.text())?.[1]
    }
    expect([await shows('4'), await shows('4', '5'), await shows('0'), await shows('0', '0'), await shows('0', '5'), await shows('7', '0')]).toEqual(['0.4', '0.45', '1', '0', '0.05', '0.7'])
    expect(on.board.steps.list.at(-1).title).toBe('Change how much of B shows')
    // The second digit is for the thing that is picked by then.
    press(on.studio, event('5'))
    on.pick(['c'])
    press(on.studio, event('7'))
    expect([...(await on.text()).matchAll(/opacity: ([\d.]+)/g)].map(([, to]) => to)).toEqual(['0.5', '0.7'])
    vi.useRealTimers()
    on.pick([null])
    expect(press(on.studio, event('4'))).toBe(false)
  })
  it('run a command, take up a tool, or are left to the browser', () => {
    const attempt = vi.spyOn(on.studio, 'attempt')
    on.pick(['a'])
    expect(press(on.studio, event('d', { ctrlKey: true }))).toBe(true)
    expect(attempt).toHaveBeenCalledOnce()
    expect(press(on.studio, event('t'))).toBe(true)
    expect(on.studio.tool).toBe('text')
    // Escape puts the tool down, and only then goes to what the picked things stand in.
    const picked = JSON.stringify(on.studio.picked)
    expect(press(on.studio, event('Escape'))).toBe(true)
    expect([on.studio.tool, JSON.stringify(on.studio.picked)]).toEqual(['move', picked])
    expect(press(on.studio, event('Escape'))).toBe(true)
    expect(JSON.stringify(on.studio.picked)).not.toBe(picked)
    on.pick(['a'])
    expect(press(on.studio, event('c', { ctrlKey: true }))).toBe(false)
    expect(press(on.studio, event('y'))).toBe(false)
    // With one thing picked there is nothing to space evenly, and the key is still not the app's.
    on.studio.pick(on.studio.picked.slice(0, 1))
    const steps = on.board.steps?.list.length
    expect(press(on.studio, event('T', { altKey: true, shiftKey: true, code: 'KeyT' }))).toBe(true)
    expect(on.board.steps?.list.length).toBe(steps)
  })
})

describe('the history', () => {
  beforeEach(async () => {
    for (const id of ['a', 'b', 'c']) {
      on.pick([id])
      run('delete')
    }
    await saved()
  })
  it('goes back to a step, and on to one', async () => {
    await on.studio.goTo(1)
    expect([await order3(), on.board.steps.at]).toEqual(['bc', 1])
    await on.studio.goTo(3)
    expect([await order3(), on.board.steps.at]).toEqual(['', 3])
  })
  it('leaves what somebody does while it goes back', async () => {
    const back = on.studio.goTo(0)
    on.pick(['x'])
    run('delete')
    await back
    expect(await tag('x')).toBeUndefined()
    expect([await order3(), steps(), on.board.steps.at]).toEqual(['abc', ['Delete X'], 1])
  })
})

describe('a locked element', () => {
  beforeEach(() => {
    on.pick(['b', 'y'])
    run('lock')
  })
  it('says so in the file, and by the same key no longer', async () => {
    expect([await tag('b'), await tag('y')]).toEqual(['<p id="b" data-locked>', '<i id="y" style="position: absolute; left: 60px; top: 30px" data-locked>'])
    expect(steps()).toEqual(['Lock 2 things'])
    run('lock')
    expect([await tag('b'), (await tag('y')).includes('locked')]).toEqual(['<p id="b">', false])
  })
  it('is locked with the others when one of them is not', async () => {
    on.pick(['a', 'b'])
    run('lock')
    expect([await tag('a'), await tag('b')]).toEqual(['<p id="a" data-locked>', '<p id="b" data-locked>'])
  })
  it('is left out by the keys that go over the page', () => {
    on.pick(['a'])
    run('all')
    expect(picked()).toEqual(['a', 'c', 'x', 'z'])
    on.pick(['a'])
    run('next')
    expect(picked()).toEqual(['c'])
    run('before')
    expect(picked()).toEqual(['a'])
  })
  it('does not move with the arrows, and what is picked with it does', async () => {
    on.pick(['x', 'y'])
    nudge(on.studio, 5, 0)
    expect([await tag('x'), await tag('y')].map((one) => /left: (\d+)px/.exec(one)[1])).toEqual(['15', '60'])
    const n = steps().length
    on.pick(['y'])
    nudge(on.studio, 5, 0)
    expect(steps()).toHaveLength(n)
  })
  it('is passed by the pointer, which picks what it stands in', () => {
    const frame = on.board.frame('home')
    const under = (...ids) => Canvas.prototype.item({ frame, view: { page: on.board.page(frame.file) }, keys: ids.map((id) => on.key(id)) })
    expect(under('b', 'main')).toEqual({ frame: 'home', key: on.key('main') })
    expect(under('a', 'main')).toEqual({ frame: 'home', key: on.key('a') })
    on.pick(['main'])
    run('lock')
    expect(under('a', 'main')).toEqual({ frame: 'home', key: null })
  })
})

describe('far out', () => {
  it('a press picks the frame, not what is in it', () => {
    const page = on.board.page(on.board.frame('home').file)
    const canvas = Object.assign(Object.create(Canvas.prototype), { studio: on.studio, stage: { at: { zoom: 1 }, world: () => ({ x: 5, y: 5 }) }, viewOf: () => ({ page, under: () => [on.key('a')] }) })
    expect(canvas.item(canvas.at({}))).toEqual({ frame: 'home', key: on.key('a') })
    canvas.stage.at.zoom = 0.15
    expect(canvas.item(canvas.at({}))).toEqual({ frame: 'home', key: null })
  })
  it("a frame's name has the room up to the next frame over it", () => {
    const at = (id, x, y) => ({ id, x, y, width: 100, height: 50 })
    const frames = [at('a', 0, 0), at('b', 90, 70), at('c', 300, 70), at('d', 0, 160), at('over', 10, 180)]
    expect(frames.map((frame) => roomOver(frames, frame))).toEqual([Infinity, 20, Infinity, 40, 0])
  })
  it('the name of a small frame may go on beside it, up to the next frame there', () => {
    const at = (id, x, y) => ({ id, x, y, width: 30, height: 50 })
    const frames = [at('a', 0, 0), at('b', 200, 90), at('c', 300, 400), at('d', -50, 20)]
    expect(frames.map((frame) => roomBeside(frames, frame))).toEqual([200, Infinity, Infinity, 50])
  })
  it('what somebody goes to work on comes near, to its own size at most, and stays as it is where it is near', () => {
    const went = []
    const stage = { at: { zoom: 0.3 }, seen: () => ({ x: 0, y: 0, width: 1200 / stage.at.zoom, height: 900 / stage.at.zoom }), fit: ({ width }) => went.push(['fit', width]), show: ({ width }) => went.push(['show', width]) }
    const canvas = Object.assign(Object.create(Canvas.prototype), { studio: on.studio, stage, viewOf: () => null })
    for (const zoom of [0.3, 0.9, 1, 2]) canvas.look({ frame: 'home', key: null }, (stage.at.zoom = zoom))
    expect(went).toEqual([['fit', 400], ['show', 400], ['show', 400], ['show', 400]])
  })
})

it('says what is picked a moment later, also while the pointer never rests', () => {
  vi.useFakeTimers()
  const work = vi.fn()
  const ask = soon(work, 200)
  for (let i = 0; i < 9; i++, vi.advanceTimersByTime(50)) ask()
  expect(work).toHaveBeenCalledTimes(2)
  vi.advanceTimersByTime(200)
  expect(work).toHaveBeenCalledTimes(3)
  vi.advanceTimersByTime(1000)
  expect(work).toHaveBeenCalledTimes(3)
  vi.useRealTimers()
})

it('does what can wait once no hand moves any more, in a browser that does not say when it has time, and not for ever later', () => {
  vi.useFakeTimers()
  const work = vi.fn()
  const moves = (ms) => {
    for (let i = 0; i < ms / 10; i++, vi.advanceTimersByTime(10)) window.dispatchEvent(new Event('pointermove'))
  }
  moves(50)
  idle(work)
  vi.advanceTimersByTime(90)
  expect(work).not.toHaveBeenCalled()
  vi.advanceTimersByTime(40)
  expect(work).toHaveBeenCalledTimes(1)
  idle(work, 400)
  moves(380)
  expect(work).toHaveBeenCalledTimes(1)
  moves(40)
  expect(work).toHaveBeenCalledTimes(2)
  idle(work)()
  vi.advanceTimersByTime(1000)
  expect(work).toHaveBeenCalledTimes(2)
  vi.useRealTimers()
})
