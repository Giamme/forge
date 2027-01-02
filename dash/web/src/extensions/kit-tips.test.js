// The tips of the app's pages and of the extensions' (kit/tips.js). jsdom lays nothing out: what is cut short here says so.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { fit, isRead, watchTips } from '../../../internal/extensions/kit/tips.js'

let stop, says
const shown = () => says.at(-1)?.text ?? null
const lay = (html) => {
  document.body.innerHTML = html
  for (const el of document.querySelectorAll('[data-cut]')) Object.defineProperties(el, { clientWidth: { value: 100 }, scrollWidth: { value: 140 } })
  for (const el of document.querySelectorAll('[data-wide]')) Object.defineProperty(el, 'offsetWidth', { value: 500 })
}
const at = (what) => (typeof what === 'string' ? document.querySelector(what) : what)
const go = (what, more) => at(what).dispatchEvent(new PointerEvent('pointerover', { bubbles: true, composed: true, clientX: 300, clientY: 200, ...more }))
const rest = (what, ms = 400) => {
  go(what)
  vi.advanceTimersByTime(ms)
  return shown()
}
const does = (type, what = document.body) => at(what).dispatchEvent(new Event(type, { bubbles: true }))
const wrote = () => new Promise((done) => queueMicrotask(done)) // what a page changed has been told

beforeEach(() => {
  vi.useFakeTimers()
  says = []
  stop = watchTips(window, { show: (tip) => says.push(tip), hide: () => says.push(null), own: (el) => el.hasAttribute('data-own') })
})
afterEach(() => {
  stop()
  vi.useRealTimers()
  document.body.innerHTML = ''
})

describe('a tip', () => {
  beforeEach(() => lay('<p>Words</p><i id="a" data-tip="Undo" data-keys="Ctrl Z" data-tip-side="top"></i><i id="b" title="Redo"></i><i id="row" data-wide title="A row"></i>'))

  it('comes as the pointer rests, with what the page wrote, and goes with it', () => {
    expect(rest('#a', 399)).toBe(null) // passing by shows nothing
    vi.advanceTimersByTime(1)
    expect(says).toEqual([expect.objectContaining({ of: at('#a'), text: 'Undo', keys: 'Ctrl Z', side: 'top' })])
    go('p')
    expect(shown()).toBe(null)
    expect(says).toHaveLength(2)
  })
  it('of the next key comes at once, and of a row only as the pointer rests again', () => {
    rest('#a')
    expect(rest('#b', 40)).toBe('Redo')
    expect(rest('#row', 399)).toBe(null)
    vi.advanceTimersByTime(1)
    expect(shown()).toBe('A row')
    go('p')
    vi.advanceTimersByTime(1000)
    expect(rest('#b', 40)).toBe(null)
  })
  it('is put away by a press, a key or a drag, and comes again only once the pointer has left', () => {
    for (const type of ['pointerdown', 'keydown', 'dragstart']) {
      expect(rest('#a')).toBe('Undo')
      does(type)
      expect(rest('#a', 1000)).toBe(null)
      go('p')
      vi.advanceTimersByTime(1000)
    }
    does('pointerdown', '#b') // before it was due
    expect(rest('#a')).toBe('Undo')
  })
  it('goes as what it stands beside is scrolled, not as something else is', () => {
    lay('<div id="list"><i id="a" title="Undo"></i></div><div id="log"></div>')
    rest('#a')
    does('scroll', '#log')
    expect(shown()).toBe('Undo')
    does('scroll', '#list')
    expect(shown()).toBe(null)
  })
  it('does not come while a button of the mouse is held, nor for a finger', () => {
    go('#a', { buttons: 1 })
    vi.advanceTimersByTime(1000)
    go('p')
    go('#b', { pointerType: 'touch' })
    vi.advanceTimersByTime(1000)
    expect(says).toEqual([])
  })
  it('goes with its thing, when a list is told anew', async () => {
    rest('#a')
    at('#a').remove()
    await wrote()
    expect(shown()).toBe(null)
  })
  it('stands beside its thing, and by the pointer where that is large', () => {
    const box = (width, height) => (at('#a').getBoundingClientRect = () => new DOMRect(10, 20, width, height))
    const { x, y, width, height } = (box(30, 20), rest('#a'), says[0].box)
    expect([x, y, width, height]).toEqual([10, 20, 30, 20])
    go('p')
    vi.advanceTimersByTime(1000)
    box(600, 28)
    rest('#a')
    expect([says.at(-1).box.x, says.at(-1).box.bottom]).toEqual([300, 48])
    go('p')
    vi.advanceTimersByTime(1000)
    box(600, 500)
    rest('#a')
    expect([says.at(-1).box.x, says.at(-1).box.bottom]).toEqual([300, 220])
    go('p')
    vi.advanceTimersByTime(1000)
    at('#a').dataset.tipSide = 'left' // at that end of it, however wide it is
    box(600, 28)
    rest('#a')
    expect([says.at(-1).box.x, says.at(-1).box.width]).toEqual([10, 600])
  })
})

