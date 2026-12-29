// Whoever works by the keyboard still has the keys when what had them went, or was off for a while.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { byKey } from './keys-home'
import { keysStay } from './keys-stay'

let leave: () => void
let page: string
const give = vi.fn() // to the panel in front

beforeEach(() => {
  vi.useFakeTimers()
  // jsdom has no layout: what is in the page shows, unless it is hidden.
  vi.spyOn(HTMLElement.prototype, 'getClientRects').mockImplementation(function (this: HTMLElement) {
    return (this.closest('[hidden]') ? [] : [new DOMRect(0, 0, 10, 10)]) as unknown as DOMRectList
  })
  page = 'one'
  give.mockReset()
  leave = keysStay({ give, page: () => page, holds: () => true })
})
afterEach(() => {
  leave()
  vi.useRealTimers()
  vi.restoreAllMocks()
  document.body.innerHTML = ''
})

// panel is the one in front, with this in it.
function panel(html: string) {
  document.body.innerHTML = `<nav><button>Bar</button></nav><div class="dv-content-container"><div id="panel">${html}</div></div>`
  return document.querySelector<HTMLElement>('#panel')!
}
const el = (what: string) => document.querySelector<HTMLElement>(what)!
const named = (name: string) => [...document.querySelectorAll<HTMLElement>('button, input, a, table')].find((it) => (it.getAttribute('aria-label') ?? it.textContent) === name)!
const has = () => {
  const at = document.activeElement
  return !at || at === document.body ? null : (at.getAttribute('aria-label') ?? at.textContent)
}
const wait = (ms: number) => vi.advanceTimersByTime(ms)

// press sends a key to what is named (else to what is given), and then does what comes of it.
function press(at: string | HTMLElement, then: (at: HTMLElement) => void, key = 'Enter') {
  const it = typeof at === 'string' ? named(at) : at
  it.focus()
  wait(5000) // it has had them for a while
  expect(document.activeElement).toBe(it)
  it.dispatchEvent(new KeyboardEvent('keydown', { key, bubbles: true }))
  then(it)
  up(key)
}
const up = (key = 'Enter') => document.body.dispatchEvent(new KeyboardEvent('keyup', { key, bubbles: true }))
const goes = (at: HTMLElement) => at.remove()

describe('a key that went by its own press', () => {
  it('leaves the keys to what stood after it in the same row', () => {
    panel('<div><button>Reset Size</button><button>90%</button></div><button>Next row</button>')
    press('Reset Size', goes)
    expect(has()).toBeNull()
    wait(400)
    expect(has()).toBe('90%')
  })

  it('leaves them to the one before when nothing comes after it, in its own row rather than in another', () => {
    panel('<ul><li><button>Open a</button><button>Follow a</button></li><li><button>Open b</button></li></ul>')
    press('Follow a', goes)
    wait(400)
    expect(has()).toBe('Open a')
  })

  it('leaves them to what stands in its place now', () => {
    const at = panel('<button>One</button><span><button>Follow</button></span><button>Two</button>')
    press('Follow', () => (at.querySelector('span')!.innerHTML = '<button>Following</button>'))
    wait(400)
    expect(has()).toBe('Following')
  })

  it('leaves them to the same key of the row that took its place', () => {
    panel('<ul>' + ['a', 'b', 'c'].map((row) => `<li id="${row}"><button>${row}</button><button>Remove</button></li>`).join('') + '</ul>')
    press(el('#b button:last-child'), () => el('#b').remove())
    wait(100)
    expect(document.activeElement).toBe(el('#c button:last-child'))
    press(el('#c button:last-child'), () => el('#c').remove())
    wait(100)
    expect(document.activeElement).toBe(el('#a button:last-child'))
  })

  it('never leaves them to a key that takes something away, but from one with the same word', () => {
    for (const name of ['Take theirs', 'Discard changes']) {
      panel(`<textarea aria-label="Words"></textarea><footer><button disabled>Save</button><button>${name}</button><button>Delete</button></footer>`)
      press(name, goes)
      wait(400)
      expect(has(), name).toBe('Words')
    }
    panel('<button>Remove a</button><button>Remove b</button><button>Add</button>')
    press('Remove a', goes)
    wait(400)
    expect(has()).toBe('Remove b')
  })

  it('leaves them to the choice that is on, of a row of choices', () => {
    panel('<div><button>Reset Size</button><div role="group"><button aria-pressed="false">75%</button><button aria-pressed="true" tabindex="-1">90%</button></div></div>')
    press('Reset Size', goes)
    wait(400)
    expect(has()).toBe('90%')
  })

  it('does not press its way down a list while the key is held', () => {
    panel('<ul>' + ['a', 'b'].map((row) => `<li id="${row}"><button>Remove</button></li>`).join('') + '</ul>')
    const at = el('#a button')
    at.focus()
    at.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    el('#a').remove()
    for (let ms = 0; ms < 5000; ms += 33) {
      document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true, repeat: true }))
      wait(33)
    }
    expect(has()).toBeNull()
    up()
    wait(100)
    expect(document.activeElement).toBe(el('#b button'))
  })

  it('has them again when it is drawn anew, at once or a while later with its whole list', () => {
    const row = '<tr><td><input type="checkbox" aria-label="Pick: one"></td></tr>'
    const at = panel(`<button>Other</button><table tabindex="0"><tbody>${row}</tbody></table>`)
    press('Pick: one', (box) => box.replaceWith(box.cloneNode()), ' ')
    expect(has()).toBeNull()
    wait(40)
    expect(has()).toBe('Pick: one')
    press('Pick: one', () => (at.innerHTML = 'Reading'), ' ')
    wait(500)
    expect(has()).toBeNull()
    at.innerHTML = `<button>Other</button><table tabindex="0"><tbody>${row}</tbody></table>`
    wait(400)
    expect(has()).toBe('Pick: one')
  })

  it('leaves them there after a second press too, which came before', () => {
    panel('<button>Show</button><button>Next</button>')
    press('Show', goes)
    document.body.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
    up()
    wait(400)
    expect(has()).toBe('Next')
  })

  it('goes later than its press, once forge answered', () => {
    panel('<button>Dismiss</button><button>Next</button>')
    press('Dismiss', () => {})
    wait(1000)
    expect(has()).toBe('Dismiss')
    named('Dismiss').remove()
    wait(3000)
    expect(has()).toBe('Next')
  })
})

