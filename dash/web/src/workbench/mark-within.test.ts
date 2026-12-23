import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { markWithin } from './mark-within'

let stop = () => {}
beforeEach(() => {
  document.body.innerHTML = `
    <nav><a href="#x" id="side" style="user-select: none">Sidebar</a><input id="field" style="user-select: none"></nav>
    <div class="dv-content-container"><p id="above">Above</p></div>
    <div class="dv-content-container"><p id="first">First words</p> <p id="last">Last words</p></div>
    <div class="dv-content-container"><p id="below">Below</p></div>`
  stop = markWithin(window)
})
afterEach(() => {
  stop()
  document.getSelection()?.removeAllRanges()
  document.body.innerHTML = ''
})

const at = (id: string) => document.getElementById(id)!
const point = (type: string, id: string) => at(id).dispatchEvent(new PointerEvent(type, { bubbles: true, buttons: 1 }))
const passed = () => [...document.querySelectorAll('[data-not-marked]')].map((box) => box.textContent)

// begin presses on something and begins to mark there, as the browser does: whether it may.
function begin(id: string) {
  point('pointerdown', id)
  return at(id).dispatchEvent(new Event('selectstart', { bubbles: true, cancelable: true }))
}
// mark is what the browser has marked by then.
const mark = (from: string, start: number, to: string, end: number) =>
  document.getSelection()!.setBaseAndExtent(at(from).firstChild!, start, at(to).firstChild!, end)
const marked = () => document.getSelection()!.toString().replace(/\s+/g, ' ').trim()

describe('words marked with the pointer', () => {
  it('stay those of the panel where the press was, on the way down and up', () => {
    expect(begin('first')).toBe(true)
    point('pointermove', 'last')
    expect(passed()).toEqual([])
    point('pointermove', 'below')
    expect(passed()).toEqual(['Above', 'Below'])
    mark('first', 6, 'below', 3)
    point('pointerup', 'below')
    expect(passed()).toEqual([])
    expect(marked()).toBe('words Last words')

    begin('last')
    point('pointermove', 'above')
    mark('last', 4, 'above', 2)
    point('pointerup', 'above')
    expect(marked()).toBe('First words Last')
  })

  it('are left as they are within the panel', () => {
    begin('first')
    point('pointermove', 'last')
    mark('first', 0, 'last', 4)
    point('pointerup', 'last')
    expect(marked()).toBe('First words Last')
    point('pointermove', 'below') // the button is up
    expect(passed()).toEqual([])
  })

  it('are none after a press on what is no text to mark, but for a field', () => {
    expect(begin('side')).toBe(false)
    point('pointerup', 'side')
    expect(begin('field')).toBe(true)
    point('pointerup', 'field')
    // Without a press it is a key that marks, as Ctrl A does.
    expect(at('side').dispatchEvent(new Event('selectstart', { bubbles: true, cancelable: true }))).toBe(true)
  })
})