describe('a title', () => {
  const title = (what) => at(what).getAttribute('title')

  it('is the browser’s only where the pointer is not', () => {
    lay('<section title="All of it"><b title="A part"></b></section><p>Words</p>')
    go('b')
    expect([title('section'), title('b')]).toEqual(['', '']) // it would show the outer one in place of the inner
    go('section')
    expect([title('section'), title('b')]).toEqual(['', 'A part'])
    document.body.dispatchEvent(new PointerEvent('pointerout', { bubbles: true })) // out of the window
    expect(title('section')).toBe('All of it')
  })
  it('that the page writes meanwhile counts', async () => {
    lay('<button title="Copy">x</button><p>Words</p>')
    expect(rest('button')).toBe('Copy')
    at('button').title = 'Copied'
    await wrote()
    expect([shown(), title('button')]).toEqual(['Copied', ''])
    at('button').removeAttribute('title')
    await wrote()
    expect(shown()).toBe(null)
    go('p')
    expect(title('button')).toBe(null) // not back to what the page took away
    go('button')
    at('button').title = 'Off now'
    await wrote()
    vi.advanceTimersByTime(400)
    expect(shown()).toBe('Off now')
    go('p')
    expect(title('button')).toBe('Off now')
  })
  it('that is the only name of a key stays its name', () => {
    lay('<button id="icon" title="Attach"><svg></svg></button><button id="named" title="Attach" aria-label="Attach a file"></button><button id="words" title="Attach it">File</button>')
    const names = () => ['#icon', '#named', '#words'].map((key) => at(key).getAttribute('aria-label'))
    for (const key of ['#icon', '#named', '#words']) {
      go(key)
      expect(names()).toEqual([key === '#icon' ? 'Attach' : null, 'Attach a file', null])
    }
    go(document.body)
    expect(names()).toEqual([null, 'Attach a file', null])
  })
  it('of a frame stays: it names the page in it', () => {
    lay('<iframe title="Issues, GitHub"></iframe>')
    expect(rest('iframe')).toBe(null)
    expect(title('iframe')).toBe('Issues, GitHub')
  })
  it('comes back as the watch ends', () => {
    lay('<b title="A part"></b>')
    rest('b')
    stop()
    expect([title('b'), shown()]).toEqual(['A part', null])
    expect(rest('b')).toBe(null)
  })
})

