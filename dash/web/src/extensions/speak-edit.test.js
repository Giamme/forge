// @vitest-environment jsdom
import { describe, expect, it } from 'vitest'
import { carry, join, move, paste, remove, split, typed, write } from '../../../extensions/speak/doc/edit.js'
import { follow, read, write as file } from '../../../extensions/speak/doc/script.js'
import { changed, letterAt, mark, marked, put, rangeOf, shown } from '../../../extensions/speak/view/text.js'

const script = (text = 'Amy: One two.\n\n[pause 2]\n\nOwen: Three.\n\n## End\n\nFour.\n') => read(text)
const ids = ({ items }) => items.map(({ id }) => id)
const texts = ({ items }) => items.map(({ kind, text, who }) => (kind === 'line' ? `${who}: ${text}` : `${kind} ${text}`))

describe('the lines of a script', () => {
  it('are split and joined where the hands are', () => {
    const own = script()
    const [one] = ids(own)
    const to = split(own, one, 4)
    expect([texts(own).slice(0, 2), to]).toEqual([['Amy: One', 'Amy: two.'], { id: own.items[1].id, at: 0 }])
    // The silence comes after the last words, wherever they are.
    expect(own.items.map(({ pause }) => pause)).toEqual([null, 2, null, undefined, null])
    expect(join(own, to.id)).toEqual({ id: one, at: 3 })
    expect(file(own)).toBe(file(script()))
  })

  it('get an empty one beside them at either end', () => {
    const own = script('Amy: One.\n\nOwen: Two.\n')
    const [one, two] = ids(own)
    expect(split(own, one, 4)).toEqual({ id: own.items[1].id, at: 0 })
    expect(split(own, two, 0)).toEqual({ id: two, at: 0 })
    expect(texts(own)).toEqual(['Amy: One.', 'Amy: ', 'Owen: ', 'Owen: Two.'])
    // An empty one goes with one press, and the hands to where one goes on.
    expect(join(own, own.items[2].id)).toEqual({ id: own.items[1].id, at: 0 })
    expect(join(own, two)).toEqual({ id: two, at: 0 })
    expect(texts(own)).toEqual(['Amy: One.', 'Owen: Two.'])
    expect(file(own)).toBe('Amy: One.\n\nOwen: Two.\n')
  })

  it('leave a part’s name alone, which becomes a line itself first', () => {
    const own = script()
    const [, , part, four] = ids(own)
    expect(join(own, four)).toEqual({ id: part, at: 3 })
    expect(texts(own)).toHaveLength(4)
    join(own, part)
    expect(texts(own)[2]).toBe('Owen: End')
    expect(join(own, ids(own)[0])).toEqual({ id: ids(own)[0], at: 0 })
  })

  it('move together, and go', () => {
    const own = script('Amy: 1\n\n2\n\n3\n\n4\n')
    const [a, b, c, d] = ids(own)
    expect([move(own, [b, c], -1), ids(own)]).toEqual([true, [b, c, a, d]])
    expect([move(own, [b, c], -1), ids(own)]).toEqual([false, [b, c, a, d]])
    expect([move(own, [a, d], 1), move(own, [b], 1), ids(own)]).toEqual([false, true, [c, b, a, d]])
    carry(own, [d, c], b)
    expect(ids(own)).toEqual([c, d, b, a])
    carry(own, [c], null)
    expect(ids(own)).toEqual([d, b, a, c])
    expect(remove(own, [b, a])).toEqual({ id: c, at: 0 })
    remove(own, [d, c])
    expect(texts(own)).toEqual(['Amy: '])
  })
})

describe('what is typed as it stands in the file', () => {
  const after = (text, before = 'Amy: One.\n\nTwo.\n') => {
    const own = script(before)
    const { id, text: was } = own.items[1]
    write(own, id, 0, was.length, text)
    return [typed(own, id), texts(own), own.items[0].pause]
  }

  it('begins a part, says who speaks, and how long it is silent', () => {
    expect(after('## The end')).toEqual([3, ['Amy: One.', 'part The end'], null])
    expect(after('owen: Hello')).toEqual([6, ['Amy: One.', 'Owen: Hello'], null])
    expect(after('Owen: ')).toEqual([6, ['Amy: One.', 'Owen: '], null])
    expect(after('[pause 1.5]')).toEqual([11, ['Amy: One.', 'Amy: '], 1.5])
  })

  it('is a text like another otherwise', () => {
    for (const text of ['Note: this', 'Owen:', '#1 of them', '[pause', 'Amy: is her name']) expect(after(text)).toEqual([null, ['Amy: One.', `Amy: ${text}`], null])
  })

  it('have the silence come after what was said last, also where a part begins', () => {
    const own = script('Amy: One.\n\n## End\n\n[pause 3\n')
    own.items[2].text = '[pause 3]'
    expect(typed(own, own.items[2].id)).toBe(9)
    expect(own.items.map(({ pause }) => pause)).toEqual([3, undefined, null])
  })
})

