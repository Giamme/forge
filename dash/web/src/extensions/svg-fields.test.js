// What a person types in the studio's right pane while an AI works on the same drawing: the words stay in their field,
// and are kept once the person is done.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Inspector } from '../../../internal/extensions/builtin/svg/view/inspector.js'
import { fakeBridge } from './fake-bridge.js'
import { studioOn } from './svg-studio.js'

const PATH = 'src/icons/bell.svg'
const BELL = '<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">\n  <title>Bell</title>\n  <path id="cup" fill="#111" d="M6 8h12v9H6z"/>\n  <text id="says" x="4" y="22">Ring</text>\n</svg>\n'

let lab
let studio
let el
const field = (name) => [...el.querySelectorAll('input, textarea')].find((one) => one.getAttribute('aria-label') === name || one.closest('label')?.querySelector('span')?.textContent === name)
const write = (name, text) => {
  const input = field(name)
  input.focus()
  input.value = text
  input.dispatchEvent(new Event('input', { bubbles: true }))
  return input
}
const press = async (input, key) => {
  const typed = input.value
  input.addEventListener('blur', () => input.value === typed && input.dispatchEvent(new Event('change', { bubbles: true })), { once: true, capture: true })
  input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true, cancelable: true }))
  await vi.waitFor(() => expect(studio.busy ?? 0).toBeFalsy())
  studio.now()
}
const theirs = async (change) => {
  lab.put(PATH, change(lab.text(PATH)))
  await studio.reload()
  studio.now()
}

beforeEach(async () => {
  // jsdom draws no picture.
  vi.stubGlobal('URL', Object.assign(URL, { createObjectURL: () => 'blob:look', revokeObjectURL: () => {} }))
  lab = fakeBridge({ [PATH]: BELL })
  el = document.body.appendChild(document.createElement('div'))
  let inspector = null
  studio = studioOn({ ...lab.bridge, ui: { ...lab.bridge.ui, toast: vi.fn(async () => {}) } }, { draw: () => studio.doc && inspector?.draw() })
  await studio.start({ id: 'shop', name: 'Shop', root: '/' })
  await studio.open(PATH)
  studio.canvas = { scene: { el: () => null } }
  inspector = new Inspector(studio, el, { rename: vi.fn(), more() {} })
  studio.now()
})
afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

it('keeps the title one is writing while an AI draws, and writes it with Enter', async () => {
  const title = write('Title', 'A bell that rings')
  await theirs((text) => text.replace('#111', '#222'))
  expect(title.value).toBe('A bell that rings')
  await press(title, 'Enter')
  await vi.waitFor(() => expect(lab.text(PATH)).toContain('<title>A bell that rings</title>'))
  expect(lab.text(PATH)).toContain('#222')
})

it('keeps what one writes of an attribute with that attribute, and takes it back with Escape', async () => {
  const cup = studio.doc.drawing.byId('cup')
  studio.pick([cup.key])
  studio.now()
  el.querySelector('details:last-of-type').open = true
  el.querySelector('details:last-of-type').dispatchEvent(new Event('toggle'))
  studio.now()
  const fill = write('fill', 'gold')
  await theirs((text) => text.replace('id="cup"', 'class="top" id="cup"'))
  expect([fill.value, field('fill') === fill, field('class').value]).toEqual(['gold', true, 'top'])
  await press(fill, 'Escape')
  expect(fill.value).toBe('#111')
  write('fill', 'gold')
  await press(fill, 'Enter')
  await vi.waitFor(() => expect(lab.text(PATH)).toContain('fill="gold"'))
})
