// How a link goes to the next frame: what it says of it in the file, and what Play makes of what a page tells.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { change } from '../../../internal/extensions/builtin/design/ai/change.js'
import { linkOf } from '../../../internal/extensions/builtin/design/doc/edit.js'
import { isSaid } from '../../../internal/extensions/builtin/design/doc/guise.js'
import { find } from '../../../internal/extensions/builtin/design/doc/markup.js'
import { goingOf, motionOf, placed, saysMotion, senderOf, setMotion } from '../../../internal/extensions/builtin/design/doc/motion.js'
import { BACK, lead } from '../../../internal/extensions/builtin/design/view/goes.js'
import { Play } from '../../../internal/extensions/builtin/design/view/play.js'
import { boardOf, studioOf } from './drawn-frame.js'

describe('a link', () => {
  it('says how it goes in attributes of its own, which are no variant of a component', async () => {
    const { board } = await boardOf({ home: ['<a href="cart.html"><b>Bag</b></a>\n    <form action="cart.html"><button>Send</button></form>', ''], cart: ['<p>Bag</p>', ''] })
    const draft = board.draft()
    const file = 'frames/home.html'
    const nodeOf = (tag) => find(draft.page(file).root, (node) => node.tag === tag)
    setMotion(draft, file, senderOf(draft.page(file), nodeOf('b')).key, { way: 'slide-left', opens: 'sheet', time: 'var(--quick)' })
    setMotion(draft, file, senderOf(draft.page(file), nodeOf('button')).key, { way: 'fade' })
    expect(draft.text(file)).toContain('<a href="cart.html" data-motion="slide-left" data-motion-opens="sheet" data-motion-time="var(--quick)">')
    expect(draft.text(file)).toContain('<form action="cart.html" data-motion="fade">')
    expect(motionOf(nodeOf('a'))).toMatchObject({ way: 'slide-left', opens: 'sheet', back: false, scroll: '' })
    expect(saysMotion(nodeOf('a'))).toBe('opens over it as a sheet, from the right, var(--quick)')
    setMotion(draft, file, nodeOf('a').key, { way: '', opens: '', time: '' })
    expect(draft.text(file)).toContain('<a href="cart.html"><b>')
    expect(['data-motion', 'data-motion-opens', 'data-kind'].map(isSaid)).toEqual([false, false, true])
  })
  it('leads back by the pane, and to a frame again', async () => {
    const { studio, board } = await studioOf({ home: ['<button>Close</button>', ''], cart: ['<p>Bag</p>', ''] })
    const one = () => {
      studio.pick([{ frame: 'home', key: studio.canvas.viewOf('home').find('button')[0] }])
      return studio.items[0]
    }
    lead(studio, one(), BACK)
    expect(board.text('frames/home.html')).toContain('<button data-motion-back="">Close</button>')
    lead(studio, one(), 'cart.html')
    expect(board.text('frames/home.html')).not.toContain('data-motion-back')
    expect(linkOf(one().node)).not.toBeNull()
  })
  it('is told by an AI in the same words', async () => {
    const { studio, board } = await studioOf({ home: ['<a href="cart.html">Bag</a>\n    <button>Close</button>', ''], cart: ['<p>Bag</p>', ''] })
    const draft = board.draft()
    const drawn = studio.canvas.viewOf('home')
    const say = (element, goes) => change(draft, drawn, board.frame('home'), drawn.find(element), { element, goes }, board, null)
    say('a', { opens: 'dialog', way: 'fade', keep_scroll: true })
    say('button', { back: true })
    expect(draft.text('frames/home.html')).toMatch(/<a href="cart.html" data-motion="fade" data-motion-opens="dialog" data-motion-scroll="keep">[^]*<button data-motion-back="">/)
    say('a', null)
    expect(draft.text('frames/home.html')).toContain('<a href="cart.html">')
    say('button', null)
    expect(() => say('button', { way: 'fade' })).toThrow('leads nowhere')
  })
})

describe('what a page says of it', () => {
  it('is taken for no more than it can be', () => {
    expect(goingOf({ path: 5, way: 'explode', time: 9e9, ease: 'red; } body {', opens: 'window', back: 'yes', box: { x: NaN, width: Infinity }, boxes: 'none' })).toEqual({ path: '5', way: '', time: 5000, ease: 'ease', opens: '', back: false, scroll: null, box: { x: 0, y: 0, width: 0, height: 0 }, boxes: [] })
    expect(goingOf({ ease: 'cubic-bezier(0.34, 1.56, 0.64, 1)' }).ease).toBe('cubic-bezier(0.34, 1.56, 0.64, 1)')
  })
  it('places a frame over another: in the middle, at its side, by what was pressed', () => {
    const port = { width: 1000, height: 800 }
    const box = { x: 900, y: 700, width: 80, height: 40 }
    expect(placed({ opens: 'dialog', width: 400, height: 300, box }, port)).toEqual({ x: 300, y: 250, width: 400, height: 300 })
    expect(placed({ opens: 'sheet', way: 'slide-left', width: 400, height: 300, box }, port)).toEqual({ x: 600, y: 0, width: 400, height: 800 })
    expect(placed({ opens: 'sheet', way: 'slide-up', width: 1400, height: 300, box }, port)).toEqual({ x: 0, y: 500, width: 1000, height: 300 })
    expect(placed({ opens: 'menu', width: 200, height: 300, box }, port)).toEqual({ x: 800, y: 396, width: 200, height: 300 })
  })
})