describe('what is pasted', () => {
  it('is words in a line, or lines of their own', () => {
    const own = script('Amy: One two.\n')
    const [one] = ids(own)
    expect(paste(own, one, 4, 7, 'and only\n')).toEqual({ id: one, at: 12 })
    expect(texts(own)).toEqual(['Amy: One and only.'])
    const { id, at } = paste(own, one, 4, 4, 'more.\n\nAnd more.')
    expect(texts(own)).toEqual(['Amy: One', 'Amy: more.', 'Amy: And more. and only.'])
    expect([id, at]).toEqual([own.items[2].id, 9])
  })

  it('brings the people of a dialogue, and the parts of a text', () => {
    const own = script('Amy: \\.\n')
    write(own, own.items[0].id, 0, 2, '')
    paste(own, own.items[0].id, 0, 0, 'Ada: Hello.\nBen: Hi.\nAda: Bye.')
    expect(texts(own)).toEqual(['Ada: Hello.', 'Ben: Hi.', 'Ada: Bye.'])
    expect(Object.keys(own.cast)).toEqual(['Ada', 'Ben'])
    paste(own, own.items[2].id, 4, 4, '## Two\n\nBen: So\nit goes.\n\n[pause 3]\n\nOn.')
    expect(texts(own).slice(2)).toEqual(['Ada: Bye.', 'part Two', 'Ben: So\nit goes.', 'Ben: On.'])
    expect(own.items[4].pause).toBe(3)
  })

  it('gives each of its people a voice that nobody has yet', () => {
    const own = script('Amy: One.\n\nOwen: Two.\n')
    paste(own, own.items[1].id, 4, 4, 'Ada: Hello.\nBen: Hi.')
    const voices = Object.values(own.cast)
    expect(Object.keys(own.cast)).toEqual(['Ada', 'Ben'])
    expect(new Set([...voices, 'Amy', 'Owen']).size).toBe(4)
  })
})

describe('a text that is written in place', () => {
  const field = (text = '') => {
    const el = document.createElement('div')
    el.tabIndex = 0
    el.append(...text.split('|'))
    document.body.replaceChildren(el)
    return el
  }

  it('says what became of it, letter for letter', () => {
    expect(changed('one two', 'one, two')).toEqual({ from: 3, to: 3, text: ',' })
    expect(changed('aaa', 'aa')).toEqual({ from: 2, to: 3, text: '' })
    expect(changed('one', 'one')).toEqual({ from: 3, to: 3, text: '' })
    expect(shown('a\nb')).toBe('a b')
  })

  it('knows the letter at a point, by either of the two names that browsers have for that', () => {
    const el = field('One |two| three')
    const { caretPositionFromPoint, caretRangeFromPoint } = document
    const point = { clientX: 40, clientY: 10 }
    const spot = (node, offset) => {
      const range = document.createRange()
      range.setStart(node, offset)
      document.caretPositionFromPoint = () => ({ offsetNode: node, offset })
      document.caretRangeFromPoint = () => range
    }
    try {
      spot(el.childNodes[1], 2)
      expect(letterAt(el, point)).toBe(6)
      document.caretPositionFromPoint = undefined // as in the WebKit of macOS 15
      expect(letterAt(el, point)).toBe(6)
      document.caretRangeFromPoint = () => null
      expect(letterAt(el, point)).toBeNull()
      spot(document.body, 0)
      expect(letterAt(el, point)).toBeNull()
    } finally {
      Object.assign(document, { caretPositionFromPoint, caretRangeFromPoint })
    }
  })

  it('knows where the hands are, over several pieces, and leaves them there', () => {
    const el = field('One |two| three')
    mark(el, 2, 9)
    expect([marked(el), rangeOf(el, 4, 7).toString()]).toEqual([{ from: 2, to: 9 }, 'two'])
    put(el, 'One tw')
    expect(marked(el)).toEqual({ from: 2, to: 6 })
    const { firstChild } = el
    put(el, 'One tw')
    expect(el.firstChild).toBe(firstChild)
    expect(marked(document.body.appendChild(document.createElement('p')))).toBeNull()
  })
})

describe('what somebody else changed meanwhile', () => {
  it('leaves the space that was just typed', () => {
    const own = script('Amy: One.\n\nTwo.\n')
    own.items[0].text = 'One. '
    const next = follow(own, 'Amy: One.\n\nTwo and three.\n')
    expect([next.items[0].text, next.items[1].text, ids(next)]).toEqual(['One. ', 'Two and three.', ids(own)])
  })

  it('keeps a line that went elsewhere the line that it was', () => {
    const own = script('Amy: One.\n\nTwo.\n\nOwen: Three.\n')
    const [one, two, three] = ids(own)
    const next = follow(own, 'Owen: Three.\n\nAmy: One.\n\nTwo.\n')
    expect([texts(next), ids(next)]).toEqual([['Owen: Three.', 'Amy: One.', 'Amy: Two.'], [three, one, two]])
  })
})
