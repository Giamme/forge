// The words of an element, as its file has them and as they are typed.
import { describe, expect, it } from 'vitest'
import { retext, squeeze, typed } from '../../../internal/extensions/builtin/design/doc/text.js'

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
