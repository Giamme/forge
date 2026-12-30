// Filling in a copy: the form of the pane, what it says of its own, its slots on the canvas; and the component's own page, where
// all of that is given its names.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { add } from '../../../internal/extensions/builtin/design/view/adding.js'
import { ofComponent } from '../../../internal/extensions/builtin/design/view/component.js'
import { edit } from '../../../internal/extensions/builtin/design/view/copies.js'
import { placeAt } from '../../../internal/extensions/builtin/design/view/gestures.js'
import { Inspector } from '../../../internal/extensions/builtin/design/view/inspector.js'
import { slots } from '../../../internal/extensions/builtin/design/view/slots.js'
import { contractOf } from '../../../internal/extensions/builtin/design/doc/contract.js'
import { find, value } from '../../../internal/extensions/builtin/design/doc/markup.js'
import { nothing, render } from '../../../internal/extensions/kit/html.js'
import { studioOf } from './drawn-frame.js'

const page = (body) => `<!doctype html>\n<html>\n  <head><link rel="stylesheet" href="../components.css" /></head>\n  <body>\n    ${body}\n  </body>\n</html>\n`
const CARD = '<article class="card"><h3>Title</h3><p>Words</p><div class="card-body" data-slot="content"></div></article>'
const copy = (id, title, more = '') => `<article class="card" id="${id}" data-component="card"${more}><h3 id="${id}-title">${title}</h3><p>Words</p><div class="card-body" data-slot="content" id="${id}-body"></div></article>`
const HOME = `<main>${copy('one', 'Tea')}${copy('two', 'Title')}</main>`
const BOXES = { home: { boxes: { main: [0, 0, 400, 400], one: [0, 0, 400, 100], 'one-title': [10, 10, 380, 20], 'one-body': [10, 80, 380, 0], two: [0, 120, 400, 100], 'two-body': [10, 200, 380, 0] } } }

let on
let el
const $ = (selector) => el.querySelector(selector)
const $$ = (selector) => [...el.querySelectorAll(selector)]
const words = (node) => node.textContent.replace(/\s+/g, ' ').trim()
const settle = async () => {
  await on.board.busy
  on.studio.now()
}
const fire = async (target, type, more = {}) => {
  target.dispatchEvent(type === 'click' ? new MouseEvent('click', { bubbles: true }) : Object.assign(new CustomEvent(type, { bubbles: true, ...more })))
  await settle()
}
const type = async (label, text) => {
  const field = $$('input, textarea').find((one) => one.getAttribute('aria-label') === label || (one.closest('label') && words(one.closest('label')).startsWith(label)))
  field.value = text
  await fire(field, 'change')
}
const choose = (label, to) => fire($$('fd-select, fd-switch').find((one) => one.getAttribute('label') === label), 'change', { detail: { value: to } })
const press = (label) => fire($$('button').find((one) => one.getAttribute('aria-label') === label || words(one) === label), 'click')
const text = (path = 'frames/home.html') => on.board.text(path)
const tag = (id) => new RegExp(`<article [^>]*id="${id}"[\\s\\S]*?</article>`).exec(text())[0]
const steps = () => on.board.steps.list.slice(0, on.board.steps.at).map((step) => step.title)

beforeEach(async () => {
  on = await studioOf({ home: [HOME, ''] }, BOXES, { 'shop/components.css': '.card { padding: 8px; }\n.card[data-kind="quiet"] { padding: 0; }\n', 'shop/components/card.html': page(CARD) })
  el = document.body.appendChild(document.createElement('div'))
  const inspector = new Inspector(on.studio, el, { components: ofComponent(on.studio), board: () => '' })
  on.studio.paint = () => inspector.draw()
})
afterEach(() => {
  on.studio.close()
  vi.unstubAllGlobals()
})

describe('the pane of a copy', () => {
  it('is a form of what can be set, and each thing is a step', async () => {
    on.pick(['one'])
    on.studio.now()
    expect($$('.choose > *').map((one) => words(one.querySelector('span') ?? one))).toEqual(['Kind', 'Title', 'Text', 'Content'])
    expect($('.line button').textContent).toBe('Put something here')
    await type('Title', 'Green tea')
    await choose('Kind', 'is quiet')
    expect(tag('one')).toContain('data-kind="quiet"><h3 id="one-title">Green tea</h3>')
    expect(steps()).toEqual(['Set title', 'Kind: quiet'])
    await press('Content: pick it')
    expect(value(on.studio.one.node, 'id')).toBe('one-body')
  })

  it('sets several copies at once', async () => {
    on.pick(['one', 'two'])
    on.studio.now()
    expect($('input.fd-input').placeholder).toBe('Mixed')
    await type('Title', 'Tea')
    expect([tag('one'), tag('two')].every((one) => one.includes('>Tea</h3>'))).toBe(true)
  })

  it('lists what is its own, to give up or to give to the component one at a time', async () => {
    on.pick(['one'])
    on.studio.now()
    const list = () => $$('.owns .says').map((one) => [...one.children].map(words).join(': '))
    await fire($$('summary').find((one) => words(one).startsWith('Its own')), 'click')
    expect(list()).toEqual(['Title: Tea, not Title'])
    await press('Change the component to match: title')
    expect(text('components/card.html')).toContain('<h3>Tea</h3>')
    expect(tag('two')).toContain('>Tea</h3>')
    expect(list()).toEqual([])
    await choose('Kind', 'is quiet')
    expect(list()).toEqual(['Kind: Quiet, not Default'])
    await press('Reset kind')
    expect(tag('one')).not.toContain('data-kind')
  })
})

