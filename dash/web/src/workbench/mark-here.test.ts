import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import * as keys from './keys'
import { markHere } from './mark-here'

beforeEach(() => {
  vi.spyOn(keys, 'platform').mockReturnValue('other')
  document.body.innerHTML = `
    <nav><a href="#x" id="side">Sidebar</a></nav>
    <div class="dv-groupview"><div class="dv-content-container"><button id="other">Other panel</button></div></div>
    <div class="dv-groupview dv-active-group">
      <div class="dv-tab" tabindex="0" id="tab">Its tab</div>
      <div class="dv-content-container"><p tabindex="0" id="front">Panel in front</p><input id="field" value="typed"><input type="checkbox" id="tick"></div>
    </div>
    <div role="dialog"><button id="asked">A question</button></div>`
})
afterEach(() => {
  vi.restoreAllMocks()
  document.getSelection()?.removeAllRanges()
  document.body.innerHTML = ''
})

// press presses Ctrl A, or another chord, on an element: whether it was taken, and what is marked then.
function press(id: string, chord: KeyboardEventInit = { ctrlKey: true }) {
  document.getSelection()?.removeAllRanges()
  const event = new KeyboardEvent('keydown', { key: 'a', code: 'KeyA', bubbles: true, cancelable: true, ...chord })
  let taken = false
  window.addEventListener('keydown', (e) => (taken = markHere(e)), { once: true })
  document.getElementById(id)!.dispatchEvent(event)
  expect(event.defaultPrevented).toBe(taken)
  return taken && document.getSelection()!.toString().trim()
}

describe('Ctrl A', () => {
  it('marks the words of the panel one is in, or of the one in front, and of no other part of the window', () => {
    expect(press('front')).toBe('Panel in front')
    expect(press('tab')).toBe('Panel in front')
    expect(press('tick')).toBe('Panel in front')
    expect(press('side')).toBe('Panel in front')
    expect(press('other')).toBe('Other panel')
  })

  it('marks what a dialog says in a dialog', () => {
    expect(press('asked')).toBe('A question')
  })

  it('is a field’s own in a field, and no other chord is taken', () => {
    expect(press('field')).toBe(false)
    expect(press('front', { ctrlKey: true, shiftKey: true })).toBe(false)
    expect(press('front', {})).toBe(false)
  })

  it('is Cmd A on a Mac, where Ctrl A goes to the start of a line', () => {
    vi.spyOn(keys, 'platform').mockReturnValue('mac')
    expect(press('front')).toBe(false)
    expect(press('front', { metaKey: true })).toBe('Panel in front')
  })
})
