// What a person types in Design's right pane while an AI works on the same board: the words stay in their field, are
// about what they were typed for, and are kept once the person is done.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Inspector } from '../../../internal/extensions/builtin/design/view/inspector.js'
import { Pane } from '../../../internal/extensions/builtin/design/view/pane.js'
import { nothing } from '../../../internal/extensions/kit/html.js'
import { studioOf } from './drawn-frame.js'

let made
let el
const field = (label) => el.querySelector(`[aria-label="${label}"]`)
const write = (label, text) => {
  const input = field(label)
  input.focus()
  input.value = text
  input.dispatchEvent(new Event('input', { bubbles: true }))
  return input
}
// A browser tells of what was typed when the field is left, and only if it is something else than at first.
const press = async (input, key, more = {}) => {
  const was = input.value
  input.addEventListener('blur', () => input.value === was && input.dispatchEvent(new Event('change', { bubbles: true })), { once: true, capture: true })
  input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true, ...more }))
  await made.board.busy
  made.studio.now()
}
// theirs is what an AI writes into the board's folder.
const theirs = async (path, change) => {
  await made.board.busy
  made.project.put(`shop/${path}`, change(made.project.text(`shop/${path}`)))
  await made.studio.follow()
  made.studio.now()
}

beforeEach(async () => {
  made = await studioOf({ home: ['<p id="bag">Bag</p>\n    <input id="mail" placeholder="Mail" />', 'p { color: red; }\n'], cart: ['<p>Cart</p>', ''] })
  const { studio } = made
  el = document.body.appendChild(document.createElement('div'))
  const pane = new Pane(studio)
  pane.check = () => ({ left: 0, found: [] })
  const inspector = new Inspector(studio, el, { components: () => nothing, board: () => pane.draw() })
  studio.paint = () => inspector.draw()
  studio.now()
})
afterEach(() => {
  made.studio.close()
  document.body.replaceChildren()
  vi.restoreAllMocks()
})

describe('words typed in the right pane', () => {
  it('stay while an AI changes the board, and are kept with Ctrl Enter', async () => {
    const about = write('What the board is about', 'Paying for a bag')
    await theirs('frames/home.html', (text) => text.replace('>Bag<', '>Your bag<'))
    expect(about.value).toBe('Paying for a bag')
    await press(about, 'Enter')
    expect(document.activeElement).toBe(about)
    await press(about, 'Enter', { ctrlKey: true })
    expect(made.board.data.about).toBe('Paying for a bag')
    // A field that nobody types in follows what the AI writes.
    await theirs('board.json', (text) => text.replace('Paying for a bag', 'Paying'))
    expect(about.value).toBe('Paying')
  })

  it('are about what was picked when they were typed', async () => {
    made.pick([null])
    made.studio.now()
    write('What the frame is for', 'Where one pays')
    made.pick([null], 'cart')
    made.studio.now()
    expect(field('What the frame is for').value).toBe('')
  })

  it('go again with Escape, and the element with its code stays as it is', async () => {
    made.pick(['bag'])
    made.studio.now()
    const name = write('Its name', 'Basket')
    await press(name, 'Escape')
    expect(name.value).not.toBe('Basket')
    expect(await made.text()).toContain('<p id="bag">Bag</p>')
    field('What to see of it').dispatchEvent(new CustomEvent('change', { detail: { value: 'code' } }))
    made.studio.now()
    const code = write('Its HTML', '<p id="bag">Bags')
    await press(code, 'Escape')
    expect(code.value).toBe('<p id="bag">Bag</p>')
    expect(await made.text()).toContain('<p id="bag">Bag</p>')
    write('Its HTML', '<p id="bag">Bags</p>')
    await press(code, 'Enter', { metaKey: true })
    expect(await made.text()).toContain('<p id="bag">Bags</p>')
  })
})

describe('a style that a text has from the box it is in', () => {
  it('shows by the name of its token, and what a browser gives a heading of its own does not', async () => {
    made.studio.close()
    const TOKENS = ':root {\n  --text: #222222;\n  --md: 16px;\n  --sans: Inter, sans-serif;\n}\nbody { color: var(--text); font-size: var(--md); font-family: var(--sans); }\n'
    const page = { color: 'rgb(34, 34, 34)', fontSize: '16px', fontFamily: 'Inter, sans-serif' }
    made = await studioOf({ home: ['<main><h1 id="title">Hello</h1><p id="words">Words</p></main>', ''] }, { home: { styles: { body: page, main: page, words: page, title: { ...page, fontSize: '32px' } } } }, { 'shop/tokens.css': TOKENS })
    const { studio } = made
    const inspector = new Inspector(studio, el, { components: () => nothing, board: () => {} })
    studio.paint = () => inspector.draw()
    made.pick(['words'])
    studio.now()
    expect(el.querySelector('[label="Text colour"]').value).toBe('var(--text)')
    expect(el.querySelector('[label="Typeface"]').value).toBe('var(--sans)')
    expect(el.querySelector('[aria-label="Size: the token --md"]')).toBeTruthy()
    made.pick(['title'])
    studio.now()
    expect(el.querySelector('[aria-label="Size: the token --md"]')).toBeNull()
    expect(el.querySelector('[label="Text colour"]').value).toBe('var(--text)')
  })
})
