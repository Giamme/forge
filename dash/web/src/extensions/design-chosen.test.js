// The bar over some of the words that are written on the canvas of Design: a colour and a link for those alone, each a step
// that can be taken back from within the words.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Chosen } from '../../../internal/extensions/builtin/design/view/chosen.js'
import { partIn, rangeOf } from '../../../internal/extensions/builtin/design/view/letters.js'
import { editWords } from '../../../internal/extensions/builtin/design/view/words.js'
import { render } from '../../../internal/extensions/kit/html.js'
import { drawnFrame, studioOf } from './drawn-frame.js'

let on
let canvas
let range // what is chosen: jsdom has no selection in a shadow root
const settle = async () => {
  await new Promise((done) => setTimeout(done))
  await on.board.busy
  on.studio.now()
}
// write opens the words of the element with this id, as a press of Enter does.
async function write(id, body) {
  on = await studioOf({ home: [body, ''], bag: ['<p>Bag</p>', ''] })
  const { studio, board } = on
  const { view } = drawnFrame(board, 'home')
  const { file, width, height } = board.frame('home')
  canvas = {
    studio, el: document.createElement('div'), world: document.createElement('div'), layer: document.body.appendChild(document.createElement('div')), show() {}, down() {},
    viewOf: () => (view.draw(board, file, { width, height, scheme: 'light' }), view), hostOf: () => view.host, usesOf: () => null,
  }
  canvas.chosen = new Chosen(canvas)
  studio.canvas = canvas
  on.pick([id])
  editWords(canvas, studio.one)
}
const words = () => on.studio.editing?.el
const choose = (said) => {
  const all = words().textContent.replace(/\s/g, '')
  const from = all.indexOf(said.replace(/\s/g, ''))
  range = rangeOf(words(), { from, to: from + said.replace(/\s/g, '').length })
}
const bar = () => (render(canvas.chosen.draw(), canvas.layer), canvas.layer.querySelector('.wording'))
const key = (id) => bar().querySelector(`[data-key="${id}"]`)
const type = (name, keys = {}, target = words()) => target.dispatchEvent(new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, composed: true, ...keys }))
const colour = () => bar().querySelector('fd-color')
const picks = (value, how = 'change') => colour().dispatchEvent(new CustomEvent(how, { bubbles: true, detail: { value } }))
const openColour = () => {
  colour().querySelector('.fd-chip').click()
  return colour().picker
}
const list = () => document.querySelector('fd-popover.leading')
const rows = () => [...list().querySelectorAll('.row')].map((one) => one.textContent.trim())
const row = (name) => [...list().querySelectorAll('.row')].find((one) => one.textContent.trim() === name)
const steps = () => on.board.steps.list.slice(0, on.board.steps.at).map((step) => step.title)
const inner = (id) => new RegExp(`id="${id}"[^>]*>([^]*?)</(?:p|a|button|div)>\\n`).exec(on.board.page('frames/home.html').text)?.[1]
const state = () => [!!on.studio.editing, words() ? `${range}` : null]

beforeEach(() => {
  HTMLElement.prototype.showPopover = function () { this.dataset.opened = true }
  HTMLElement.prototype.hidePopover = function () {
    if (this.dataset.opened !== 'true') return
    this.dataset.opened = false
    this.dispatchEvent(new Event('close'))
  }
  Object.defineProperty(customElements.get('fd-popover').prototype, 'opened', { configurable: true, get() { return this.dataset.opened === 'true' } })
  range = null
  const selection = {
    get rangeCount() { return range ? 1 : 0 },
    getRangeAt: () => range,
    removeAllRanges: () => (range = null),
    selectAllChildren: (el) => (range = document.createRange()).selectNodeContents(el),
    setBaseAndExtent: (start, from, end, to) => {
      range = document.createRange()
      range.setStart(start, from)
      range.setEnd(end, to)
    },
  }
  vi.stubGlobal('getSelection', () => selection)
  ShadowRoot.prototype.getSelection = () => selection
  const box = { left: 200, right: 280, top: 100, bottom: 120, width: 80, height: 20 }
  Range.prototype.getClientRects = () => [box]
  Range.prototype.getBoundingClientRect = () => box
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ clearRect() {}, fillRect() {}, getImageData: () => ({ data: [0, 0, 0, 255] }) })
  document.execCommand = (id) => range.surroundContents(document.createElement({ bold: 'b', italic: 'i' }[id]))
  document.queryCommandState = (id) => id === 'bold' && !!range?.startContainer.parentElement.closest('b')
})
afterEach(() => {
  on.studio.editing?.end(false)
  vi.unstubAllGlobals()
  vi.restoreAllMocks()
  document.body.replaceChildren()
  for (const name of ['getClientRects', 'getBoundingClientRect']) delete Range.prototype[name]
  for (const name of ['execCommand', 'queryCommandState']) delete document[name]
  delete ShadowRoot.prototype.getSelection
})

