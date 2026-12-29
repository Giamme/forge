import { beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { keysBack } from '../../../internal/extensions/kit/controls.js'

let canvas, pane, fire
beforeAll(() => {
  document.body.innerHTML = `<div id="canvas" tabindex="0"></div>
    <aside id="pane">
      <button id="key">Bold</button><input id="width" value="10"><input id="height" value="20">
      <select id="font"><option>Serif</option><option>Mono</option></select>
      <form><input id="new"></form><fd-search id="find"></fd-search><div id="tree" role="tree" tabindex="0"></div>
      <button id="slider" role="slider">50</button>
    </aside>`
  canvas = document.getElementById('canvas')
  pane = document.getElementById('pane')
  keysBack(canvas, [pane])
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
})
beforeEach(() => {
  vi.useFakeTimers()
  canvas.focus()
  fire = (el, type, more = {}) => el.dispatchEvent(Object.assign(new Event(type, { bubbles: true, cancelable: true }), more))
})
const the = (id) => document.getElementById(id)
const at = () => document.activeElement.id
// What a browser does for a press of the pointer: it says so, moves the focus, and presses.
const press = (id) => {
  fire(the(id), 'pointerdown')
  the(id).focus()
  fire(the(id), 'click')
  vi.runAllTimers()
}
const key = (name, more) => fire(document.activeElement, 'keydown', { key: name, ...more })
const byKeys = (id) => {
  key('Tab')
  the(id).focus()
}

describe('the keys go back to the canvas', () => {
  it('after a press on a key of a pane, and a choice from a list', () => {
    press('key')
    expect(at()).toBe('canvas')
    press('font')
    expect(at()).toBe('canvas')
    fire(the('font'), 'pointerdown')
    the('font').focus()
    fire(the('font'), 'change')
    vi.runAllTimers()
    expect(at()).toBe('canvas')
  })
  it('when Enter took what a field says, also in the next one that Tab went to', () => {
    press('width')
    expect(at()).toBe('width')
    key('5')
    key('Enter')
    expect(at()).toBe('canvas')
    press('width')
    byKeys('height')
    key('Enter')
    expect(at()).toBe('canvas')
  })
  it('when Escape leaves a field to look for something, once the words are gone', () => {
    const field = the('find').querySelector('input')
    fire(the('find'), 'pointerdown')
    field.focus()
    field.value = 'sun'
    key('Enter')
    expect(document.activeElement).toBe(field)
    key('Escape')
    expect([document.activeElement, field.value]).toEqual([field, ''])
    key('Escape')
    expect(at()).toBe('canvas')
  })
  it('and an Enter that is held on is not pressed there', () => {
    const heard = vi.fn()
    canvas.addEventListener('keydown', heard)
    press('width')
    key('Enter')
    key('Enter', { repeat: true })
    expect(heard).not.toHaveBeenCalled()
    key('Enter')
    expect(heard).toHaveBeenCalledTimes(1)
  })
  it('not where they are of use: in a list to go through, a slider, a search or a form', () => {
    for (const id of ['tree', 'slider']) {
      press(id)
      expect(at()).toBe(id)
    }
    press('new')
    key('Enter')
    expect(at()).toBe('new')
  })
  it('not from whoever goes through the pane by the keyboard', () => {
    byKeys('key')
    fire(the('key'), 'click')
    vi.runAllTimers()
    expect(at()).toBe('key')
    byKeys('width')
    key('Enter')
    expect(at()).toBe('width')
  })
  it('not from what the press opened', () => {
    const panel = document.body.appendChild(document.createElement('fd-popover'))
    Object.defineProperty(panel, 'opened', { value: true, configurable: true })
    press('key')
    expect(at()).toBe('key')
    Object.defineProperty(panel, 'opened', { value: false })
    fire(panel, 'toggle', { newState: 'closed' })
    vi.runAllTimers()
    expect(at()).toBe('canvas')
  })
  it('also when a key closed the small panel that a press opened, not one that a key opened', () => {
    const panel = document.body.appendChild(document.createElement('fd-popover'))
    const field = panel.appendChild(document.createElement('input'))
    let opened = false
    Object.defineProperty(panel, 'opened', { get: () => opened })
    const open = () => {
      fire(panel, 'beforetoggle', { newState: 'open' })
      opened = true
      field.focus()
      vi.runAllTimers()
    }
    // What a browser does as a panel closes: what opened it has the focus again.
    const enter = () => {
      key('Enter')
      opened = false
      the('key').focus()
      fire(panel, 'toggle', { newState: 'closed' })
      vi.runAllTimers()
    }
    fire(the('key'), 'pointerdown')
    the('key').focus()
    open()
    enter()
    expect(at()).toBe('canvas')
    byKeys('key')
    open()
    enter()
    expect(at()).toBe('key')
    panel.remove()
  })
})
