// Play follows the page it shows from frame to frame, and trusts nothing that it says.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Play } from '../../../internal/extensions/builtin/design/view/play.js'
import { boardOf } from './drawn-frame.js'

let studio
let play
let project
const frame = () => play.el.querySelector('iframe')
const words = () => play.el.querySelector('.strip').textContent
const says = (data, source = play.window) => window.dispatchEvent(new MessageEvent('message', { source, data }))
const shows = (path) => says({ forge: 'page', path: `design/boards/shop/${path}`, title: 'x' })
const key = (name, more = {}) => play.el.querySelector('.window').dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, ...more }))

beforeEach(async () => {
  vi.useFakeTimers()
  const made = await boardOf({ home: ['<a href="cart.html">Bag</a>', ''], cart: ['<p>Bag</p>', ''] })
  project = made.project
  const { board } = made
  await board.change('Sizes', 'person', (d) => {
    d.set('cart', { width: 300, height: 600 })
    d.write('components/tile.html', '<b>Tile</b>\n')
    d.addFrame({ title: 'Tile', file: 'components/tile.html', width: 100, height: 100 })
  })
  studio = { board, scheme: 'light', canvas: { el: document.createElement('div') }, pick: vi.fn(), draw: vi.fn() }
  play = new Play(studio, document.body.appendChild(document.createElement('div')), document.body.appendChild(document.createElement('main')))
  play.open()
})
afterEach(() => {
  play.close()
  vi.useRealTimers()
  document.body.replaceChildren()
})

describe('what it shows', () => {
  it('is the frame where the prototype starts, in a sandbox and in its size', () => {
    expect(frame().getAttribute('src')).toBe('~project-light/design/boards/shop/frames/home.html')
    expect(frame().getAttribute('sandbox')).toBe('allow-scripts allow-forms')
    expect(frame().style.width).toBe('400px')
    expect(frame().title).toBe('The prototype: home')
  })
  it('covers the board, which takes no key until it is closed', () => {
    expect(play.under.inert).toBe(true)
    expect(play.el.contains(document.activeElement)).toBe(true)
    key('Escape')
    expect(play.at).toBeNull()
    expect(play.under.inert).toBe(false)
  })
  it('goes through the frames with the arrows, and not through components', () => {
    key('ArrowRight')
    expect(play.at).toMatchObject({ id: 'cart', width: 300 })
    key('ArrowRight')
    expect(play.at.id).toBe('cart')
    key('ArrowLeft')
    expect(play.at.id).toBe('home')
    key('ArrowRight', { ctrlKey: true })
    expect(play.at.id).toBe('home')
    expect(play.screens.map(({ id }) => id)).toEqual(['home', 'cart'])
  })
  it('is loaded anew by R, and once the page is another on the disk', async () => {
    const [before, turn] = [frame(), play.turn]
    key('r')
    expect(frame()).not.toBe(before)
    play.draw()
    expect(play.turn).toBe(turn + 1)
    project.put('shop/frames/home.html', '<html lang="en"><body>New</body></html>')
    await studio.board.follow()
    play.draw()
    expect(play.turn).toBe(turn + 2)
    studio.scheme = 'dark'
    play.draw()
    expect(frame().getAttribute('src')).toContain('~project-dark/')
  })
  it('has the page wear the modes that its frame shows, from its first picture on, and tells it of others', async () => {
    const worn = () => frame().getAttribute('name')
    expect(worn()).toBe('wears []')
    await studio.board.change('Modes', 'person', (d) => {
      d.write('tokens.css', ':root { --gap: 8px; --ink: #111; }\n.dark { --ink: #eee; }\n:root[data-density="compact"] { --gap: 4px; }\n')
      d.set('home', { modes: { scheme: 'dark' } })
      d.set('cart', { modes: { density: 'compact', scheme: 'dark' } })
    })
    play.draw()
    key('ArrowRight')
    expect(JSON.parse(worn().slice(6))).toEqual([{ name: 'class', value: 'dark' }, { name: 'data-density', value: 'compact' }])
    expect(frame().getAttribute('src')).toContain('~project-dark/')
    // By a link the page comes from another one: the frame keeps its name, and the page hears what it is to wear.
    const told = vi.spyOn(play.window, 'postMessage')
    shows('frames/home.html')
    expect(told).toHaveBeenLastCalledWith({ forge: 'wear', words: [{ name: 'class', value: 'dark' }] }, '*')
  })
})

describe('what the page says', () => {
  it('is where it is: a link leads to another frame, in that one’s size, and nothing is loaded twice', () => {
    const before = frame()
    shows('frames/home.html')
    shows('frames/cart.html')
    expect(play.at).toEqual({ id: 'cart', file: 'frames/cart.html', width: 300, height: 600 })
    expect(frame()).toBe(before)
    expect(frame().style.width).toBe('300px')
    shows('assets/terms.html')
    expect(play.at).toMatchObject({ id: null, file: 'assets/terms.html' })
  })
  it('counts only when it comes from the page', () => {
    says({ forge: 'page', path: 'design/boards/shop/frames/cart.html' }, window)
    says({ forge: 'escape' }, window)
    expect(play.at.id).toBe('home')
  })
  it('is a link that leaves the board, told for a while', () => {
    says({ forge: 'away', href: 'https://example.invalid/terms' })
    expect(words()).toBe('That link leaves the board: https://example.invalid/terms')
    vi.advanceTimersByTime(6000)
    expect(play.el.querySelector('.strip').hidden).toBe(true)
  })
  it('is a press beside every link, and Escape', () => {
    const said = vi.spyOn(play.window, 'postMessage')
    says({ forge: 'press' })
    expect(said).toHaveBeenCalledWith({ forge: 'links' }, '*')
    shows('frames/cart.html')
    says({ forge: 'escape' })
    expect(play.at).toBeNull()
    expect(studio.pick).toHaveBeenCalledWith([{ frame: 'cart', key: null }], { show: true })
  })
})

describe('a page that is lost', () => {
  const loaded = () => frame().dispatchEvent(new Event('load'))
  it('comes back, with a word on why', () => {
    shows('frames/home.html')
    loaded()
    vi.advanceTimersByTime(5000)
    const before = frame()
    loaded() // of something that says nothing
    vi.advanceTimersByTime(500)
    expect(frame()).not.toBe(before)
    expect(words()).toBe('That leads to a page the board does not have.')
  })
  it('is given up when it leaves time after time, even before it said where it was', () => {
    for (let i = 0; i < 3; i++) {
      expect(frame()).toBeTruthy()
      loaded()
      vi.advanceTimersByTime(500)
    }
    expect(frame()).toBeNull()
    expect(play.el.querySelector('fd-empty').getAttribute('heading')).toBe('This page leaves the board')
    key('r')
    expect(frame()).toBeTruthy()
  })
  it('goes back to the board when that is another', () => {
    studio.board = null
    play.draw()
    expect(play.at).toBeNull()
    expect(studio.pick).not.toHaveBeenCalled()
  })
})
