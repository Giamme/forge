// The first key in a page of an extension where WebKit draws it, as in the app's own window on a Mac (kit/forge-kit.js):
// there nothing in the page can have the focus before the person pressed something in it.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'

const { focus } = HTMLElement.prototype
const { addEventListener } = window
const kits: [string, EventListener, AddEventListenerOptions][] = [] // what the kit of a test listens to
const heard: string[] = [] // keys, by the page itself
const hears = ({ type, key }: KeyboardEvent) => heard.push(`${type} ${key}`)

// What a test sends is no key of a person's, and no script can say that it is: the kit is told so.
const trusted = (event: Event): Event => {
  const get = (_: unknown, name: string) => {
    if (name === 'isTrusted') return true
    const value: unknown = Reflect.get(event, name)
    return typeof value === 'function' ? value.bind(event) : value
  }
  return new Proxy(event, { get }) as Event
}

let pressed: boolean // something in this page, as WebKit counts
let byPerson: boolean // whether what is sent is theirs

beforeEach(async () => {
  pressed = false
  byPerson = true
  for (const name of ['pointerdown', 'keydown', 'keyup']) window.addEventListener(name, () => (pressed ||= byPerson), { capture: true })
  HTMLElement.prototype.focus = function (...how) {
    if (pressed) focus.apply(this, how)
  }
  vi.spyOn(document, 'hasFocus').mockReturnValue(true)
  vi.spyOn(Element.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
  vi.spyOn(window, 'postMessage').mockImplementation(() => {}) // the app hears of each key, too
  vi.spyOn(window, 'addEventListener').mockImplementation((name: string, listener: unknown, options: unknown) => {
    const listens = (event: Event) => (listener as EventListener)(byPerson ? trusted(event) : event)
    kits.push([name, listens, options as AddEventListenerOptions])
    addEventListener.call(window, name, listens, options as AddEventListenerOptions)
  })
  vi.resetModules()
  await import('../../../internal/extensions/kit/forge-kit.js')
  vi.mocked(window.addEventListener).mockRestore()
  for (const name of ['keydown', 'keyup'] as const) document.addEventListener(name, hears)
})

afterEach(() => {
  for (const [name, listener, options] of kits.splice(0)) window.removeEventListener(name, listener, options)
  for (const name of ['keydown', 'keyup'] as const) document.removeEventListener(name, hears)
  HTMLElement.prototype.focus = focus
  heard.length = 0
  document.body.innerHTML = ''
  vi.restoreAllMocks()
})

const here = () => document.activeElement!.id || 'nothing'
const the = (id: string) => document.getElementById(id)!
// Sends a key, and says what has the focus then and whether the browser goes on with the key.
const key = (name: string, { up = false, ...more }: KeyboardEventInit & { up?: boolean } = {}) => {
  const code = name.length === 1 ? `Key${name.toUpperCase()}` : name
  const event = new KeyboardEvent(up ? 'keyup' : 'keydown', { key: name, code, bubbles: true, cancelable: true, ...more })
  document.activeElement!.dispatchEvent(event)
  return `${here()}${event.defaultPrevented ? ', and that is all' : ''}`
}

describe('the first key in a page that WebKit draws', () => {
  it('is written where the page put the cursor, and is no shortcut', () => {
    document.body.innerHTML = '<input id="find"><input id="name"><div id="board" tabindex="0"></div>'
    the('find').focus()
    the('name').focus()
    expect(here()).toBe('nothing')
    expect([key('h'), heard]).toEqual(['name', []])
    expect([key('i'), heard]).toEqual(['name', ['keydown i']])
    the('board').focus()
    expect(here()).toBe('board')
  })

  it('takes the cursor there as it is let go of too, like the Enter of the palette', () => {
    document.body.innerHTML = '<input id="name">'
    the('name').focus()
    expect([key('Enter', { up: true }), heard]).toEqual(['name', ['keyup Enter']])
  })

  it.each([
    ['Tab', 'name, and that is all', []],
    ['Escape', 'name', ['keydown Escape']],
  ])('%s goes to it: %s', (name, goes, hears) => {
    document.body.innerHTML = '<input id="name"><input id="next">'
    the('name').focus()
    expect([key(name), heard]).toEqual([goes, hears])
  })

  it.each([
    ['<input id="on">', { ctrlKey: true }],
    ['<input id="on">', { metaKey: true }],
    ['<div id="on" tabindex="0"></div>', {}],
  ])('is a shortcut as ever where it is no letter of a text: %s, %j', (html, more) => {
    document.body.innerHTML = html
    the('on').focus()
    expect([key('v', more), heard]).toEqual(['on', ['keydown v']])
  })

  it('goes to the first control of a question that has the page to itself, and of no other', () => {
    document.body.innerHTML = '<input id="find"><dialog id="asks" open><input id="name"><button id="make"></button></dialog>'
    expect(key('h', { up: true })).toBe('nothing')
  })

  it('goes there though the page put the cursor nowhere', () => {
    document.body.innerHTML = '<input id="find"><dialog id="asks" open><input id="name"><button id="make"></button></dialog>'
    Object.assign(the('asks'), { matches: () => true }) // jsdom knows no dialog that has the page to itself
    expect([key('h'), heard]).toEqual(['name', []])
  })

  it('is the person’s: not one that the page sends itself, as for its own search, and none after a press', () => {
    document.body.innerHTML = '<input id="find"><button id="next"></button>'
    the('find').focus()
    byPerson = false
    expect(key('f', { ctrlKey: true })).toBe('nothing')
    byPerson = true
    the('next').dispatchEvent(new PointerEvent('pointerdown', { bubbles: true }))
    expect(key('h')).toBe('nothing')
  })
})