const LEAD = '<p id="lead">See your <b>bag</b> today</p>'

describe('the bar over chosen words', () => {
  it('is there for words, and says what they are', async () => {
    await write('lead', LEAD)
    choose('bag')
    expect([...bar().querySelectorAll('button')].map((one) => one.getAttribute('aria-label').replace(/:.*/, ''))).toEqual(['Bold', 'Italic', 'Underline', 'Strike through', 'Colour of these words', 'Link', 'Plain words'])
    expect([...bar().querySelectorAll('[aria-pressed=true]')].map((one) => one.dataset.key)).toEqual(['bold'])
    range.collapse(true)
    expect(bar()).toBeNull()
  })

  it('puts words in bold while they are written, and takes every face from them', async () => {
    await write('lead', LEAD)
    choose('See')
    key('bold').click()
    expect(words().innerHTML).toBe('<b>See</b> your <b>bag</b> today')
    choose('See your bag')
    key('eraser').click()
    await settle()
    expect(inner('lead')).toBe('See your bag today')
    expect(steps()).toEqual(['Write "See your bag today"', 'Plain "See your bag"'])
    expect(state()).toEqual([true, 'See your bag'])
  })

  it('gives them a colour, which shows before it is taken', async () => {
    await write('lead', LEAD)
    choose('your')
    const picker = openColour()
    expect([picker.opened, on.studio.editing, bar().querySelector('[data-key=bold]').disabled, canvas.layer.querySelectorAll('.held').length]).toEqual([true, null, true, 1])
    picks('#ff0000', 'input')
    expect([canvas.viewOf().el(on.studio.one.key).innerHTML, steps()]).toEqual(['See <span style="color: #ff0000;">your</span> <b>bag</b> today', []])
    picks('var(--ink)')
    picks('#00ff00')
    await settle()
    expect([inner('lead'), steps()]).toEqual(['See <span style="color: #00ff00">your</span> <b>bag</b> today', ['Colour "your"']])
    picker.close()
    await settle()
    expect(state()).toEqual([true, 'your'])
  })

  it('goes on nowhere when something else was pressed', async () => {
    await write('lead', LEAD)
    choose('your')
    const picker = openColour()
    document.body.dispatchEvent(new MouseEvent('pointerdown', { bubbles: true, composed: true }))
    picker.close()
    await settle()
    expect([state(), steps(), bar()]).toEqual([[false, null], [], null])
  })

  it('has them lead to a frame, to an address, or nowhere', async () => {
    await write('lead', LEAD)
    choose('your bag')
    type('k', { ctrlKey: true })
    expect([list().opened, rows()]).toEqual([true, ['home', 'bag']])
    row('bag').click()
    await settle()
    expect(inner('lead')).toMatch(/^See <a href="bag\.html"[^>]*>your <b>bag<\/b><\/a> today$/)
    expect([steps(), state()]).toEqual([['Link "your bag" to bag'], [true, 'your bag']])
    // Of a link that the caret stands in it is about all of it.
    range = rangeOf(words(), partIn(words()))
    range.setStart(range.startContainer, 2)
    range.collapse(true)
    expect(key('link').getAttribute('aria-label')).toBe('Change the link')
    key('link').click()
    expect([rows(), row('bag').getAttribute('aria-pressed')]).toEqual([['home', 'bag', 'No link'], 'true'])
    const search = list().querySelector('fd-search')
    search.dispatchEvent(new CustomEvent('input', { detail: { value: 'harbour.tea/bags' } }))
    expect(rows()).toEqual(['https://harbour.tea/bags'])
    search.dispatchEvent(new CustomEvent('change', { detail: { value: 'harbour.tea/bags' } }))
    await settle()
    expect(inner('lead')).toContain('<a href="https://harbour.tea/bags"')
    type('k', { ctrlKey: true })
    row('No link').click()
    await settle()
    expect([inner('lead'), steps().at(-1)]).toEqual(['See your <b>bag</b> today', 'Take the link off "your bag"'])
  })

  it('says what cannot be an address', async () => {
    await write('lead', LEAD)
    choose('your')
    type('k', { metaKey: true })
    const find = (value) => list().querySelector('fd-search').dispatchEvent(new CustomEvent('input', { detail: { value } }))
    find('nowhere')
    expect([rows(), list().querySelector('p').textContent]).toEqual([[], 'No frame is called that.'])
    find('ada@harbour.tea')
    expect(rows()).toEqual(['mailto:ada@harbour.tea'])
    list().close()
    await settle()
    expect([state(), steps()]).toEqual([[true, 'your'], []])
  })

  it('is taken back and done again from within the words, but for what was typed', async () => {
    await write('lead', LEAD)
    choose('your')
    const picker = openColour()
    picks('red')
    picker.close()
    await settle()
    type('z', { ctrlKey: true })
    await settle()
    expect([inner('lead'), state()]).toEqual(['See your <b>bag</b> today', [true, 'your']])
    type('Z', { ctrlKey: true, shiftKey: true })
    await settle()
    expect([inner('lead'), state()]).toEqual(['See <span style="color: red">your</span> <b>bag</b> today', [true, 'your']])
    // Once something is typed the browser takes that back first.
    words().lastChild.data = ' tomorrow'
    expect(type('z', { ctrlKey: true })).toBe(true)
    await settle()
    expect(inner('lead')).toContain('red')
  })

  it('is reached with Tab, and left with Escape', async () => {
    await write('lead', LEAD)
    choose('your')
    document.body.append(canvas.layer)
    bar()
    type('Tab')
    expect(document.activeElement).toBe(key('bold'))
    type('ArrowLeft', {}, document.activeElement)
    expect(document.activeElement).toBe(key('eraser'))
    const back = vi.spyOn(words(), 'focus')
    type('Escape', {}, document.activeElement)
    expect([back.mock.calls.length, !!on.studio.editing]).toEqual([1, true])
  })

  it('and once the words are done with, the next press is one of the canvas, before anything is drawn', async () => {
    await write('lead', LEAD)
    canvas.el.toggleAttribute('data-editing', true) // as the canvas draws it while they are written
    type('Escape')
    expect([!!on.studio.editing, canvas.el.hasAttribute('data-editing')]).toEqual([false, false])
  })
})