describe('which tip', () => {
  it('is the innermost that says more than can be read there', () => {
    lay('<a title="Follow it in Session"><span id="full" title="Paginate the search">Paginate the search</span><span id="cut" data-cut style="overflow: hidden" title="Paginate the search">Paginate the search</span></a>')
    expect(rest('#full')).toBe('Follow it in Session')
    expect(rest('#cut')).toBe('Paginate the search')
  })
  it('leaves out the lines that can be read there, and never the words of a chord', () => {
    lay('<a title="shop\n12 open findings"><b>shop</b> 12</a><button title="Send" data-keys="Enter">Send</button>')
    expect(rest('a')).toBe('12 open findings')
    expect(rest('button')).toBe('Send')
    expect(says.at(-1).keys).toBe('Enter')
  })
  it('stays while the pointer goes about within its thing', () => {
    lay('<a title="Follow it in Session"><span title="Search">Search</span><i></i></a>')
    rest('a')
    go('span')
    go('i')
    expect(says).toHaveLength(1)
  })
  it('of what is around a key says nothing about the key', () => {
    lay('<div title="Open the board"><button>Rename</button><i></i><u data-tip=""></u></div>')
    expect(rest('i')).toBe('Open the board')
    expect(rest('button')).toBe(null)
    expect(rest('u')).toBe(null) // the page wants none there
  })
  it('of a label is that of the field in it, which can cover it whole', () => {
    lay('<div title="The board"><label data-tip="All the drawings in it"><input type="file">A folder</label><label title="Its name"><button>Rename</button><input></label></div>')
    expect(rest('[type=file]')).toBe('All the drawings in it')
    expect(rest('button')).toBe('Its name') // a label's field is the first in it
    expect(rest('input:not([type])')).toBe(null)
  })
  it('of a row that names a control is the control’s too, in place of its name', () => {
    lay('<div id="row" data-tip="How far one is from the next" data-tip-side="left" data-tip-within><span>Spacing</span><b id="n" data-tip="Spacing"><input></b><button id="x" data-tip="Take it off"></button></div>')
    for (const what of ['#row', 'span', 'input', '#n']) {
      expect([what, rest(what)]).toEqual([what, 'How far one is from the next'])
      go(document.body)
      vi.advanceTimersByTime(1000)
    }
    expect(rest('#x')).toBe('Take it off') // which says something else
    stop()
    lay('<div data-tip="How far one is from the next"><span>Spacing</span><input></div>') // and nothing of the kind without the word
    stop = watchTips(window, { show: (tip) => says.push(tip), hide: () => says.push(null) })
    says = []
    expect(rest('input')).toBe(null)
  })
  it('is none where the app shows its own, or a menu is open', () => {
    lay('<div title="A row"><button data-own title="Close"><i></i></button><button id="menu" title="More" aria-haspopup="menu" aria-expanded="true"></button></div>')
    expect(rest('i')).toBe(null)
    expect(rest('#menu')).toBe(null)
    at('#menu').setAttribute('aria-expanded', 'false')
    go('div')
    vi.advanceTimersByTime(1000)
    expect(rest('#menu')).toBe('More')
  })
  it('by the keyboard is that of a key, not of each row that somebody passes', () => {
    lay('<button title="Attach"></button><a href="#a" title="/home/me/shop">shop</a><b tabindex="0" data-tip="/home/me/shop">shop</b>')
    const focus = (what) => {
      at(what).matches = (asked) => asked === ':focus-visible' || Element.prototype.matches.call(at(what), asked)
      at(what).focus()
      vi.advanceTimersByTime(400)
      return shown()
    }
    expect(focus('button')).toBe('Attach')
    expect(focus('a')).toBe(null)
    expect(focus('b')).toBe('/home/me/shop')
    at('b').blur()
    expect(shown()).toBe(null)
    lay('<div data-tip="How far one is from the next" data-tip-within><span>Spacing</span><b data-tip="Spacing"><input></b></div>')
    expect(focus('input')).toBe('How far one is from the next')
  })
})

it('its words are as wide as their longest line', () => {
  const words = document.createElement('span')
  Object.defineProperty(words, 'offsetWidth', { value: 300 })
  words.getBoundingClientRect = () => ({ width: 270 }) // the interface size is 90%
  const lines = vi.spyOn(document, 'createRange')
  const longest = (width) => lines.mockReturnValue({ selectNodeContents: () => {}, getBoundingClientRect: () => ({ width }) })
  longest(270)
  fit(words)
  expect(words.style.width).toBe('')
  longest(180)
  fit(words)
  expect(words.style.width).toBe('201px')
  lines.mockRestore()
})

it('what can be read is each line of it, in full, whatever stands between the letters', () => {
  const reads = (html, text) => {
    lay(`<div>${html}</div>`)
    return isRead(at('div'), text)
  }
  expect(reads('<b>opus</b><i>high</i>', 'opus:high')).toBe(true)
  expect(reads('Review passed', 'Passed')).toBe(true)
  expect(reads('<b>API docs</b> <i>2d</i>', 'API docs\npython -m pytest')).toBe(false)
  expect(reads('<b data-cut style="overflow: hidden">API docs</b>', 'API docs')).toBe(false)
  expect(reads('<b data-cut>API docs</b>', 'API docs')).toBe(true) // it goes over its edge, where all can see it
  expect(reads('<b>5</b>', '−')).toBe(false)
  expect(reads('<b>−</b>', '−')).toBe(true)
  lay('<div><b>API docs</b></div>')
  at('b').checkVisibility = () => false
  expect(isRead(at('div'), 'API docs')).toBe(false)
  lay('<div><b>API docs</b></div>')
  Object.defineProperties(at('b'), { clientWidth: { value: 1 }, clientHeight: { value: 1 } }) // for a screen reader
  expect(isRead(at('div'), 'API docs')).toBe(false)
})
