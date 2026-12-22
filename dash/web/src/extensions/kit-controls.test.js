import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { chord, isTyping } from '../../../internal/extensions/kit/controls.js'

let field
let input
const heard = vi.fn()
const type = (text, key = 'Enter') => {
  input.value = text
  input.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
}
const number = (attrs) => {
  field = Object.assign(document.createElement('fd-number'), {})
  for (const [name, value] of Object.entries(attrs)) field.setAttribute(name, value)
  document.body.replaceChildren(field)
  input = field.querySelector('input')
  field.addEventListener('change', ({ detail }) => heard(detail.value))
}
beforeEach(() => heard.mockClear())

describe('a number field', () => {
  it('takes a number or a sum, within its limits', () => {
    number({ label: 'W', value: '390', min: '0', max: '500' })
    type('24*2')
    type('9999')
    type('no number')
    expect(heard.mock.calls).toEqual([[48], [500]])
    expect(input.value).toBe('500')
  })

  it('takes its words, and nothing at all where it may be empty', () => {
    number({ label: 'W', value: 'auto', words: 'auto fill', clearable: '' })
    expect(field.querySelector('.fd-unit').textContent).toBe('')
    type('Fill')
    type('')
    expect(heard.mock.calls).toEqual([['fill'], [null]])
  })

  it('keeps another unit that was typed, and steps in it', () => {
    number({ label: 'Max W', unit: 'px', units: '% rem', value: '320' })
    type('50%')
    expect(heard).toHaveBeenLastCalledWith('50%')
    expect(field.querySelector('.fd-unit').textContent).toBe('')
    input.dispatchEvent(new KeyboardEvent('keydown', { key: 'ArrowUp', bubbles: true }))
    input.dispatchEvent(new KeyboardEvent('keyup', { key: 'ArrowUp', bubbles: true }))
    expect(heard).toHaveBeenLastCalledWith('51%')
    type('2.5 rem')
    expect(heard).toHaveBeenLastCalledWith('2.5rem')
    type('24px')
    expect(heard).toHaveBeenLastCalledWith(24)
    // One the field does not name is only the number.
    type('10vw')
    expect(field.value).toBe(24)
  })
})

describe('the key of a side pane', () => {
  const sized = [] // what the browser calls when the columns get another size
  const wide = (width) => sized.forEach((run) => run([{ contentRect: { width } }]))
  const key = (side) => document.querySelector(`fd-pane-key[for="${side}"]`)
  const pane = (side) => document.querySelector(`#${side}`)
  const state = (side) => ['data-over', 'data-away'].filter((name) => pane(side).hasAttribute(name)).join(' ')
  beforeEach(() => {
    sized.length = 0
    vi.stubGlobal('ResizeObserver', class {
      constructor(run) {
        sized.push(run)
      }
      observe() {}
    })
    document.body.innerHTML = `<div class="fd-columns" style="--left: 240px; --right: 260px">
      <aside class="fd-pane" id="left"><button>In it</button><input /></aside>
      <main><fd-pane-key for="left" room="400"></fd-pane-key><fd-pane-key for="right" room="400" label="the styles" closed></fd-pane-key></main>
      <aside class="fd-pane" id="right" data-side="right"></aside>
    </div>`
    document.body.addEventListener('change', heard)
  })
  afterEach(() => {
    document.body.removeEventListener('change', heard)
    vi.unstubAllGlobals()
  })

  it('puts it away and brings it back, and says what it will do', () => {
    wide(1200)
    expect([state('left'), state('right')]).toEqual(['', 'data-away'])
    expect(key('left').button.getAttribute('aria-label')).toBe('Hide the left pane')
    expect(key('right').button.getAttribute('aria-label')).toBe('Show the styles')
    key('left').button.click()
    expect(state('left')).toBe('data-away')
    expect(key('left').hasAttribute('closed')).toBe(true)
    expect(heard.mock.lastCall[0].detail.value).toBe(false)
    key('left').button.click()
    expect([state('left'), key('left').hasAttribute('closed')]).toEqual(['', false])
  })
  it('lays it over the middle where that gets too little room, away until it is asked for', () => {
    key('right').open = true
    wide(899)
    expect([state('left'), state('right')]).toEqual(['data-over data-away', ''])
    wide(659)
    expect([state('left'), state('right')]).toEqual(['data-over data-away', 'data-over data-away'])
    key('left').button.click()
    expect([state('left'), key('left').hasAttribute('closed')]).toEqual(['data-over', false])
    wide(900)
    expect([state('left'), state('right')]).toEqual(['', ''])
    wide(700)
    expect(state('left')).toBe('data-over data-away')
  })
  it('goes away with Escape when it lies over the page, but not from a field', () => {
    wide(700)
    key('left').button.click()
    const escape = (target) => target.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape', bubbles: true, cancelable: true }))
    escape(pane('left').querySelector('input'))
    expect(key('left').open).toBe(true)
    escape(pane('left').querySelector('button'))
    expect(key('left').open).toBe(false)
    expect(document.activeElement).toBe(key('left').button)
  })
})

describe('a key press', () => {
  const event = (key, more = {}) => ({ key, code: /^[a-z]$/i.test(key) ? `Key${key.toUpperCase()}` : '', ...more })
  it('is written as data-keys and the menus have it', () => {
    expect(chord(event('g', { ctrlKey: true, shiftKey: true }))).toBe('Ctrl Shift G')
    expect(chord(event('å', { code: 'KeyA', altKey: true }))).toBe('Alt A')
    expect(chord(event('!', { code: 'Digit1', shiftKey: true }))).toBe('Shift 1')
    expect(chord(event('}', { code: 'BracketRight', ctrlKey: true, shiftKey: true }))).toBe('Ctrl Shift ]')
    expect(chord(event('?', { shiftKey: true }))).toBe('?')
    expect(chord(event('Escape'))).toBe('Escape')
  })
  it('is text in a field, and in what is written over', () => {
    const area = Object.assign(document.createElement('textarea'), {})
    expect([isTyping(area), isTyping(document.createElement('button')), isTyping(document)]).toEqual([true, false, false])
  })
})
