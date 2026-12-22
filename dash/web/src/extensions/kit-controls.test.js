import { beforeEach, describe, expect, it, vi } from 'vitest'
import '../../../internal/extensions/kit/controls.js'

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
