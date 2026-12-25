// The mouse in the app's own window. The app's page (own-mouse.ts) and the script at the head of an extension's page
// (internal/server/watch.js) go by the same rules, so what is tried here is tried in both: the webview's menu, which has Reload
// in it, comes only where it has words to cut, copy or paste, and a press on the ground marks no words.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { watchMouse } from './own-mouse'

const inWindow = { webkit: { messageHandlers: { external: {} } } }
const frame = (own: object = inWindow) => framed('watch.js', own)

// framed runs a script that the app puts at the head of a page in a frame, on this one.
function framed(script: string, own: object) {
  const heard: Parameters<typeof window.addEventListener>[] = []
  const page = {
    name: '',
    document: {
      currentScript: { remove() {}, previousSibling: new Comment() },
      documentElement: document.documentElement,
      caretRangeFromPoint: (x: number, y: number) => document.caretRangeFromPoint(x, y),
    },
    parent: { postMessage() {} },
    location: { href: 'http://127.0.0.1/x/~project-ab/index.html' },
    window: own,
    addEventListener(...args: Parameters<typeof window.addEventListener>) {
      heard.push(args)
      window.addEventListener(...args)
    },
  }
  new Function('page', `with (page) { ${readFileSync(resolve('../internal/server', script), 'utf8')} }`)(page)
  return () => {
    for (const args of heard) window.removeEventListener(...args)
    delete document.documentElement.dataset.desktop
  }
}

let leave = () => {}

beforeEach(() => {
  document.body.innerHTML = `
    <p id="read" style="cursor: auto">What the task did</p>
    <b id="label" style="cursor: default">Needs you</b>
    <button id="row" style="cursor: default">tests</button>
    <input id="field"><input id="tick" type="checkbox">
    <textarea id="log" readonly>all passed</textarea><code id="code" style="white-space: pre-wrap">npm test</code>`
  // Where words are: jsdom lays nothing out. Those of the sentence stand on a line of their own, and all others below it, each
  // 50 px wide.
  Range.prototype.getClientRects = function (this: Range) {
    return [new DOMRect(0, at('read').contains(this.startContainer) ? 0 : 100, 50, 20)] as unknown as DOMRectList
  }
  document.caretRangeFromPoint = (_, y) => {
    const near = new Range()
    near.setStart(at(y < 50 ? 'read' : 'label').firstChild!, 0)
    return near
  }
})

afterEach(() => {
  leave()
  getSelection()?.removeAllRanges()
  document.body.replaceChildren()
  delete (Range.prototype as Partial<Range>).getClientRects
})

const at = (id: string) => document.getElementById(id)!
const mark = (id: string) => getSelection()!.selectAllChildren(at(id))
const marked = () => getSelection()!.toString()

// press is a right press on something. A Mac marks the word under the pointer between the press and the question for a menu.
function press(id: string, { y = id === 'read' ? 10 : 110, mac = false } = {}) {
  const init = { bubbles: true, cancelable: true, button: 2, clientX: 10, clientY: y }
  at(id).dispatchEvent(new MouseEvent('mousedown', init))
  if (mac) mark(id)
  return at(id).dispatchEvent(new MouseEvent('contextmenu', init)) // whether the webview shows its menu
}

describe.each([
  ['the app', watchMouse],
  ['the page of an extension', frame],
])('a right click in %s', (_, open) => {
  beforeEach(() => void (leave = open()))

  it('brings no menu of the webview on what has no words to take', () => {
    expect([press('read'), press('row'), press('tick'), press('log')]).toEqual([false, false, false, false])
  })

  it('leaves it to a field, and to the words that are marked', () => {
    expect(press('field')).toBe(true)
    ;(at('log') as HTMLTextAreaElement).setSelectionRange(0, 3)
    expect(press('log')).toBe(true)
    mark('read')
    expect(press('read')).toBe(true)
    expect(press('read', { y: 60 })).toBe(false) // beside them
    expect(press('row')).toBe(false)
    expect(marked()).toBe('What the task did') // and they stay marked
  })

  it('lets a Mac look up a word that is read, and marks nothing of what is pressed', () => {
    expect(press('read', { mac: true })).toBe(true)
    expect(marked()).toBe('What the task did')
    expect(press('row', { mac: true })).toBe(false)
    expect(marked()).toBe('What the task did')
    getSelection()!.removeAllRanges()
    expect(press('row', { mac: true })).toBe(false)
    expect(marked()).toBe('')
  })

  // The release after a press that brought no menu. WebKit ticks the box whose label had it, unless it is told not to.
  it('presses nothing that a label names, and leaves the middle button', () => {
    const release = (button: number) => at('label').dispatchEvent(new MouseEvent('auxclick', { bubbles: true, cancelable: true, button }))
    expect([release(2), release(1)]).toEqual([false, true])
  })

  it('marks nothing where a menu of its own opens', () => {
    const menu = vi.fn((event: Event) => event.preventDefault())
    at('read').addEventListener('contextmenu', menu)
    press('read', { mac: true })
    expect(menu).toHaveBeenCalled()
    expect(marked()).toBe('')
  })
})

describe.each([
  ['the app', watchMouse],
  ['the page of an extension', frame],
])('a press in %s', (_, open) => {
  beforeEach(() => void (leave = open()))

  // begins says whether a press on something, there, may begin to mark words.
  function begins(id: string, x: number, y: number, more: MouseEventInit = {}) {
    const init = { bubbles: true, cancelable: true, button: 0, clientX: x, clientY: y, ...more }
    at(id).dispatchEvent(new MouseEvent('mousedown', { ...init, buttons: 1 }))
    const may = at(id).dispatchEvent(new Event('selectstart', { bubbles: true, cancelable: true }))
    at(id).dispatchEvent(new MouseEvent('mouseup', init))
    return may
  }

  it('begins to mark words on them or right beside them, not on the ground, and never on a key', () => {
    expect([begins('label', 10, 110), begins('label', 55, 122)]).toEqual([true, true])
    expect([begins('label', 300, 110), begins('read', 300, 10), begins('label', 10, 160), begins('row', 10, 110)]).toEqual([false, false, false, false])
  })

  it('begins anywhere in code and in a field', () => {
    expect([begins('code', 300, 160), begins('field', 300, 160), begins('log', 300, 160)]).toEqual([true, true, true])
  })

  it('unmarks what was marked, as any press does, but not when it marks on', () => {
    mark('read')
    expect(begins('label', 300, 110, { shiftKey: true })).toBe(true)
    expect(marked()).toBe('What the task did')
    begins('label', 300, 110)
    expect(marked()).toBe('')
  })

  it('leaves the keyboard to mark everything', () => {
    begins('label', 300, 110)
    expect(at('label').dispatchEvent(new Event('selectstart', { bubbles: true, cancelable: true }))).toBe(true)
  })
})

// A page of the project, as Design plays it, is its author's: it keeps the menus it has and how it marks words.
it('brings no menu of the webview on a page that Design plays, but in a field and on marked words', () => {
  leave = framed('live.js', inWindow)
  expect([press('read'), press('row'), press('field')]).toEqual([false, false, true])
  mark('read')
  expect([press('read'), press('read', { y: 60 })]).toEqual([true, false])
})

it('leaves the page of an extension, and one that Design plays, alone in a browser', () => {
  for (const script of ['watch.js', 'live.js']) {
    leave = framed(script, {})
    expect(document.documentElement.dataset.desktop).toBeUndefined()
    expect(press('row')).toBe(true)
    leave()
  }
})
