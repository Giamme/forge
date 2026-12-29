// The keys that read on, on the app's pages and on the extensions' (kit/page-keys.js). jsdom lays nothing out: each part of a
// page says here where it stands and how high it is, `x y width height`, and how much there is in it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { readOn } from '../../../internal/extensions/kit/page-keys.js'

let stop, went, taken
const at = (what) => document.querySelector(what)
const lay = (html) => {
  document.body.innerHTML = html
  for (const el of document.querySelectorAll('[data-at]')) {
    const [x, y, width, height] = el.dataset.at.split(' ').map(Number)
    Object.defineProperties(el, { clientHeight: { value: height }, scrollHeight: { value: Number(el.dataset.holds ?? height) } })
    el.getBoundingClientRect = () => new DOMRect(x, y, width, height)
    el.scrollTo = ({ top, behavior }) => {
      went.push(`${el.id} ${Math.round(top)}${behavior === 'smooth' ? '' : ' at once'}`)
      if (behavior === 'instant') el.scrollTop = top
    }
  }
}
// press says whether the browser is left to do something with the key.
const press = (key, more) => (document.activeElement ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more }))
const point = (what) => at(what).dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
const gone = () => went.splice(0)

const PAGE = `
  <header><a role="tab" aria-selected="true" tabindex="0">Tasks</a><a role="tab" aria-selected="false" tabindex="0">Map</a><button id="key">Send</button></header>
  <div id="list" data-at="0 40 300 700" data-holds="2000" style="overflow-y: auto"><p id="row">A row</p></div>
  <div id="text" data-at="300 40 700 400" data-holds="1400" style="overflow-y: auto"><p id="words">Words</p><button id="in">Copy</button></div>
  <div id="low" data-at="300 440 700 100" data-holds="900" style="overflow-y: hidden"></div>
  <textarea id="message" data-at="300 540 700 60"></textarea>`

beforeEach(() => {
  vi.useFakeTimers()
  went = []
  taken = []
  Object.defineProperty(document.body, 'getBoundingClientRect', { configurable: true, value: () => new DOMRect(0, 0, 1024, 768) })
  window.matchMedia = () => ({ matches: false })
  stop = readOn(window, { place: (el) => el.closest('dialog') ?? document.body, taken: (event) => taken.push(event.key) })
  lay(PAGE)
})
afterEach(() => {
  stop()
  vi.useRealTimers()
  delete document.body.getBoundingClientRect
  document.documentElement.removeAttribute('style')
  document.body.innerHTML = ''
})

