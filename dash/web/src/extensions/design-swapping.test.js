// The panel of Design that puts another icon, or another component, in the place of what is picked: what is pointed at shows
// on the board, and only a press makes it so.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { kinOf } from '../../../internal/extensions/builtin/design/doc/icons.js'
import { ofIcons, Swap, swaps } from '../../../internal/extensions/builtin/design/view/swap.js'
import { render } from '../../../internal/extensions/kit/html.js'
import { handsOn, studioOf } from './drawn-frame.js'

const LIBRARY = {
  truck: ['delivery, van', '<path d="M9 9" />'],
  'truck-electric': ['delivery, van', '<path d="M8 8" />'],
  package: ['delivery, box', '<path d="M7 7" />'],
  search: ['find', '<path d="M6 6" />'],
  house: ['home', '<path d="M5 5" />'],
}
const drawing = (name, id) => `<svg id="${id}" width="20" height="20" viewBox="0 0 24 24" fill="none" stroke="currentColor"${name ? ` data-icon="${name}"` : ''}><path d="M1 1" /></svg>`
const HOME = `<main>
      <a class="button" id="one" data-component="button">One</a>
      <a class="button" id="two" data-component="button">Two</a>
      <a class="link" id="three" data-component="link">Three</a>
      ${drawing('truck', 'icon')}${drawing('', 'own')}
      <p id="words">Words</p>
    </main>`
const part = (html) => `<!doctype html>\n<html>\n  <head><link rel="stylesheet" href="../components.css" /></head>\n  <body>\n    ${html}\n  </body>\n</html>\n`

let on
let swap
const panel = () => document.querySelector('fd-popover.swap')
const isOpen = () => panel()?.dataset.opened === 'true'
const tiles = () => [...panel().querySelectorAll('[data-tile]')]
const tile = (name) => tiles().find((one) => one.getAttribute('aria-label') === name)
const settle = async () => {
  await new Promise((done) => setTimeout(done))
  await on.board.busy
  on.studio.now()
}
const point = async (name, type = 'pointerenter') => {
  tile(name).dispatchEvent(new Event(type))
  await settle()
}
const press = async (name) => {
  tile(name).click()
  await settle()
}
const steps = () => on.board.steps.list.slice(0, on.board.steps.at).map((step) => step.title)
const has = (text) => on.board.page('frames/home.html').text.includes(text)
const saved = () => on.text()
const open = async (names) => {
  on.pick(names)
  swap.open()
  await settle()
}

beforeEach(async () => {
  HTMLElement.prototype.showPopover = function () { this.dataset.opened = true }
  HTMLElement.prototype.hidePopover = function () {
    this.dataset.opened = false
    this.dispatchEvent(new Event('close'))
  }
  Element.prototype.checkVisibility ??= () => true
  Object.defineProperty(customElements.get('fd-popover').prototype, 'opened', { configurable: true, get() { return this.dataset.opened === 'true' } })
  vi.stubGlobal('fetch', async () => ({ json: async () => LIBRARY }))
  on = handsOn(await studioOf({ home: [HOME, ''] }, {}, {
    'shop/components.css': '.button { padding: 8px; }\n.link { color: green; }\n',
    'shop/components/button.html': part('<a class="button">Go</a>'),
    'shop/components/link.html': part('<a class="link">More</a>'),
  }))
  // What waits for the next drawing comes at once.
  vi.stubGlobal('requestAnimationFrame', (work) => (setTimeout(work), 1))
  on.canvas.screen = (box) => box
  swap = new Swap(on.studio)
  on.studio.paint = () => swap.draw()
})
afterEach(() => {
  document.body.replaceChildren()
  vi.unstubAllGlobals()
})

