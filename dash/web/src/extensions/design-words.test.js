// The words of an element, as its file has them and as they are typed, and written where they stand on the canvas.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { retext, squeeze, typed } from '../../../internal/extensions/builtin/design/doc/text.js'
import { editWords } from '../../../internal/extensions/builtin/design/view/words.js'
import { drawnFrame, studioOf } from './drawn-frame.js'

const change = (source, now, edges) => {
  const edit = retext(source, now, edges)
  return edit && source.slice(0, edit.start) + edit.text + source.slice(edit.end)
}
const LINE = { first: true, last: true }

describe('the words of a file', () => {
  it('are read as the page shows them', () => {
    expect(squeeze('\n      Teas from\n      the harbour &amp; more\n    ', LINE).said).toBe('Teas from the harbour & more')
    expect(squeeze(' and\n ').said).toBe(' and ')
    expect(squeeze('12&nbsp;€', LINE).said).toBe('12\u00a0€')
    expect(squeeze('\n  ', LINE)).toEqual({ said: '', at: [3] })
  })

  it('change only where they say something else', () => {
    const source = '\n      Teas from\n      the harbour &amp; more\n    '
    expect(change(source, 'Teas from the harbour & more', LINE)).toBeNull()
    expect(change(source, 'Teas from the big harbour & more', LINE)).toBe('\n      Teas from\n      the big harbour &amp; more\n    ')
    expect(change(source, 'Teas from the harbour < more', LINE)).toBe('\n      Teas from\n      the harbour &lt; more\n    ')
    expect(change(source, 'Teas from the harbour & more.', LINE)).toBe('\n      Teas from\n      the harbour &amp; more.\n    ')
    expect(change(source, 'All teas from the harbour & more', LINE)).toBe('\n      All teas from\n      the harbour &amp; more\n    ')
    expect(change(source, 'Coffee', LINE)).toBe('\n      Coffee\n    ')
    expect(change('Add', '', LINE)).toBe('')
    expect(change('', 'Add', LINE)).toBe('Add')
  })

  it('are written so that a page reads them back', () => {
    expect(typed('a < b & c\u00a0d\ne')).toBe('a &lt; b &amp; c&nbsp;d<br />e')
  })
})

