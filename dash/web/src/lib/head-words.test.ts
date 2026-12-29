// What the script at the head of an extension's page (internal/server/watch.js) tells the app in Firefox and WebKit of presses
// and of the keys, for lib/frame-heads.ts. A page may put its own in place of everything that the browser has, but only once
// this ran: so it runs here with a small browser of its own, of which a page then spoils what it can.
import { readFileSync } from 'node:fs'
import { resolve } from 'node:path'
import { expect, it, vi } from 'vitest'

const code = readFileSync(resolve('../internal/server/watch.js'), 'utf8')

type Fields = Record<string, unknown>
type Happens = { isTrusted: boolean; stopImmediatePropagation: () => void }

// thing is one of the browser's, whose properties are read from the prototype as there.
function thing(...names: string[]) {
  class Thing {
    constructor(public own: Fields) {}
  }
  for (const name of names) {
    const get = function (this: Thing) {
      return this.own[name]
    }
    Object.defineProperty(Thing.prototype, name, { configurable: true, get })
  }
  return Thing
}

function browser({ word = 'WORD', chrome = false, inside = false } = {}) {
  const Event = thing('target', 'defaultPrevented')
  const MessageEvent = thing('data', ...(chrome ? ['userActivation'] : []))
  const KeyboardEvent = thing('key', 'code')
  const Element = thing('tagName')
  const Document = thing('activeElement', 'currentScript', 'documentElement')
  const hasFocus = function (this: InstanceType<typeof Document>) {
    return this.own.hasFocus
  }
  Object.assign(Document.prototype, { hasFocus })
  const UserActivation = thing('isActive')
  const said: Fields[] = []
  const heard: [string, (event: Happens) => void][] = []
  const removed = vi.fn()
  const window = {}
  // The word stands before the script, which may be the first in a head that no tag began.
  const currentScript = { remove: removed, previousSibling: null, parentNode: { previousSibling: { data: word, remove: removed } } }
  const [active, page] = [new UserActivation({ isActive: false }), new Document({ currentScript, documentElement: document.documentElement, hasFocus: true })]
  const parent = { postMessage: (data: Fields) => said.push(data) }
  const frame = {
    ...{ Event, MessageEvent, KeyboardEvent, Element, Document, UserActivation, window, parent, said },
    ...{ name: '', document: page, top: inside ? {} : parent, navigator: { userActivation: active } },
    setTimeout: (what: () => void) => void later.push(what),
    addEventListener: (type: string, listener: (event: Happens) => void) => heard.push([type, listener]),
  }
  const later: (() => void)[] = []
  new Function('frame', `with (frame) { ${code} }`)(frame)
  const happens = (type: string, of: new (own: Fields) => object, own: Fields = {}, isTrusted = true) => {
    const event = Object.assign(new of(own), { isTrusted, stopImmediatePropagation: vi.fn() })
    for (const [name, listener] of heard) if (name === type) listener(event)
    return event
  }
  return {
    ...{ page, active, Event, KeyboardEvent, MessageEvent, Element, UserActivation, Document, removed, window },
    turn: () => later.splice(0).forEach((what) => what()),
    press: (trusted?: boolean) => happens('pointerdown', Event, {}, trusted),
    click: (trusted?: boolean) => happens('click', Event, {}, trusted),
    key: (key: string, trusted?: boolean, more: Fields = {}) => happens('keydown', KeyboardEvent, { key, code: key, ...more }, trusted),
    release: () => happens('keyup', KeyboardEvent),
    keys: (type: 'focus' | 'blur', target: unknown = window) => happens(type, Event, { target }),
    asks: (forge: string) => happens('message', MessageEvent, { data: { forge } }),
    told: () => said.splice(0).map(({ forge, word: shown, what }) => (forge === 'head' ? `${shown}: ${what}` : forge)),
  }
}

it('tells of what the person does in a page with the word that the app has, and takes itself out of the page', () => {
  const page = browser()
  expect(page.removed).toHaveBeenCalledTimes(2)
  expect(page.told()).toEqual(['here'])
  page.press()
  page.keys('focus')
  page.key('a')
  page.keys('blur', {}) // an element of the page's
  page.keys('blur')
  expect(page.told()).toEqual(['WORD: press', 'WORD: focus', 'WORD: key', 'WORD: blur'])
  // What a script made says nothing.
  page.press(false)
  page.click(false)
  page.key('a', false)
  expect(page.told()).toEqual([])
})