describe('Play', () => {
  let play
  const frames = () => [...play.el.querySelectorAll('iframe')]
  const says = (data, el = play.windowOf(`page ${play.turn}`)) => window.dispatchEvent(new MessageEvent('message', { source: el.contentWindow, data }))
  const goes = (file, more, el) => says({ forge: 'go', path: `design/boards/shop/${file}`, from: { x: 0, y: 300 }, ...more }, el)
  const loads = (el) => el.dispatchEvent(new Event('load'))
  const later = () => vi.advanceTimersByTimeAsync(20)
  beforeEach(async () => {
    vi.useFakeTimers()
    const { board } = await boardOf({ home: ['<a href="cart.html">Bag</a>', ''], cart: ['<p>Bag</p>', ''], done: ['<p>Done</p>', ''] })
    await board.change('Sizes', 'person', (d) => d.set('cart', { width: 200, height: 300 }))
    play = new Play({ board, scheme: 'light', canvas: { el: document.createElement('div') }, pick: vi.fn(), draw: vi.fn() }, document.body.appendChild(document.createElement('div')), document.body.appendChild(document.createElement('main')))
    play.open()
  })
  afterEach(() => {
    play.close()
    vi.useRealTimers()
    vi.restoreAllMocks()
    document.body.replaceChildren()
  })
  it('tells a page that it sees to its links, and one that lies over it that it sees to all', async () => {
    const heard = (el) => vi.spyOn(el.contentWindow, 'postMessage')
    const told = heard(frames()[0])
    says({ forge: 'page', path: 'design/boards/shop/frames/home.html' })
    expect(told).toHaveBeenCalledWith({ forge: 'moves', all: false }, '*')
    goes('frames/cart.html', { opens: 'sheet' })
    const over = play.windowOf('over 1')
    const toldToo = heard(over)
    says({ forge: 'page', path: 'design/boards/shop/frames/cart.html' }, over)
    expect(toldToo).toHaveBeenCalledWith({ forge: 'moves', all: true }, '*')
  })
  it('has the next frame come in over the one before, which goes once it is there', async () => {
    goes('frames/cart.html', { way: 'slide-left' })
    const [before, next] = frames()
    expect([before.hasAttribute('inert'), next.style.opacity, play.at.id]).toEqual([true, '0', 'cart'])
    loads(next)
    await later()
    expect(frames()).toEqual([next])
    expect(next.style.opacity).toBe('')
  })
  it('goes back to where one was, scrolled as it was', async () => {
    goes('frames/cart.html', { way: 'fade' })
    loads(frames()[1])
    await later()
    says({ forge: 'go', back: true })
    const back = play.windowOf(`page ${play.turn}`)
    const told = vi.spyOn(back.contentWindow, 'postMessage')
    loads(back)
    await later()
    expect(play.at.id).toBe('home')
    expect(told).toHaveBeenCalledWith({ forge: 'scroll', x: 0, y: 300 }, '*')
    says({ forge: 'go', back: true })
    expect(play.said).toContain('no screen before')
  })
  it('has a frame open over the page, and closes it with Escape, a press beside, or a link back', async () => {
    const page = frames()[0]
    const open = async () => {
      goes('frames/cart.html', { opens: 'dialog' }, page)
      const over = frames().at(-1)
      loads(over)
      await later()
      return over
    }
    const over = await open()
    expect([play.at.id, page.hasAttribute('inert'), over.style.width]).toEqual(['home', true, '200px'])
    says({ forge: 'escape' }, over)
    await later()
    expect([frames(), page.hasAttribute('inert')]).toEqual([[page], false])
    await open()
    play.el.querySelector('.layer > button').click()
    await later()
    expect(frames()).toEqual([page])
    says({ forge: 'go', back: true }, await open())
    await later()
    expect(frames()).toEqual([page])
    expect(play.at.id).toBe('home')
  })
  it('leaves what lies over it for a link that leads on', async () => {
    goes('frames/cart.html', { opens: 'dialog' })
    goes('frames/done.html', {}, frames().at(-1))
    expect([play.at.id, play.over, frames().length]).toEqual(['done', [], 1])
  })
  it('says so where a link leads to nothing of the board', () => {
    goes('frames/none.html', { way: 'fade' })
    expect([play.at.id, play.said]).toEqual(['home', 'That leads to a page the board does not have.'])
    goes('../../../secret.html', { opens: 'dialog' })
    expect(play.over).toEqual([])
  })
})
