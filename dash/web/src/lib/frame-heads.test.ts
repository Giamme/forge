// The keys in Firefox and WebKit, where a page may take them by itself. jsdom moves none into a frame, so they go here as in
// both of them, as they were seen to: from frame to frame the app's page hears nothing, and the pages in them hear all.
import { afterAll, afterEach, beforeAll, beforeEach, describe, expect, it, vi } from 'vitest'
import { isFrame } from './elements'
import { intoFrame, outOf } from './frame-focus'
import { headWord, hearHead, heedFrame, watchKeys, type HeadWord } from './frame-heads'
import { hasKeys, isAt, isWith, lastInputIn, watchInput } from './frame-input'

const said = Object.getOwnPropertyDescriptor(MessageEvent.prototype, 'userActivation')! // Chrome
delete (MessageEvent.prototype as unknown as Record<string, unknown>).userActivation

let engine = 'Firefox'
let keys: Element | null = null // what has them: a frame, something of the app's, or null for the app's page itself
let chosen: Element | null = null // what the app gave them to last, which WebKit goes on naming
let front = true // the app's window is the one in front
let telling = false // of a key: as long as it does, Firefox moves none into a frame
const ended = vi.fn()

const named = () => (engine === 'WebKit' ? (chosen ?? (isFrame(keys) ? keys : null)) : keys) ?? document.body

function move(to: Element | null, { app = false, leaves = 'blur' as HeadWord } = {}) {
  const from = keys
  if (from === to || (telling && isFrame(to) && engine === 'Firefox')) return
  if (from && !isFrame(from)) from.dispatchEvent(new FocusEvent('focusout', { bubbles: true }))
  if (!isFrame(from)) chosen = null
  if (app) chosen = to
  keys = to
  if (isFrame(from) && (app || !isFrame(to))) window.dispatchEvent(new FocusEvent('focus'))
  if (isFrame(to) && (app || !isFrame(from))) window.dispatchEvent(new FocusEvent('blur'))
  if (to && !isFrame(to)) to.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
  if (isFrame(from)) says(from, leaves)
  if (isFrame(to)) says(to, 'focus')
}

const silent = new WeakSet<HTMLIFrameElement>() // their pages did away with the app's script
const says = (frame: HTMLIFrameElement, what: HeadWord) => setTimeout(() => silent.has(frame) || hearHead(frame, what))

vi.spyOn(Document.prototype, 'activeElement', 'get').mockImplementation(named)
const given = vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement) {
  if (engine === 'Firefox' || chosen !== this) move(this, { app: true })
})
vi.spyOn(HTMLElement.prototype, 'blur').mockImplementation(function (this: HTMLElement) {
  if (named() === this && !isFrame(keys)) chosen = null
})
vi.spyOn(window, 'focus').mockImplementation(() => {
  if (isFrame(keys)) move(null)
})
watchInput()
watchKeys()

// One clock for all of them, or what the last one did lies ahead of the next.
beforeAll(() => vi.useFakeTimers({ toFake: ['performance', 'setTimeout', 'clearTimeout'] }))
afterAll(() => vi.useRealTimers())
beforeEach(() => {
  vi.spyOn(document, 'hasFocus').mockImplementation(() => front)
  wait(700_000) // since anybody did anything, or moved a mouse
})
afterEach(() => {
  goTo(null)
  document.body.replaceChildren()
  chosen = null
  front = true
  ended.mockReset()
})

const wait = (ms: number) => vi.advanceTimersByTime(ms)
// goTo is a press on something, or a page that takes them.
const goTo = (to: Element | null, leaves?: HeadWord) => {
  move(to, { leaves })
  wait(2)
}
const at = () => (document.activeElement === document.body ? null : document.activeElement)

// page is an extension's page with the app's script at its head. inside: a page in it has the keys, and was just pressed in.
// late: ms until it answers.
function page({ inside = false, seen = true, headless = false, by = document, late = 0 } = {}) {
  const frame = by.createElement('iframe')
  frame.checkVisibility = () => seen
  document.body.append(frame)
  if (headless) silent.add(frame)
  const answers = () => says(frame, keys !== frame ? 'away' : inside ? 'active' : 'idle')
  Object.defineProperty(frame, 'contentWindow', { value: { postMessage: ({ forge }: { forge: string }) => forge === 'pressed?' && setTimeout(answers, late) } })
  heedFrame(frame, ended)
  return {
    frame,
    press: () => {
      says(frame, 'press')
      goTo(frame)
    },
    takes: () => goTo(frame),
    type: () => {
      says(frame, 'key')
      wait(1)
    },
    counts: () => lastInputIn(frame),
  }
}

