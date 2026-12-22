// The words of an element, as its file has them and as they are typed, and written where they stand on the canvas.
import { afterEach, describe, expect, it } from 'vitest'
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

  // write opens the words of the element with this id, and gives what a test does with them.
  async function write(id, body = '<p id="lead">Hello</p>\n    <p id="bag">Your <b>bag</b> today</p>') {
    const made = await studioOf({ home: [body, 'p { color: red; }\n'] })
    const { studio, board, project } = made
    const { view } = drawnFrame(board, 'home')
    const frame = board.frame('home')
    studio.canvas.viewOf = () => (view.draw(board, frame.file, { width: frame.width, height: frame.height, scheme: 'light' }), view)
    const canvas = { studio, el: document.createElement('div'), world: document.createElement('div'), hostOf: () => view.host }
    const page = board.page(frame.file)
    const key = made.key(id)
    editWords(canvas, { frame, key, view, page, node: page.node(key), file: frame.file })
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

  it('go with an element that an AI takes away', async () => {
    const { studio, el, theirs, text } = await write('bag')
    el.firstChild.data = 'My '
    await theirs((page) => page.replace(/\n +<p id="bag">.*<\/p>/, ''))
    expect(studio.editing).toBeNull()
    expect(await text()).not.toContain('bag')
  })
})