describe('words written on the canvas', () => {
  afterEach(() => document.body.replaceChildren())

  // write opens the words of the element with this id, as a press at does, and gives what a test does with them.
  async function write(id, body = '<p id="lead">Hello</p>\n    <p id="bag">Your <b>bag</b> today</p>', at = null) {
    const made = await studioOf({ home: [body, 'p { color: red; }\n'] })
    const { studio, board, project } = made
    const { view } = drawnFrame(board, 'home')
    const frame = board.frame('home')
    studio.canvas.viewOf = () => (view.draw(board, frame.file, { width: frame.width, height: frame.height, scheme: 'light' }), view)
    const canvas = { studio, el: document.createElement('div'), world: document.createElement('div'), hostOf: () => view.host }
    const page = board.page(frame.file)
    const key = made.key(id)
    editWords(canvas, { frame, key, view, page, node: page.node(key), file: frame.file }, at)
    const el = view.el(key)
    // theirs is what an AI writes in the page meanwhile.
    const theirs = async (change) => {
      const path = `shop/${frame.file}`
      project.put(path, change(project.text(path)))
      await studio.follow()
      studio.canvas.viewOf('home')
    }
    return { ...made, el, theirs, text: made.text }
  }

  it('change the few that are others', async () => {
    const { studio, el, text } = await write('bag')
    el.lastChild.data = ' tomorrow'
    studio.editing.end(true)
    expect(await text()).toContain('<p id="bag">Your <b>bag</b> tomorrow</p>')
  })

  it('stay as they are typed while an AI changes the page, and go where they then belong', async () => {
    const { studio, el, theirs, text } = await write('bag')
    el.firstChild.data = 'My '
    await theirs((page) => page.replace('<p id="lead">Hello</p>', '<h1>Hello there, all of you</h1>\n    <p>More</p>').replace('id="bag"', 'id="bag" class="low"'))
    expect([el.textContent, el.isConnected, studio.editing !== null]).toEqual(['My bag today', true, true])
    el.lastChild.data = ' tomorrow'
    studio.editing.end(true)
    const page = await text()
    expect(page).toContain('<h1>Hello there, all of you</h1>\n    <p>More</p>\n')
    expect(page).toContain('<p id="bag" class="low">My <b>bag</b> tomorrow</p>')
    // The frame shows the file again, the element as an AI has it now.
    const now = studio.canvas.viewOf('home').root.querySelector('#bag')
    expect([now.textContent, now.className, now.getAttribute('style')]).toEqual(['My bag tomorrow', 'low', null])
  })

  it('stand where an AI wrote others in the same element', async () => {
    const { studio, el, theirs, text } = await write('bag')
    el.firstChild.data = 'My '
    await theirs((page) => page.replace('Your <b>bag</b> today', 'A long line about <i>bags</i>, and what to put in them'))
    expect(el.textContent).toBe('My bag today')
    studio.editing.end(true)
    expect(await text()).toContain('<p id="bag">My <b>bag</b> today</p>')
  })

  it('leave an AI’s when none were typed', async () => {
    const { studio, theirs, text } = await write('bag')
    await theirs((page) => page.replace('Your <b>bag</b> today', 'All in one'))
    studio.editing.end(true)
    expect(await text()).toContain('<p id="bag">All in one</p>')
  })

  const BUTTON = '<button id="buy">\n      <svg viewBox="0 0 9 9"><path d="M0 0h9" /></svg>\n      Add to\n      bag\n    </button>'

  it('are those beside the icon of a button', async () => {
    const { studio, el, text } = await write('buy', BUTTON)
    const words = el.querySelector('design-words')
    expect([words.textContent, el.querySelectorAll('svg').length]).toEqual(['Add to bag', 1])
    words.firstChild.data = 'Add to my bag'
    studio.editing.end(true)
    expect(await text()).toContain(BUTTON.replace('Add to\n      bag', 'Add to\n      my bag'))
    expect(studio.canvas.viewOf('home').root.querySelector('#buy').innerHTML).not.toContain('design-words')
  })

  it('have their spaces in a button too, which a browser would press with one', async () => {
    const wrote = []
    document.execCommand = (...how) => wrote.push(how)
    const space = (el) => {
      const event = new KeyboardEvent('keydown', { key: ' ', bubbles: true, cancelable: true })
      el.dispatchEvent(event)
      return event.defaultPrevented
    }
    const plain = await write('buy', '<button id="buy">Add</button>')
    const inside = await write('say', '<button><span id="say">Add</span></button>')
    const icon = await write('buy', BUTTON)
    expect([space(plain.el), space(inside.el), space(icon.el.querySelector('design-words'))]).toEqual([true, true, true])
    expect(wrote).toEqual(Array(3).fill(['insertText', false, ' ']))
    // Elsewhere the browser writes them itself.
    expect([space((await write('bag')).el), wrote.length]).toEqual([false, 3])
    delete document.execCommand
  })

  it('leave the icon alone when they are deleted, or written in bold', async () => {
    const one = await write('buy', BUTTON)
    one.el.querySelector('design-words').textContent = ''
    one.studio.editing.end(true)
    expect(await one.text()).toMatch(/<button id="buy">\s*<svg viewBox="0 0 9 9"><path d="M0 0h9" \/><\/svg>\s*<\/button>/)
    const two = await write('buy', BUTTON)
    two.el.querySelector('design-words').innerHTML = 'Add <b>now</b>'
    two.studio.editing.end(true)
    // Words in several faces are one thing of the button, beside the icon.
    expect(await two.text()).toContain('</svg>\n      <span>Add <b>now</b></span>\n    </button>')
    const three = await write('buy', BUTTON)
    three.el.querySelector('design-words').innerHTML = '<b>Add now</b>'
    three.studio.editing.end(true)
    expect(await three.text()).toContain('</svg>\n      <b>Add now</b>\n    </button>')
  })

  it('stay together in an element that puts what is in it in a row', async () => {
    const ROW = '<a id="buy" style="display: inline-flex">Go on</a>'
    const one = await write('buy', ROW)
    expect(one.el.querySelector('design-words').textContent).toBe('Go on')
    one.el.querySelector('design-words').innerHTML = '<b>Go</b> on'
    one.studio.editing.end(true)
    expect(await one.text()).toContain('<a id="buy" style="display: inline-flex"><span><b>Go</b> on</span></a>')
    const two = await write('buy', ROW)
    two.el.querySelector('design-words').textContent = 'Go there'
    two.studio.editing.end(true)
    expect(await two.text()).toContain('<a id="buy" style="display: inline-flex">Go there</a>')
    // Without any it is an empty text, as others are.
    const three = await write('buy', ROW)
    three.el.querySelector('design-words').textContent = ''
    three.studio.editing.end(true)
    expect(await three.text()).not.toContain('id="buy"')
  })

  it('keep what the browser says of their letters', async () => {
    const { studio, el, text } = await write('lead', '<h1 id="lead">Hello there</h1>')
    el.innerHTML = '<span style="font-weight: normal; font-family: serif">Hello</span> <strike>there</strike> <span style="font-size: 12px">you</span>'
    studio.editing.end(true)
    expect(await text()).toContain('<h1 id="lead"><span style="font-weight: normal">Hello</span> <s>there</s> you</h1>')
  })

  it('are those a press is on, where a box has some before and after another', async () => {
    const lines = { 'Loose before ': 10, ' and after': 90 }
    Range.prototype.getClientRects = function () {
      const top = lines[this.startContainer.data] ?? lines[this.toString()]
      return top === undefined ? [] : [{ left: 10, right: 90, top, bottom: top + 20 }]
    }
    try {
      const box = '<div id="box">Loose before <p>In it</p> and after</div>'
      const { studio, el, text } = await write('box', box, { clientX: 40, clientY: 95 })
      const words = el.querySelector('design-words')
      expect(words.textContent).toBe('and after')
      words.textContent = 'and later'
      studio.editing.end(true)
      expect(await text()).toContain('<div id="box">Loose before <p>In it</p> and later</div>')
      // Beside its words there are none to write.
      expect((await write('box', box, { clientX: 40, clientY: 55 })).studio.editing).toBeNull()
    } finally {
      delete Range.prototype.getClientRects
    }
  })

  it('have the caret where the press was, also where a browser does not know the letter there', async () => {
    const { caretPositionFromPoint } = document
    const caret = vi.spyOn(Selection.prototype, 'setBaseAndExtent').mockImplementation(() => {})
    const all = vi.spyOn(Selection.prototype, 'selectAllChildren').mockImplementation(() => {})
    const press = async (clientX, clientY) => {
      await write('bag', undefined, { clientX, clientY })
      return caret.mock.lastCall && [caret.mock.lastCall[0].data, caret.mock.lastCall[1]]
    }
    try {
      document.caretPositionFromPoint = () => null
      expect([await press(24, 5), all.mock.calls.length]).toEqual([undefined, 1])
      // As in the WebKit of macOS 15. Each letter is 10 px wide, and "today" stands in a second line.
      document.caretPositionFromPoint = undefined
      Range.prototype.getBoundingClientRect = function () {
        const { startContainer, startOffset } = this
        const left = 10 * startOffset + (startContainer.data === 'bag' ? 50 : 0)
        const top = startContainer.data === ' today' ? 30 : 0
        return { left, right: left + 10, top, bottom: top + 20 }
      }
      expect(await press(24, 5)).toEqual(['Your ', 2])
      expect(await press(27, 5)).toEqual(['Your ', 3])
      expect(await press(62, 5)).toEqual(['bag', 1])
      expect(await press(300, 24)).toEqual(['bag', 3]) // between the lines, and nearer to the first
      expect(await press(300, 60)).toEqual([' today', 6])
      expect(all).toHaveBeenCalledOnce()
    } finally {
      document.caretPositionFromPoint = caretPositionFromPoint
      delete Range.prototype.getBoundingClientRect
      vi.restoreAllMocks()
    }
  })

  it('go with an element that an AI takes away', async () => {
    const { studio, el, theirs, text } = await write('bag')
    el.firstChild.data = 'My '
    await theirs((page) => page.replace(/\n +<p id="bag">.*<\/p>/, ''))
    expect(studio.editing).toBeNull()
    expect(await text()).not.toContain('bag')
  })
})