// field is one of the app's, and types writes in it.
function field(value = 'fix the export') {
  const input = document.body.appendChild(document.createElement('input'))
  input.value = value
  goTo(input)
  return input
}
const types = (key = 'x', code = '') => {
  telling = true
  ;(keys ?? document.body).dispatchEvent(new KeyboardEvent('keydown', { key, code, bubbles: true, cancelable: true }))
  telling = false
}
const ground = () => {
  window.dispatchEvent(new PointerEvent('pointerdown'))
  goTo(null)
}
const moves = (...places: number[]) => {
  for (const screenX of places) {
    window.dispatchEvent(new PointerEvent('pointermove', { pointerType: 'mouse', screenX }))
    wait(20)
  }
}

it('hears the app’s own script by its word, and nobody else', () => {
  expect(headWord({ forge: 'head', word: 'W', what: 'press' }, 'W')).toBe('press')
  for (const data of [{ forge: 'head', what: 'press' }, { forge: 'head', word: 'V', what: 'press' }, { forge: 'head', word: 'W', what: 'copy' }, { forge: 'pressed', word: 'W' }, 'press', null]) {
    expect(headWord(data, 'W')).toBeNull()
  }
  expect(headWord({ forge: 'head', word: undefined, what: 'press' }, undefined)).toBeNull()
  Object.defineProperty(MessageEvent.prototype, 'userActivation', said) // Chrome tells of a press itself
  expect(headWord({ forge: 'head', word: 'W', what: 'press' }, 'W')).toBeNull()
  delete (MessageEvent.prototype as unknown as Record<string, unknown>).userActivation
})

