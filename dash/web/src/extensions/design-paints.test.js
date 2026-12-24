// What a box is painted with, in Design's right pane: gradients, pictures, shadows and blurs, each a row with an editor.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { Inspector } from '../../../internal/extensions/builtin/design/view/inspector.js'
import { nothing } from '../../../internal/extensions/kit/html.js'
import { studioOf } from './drawn-frame.js'

const TOKENS = `:root {
  --ink: #222222;
  --accent: #2f5fd0;
  --sunset: linear-gradient(90deg, #ff8800, #ff0066);
  --shadow-card: 0 2px 6px rgba(0, 0, 0, 0.2), 0 0 0 1px rgba(0, 0, 0, 0.05);
}
`
let made
let el
let menus
const $ = (selector, from = document) => from.querySelector(selector)
const $$ = (selector, from = document) => [...from.querySelectorAll(selector)]
const labelled = (label, from = document) => $$('[label], [aria-label], [tip]', from).find((one) => [one.getAttribute('label'), one.getAttribute('aria-label'), one.getAttribute('tip')].includes(label))
const rows = () => $$('.paint-open', el).map((row) => row.textContent.replace(/\s+/g, ' ').trim())
const editor = () => $('.paint-editor')
const says = (label, value, type = 'change') => labelled(label, editor()).dispatchEvent(new CustomEvent(type, { bubbles: true, detail: { value } }))
const settle = async () => {
  await made.board.busy
  made.studio.now()
}
const press = async (label, from = el) => {
  labelled(label, from).click()
  await settle()
}
const css = async () => {
  const text = await made.text()
  return /\.box \{([^}]*)\}/.exec(text)[1].trim().split(/;\s*/).filter(Boolean)
}
// pick presses the key with a plus of a section, and then an entry of its menu.
const add = async (key, title) => {
  labelled(key, el).click()
  menus.at(-1).find((entry) => entry?.title === title).run()
  await settle()
}
const begin = async (box, body = '<div class="box" id="box"></div>') => {
  made = await studioOf({ home: [body, `      .box { ${box} }\n`] }, { home: { styles: { box: { backgroundColor: 'rgb(255, 255, 255)' } }, boxes: { box: [0, 0, 200, 100] } } }, {
    'shop/tokens.css': TOKENS,
    'shop/assets/cup.png': 'cup',
    'shop/assets/rope 2.png': 'rope',
    'shop/assets/note.txt': 'no picture',
  })
  const { studio } = made
  menus = []
  studio.bridge.menu = (_, entries) => menus.push(entries)
  el = document.body.appendChild(document.createElement('div'))
  const inspector = new Inspector(studio, el, { components: () => nothing, board: () => {} })
  studio.paint = () => inspector.draw()
  made.pick([body.includes('id="box"') ? 'box' : 'p'])
  studio.now()
}