describe('a key that reads on', () => {
  it('scrolls the largest part that shows, as no part around it does', () => {
    expect(press('PageDown')).toBe(false)
    expect(gone()).toEqual(['text 350'])
    at('#text').scrollTop = 350
    vi.advanceTimersByTime(1000)
    press('PageUp')
    press('End')
    press('Home')
    expect(gone()).toEqual(['text 0', 'text 1000 at once', 'text 0 at once'])
    expect(taken).toEqual(['PageDown', 'PageUp', 'End', 'Home'])
  })

  it('scrolls the part that was pressed in last', () => {
    point('#row')
    press('PageDown')
    expect(gone()).toEqual(['list 613'])
    point('#words')
    press(' ')
    expect(gone()).toEqual(['text 350'])
    at('#words').remove()
    point('header') // nothing around it scrolls
    press('ArrowDown')
    expect(gone()).toEqual(['text 390'])
  })

  it('leaves the browser what is around the thing that has the keys', () => {
    at('#in').focus()
    expect(press('PageDown')).toBe(true)
    expect(press('End')).toBe(true)
    expect(gone()).toEqual([])
  })

  it('leaves a key to whatever takes it, also where that began to listen later', () => {
    const takes = (event) => event.key === ' ' && event.preventDefault()
    window.addEventListener('keydown', takes)
    press(' ')
    expect(gone()).toEqual([])
    press('PageDown')
    expect(gone()).toEqual(['text 350'])
    window.removeEventListener('keydown', takes)
  })

  it('has its other meaning on a key and in a field, and none in a list or a drawing', () => {
    at('#key').focus()
    expect([' ', 'Home', 'End', 'ArrowDown'].map((key) => press(key))).toEqual([true, true, true, true])
    expect(press('PageDown')).toBe(false)
    expect(gone()).toEqual(['text 350'])
    at('#message').focus()
    expect([' ', 'Home', 'ArrowUp'].map((key) => press(key))).toEqual([true, true, true])
    expect(press('PageUp')).toBe(false)
    expect(gone()).toEqual(['text 0'])
    for (const its of ['role="tree"', 'role="grid"', 'role="listbox"', 'role="application"', 'contenteditable="true"']) {
      document.body.insertAdjacentHTML('beforeend', `<div ${its}><i id="its" tabindex="0"></i></div>`)
      at('#its').focus()
      expect(press('PageDown')).toBe(true)
      at('#its').parentElement.remove()
    }
    expect(gone()).toEqual([])
  })

  it('reads on from the tab that shows already, not from another one', () => {
    at('[aria-selected=true]').focus()
    press(' ')
    expect(gone()).toEqual(['text 350'])
    at('[aria-selected=false]').focus()
    expect(press(' ')).toBe(true)
    expect(gone()).toEqual([])
  })

  it('goes back with Shift and the space bar, and is no other chord', () => {
    at('#text').scrollTop = 800
    press(' ', { shiftKey: true })
    expect(gone()).toEqual(['text 450'])
    for (const held of ['ctrlKey', 'altKey', 'metaKey']) expect(press('PageDown', { [held]: true })).toBe(true)
    expect(press('PageDown', { shiftKey: true })).toBe(true) // marks words
    expect(gone()).toEqual([])
  })

  it('goes twice as far with two presses in a row, at once while it is held, and where less motion is wanted', () => {
    press('PageDown')
    press('PageDown')
    vi.advanceTimersByTime(1000)
    press('PageDown')
    expect(gone()).toEqual(['text 350', 'text 700', 'text 350'])
    press('ArrowDown', { repeat: true })
    expect(gone()).toEqual(['text 390 at once'])
    vi.advanceTimersByTime(1000)
    document.documentElement.style.setProperty('--fd-motion-base', '0ms')
    press('PageUp')
    expect(gone()).toEqual(['text 40 at once'])
    document.documentElement.removeAttribute('style')
    window.matchMedia = () => ({ matches: true })
    press('PageDown')
    expect(gone()).toEqual(['text 390 at once'])
  })

  it('stays in what is open over the page', () => {
    document.body.insertAdjacentHTML('beforeend', '<dialog open><button id="done">Done</button><div id="help" style="overflow-y: auto"></div></dialog>')
    const [dialog, help] = [at('dialog'), at('#help')]
    dialog.getBoundingClientRect = () => new DOMRect(200, 100, 600, 500)
    at('#done').focus()
    expect(press('PageDown')).toBe(true) // nothing scrolls in it
    Object.defineProperties(help, { clientHeight: { value: 400 }, scrollHeight: { value: 1000 } })
    help.getBoundingClientRect = () => new DOMRect(200, 150, 600, 400)
    help.scrollTo = ({ top }) => went.push(`help ${top}`)
    press('PageDown')
    expect(gone()).toEqual(['help 350'])
  })

  it('leaves a list beside the page alone, and the browser a page that scrolls as a whole', () => {
    lay('<div id="names" data-at="0 40 150 400" data-holds="2000" style="overflow-y: auto"></div>')
    expect(press('PageDown')).toBe(true)
    const page = { scrollHeight: 3000, clientHeight: 768 }
    Object.defineProperty(document, 'scrollingElement', { configurable: true, value: page })
    lay(PAGE)
    expect(press('PageDown')).toBe(true)
    expect(gone()).toEqual([])
    delete document.scrollingElement
  })
})