describe.each(['Firefox', 'WebKit'])('in %s', (which) => {
  beforeEach(() => {
    engine = which
  })

  it('counts a press in a page at once, and the keys after it', () => {
    const one = page()
    types()
    one.press()
    expect([one.counts(), isWith(one.frame), hasKeys(one.frame)]).toEqual([true, true, true])
    wait(60_000)
    one.type()
    expect(one.counts()).toBe(true)
  })

  it('counts one in the second of two pages after the app gave the first the keys, and gives them back there', () => {
    const [one, other, menu] = [page(), page(), field()]
    intoFrame(one.frame)
    wait(2)
    given.mockClear()
    other.press()
    expect([at() === other.frame, other.counts(), hasKeys(other.frame), one.counts()]).toEqual([true, true, true, false])
    expect(given).not.toHaveBeenCalled() // a page without the kit would forget which of its fields has them
    menu.focus()
    wait(2)
    other.frame.focus()
    wait(2)
    expect([keys === other.frame, at() === other.frame, other.counts()]).toEqual([true, true, true])
    // And to the first, which the browser named all the while.
    goTo(one.frame)
    other.press()
    one.frame.focus()
    wait(2)
    expect([keys === one.frame, at() === one.frame]).toEqual([true, true])
  })

  it('counts none in a page that the app gave the keys, once somebody pressed on the app’s ground', () => {
    const one = page()
    intoFrame(one.frame)
    wait(2)
    one.type()
    expect([at() === one.frame, one.counts()]).toEqual([true, true])
    ground()
    expect([at(), one.counts(), isWith(one.frame), hasKeys(one.frame)]).toEqual([null, false, false, false])
    expect(intoFrame(one.frame)).toBe(true)
    expect(keys).toBe(one.frame)
  })

  it('counts nothing in a page that the app gave the keys until something is pressed or typed there', () => {
    const one = page()
    types('Enter')
    intoFrame(one.frame)
    wait(2)
    expect([one.counts(), isWith(one.frame), hasKeys(one.frame)]).toEqual([false, false, true])
    one.type()
    expect(one.counts()).toBe(true)
    // What took them for a moment gives them back as they were, whoever does it.
    const [menu, other] = [field(), page()]
    types('Escape')
    one.frame.focus()
    wait(2)
    expect([keys === one.frame, one.counts()]).toEqual([true, true])
    menu.focus()
    types('Escape')
    other.frame.focus()
    wait(2)
    expect([keys === other.frame, other.counts()]).toEqual([true, false])
  })

  it('takes them out of a page', () => {
    const [one, other] = [page(), page()]
    intoFrame(one.frame)
    wait(2)
    outOf(one.frame)
    expect([keys, at()]).toEqual([null, null])
    intoFrame(one.frame)
    wait(2)
    other.press()
    outOf(other.frame)
    expect([keys, at()]).toEqual([null, null])
  })

  it('gives the keys back to the field that somebody types in, with what is marked there, when a page takes them', () => {
    const [one, input] = [page(), field()]
    one.press() // long ago
    goTo(input)
    input.setSelectionRange(4, 7)
    types()
    one.takes()
    expect([keys === input, input.selectionStart, input.selectionEnd]).toEqual([true, 4, 7])
    expect([one.counts(), isWith(one.frame)]).toEqual([false, false])
    // A letter that went there meanwhile was not meant for it.
    one.type()
    expect(one.counts()).toBe(false)
  })

  it('gives them back to the page of an extension that somebody works in, however they came there', () => {
    const [one, other] = [page(), page()]
    one.press()
    wait(3000)
    other.takes()
    expect([keys === one.frame, one.counts(), other.counts()]).toEqual([true, true, false])
    field()
    intoFrame(one.frame)
    wait(2)
    one.type()
    other.takes()
    expect([keys === one.frame, at() === one.frame, one.counts(), other.counts()]).toEqual([true, true, true, false])
  })

  it('gives them back to the app’s page itself when nothing had them there', () => {
    const [one, input] = [page(), field()]
    types()
    ground()
    one.takes()
    expect([keys, one.counts()]).toEqual([null, false])
    // The page that had them until that press has no more right to them than another.
    goTo(input)
    one.press()
    ground()
    expect(isAt(one.frame)).toBe(false)
    one.takes()
    expect(keys).toBeNull()
  })

  it('takes them from a page that did away with the app’s script and says nothing', () => {
    const [one, other, input] = [page({ headless: true }), page(), field()]
    types()
    one.takes()
    expect([keys === one.frame, hasKeys(one.frame), one.counts()]).toEqual([true, false, false])
    wait(200)
    expect(keys).toBe(input)
    intoFrame(other.frame)
    wait(2)
    other.type()
    one.takes()
    wait(200)
    expect([keys === other.frame, at() === other.frame, other.counts()]).toEqual([true, true, true])
  })

  it('knows a page by what it is, whichever of the app’s windows made its frame', () => {
    const window2 = document.body.appendChild(document.createElement('iframe')).contentDocument!
    const [one, other, input] = [page(), page({ by: window2 }), field()]
    expect(other.frame).not.toBeInstanceOf(HTMLIFrameElement)
    types()
    other.takes()
    expect([keys === input, other.counts()]).toEqual([true, false])
    one.press()
    other.press()
    expect([one.counts(), other.counts()]).toEqual([false, true])
  })

  it('leaves somebody there who did nothing elsewhere for a while, as a screen reader does, and counts their keys after a while', () => {
    const [one, input] = [page(), field()]
    types()
    moves(10) // it has the mouse jump to what it reads
    wait(4000)
    types('Control') // as a screen reader's own keys begin
    wait(1500)
    one.takes()
    one.type()
    expect([keys === one.frame, one.counts()]).toEqual([true, false])
    wait(4000)
    one.type()
    expect(one.counts()).toBe(false)
    wait(1500)
    one.type()
    expect(one.counts()).toBe(true)
    // It begins anew for a page that lost them.
    const other = page()
    goTo(input)
    wait(6000)
    other.takes()
    other.type()
    goTo(input)
    wait(6000)
    other.takes()
    other.type()
    expect([keys === other.frame, other.counts()]).toEqual([true, false])
  })

  it('gives them back however long nobody did anything to somebody whose hand is on a mouse', () => {
    const [input, one] = [field(), page()]
    moves(10, 14, 20)
    wait(60_000)
    one.takes()
    expect(keys).toBe(input)
    // A browser tells of a mouse that lies still too, when what is under it changes.
    wait(600_000)
    moves(20, 20, 20)
    one.takes()
    expect(keys).toBe(one.frame)
  })

  it('gives them back however long nobody did anything when nobody can have gone there', () => {
    const [input, one, hidden] = [field(), page(), page({ seen: false })]
    wait(60_000)
    hidden.takes()
    expect(keys).toBe(input)
    types('Tab')
    hidden.takes()
    expect(keys).toBe(input)
    front = false // in another program
    one.takes()
    expect(keys).toBe(input)
  })

  it('counts a press in a page inside one, of which nobody tells', () => {
    const [input, one] = [field(), page({ inside: true })]
    types()
    one.takes()
    expect([keys === one.frame, one.counts(), input.isConnected]).toEqual([true, true, true])
  })

  it('gives a frame the keys right after the key that leads there, unless they went elsewhere meanwhile', () => {
    const [other, input, one] = [field(), field(), page()]
    input.addEventListener('keydown', () => intoFrame(one.frame))
    types('Enter')
    wait(2)
    expect([keys === one.frame, hasKeys(one.frame), one.counts()]).toEqual([true, true, false])
    if (which === 'WebKit') return
    goTo(input)
    types('Enter')
    move(other)
    wait(2)
    expect(keys).toBe(other)
  })

  it('takes a frame that a Tab on the app’s page goes on to for one that somebody went to', () => {
    const [input, one, other] = [field(), page(), page()]
    types('Tab')
    wait(800) // the browser is busy
    one.takes()
    expect([keys === one.frame, hasKeys(one.frame), one.counts()]).toEqual([true, true, false])
    one.type()
    expect(one.counts()).toBe(true)
    other.takes() // a Tab leads to one
    expect(keys).toBe(one.frame)
    goTo(input)
    types('Unidentified', 'Tab') // WebKit on Linux, with Shift
    other.takes()
    expect(hasKeys(other.frame)).toBe(true)
  })

  it('and one that a Tab goes on to from a page without the kit, which would hand it to the app', () => {
    const [one, other, third] = [page(), page({ late: 5 }), page()]
    const input = field()
    intoFrame(one.frame)
    wait(2)
    one.type() // the Tab itself
    goTo(other.frame, 'tabbed')
    wait(20)
    expect([keys === other.frame, hasKeys(other.frame), other.counts()]).toEqual([true, true, false])
    third.takes()
    expect(keys).toBe(other.frame)
    // The page that gets them may say so before the one that loses them.
    one.press()
    keys = other.frame
    says(other.frame, 'focus')
    says(one.frame, 'tabbed')
    wait(20)
    expect([keys === other.frame, hasKeys(other.frame)]).toEqual([true, true])
    // Nothing of the app's that it goes on to loses them to a page.
    one.press()
    goTo(input, 'tabbed')
    third.takes()
    expect(keys).toBe(input)
  })

  it('and none that takes them once the Tab went elsewhere, or did something else', () => {
    const [first, second, one] = [field(), field(), page()]
    goTo(first)
    types('Tab')
    goTo(second)
    one.takes()
    expect(keys).toBe(second)
    second.addEventListener('keydown', (event) => event.preventDefault())
    types('Tab')
    wait(1)
    one.takes()
    expect(keys).toBe(second)
  })

  it('keeps a frame’s keys its own when the app has no use for one and it comes to the frame’s element', () => {
    const one = page()
    one.press()
    one.frame.dispatchEvent(new KeyboardEvent('keydown', { key: 'k', bubbles: true }))
    one.type()
    expect([isAt(one.frame), one.counts()]).toEqual([true, true])
  })

  it('ends a page that does not stop, and none that does it now and then', () => {
    const [one, input] = [page(), field()]
    const takes = (times: number, every: number) => {
      for (let i = 0; i < times; i++) {
        types()
        one.takes()
        wait(every)
      }
    }
    takes(8, 6000)
    takes(4, 200)
    expect(ended).not.toHaveBeenCalled()
    takes(1, 200)
    expect(ended).toHaveBeenCalled()
    expect(keys).toBe(input)
  })
})