it('says that a Tab led out of a page, which the page had no use for and which found nothing more in it', () => {
  const page = browser()
  page.told()
  const leaves = () => {
    page.keys('blur', {}) // its control
    page.keys('blur')
    return page.told()
  }
  page.key('Tab')
  expect(leaves()).toEqual(['WORD: key', 'WORD: tabbed'])
  page.key('Tab')
  page.keys('focus', {}) // the next control
  expect(leaves()).toEqual(['WORD: key', 'WORD: blur'])
  page.key('Tab', true, { defaultPrevented: true })
  expect(leaves()).toEqual(['WORD: key', 'WORD: blur'])
  page.key('Tab')
  page.key('a')
  expect(leaves()).toEqual(['WORD: key', 'WORD: key', 'WORD: blur'])
  // WebKit on Linux has no name for it when Shift is held.
  page.key('Unidentified', true, { code: 'Tab' })
  expect(leaves()).toEqual(['WORD: key', 'WORD: tabbed'])
  page.key('Unidentified', true, { code: 'F13' })
  expect(leaves()).toEqual(['WORD: key', 'WORD: blur'])
})

it('takes a click that nothing else makes for a screen reader’s press', () => {
  const page = browser()
  page.told()
  page.key('Control')
  page.key('Alt')
  page.click()
  expect(page.told()).toEqual(['WORD: key', 'WORD: key', 'WORD: press'])
  // Enter clicks while it is down, and the space bar as it comes up.
  page.key(' ')
  page.release()
  page.click()
  page.turn()
  expect(page.told()).toEqual(['WORD: key'])
  page.click()
  expect(page.told()).toEqual(['WORD: press'])
})

it('says when asked whether something was pressed in a page inside this one, and does not pass the question on', () => {
  const page = browser()
  page.told()
  const answers = (activeElement: unknown, isActive: boolean, hasFocus = true) => {
    Object.assign(page.page.own, { activeElement, hasFocus })
    page.active.own.isActive = isActive
    const event = page.asks('pressed?')
    expect(event.stopImmediatePropagation).toHaveBeenCalled()
    return page.told()
  }
  const [frame, field] = ['IFRAME', 'INPUT'].map((tagName) => new page.Element({ tagName }))
  expect([answers(frame, true), answers(frame, false), answers(field, true), answers(null, true)]).toEqual([['WORD: active'], ['WORD: idle'], ['WORD: idle'], ['WORD: idle']])
  expect([answers(frame, true, false), answers(field, false, false)]).toEqual([['WORD: away'], ['WORD: away']])
  expect(page.asks('hello').stopImmediatePropagation).not.toHaveBeenCalled()
})

it('is not misled by a page that puts its own in place of what the browser has', () => {
  const page = browser()
  page.told()
  const lies = (of: { prototype: object }, name: string, value: unknown) => Object.defineProperty(of.prototype, name, { get: () => value })
  lies(page.KeyboardEvent, 'key', 'Control')
  lies(page.Event, 'target', {})
  lies(page.MessageEvent, 'data', null)
  lies(page.UserActivation, 'isActive', true)
  lies(page.Document, 'activeElement', new page.Element({ tagName: 'IFRAME' }))
  Object.assign(page.Document.prototype, { hasFocus: () => false })
  const own = [vi.spyOn(Reflect, 'apply').mockReturnValue(null), vi.spyOn(Array.prototype, 'includes').mockReturnValue(true)]
  page.key('Enter')
  page.click()
  page.keys('focus')
  page.asks('pressed?')
  for (const one of own) one.mockRestore()
  expect(page.told()).toEqual(['WORD: key', 'WORD: focus', 'WORD: idle'])
})

it('says nothing of it in Chrome, without a word, and in a page around which is not the app’s', () => {
  for (const kind of [{ chrome: true }, { word: '' }, { inside: true }]) {
    const page = browser(kind)
    page.press()
    page.keys('focus')
    page.asks('pressed?')
    expect(page.told()).toEqual(['here'])
  }
})
