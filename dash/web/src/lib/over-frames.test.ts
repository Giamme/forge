import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { lastInputIn, watchInput } from './frame-input'

// The focus as the browser moves it, which jsdom does not do for frames, and what lies at a place, as it lays nothing out.
let active: Element | null = null
let onTop: Element | null = null
beforeEach(() => {
  Object.defineProperty(document, 'activeElement', { configurable: true, get: () => active ?? document.body })
  document.elementFromPoint = () => onTop
  watchInput()
})
afterEach(() => {
  delete (document as unknown as Record<string, unknown>).activeElement
  delete (document as unknown as Record<string, unknown>).elementFromPoint
  vi.restoreAllMocks()
  document.body.innerHTML = ''
  active = onTop = null
})

const tick = () => new Promise((resolve) => setTimeout(resolve, 5))

// takes is a page in frame that takes the keys: the app's window blurs, and the frame has its focus.
async function takes(frame: HTMLIFrameElement) {
  active = frame
  window.dispatchEvent(new FocusEvent('blur'))
  await tick()
}

// has gives an element of the app's page the keys, as its focus() does here too.
function has(element: HTMLElement) {
  active = element
  element.dispatchEvent(new FocusEvent('focusin', { bubbles: true }))
}

function page(popup: string) {
  document.body.innerHTML = `<iframe></iframe><button>Beside</button><div data-base-ui-portal><div data-scrim></div>${popup}</div>`
  vi.spyOn(HTMLElement.prototype, 'focus').mockImplementation(function (this: HTMLElement) {
    has(this)
  })
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockReturnValue([{}] as unknown as DOMRectList)
  const get = (selector: string) => document.querySelector<HTMLElement>(selector)!
  return { get, frame: get('iframe') as HTMLIFrameElement }
}

describe('a page beneath something of the app’s', () => {
  it('gives the keys back to the field of a question, and is not pressed by that', async () => {
    const { get, frame } = page('<div role="alertdialog" data-open><input><button>Set it</button></div>')
    onTop = get('[data-scrim]')
    has(get('input'))
    await takes(frame)
    expect(document.activeElement).toBe(get('input'))
    expect(lastInputIn(frame)).toBe(false)
  })

  it('leaves the caret where it was in a field that marks its words as it gets the keys', async () => {
    const { get, frame } = page('<div role="alertdialog" data-open><input value="ab"></div>')
    onTop = get('[data-scrim]')
    const field = get('input') as HTMLInputElement
    field.addEventListener('focusin', () => field.select())
    has(field)
    field.setSelectionRange(2, 2)
    await takes(frame)
    expect(document.activeElement).toBe(field)
    expect([field.selectionStart, field.selectionEnd]).toEqual([2, 2])
  })

  it('gives them to the first control where what had them is gone, and to a menu itself', async () => {
    const { get, frame } = page('<div role="dialog" data-open><input><button>Set it</button></div>')
    onTop = get('[data-scrim]')
    has(get('input'))
    get('input').remove()
    await takes(frame)
    expect(document.activeElement).toBe(get('[role=dialog] button'))

    const menu = page('<div role="menu" data-open tabindex="-1"></div>')
    onTop = menu.get('[data-scrim]')
    await takes(menu.frame)
    expect(document.activeElement).toBe(menu.get('[role=menu]'))
  })

  it('keeps them where it can be pressed: beside a menu that covers a part of it, and once a question has closed', async () => {
    const { get, frame } = page('<div role="menu" data-open tabindex="-1"></div>')
    has(get('[role=menu]'))
    onTop = frame
    await takes(frame)
    expect(document.activeElement).toBe(frame)
    expect(lastInputIn(frame)).toBe(true)

    window.dispatchEvent(new KeyboardEvent('keydown', { key: 'Escape' }))
    get('[role=menu]').removeAttribute('data-open') // it fades
    onTop = get('[data-scrim]')
    await takes(frame)
    expect(document.activeElement).toBe(frame)
    expect(lastInputIn(frame)).toBe(true)
  })
})