describe('words of a button', () => {
  const BUTTON = '<button id="buy"><svg viewBox="0 0 9 9"><path d="M0 0h9" /></svg> Add it now</button>'

  it('are no link, and go together once some have a colour', async () => {
    await write('buy', BUTTON)
    choose('it')
    expect(key('link').disabled).toBe(true)
    const picker = openColour()
    picks('red')
    picker.close()
    await settle()
    const own = '</svg> <span>Add <span style="color: red">it</span> now</span>'
    expect(inner('buy')).toContain(own)
    expect([state(), on.studio.one.node.tag]).toEqual([[true, 'it'], 'span'])
    // A step back takes that element away again: the words are the button's.
    type('z', { ctrlKey: true })
    await settle()
    expect([inner('buy').endsWith('</svg> Add it now'), state(), on.studio.one.node.tag]).toEqual([true, [true, 'it'], 'button'])
    type('y', { ctrlKey: true })
    await settle()
    expect([inner('buy').endsWith(own), state(), on.studio.one.node.tag]).toEqual([true, [true, 'it'], 'span'])
  })

  it('have nothing to lose when they are plain', async () => {
    await write('buy', BUTTON)
    choose('it')
    key('eraser').click()
    await settle()
    expect([steps(), state()]).toEqual([[], [true, 'it']])
  })
})