beforeEach(() => {
  vi.stubGlobal('CSS', { supports: () => true })
  let color
  const pixel = () => (/^rgb/.test(color) ? color.match(/[\d.]+/g).map(Number).map((n, i) => (i === 3 ? n * 255 : n)).concat(255).slice(0, 4) : [0, 0, 0, 0])
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ clearRect() {}, fillRect() {}, set fillStyle(value) { color = value }, getImageData: () => ({ data: pixel() }) })
  HTMLElement.prototype.showPopover = function () { this.dataset.opened = true }
  HTMLElement.prototype.hidePopover = function () {
    this.dataset.opened = false
    this.dispatchEvent(Object.assign(new Event('toggle'), { newState: 'closed' }))
  }
  Object.defineProperty(customElements.get('fd-popover').prototype, 'opened', { configurable: true, get() { return this.dataset.opened === 'true' } })
})
afterEach(() => {
  made.studio.close()
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

describe('the fills of a box', () => {
  it('are rows, the first in front, with the names of files and tokens', async () => {
    await begin('background: url("../assets/rope%202.png") center / cover, radial-gradient(red, blue), element(#a), #fff')
    expect(rows()).toEqual(['rope 2.png', 'Radial gradient', 'element(#a)'])
  })

  it('begins with a shade over what fills the box, and opens it', async () => {
    await begin('background: #fff')
    await add('Add a gradient or a picture', 'Gradient')
    expect(await css()).toEqual(['background: linear-gradient(180deg, #00000000, #00000040) #fff'])
    expect(editor().dataset.opened).toBe('true')
    expect($('header', editor()).textContent.trim()).toBe('Linear gradient')
    expect($('.paint', el).hasAttribute('data-open')).toBe(true)
  })

  it('goes away in its place, and leaves the others', async () => {
    await begin('background: linear-gradient(red, blue), url("../assets/cup.png") center / cover, #fff')
    await press('Take away: linear gradient')
    expect(await css()).toEqual(['background: url("../assets/cup.png") center / cover #fff'])
    await press('Take away: cup.png')
    expect(await css()).toEqual(['background: #fff'])
    expect(rows()).toEqual([])
  })

  it('takes a token of the board, or keeps what it stands for without it', async () => {
    await begin('color: red')
    await add('Add a gradient or a picture', 'sunset')
    expect(await css()).toEqual(['color: red', 'background-image: var(--sunset)'])
    ;$('button.fd-key', editor()).click()
    await settle()
    expect(await css()).toEqual(['color: red', 'background-image: linear-gradient(90deg, #ff8800, #ff0066)'])
    expect(rows()).toEqual(['Linear gradient'])
  })

  it('that stays as it is written can be changed as CSS', async () => {
    await begin('background-image: element(#a), linear-gradient(red, blue)')
    $('.paint-open', el).click()
    const field = labelled('As CSS says it', editor())
    field.value = 'conic-gradient(red, blue)'
    field.dispatchEvent(new Event('change', { bubbles: true }))
    await settle()
    expect(await css()).toEqual(['background-image: conic-gradient(red, blue), linear-gradient(red, blue)'])
  })
})

describe('a page', () => {
  it('fills its window with a gradient, which would begin again under it, and with a colour as it is', async () => {
    await begin('', '<p>Tea</p>')
    made.pick([null])
    made.studio.now()
    await add('Add a gradient or a picture', 'Gradient')
    expect(await made.text()).toMatch(/<body style="[^"]*linear-gradient\([^"]*min-height: 100vh"/)
    await made.board.undo()
    made.studio.now()
    await made.studio.style('Fill', { 'background-color': 'red' })
    expect(await made.text()).toContain('<body style="background-color: red">')
  })
})

describe('a gradient', () => {
  const ramp = () => $('fd-ramp', editor())
  beforeEach(async () => {
    await begin('background-image: linear-gradient(90deg, #ff0000, #0000ff)')
    $('.paint-open', el).click()
  })

  it('takes another colour where one is picked, and keeps how the places are written', async () => {
    ramp().dispatchEvent(new CustomEvent('pick', { detail: { value: 1 } }))
    made.studio.now()
    says('Colour there', 'var(--accent)')
    await settle()
    expect(await css()).toEqual(['background-image: linear-gradient(90deg, #ff0000, var(--accent))'])
  })

  it('has its colours pulled, added and taken out', async () => {
    const [a, b] = ramp().stops
    const change = (value, at) => ramp().dispatchEvent(new CustomEvent('change', { detail: { value, at } }))
    change([a, { at: 0.25, color: '#00ff00' }, b], 1)
    await settle()
    expect(await css()).toEqual(['background-image: linear-gradient(90deg, #ff0000 0%, #00ff00 25%, #0000ff 100%)'])
    expect(ramp().at).toBe(1)
    says('Where it is on the way', 80)
    await settle()
    expect(await css()).toEqual(['background-image: linear-gradient(90deg, #ff0000 0%, #00ff00 80%, #0000ff 100%)'])
    await press('Take this colour out', editor())
    expect(await css()).toEqual(['background-image: linear-gradient(90deg, #ff0000, #0000ff)'])
  })

  it('stays as it is written when a pull is taken back', async () => {
    const { stops } = ramp()
    const shown = vi.spyOn(made.board, 'show')
    ramp().dispatchEvent(new CustomEvent('input', { detail: { value: [{ ...stops[0], at: 0.5 }, stops[1]], at: 0 } }))
    expect(shown.mock.lastCall[0].text('frames/home.html')).toContain('linear-gradient(90deg, #ff0000 50%, #0000ff 100%)')
    ramp().dispatchEvent(new CustomEvent('change', { detail: { value: stops, at: 0, back: true } }))
    await settle()
    expect(shown.mock.lastCall[0]).toBeNull()
    expect(await css()).toEqual(['background-image: linear-gradient(90deg, #ff0000, #0000ff)'])
    expect(made.board.steps.at).toBe(0)
  })

  it('turns, turns its colours round, and becomes one of another kind', async () => {
    await press('To the bottom', editor())
    expect(await css()).toEqual(['background-image: linear-gradient(180deg, #ff0000, #0000ff)'])
    await press('Turn its colours round', editor())
    expect(await css()).toEqual(['background-image: linear-gradient(180deg, #0000ff, #ff0000)'])
    says('Kind of gradient', 'radial')
    await settle()
    says('Its shape', 'circle')
    await settle()
    says('Its middle, from the left', 25)
    await settle()
    expect(await css()).toEqual(['background-image: radial-gradient(circle at 25% 50%, #0000ff, #ff0000)'])
    says('Again and again', true)
    await settle()
    expect(await css()).toEqual(['background-image: repeating-radial-gradient(circle at 25% 50%, #0000ff, #ff0000)'])
  })

  it('closes when something else is picked, and when it is gone', async () => {
    made.pick(['body'])
    made.studio.now()
    expect(editor().dataset.opened).toBe('false')
    made.pick(['box'])
    made.studio.now()
    $('.paint-open', el).click()
    expect(editor().dataset.opened).toBe('true')
    await made.studio.act('Clear', (draft) => draft.edit('frames/home.html', [{ start: draft.text('frames/home.html').indexOf('background-image'), end: draft.text('frames/home.html').indexOf('#0000ff)') + 8, text: '' }])).saved
    made.studio.now()
    expect(editor().dataset.opened).toBe('false')
  })
})

describe('a picture', () => {
  it('is chosen from those of the board, and says how it fits and where it stands', async () => {
    await begin('color: red')
    await add('Add a gradient or a picture', 'Picture')
    expect($$('.fd-card', editor()).map((card) => card.getAttribute('aria-label'))).toEqual(['cup.png', 'rope 2.png'])
    await press('rope 2.png', editor())
    await settle()
    const image = 'background-image: url("../assets/rope%202.png")'
    expect(await css()).toEqual(['color: red', image, 'background-size: cover', 'background-position: center', 'background-repeat: no-repeat'])
    expect(rows()).toEqual(['rope 2.png'])
    says('How it fits', 'tile')
    await settle()
    expect(await css()).toEqual(['color: red', image, 'background-position: center'])
    says('How wide one of them is', 48)
    await settle()
    await press('Top left', editor())
    expect(await css()).toEqual(['color: red', image, 'background-position: 0% 0%', 'background-size: 48px'].filter((one) => !one.includes('position')))
  })

  it('is chosen where a gradient was, too', async () => {
    await begin('background-image: linear-gradient(red, blue)')
    $('.paint-open', el).click()
    expect($('fd-ramp', editor())).not.toBeNull()
    await add('Add a gradient or a picture', 'Picture')
    expect($('fd-ramp', editor())).toBeNull()
    await press('cup.png', editor())
    await settle()
    expect(rows()).toEqual(['cup.png', 'Linear gradient'])
    expect((await css())[0]).toBe('background-image: url("../assets/cup.png"), linear-gradient(red, blue)')
  })

  it('takes the place of another, which stays as it lay', async () => {
    await begin('background: url("../assets/cup.png") top / contain no-repeat')
    $('.paint-open', el).click()
    await press('Take another picture', editor())
    await press('rope 2.png', editor())
    await settle()
    expect(await css()).toEqual(['background: url("../assets/rope%202.png") top / contain no-repeat'])
  })
})

describe('a text', () => {
  it('gets a gradient in its letters, and has its colour again without it', async () => {
    await begin('color: red', '<p class="box">Tea</p>')
    await add('Add a gradient or a picture', 'Gradient')
    expect(await css()).toEqual(['color: red', 'background-image: linear-gradient(90deg, var(--accent), currentcolor)', 'background-clip: text', '-webkit-text-fill-color: transparent'])
    says('Only in the letters', false)
    await settle()
    expect(await css()).toEqual(['color: red', 'background-image: linear-gradient(90deg, var(--accent), currentcolor)'])
    says('Only in the letters', true)
    await settle()
    await press('Take away: linear gradient')
    expect(await css()).toEqual(['color: red'])
  })

  it('has a shadow of its own', async () => {
    await begin('color: red', '<p class="box">Tea</p>')
    await add('Add a shadow or a blur', 'Shadow of the text')
    expect(await css()).toEqual(['color: red', 'text-shadow: 0 1px 2px rgba(0, 0, 0, 0.3)'])
    expect(rows()).toEqual(['Shadow of the text0 1 2'])
    expect(labelled('Where it falls', editor())).toBeUndefined()
  })
})

describe('shadows and blurs', () => {
  it('are rows, and each is changed by itself', async () => {
    await begin('box-shadow: inset 0 0 0 1px red, 0 4px 12px #0003; filter: grayscale(1) blur(2px); backdrop-filter: blur(8px)')
    expect(rows()).toEqual(['Inner shadow0 0 0', 'Drop shadow0 4 12', 'Blur2 px', 'Blur behind it8 px'])
    $$('.paint-open', el)[1].click()
    says('Down', 6)
    await settle()
    says('How much larger than the box it is', -2)
    await settle()
    says('Its colour', 'var(--ink)')
    await settle()
    says('Where it falls', 'inset')
    await settle()
    expect((await css())[0]).toBe('box-shadow: inset 0 0 0 1px red, inset 0 6px 12px -2px var(--ink)')
    await press('Bring it forward', editor())
    expect((await css())[0]).toBe('box-shadow: inset 0 6px 12px -2px var(--ink), inset 0 0 0 1px red')
    expect($$('.paint', el).findIndex((row) => row.hasAttribute('data-open'))).toBe(0)
    await press('Take away: blur')
    expect((await css())[1]).toBe('filter: grayscale(1)')
  })

  it('come from a menu, with the board’s own among them', async () => {
    await begin('color: red')
    await add('Add a shadow or a blur', 'shadow-card')
    await add('Add a shadow or a blur', 'Inner shadow')
    await add('Add a shadow or a blur', 'Blur behind it')
    expect(await css()).toEqual(['color: red', 'box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.25), var(--shadow-card)', 'backdrop-filter: blur(12px)'])
    labelled('Add a shadow or a blur', el).click()
    expect(menus.at(-1).some((entry) => entry?.title === 'Blur behind it')).toBe(false)
    $$('.paint-open', el)[1].click()
    ;$('button.fd-key', editor()).click()
    await settle()
    expect((await css())[1]).toBe('box-shadow: inset 0 1px 3px rgba(0, 0, 0, 0.25), 0 2px 6px rgba(0, 0, 0, 0.2), 0 0 0 1px rgba(0, 0, 0, 0.05)')
    expect(rows()).toHaveLength(4)
  })
})