describe('a key that is off for a while', () => {
  it('has the keys back once it is on again, however long that takes', () => {
    panel('<button>Scan again</button><button>Other</button>')
    press('Scan again', (at) => {
      ;(at as HTMLButtonElement).disabled = true
      at.blur() // as a browser does, a frame later
    })
    wait(20_000)
    expect(has()).toBeNull()
    ;(named('Scan again') as HTMLButtonElement).disabled = false
    wait(1100)
    expect(has()).toBe('Scan again')
  })
})

describe('what it leaves alone', () => {
  const twoKeys = '<button>Open</button><button>After</button>'

  it('has them where the person took them: a dialog, a field, Tab, the mouse', () => {
    panel(twoKeys)
    press('Open', goes)
    named('Bar').focus()
    wait(3000)
    expect(has()).toBe('Bar')
    for (const next of [new KeyboardEvent('keydown', { key: 'Tab', bubbles: true }), new Event('pointerdown', { bubbles: true })]) {
      panel(twoKeys)
      press('Open', goes)
      document.body.dispatchEvent(next)
      wait(3000)
      expect(has()).toBeNull()
    }
  })

  it('says nothing of the bar, of a terminal, of the frame of an extension, or of the dialog that asks first', () => {
    for (const html of [
      `<nav>${twoKeys}</nav>`,
      `<div data-base-ui-portal><div role="alertdialog">${twoKeys}</div></div>`,
      `<div class="dv-content-container"><div><div class="xterm"><textarea></textarea></div><button>After</button></div></div>`,
      `<div class="dv-content-container"><div><iframe></iframe><button>After</button></div></div>`,
    ]) {
      document.body.innerHTML = html
      const at = document.querySelector<HTMLElement>('button, textarea, iframe')!
      at.focus()
      at.dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      at.remove()
      up()
      wait(3000)
      expect(has(), html).toBeNull()
    }
  })

  it('hears a screen reader, which presses without a key', () => {
    panel('<button>Show</button><table tabindex="0" aria-label="Findings"></table>')
    named('Show').focus()
    wait(5000)
    named('Show').click()
    named('Show').remove()
    wait(400)
    expect(has()).toBe('Findings')
  })
})

describe('a dialog or a menu whose opener went', () => {
  const rows = '<ul>' + ['a', 'b'].map((row) => `<li id="${row}"><button>${row}</button><button>Remove</button></li>`).join('') + '</ul>'
  function dialog() {
    const portal = document.createElement('div')
    portal.setAttribute('data-base-ui-portal', '')
    portal.innerHTML = '<div role="alertdialog"><button>Really</button></div>'
    document.body.append(portal)
    return portal
  }

  // closes is what a dialog does as it goes: nothing has the keys, and somebody has to.
  function closes(asks?: HTMLElement) {
    asks?.remove()
    ;(document.activeElement as HTMLElement).blur()
    byKey(() => {})
    wait(1)
  }

  it('gives them to what stands there now, also after a press of the mouse in it', () => {
    for (const mouse of [false, true]) {
      panel(rows)
      press(el('#a button:last-child'), () => {})
      const asks = dialog()
      named('Really').focus()
      if (mouse) named('Really').dispatchEvent(new Event('pointerdown', { bubbles: true }))
      else named('Really').dispatchEvent(new KeyboardEvent('keydown', { key: 'Enter', bubbles: true }))
      el('#a').remove()
      closes(asks)
      expect(document.activeElement).toBe(el('#b button:last-child'))
      expect(give).not.toHaveBeenCalled()
      up()
    }
  })

  it('watches over the opener that has them again, for its row goes once forge has listed them anew', () => {
    panel(rows)
    press(el('#a button:last-child'), () => {})
    const asks = dialog()
    named('Really').focus()
    asks.remove()
    el('#a button:last-child').focus()
    wait(700)
    el('#a').remove()
    wait(200)
    expect(document.activeElement).toBe(el('#b button:last-child'))
  })

  it('leaves them to the panel in front on another page, after a press elsewhere, and when the opener is only off', () => {
    const opener = () => el('#b button:last-child') as HTMLButtonElement
    const cases: Record<string, () => void> = {
      'another page': () => void (page = 'two'),
      'a press in the bar': () => named('Bar').focus(),
      'a press of the mouse on nothing': () => void document.body.dispatchEvent(new Event('pointerdown', { bubbles: true })),
      'the opener is off': () => void (opener().disabled = true),
    }
    for (const [name, happens] of Object.entries(cases)) {
      page = 'one'
      give.mockReset()
      panel(rows)
      press(opener(), () => {})
      happens()
      closes()
      expect(give, name).toHaveBeenCalledOnce()
      expect(has(), name).toBeNull()
    }
  })
})