describe('what can stand in the place of what is picked', () => {
  it('is an icon for drawings, a component for copies, and nothing for the rest', () => {
    const of = (...names) => (on.pick(names), swaps(on.studio))
    expect([of('icon'), of('icon', 'own'), of('one'), of('one', 'three')]).toEqual(['icon', 'icon', 'component', 'component'])
    expect([of('words'), of('one', 'icon'), of()]).toEqual([null, null, null])
  })
  it('is said in the pane with the name of what is there', () => {
    const line = (...names) => {
      on.pick(names)
      const el = document.createElement('div')
      render(ofIcons(on.studio, on.studio.items), el)
      return el.textContent.replace(/\s+/g, ' ').trim()
    }
    expect([line('icon'), line('own'), line('icon', 'own')]).toEqual(['Icontruck', 'A drawing of its ownTake an icon', '2 drawingsMixed'])
  })
  it('are the icons for the same things first', () => {
    expect(kinOf(new Map(Object.entries(LIBRARY)), 'truck')).toEqual(['truck', 'truck-electric', 'package'])
    expect(kinOf(new Map(Object.entries(LIBRARY)), 'nothing')).toEqual([])
  })
})

describe('another component', () => {
  it('shows on the board while it is pointed at, and is taken by a press', async () => {
    const before = await saved()
    await open(['one'])
    expect(isOpen()).toBe(true)
    expect(tiles().map((one) => [one.getAttribute('aria-label'), one.getAttribute('aria-pressed')])).toEqual([['button', 'true'], ['link', 'false']])
    await point('link')
    expect(has('<a class="link" data-component="link" id="one">One</a>')).toBe(true)
    await point('link', 'pointerleave')
    expect(has('<a class="button" id="one" data-component="button">One</a>')).toBe(true)
    expect(await saved()).toBe(before)
    await point('link')
    await press('link')
    expect(isOpen()).toBe(false)
    expect(steps()).toEqual(['Swap button for link'])
    expect(await saved()).toContain('<a class="link" data-component="link" id="one">One</a>')
  })
  it('takes the place of several at once, and of none where the panel is closed', async () => {
    await open(['one', 'three'])
    expect(tiles().every((one) => one.getAttribute('aria-pressed') === 'false')).toBe(true)
    await point('button')
    swap.close()
    await settle()
    expect(has('<a class="link" id="three" data-component="link">Three</a>')).toBe(true)
    await open(['one', 'three'])
    await press('button')
    expect(steps()).toEqual(['Swap 2 copies for button'])
    expect(has('id="three">Three</a>') && !has('data-component="link"')).toBe(true)
  })
  it('is not to be had for what is picked no more, nor for what is there already', async () => {
    await open(['one'])
    await press('button')
    expect([isOpen(), steps()]).toEqual([false, []])
    await open(['one'])
    on.pick(['words'])
    await settle()
    expect(isOpen()).toBe(false)
  })
})

describe('another icon', () => {
  const type = async (text) => {
    panel().querySelector('fd-search').dispatchEvent(new CustomEvent('input', { detail: { value: text } }))
    await settle()
  }
  it('is found by its name or what it is for, those like it first', async () => {
    await open(['icon'])
    await settle()
    expect(tiles().map((one) => one.getAttribute('aria-label'))).toEqual(['truck', 'truck-electric', 'package', 'house', 'search'])
    await type('box')
    expect(tiles().map((one) => one.getAttribute('aria-label'))).toEqual(['package'])
    await type('nothing at all')
    expect(panel().textContent).toContain('No icon shows that.')
    await type('')
    await point('house')
    expect(has('data-icon="house"')).toBe(true)
    await press('house')
    expect(steps()).toEqual(['Show the icon house'])
    expect(await saved()).toContain('<path d="M5 5" />')
  })
  it('is what a double click or Enter on an icon asks for, as it does for a picture and for words', () => {
    const asked = []
    Object.assign(on.canvas, { onswap: () => asked.push('swap'), onpicture: () => asked.push('picture'), words: ({ node }) => asked.push(node.tag) })
    for (const name of ['icon', 'words']) {
      on.pick([name])
      on.canvas.into(on.studio.one)
    }
    on.canvas.into({ node: { tag: 'img' } })
    expect(asked).toEqual(['swap', 'p', 'picture'])
  })
})
