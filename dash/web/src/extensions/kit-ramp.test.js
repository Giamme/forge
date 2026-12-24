// The colours of a gradient on a bar, in the kit: pulled, added, taken away, by hand and with the keys.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { colorAt } from '../../../internal/extensions/kit/ramp.js'

// A canvas of one point, which knows the colours written with #.
const pixel = (color) => {
  const digits = color.slice(1)
  return [0, 2, 4, 6].map((i) => (digits.slice(i, i + 2) ? parseInt(digits.slice(i, i + 2), 16) : 255))
}
let ramp
let told
const of = (stops) => stops.map(({ at, color }) => [at, color])
const marks = () => [...ramp.querySelectorAll('button')]
const press = (target, type, x, more) => target.dispatchEvent(new PointerEvent(type, { bubbles: true, cancelable: true, clientX: x, button: 0, pointerId: 1, ...more }))
const key = (name, more) => {
  const event = new KeyboardEvent('keydown', { key: name, bubbles: true, cancelable: true, ...more })
  document.activeElement.dispatchEvent(event)
  return event
}

beforeEach(() => {
  let color
  vi.stubGlobal('CSS', { supports: (_, value) => /^#[0-9a-f]{6,8}$/.test(value) })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ clearRect() {}, fillRect() {}, set fillStyle(value) { color = value }, getImageData: () => ({ data: pixel(color) }) })
  ramp = document.createElement('fd-ramp')
  ramp.setAttribute('label', 'Colours of the fill')
  document.body.replaceChildren(ramp)
  ramp.firstChild.getBoundingClientRect = () => new DOMRect(100, 0, 200, 20)
  ramp.stops = [{ at: 0, color: '#000000' }, { at: 0.5, color: '#ff0000' }, { at: 1, color: '#ffffff' }]
  told = []
  for (const name of ['pick', 'input', 'change']) ramp.addEventListener(name, ({ detail }) => told.push([name, name === 'pick' ? detail.value : of(detail.value)]))
})

describe('the colour a gradient has at a place', () => {
  const stops = [{ at: 0.75, color: '#ffffff' }, { at: 0.25, color: '#000000' }]
  it('is mixed of the two beside it, in whatever order they are told', () => {
    expect(colorAt(stops, 0.5)).toBe('#808080')
    expect(colorAt(stops, 0.375)).toBe('#404040')
  })
  it('is that of the first and of the last beyond them', () => {
    expect(colorAt(stops, 0)).toBe('#000000')
    expect(colorAt(stops, 1)).toBe('#ffffff')
  })
  it('takes less of what lets more through', () => {
    expect(colorAt([{ at: 0, color: '#ff0000' }, { at: 1, color: '#0000ff00' }], 0.5)).toBe('#ff000080')
  })
  it('knows what a token stands for, and keeps one that lies on both sides', () => {
    const shows = (color) => ({ 'var(--ink)': '#000000', 'var(--paper)': '#ffffff' })[color] ?? color
    expect(colorAt([{ at: 0, color: 'var(--ink)' }, { at: 1, color: 'var(--paper)' }], 0.5, shows)).toBe('#808080')
    expect(colorAt([{ at: 0, color: 'var(--ink)' }, { at: 1, color: 'var(--ink)' }], 0.5, shows)).toBe('var(--ink)')
  })
})

describe('a stop', () => {
  it('has its place, its colour and its name', () => {
    expect(ramp.firstChild.getAttribute('aria-label')).toBe('Colours of the fill')
    expect(marks().map((mark) => [mark.style.left, mark.getAttribute('aria-label'), mark.getAttribute('aria-valuetext')])).toEqual([
      ['0%', 'Colour 1 of 3', '0 %, #000000'],
      ['50%', 'Colour 2 of 3', '50 %, #ff0000'],
      ['100%', 'Colour 3 of 3', '100 %, #ffffff'],
    ])
    expect(ramp.firstChild.style.getPropertyValue('--ramp')).toBe('linear-gradient(90deg, #000000 0%, #ff0000 50%, #ffffff 100%)')
  })
  it('is pulled from where the hand took it, and told once more when it is let go', () => {
    press(marks()[1], 'pointerdown', 203)
    press(marks()[1], 'pointermove', 243)
    press(marks()[1], 'pointermove', 243.4)
    press(marks()[1], 'pointerup', 243)
    expect(told).toEqual([
      ['pick', 1],
      ['input', [[0, '#000000'], [0.7, '#ff0000'], [1, '#ffffff']]],
      ['change', [[0, '#000000'], [0.7, '#ff0000'], [1, '#ffffff']]],
    ])
  })
  it('goes past another, and is still the one that is picked', () => {
    press(marks()[0], 'pointerdown', 100)
    press(marks()[0], 'pointermove', 260)
    expect(of(ramp.stops)).toEqual([[0.8, '#000000'], [0.5, '#ff0000'], [1, '#ffffff']])
    press(marks()[0], 'pointerup', 260)
    expect(of(ramp.stops)).toEqual([[0.5, '#ff0000'], [0.8, '#000000'], [1, '#ffffff']])
    expect(ramp.at).toBe(1)
    expect(document.activeElement).toBe(marks()[1])
  })
  it('stays the one that is pulled when the page counts them in their order', () => {
    ramp.addEventListener('input', () => (ramp.at = 1))
    press(marks()[0], 'pointerdown', 100)
    press(marks()[0], 'pointermove', 260)
    expect(marks().map((mark) => mark.hasAttribute('data-picked'))).toEqual([true, false, false])
    press(marks()[0], 'pointermove', 280)
    expect(of(ramp.stops)[0]).toEqual([0.9, '#000000'])
    press(marks()[0], 'pointerup', 280)
  })
  it('stays on the bar', () => {
    press(marks()[2], 'pointerdown', 300)
    press(marks()[2], 'pointermove', 900)
    press(marks()[2], 'pointermove', -50)
    press(marks()[2], 'pointerup', -50)
    expect(told.at(-1)).toEqual(['change', [[0, '#000000'], [0, '#ffffff'], [0.5, '#ff0000']]])
  })
  it('changes nothing when it is only pressed', () => {
    press(marks()[2], 'pointerdown', 300)
    press(marks()[2], 'pointerup', 300)
    expect(told).toEqual([['pick', 2]])
  })
  it('is back where it was with Escape, and what the page says meanwhile waits', () => {
    const back = []
    ramp.addEventListener('change', ({ detail }) => back.push(detail.back))
    press(marks()[1], 'pointerdown', 200)
    press(marks()[1], 'pointermove', 240)
    ramp.stops = ramp.stops.map((stop) => ({ ...stop })) // as a page that is drawn anew says
    const escape = key('Escape')
    expect(escape.defaultPrevented).toBe(true)
    expect(told.at(-1)).toEqual(['change', [[0, '#000000'], [0.5, '#ff0000'], [1, '#ffffff']]])
    expect(back).toEqual([true])
    press(marks()[1], 'pointermove', 260)
    expect(told).toHaveLength(3)
  })
})

describe('another stop', () => {
  it('comes where the bar is pressed, in the colour that is there, and can be pulled at once', () => {
    press(ramp.firstChild, 'pointerdown', 150)
    expect(told).toEqual([['pick', 3], ['input', [[0, '#000000'], [0.5, '#ff0000'], [1, '#ffffff'], [0.25, '#800000']]]])
    press(marks()[3], 'pointermove', 160)
    press(marks()[3], 'pointerup', 160)
    expect(told.at(-1)).toEqual(['change', [[0, '#000000'], [0.3, '#800000'], [0.5, '#ff0000'], [1, '#ffffff']]])
    expect(ramp.at).toBe(1)
  })
  it('goes again with Escape', () => {
    press(ramp.firstChild, 'pointerdown', 150)
    key('Escape')
    expect(of(ramp.stops)).toEqual([[0, '#000000'], [0.5, '#ff0000'], [1, '#ffffff']])
    expect(ramp.at).toBe(2)
  })
  it('comes with Enter half way to the next, and before the last', () => {
    marks()[1].focus()
    key('Enter')
    expect(told.at(-1)).toEqual(['change', [[0, '#000000'], [0.5, '#ff0000'], [0.75, '#ff8080'], [1, '#ffffff']]])
    expect(ramp.at).toBe(2)
    marks()[3].focus()
    key('Enter')
    expect(told.at(-1)[1].map(([at]) => at)).toEqual([0, 0.5, 0.75, 0.88, 1])
  })
})

describe('with the keys', () => {
  it('the arrows move it, with Shift further, Home and End to the ends', () => {
    marks()[1].focus()
    expect(key('ArrowRight').defaultPrevented).toBe(true)
    key('ArrowRight', { shiftKey: true })
    key('ArrowLeft')
    expect(told.filter(([name]) => name === 'change').map(([, stops]) => stops[1][0])).toEqual([0.51, 0.61, 0.6])
    key('Home')
    expect(told.at(-1)[1]).toEqual([[0, '#000000'], [0, '#ff0000'], [1, '#ffffff']])
    const before = told.length
    key('Home')
    expect(told).toHaveLength(before)
    key('End')
    expect(told.at(-1)[1][1]).toEqual([1, '#ff0000'])
  })
  it('Delete takes it away, but two stay', () => {
    marks()[2].focus()
    key('Delete')
    expect(told.at(-1)).toEqual(['change', [[0, '#000000'], [0.5, '#ff0000']]])
    expect([ramp.at, document.activeElement]).toEqual([1, marks()[1]])
    const before = told.length
    key('Delete')
    ramp.takeOut()
    expect(told).toHaveLength(before)
  })
  it('leaves what belongs to the page to it', () => {
    marks()[1].focus()
    expect(key('z', { ctrlKey: true }).defaultPrevented).toBe(false)
    expect(key('Escape').defaultPrevented).toBe(false)
    expect(told).toEqual([['pick', 1]])
  })
})

it('that cannot be changed still says which colour is picked', () => {
  ramp.disabled = true
  press(marks()[1], 'pointerdown', 200)
  press(marks()[1], 'pointermove', 240)
  press(ramp.firstChild, 'pointerdown', 150)
  marks()[1].focus()
  key('ArrowRight')
  key('Delete')
  expect(told).toEqual([['pick', 1]])
  expect(marks()[1].getAttribute('aria-disabled')).toBe('true')
})