describe('a slot on the canvas', () => {
  const at = (x, y, keys = ['one']) => {
    const view = on.studio.canvas.viewOf('home')
    const canvas = { studio: on.studio, stage: { at: { zoom: 1 } }, at: () => ({ frame: on.board.frame('home'), view, p: { x, y }, keys: keys.map((name) => on.key(name)) }) }
    const spot = placeAt(canvas, {})
    return spot && value(spot.page.node(spot.parent), 'id')
  }

  it('takes what is let go over its copy, though not at the edge, where that goes beside it', () => {
    expect(at(200, 50, ['one-title', 'one', 'main'])).toBe('one-body')
    expect(at(200, 50, ['one', 'main'])).toBe('one-body')
    expect(at(200, 90, ['two', 'main'])).toBe(null) // above the copy: it goes to what holds it
  })

  it('shows itself while it is empty and its copy is picked', () => {
    const layer = document.createElement('div')
    const canvas = { studio: on.studio, screen: (box) => box }
    const shown = () => {
      const got = slots(canvas)
      render(got === nothing ? nothing : got, layer)
      return [...layer.querySelectorAll('.slot')]
    }
    expect(shown()).toEqual([])
    on.pick(['one-title'])
    expect(shown().map((one) => [words(one), one.style.height])).toEqual([['Put something here', '24px']])
    shown()[0].click()
    expect(value(on.studio.one.node, 'id')).toBe('one-body')
  })

  it('gets what is put in from the assets, and keeps it', async () => {
    on.pick(['one'])
    await add(on.studio, { title: 'Text', html: '<em>New</em>' })
    await settle()
    expect(tag('one')).toMatch(/id="one-body">\s*<em>New<\/em>\s*<\/div>/)
    on.pick(['one-body'])
    await add(on.studio, { title: 'Text', html: '<i>More</i>' })
    await settle()
    expect(tag('one')).toMatch(/<em>New<\/em>\s*<i>More<\/i>/)
    expect(text()).not.toContain('absolute')
  })
})

describe('the page of a component', () => {
  beforeEach(async () => {
    edit(on.studio, 'card')
    await settle()
  })
  const pickIn = (match) => on.studio.pick([{ frame: on.board.frames.find(({ file }) => file === 'components/card.html').id, key: find(on.board.page('components/card.html').root, match).key }])

  it('says what it is for, whether it is ready and which code it is', async () => {
    await type('What it is for', 'Holds one thing of a list')
    await choose('Status', 'outdated')
    expect(contractOf(on.board, 'card')).toMatchObject({ about: 'Holds one thing of a list', status: 'outdated' })
    await fire($$('summary').find((one) => words(one) === 'Its code'), 'click')
    const field = $('fd-field[label="File"] input')
    field.value = 'src/Card.tsx'
    await fire(field, 'change')
    expect(contractOf(on.board, 'card').source).toEqual({ file: 'src/Card.tsx' })
    on.pick(['one'])
    on.studio.now()
    expect(words($('.made'))).toContain('card is outdated.')
  })

  it('gives names to what copies can set, and an order', async () => {
    await type('Its name: Title', 'Name')
    expect(contractOf(on.board, 'card').properties).toEqual({ Name: { kind: 'text', element: 'h3' } })
    const menus = []
    on.studio.bridge.menu = (_, entries) => menus.push(entries)
    await press('More of text')
    menus[0].find((one) => one?.title === 'Move up').run()
    await settle()
    expect(Object.keys(contractOf(on.board, 'card').properties)[0]).toBe('Name')
    on.pick(['one'])
    on.studio.now()
    expect($$('.choose > *').map(words)).toContain('Name')
  })

  it('lets its copies fill something in, or hide it', async () => {
    pickIn((node) => node.tag === 'p')
    on.studio.now()
    expect($$('fd-switch').map((one) => one.getAttribute('label'))).toEqual(['Let copies hide this'])
    await choose('Let copies hide this', true)
    expect(Object.values(contractOf(on.board, 'card').properties)).toEqual([{ kind: 'switch', element: 'p' }])
    on.pick(['one'])
    on.studio.now()
    await choose('Show text', false)
    expect(tag('one')).toContain('<p style="display: none">Words</p>')
    pickIn((node) => value(node, 'data-slot') === 'content')
    on.studio.now()
    await type('Called', 'Inside')
    expect(text('components/card.html')).toContain('data-slot="inside"')
    await choose('Let copies fill this in', false)
    expect(text('components/card.html')).not.toContain('data-slot')
  })
})
