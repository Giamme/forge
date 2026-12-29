// The SVG studio's hand on what a drawing shows more than once, and on what is animated: the others stay where they are,
// and an animation goes on from where its element is now.
import { describe, expect, it } from 'vitest'
import { Draft, Drawing } from '../../../internal/extensions/builtin/svg/doc/drawing.js'
import * as edit from '../../../internal/extensions/builtin/svg/doc/edit.js'
import { boxOf } from '../../../internal/extensions/builtin/svg/doc/measure.js'
import { stylesOf } from '../../../internal/extensions/builtin/svg/doc/style.js'
import { drawnKids, kindOf } from '../../../internal/extensions/builtin/svg/doc/measure.js'
import { attr } from '../../../internal/extensions/builtin/svg/doc/xml.js'

const HEAD = '<svg viewBox="0 0 24 24">'
const of = (inside) => new Draft(new Drawing(`${HEAD}${inside}</svg>`))
const inside = (draft) => draft.drawing.text.slice(HEAD.length, -6)
const key = (draft, id) => draft.drawing.byId(id).key
const box = (draft, node) => {
  const found = boxOf(draft.drawing, typeof node === 'string' ? draft.drawing.byId(node) : node)
  return found && [found.x, found.y, found.width, found.height].map((v) => Math.round(v * 100) / 100)
}
const uses = (draft) => [...draft.drawing.elements.values()].filter((node) => kindOf(node) === 'use')
// after does one thing to the elements of some ids and answers what the file says.
const after = (text, work, ids) => {
  const draft = of(text)
  work(draft, ids.map((id) => key(draft, id)))
  return inside(draft)
}

const PAIR = '<rect id="a" x="2" y="2" width="4" height="4"/><use href="#a" x="10"/>'

describe('an element that is shown again elsewhere', () => {
  it('goes somewhere else alone: what moves it is said around it, once', () => {
    const draft = of(PAIR)
    edit.move(draft, [key(draft, 'a')], 3, 1)
    expect(inside(draft)).toBe('<g transform="translate(3 1)"><rect id="a" x="2" y="2" width="4" height="4"/></g><use href="#a" x="10"/>')
    expect(box(draft, uses(draft)[0])).toEqual([12, 2, 4, 4])
    edit.move(draft, [key(draft, 'a')], 1, 0)
    expect(inside(draft)).toContain('<g transform="translate(4 1)"><rect')
    edit.move(draft, [key(draft, 'a')], -4, -1)
    expect(inside(draft)).toContain('<g><rect')
  })

  it('is sized, turned, flipped and aligned alone', () => {
    const alone = (work, now) => {
      const draft = of(PAIR)
      work(draft, [key(draft, 'a')])
      expect(box(draft, 'a')).toEqual(now)
      expect(box(draft, uses(draft)[0])).toEqual([12, 2, 4, 4])
    }
    alone((draft, keys) => edit.resize(draft, keys, { x: 2, y: 2, width: 4, height: 4 }, { x: 2, y: 2, width: 8, height: 2 }), [2, 2, 8, 2])
    alone((draft, [one]) => edit.reshape(draft, one, { x: 2, y: 2, width: 4, height: 4 }, { x: 2, y: 2, width: 8, height: 2 }), [2, 2, 8, 2])
    alone((draft, keys) => edit.turn(draft, keys, 90, [2, 2]), [-2, 2, 4, 4])
    alone((draft, keys) => edit.flip(draft, keys, 'x'), [2, 2, 4, 4])
    alone((draft, keys) => edit.align(draft, keys, 'right'), [20, 2, 4, 4])
  })

  it('stands in another group alone, and its copy too', () => {
    const draft = of(`<g id="g" transform="scale(2)"/>${PAIR}`)
    edit.moveInto(draft, [key(draft, 'a')], key(draft, 'g'))
    expect(box(draft, 'a')).toEqual([2, 2, 4, 4])
    expect(box(draft, uses(draft)[0])).toEqual([12, 2, 4, 4])
    expect(kindOf(draft.drawing.byId('a').parent.parent)).toBe('g')
  })

  it('goes on being there for the others once it is deleted', () => {
    expect(after(PAIR, edit.remove, ['a'])).toBe('<defs><rect id="a" x="2" y="2" width="4" height="4"/></defs><use href="#a" x="10"/>')
    // With its copies it goes for good, and so does one that only it draws.
    expect(after(PAIR.replace('<use', '<use id="b"'), edit.remove, ['a', 'b'])).toBe('')
    expect(after(`<g id="g">${PAIR}</g>`, edit.remove, ['g'])).toBe('')
    // Words that go along a path need it as well.
    expect(after('<path id="way" d="M2 9h20"/><text><textPath href="#way">On it</textPath></text>', edit.remove, ['way'])).toBe('<defs><path id="way" d="M2 9h20"/></defs><text><textPath href="#way">On it</textPath></text>')
  })

  it('leaves a clip where it is when it is moved inside of it', () => {
    const cut = `<clipPath id="c"><path d="M0 0h9v9H0z"/></clipPath><g id="g" clip-path="url(#c)">${PAIR.split('<use')[0]}</g><use href="#a" x="10"/>`
    const draft = of(cut)
    edit.move(draft, [key(draft, 'a')], 3, 0)
    expect(attr(draft.drawing.byId('g'), 'transform')).toBeUndefined()
    expect(box(draft, 'a')).toEqual([5, 2, 4, 4])
  })
})

describe('an animated element', () => {
  const SPIN = '<path id="a" d="M12 2v6"><animateTransform attributeName="transform" type="rotate" from="0 12 12" to="360 12 12" dur="1s"/></path>'

  it('takes its animation along', () => {
    expect(after(SPIN, (draft, keys) => edit.move(draft, keys, 4, 0), ['a'])).toBe(`<g transform="translate(4)">${SPIN}</g>`)
    expect(after('<circle id="a" cx="4" cy="4" r="2"><animate attributeName="cx" values="4;20;4" dur="2s"/></circle>', (draft, keys) => edit.move(draft, keys, 0, 5), ['a'])).toMatch(/^<g transform="translate\(0 5\)"><circle id="a" cx="4" cy="4"/)
    expect(after('<style>@keyframes spin{to{transform:rotate(1turn)}}#a{animation:spin 1s linear infinite;transform-origin:12px 12px}</style><path id="a" d="M12 2v6"/>', (draft, keys) => edit.move(draft, keys, 4, 0), ['a'])).toContain('<g transform="translate(4)"><path id="a" d="M12 2v6"/></g>')
  })

  it('moves in its own numbers where only its paint changes with time', () => {
    expect(after('<circle id="a" cx="4" cy="4" r="2"><animate attributeName="opacity" values="1;0;1" dur="2s"/></circle>', (draft, keys) => edit.move(draft, keys, 1, 0), ['a'])).toMatch(/^<circle id="a" cx="5"/)
  })

  it('stays in the group that is animated', () => {
    const text = '<g id="g" transform="translate(2 2)"><path d="M0 0h4"/><path d="M0 4h4"/><animate attributeName="opacity" values="0;1" dur="1s"/></g>'
    expect(after(text, edit.ungroup, ['g'])).toBe(text)
  })
})

describe('taking a group apart', () => {
  it('leaves what is drawn again with what it says itself', () => {
    const draft = of('<g id="g" fill="red" transform="translate(1 0)"><rect id="a" width="4" height="4"/><path d="M0 9h4v4H0z"/></g><use href="#a" y="16" fill="blue"/>')
    edit.ungroup(draft, [key(draft, 'g')])
    const styles = stylesOf(draft.drawing)
    expect(styles.get(draft.drawing.byId('a'), 'fill')).toBe('red')
    expect(attr(draft.drawing.byId('a'), 'fill')).toBeUndefined() // or the blue one would be red
    expect(inside(draft)).toBe('<g fill="red" transform="translate(1)"><rect id="a" width="4" height="4"/></g><path d="M1 9h4v4h-4z" fill="red"/><use href="#a" y="16" fill="blue"/>'.replace('M1 9h4v4h-4z', /<path d="([^"]+)"/.exec(inside(draft))[1]))
    expect(box(draft, drawnKids(draft.drawing.root)[1])).toEqual([1, 9, 4, 4])
  })

  it('leaves a copy of the group for those who draw it', () => {
    const draft = of('<g id="g" transform="translate(1 1)"><path id="p" d="M0 0h4v4H0z"/><path d="M0 9h4v4H0z"/></g><use href="#g" x="10"/>')
    edit.ungroup(draft, [key(draft, 'g')])
    expect(box(draft, uses(draft)[0])).toEqual([11, 1, 4, 13])
    expect(drawnKids(draft.drawing.root).map((node) => box(draft, node))).toEqual([[1, 1, 4, 4], [1, 10, 4, 4], [11, 1, 4, 13]])
    // No id is there twice.
    const ids = [...draft.drawing.text.matchAll(/\sid="([^"]+)"/g)].map(([, id]) => id)
    expect(new Set(ids).size).toBe(ids.length)
  })

  it('keeps a clip where it cut', () => {
    const clip = '<clipPath id="c"><path d="M0 0h3v3H0z"/></clipPath>'
    // The clip counts in the group's units, so it is sized with its elements.
    expect(after(`${clip}<g id="g" clip-path="url(#c)" transform="scale(4)"><path d="M0 0h9v9H0z"/></g>`, edit.ungroup, ['g'])).toBe(`${clip}<path d="M0 0h9v9H0z" clip-path="url(#c)" transform="scale(4)"/>`)
    // One that stands elsewhere than the group, or is cut itself, keeps a group for it.
    for (const kid of ['<path d="M0 0h9v9H0z" transform="translate(1 1)"/>', '<use href="#c" x="2"/>', '<path d="M0 0h9v9H0z" clip-path="url(#c)"/>']) expect(after(`${clip}<g id="g" clip-path="url(#c)">${kid}</g>`, edit.ungroup, ['g'])).toBe(`${clip}<g clip-path="url(#c)">${kid}</g>`)
  })

  it('drops what the group was called', () => {
    expect(after('<g id="g"><title>Eyes</title><path d="M1 1h4"/><path d="M9 1h4"/></g>', edit.ungroup, ['g'])).toBe('<path d="M1 1h4"/><path d="M9 1h4"/>')
  })

  it('sizes dashes with where they begin, and the room between letters', () => {
    const [ring, word] = ['<circle r="5" stroke="red" stroke-dasharray="1 2" stroke-dashoffset=".5"/>', '<text x="1" y="2" letter-spacing=".5" font-size="4">a</text>']
    const said = after(`<g id="g" transform="scale(2)">${ring}${word}</g>`, edit.ungroup, ['g'])
    expect(said).toContain('stroke-dasharray="2 4" stroke-dashoffset="1"')
    expect(said).toContain('<text x="2" y="4" letter-spacing="1" font-size="8">')
  })
})

describe('making a copy an element of its own', () => {
  const detached = (text, id = 'u') => {
    const draft = of(text)
    const was = box(draft, id)
    const keys = edit.detach(draft, [key(draft, id)])
    expect(uses(draft)).toEqual([])
    expect(box(draft, draft.get(keys[0]))).toEqual(was)
    return { draft, keys, text: inside(draft) }
  }

  it('brings its original where the copy was, with what the copy said', () => {
    const { draft, keys, text } = detached('<rect id="a" x="2" y="2" width="4" height="4"/><use id="u" href="#a" x="10" fill="red"/>')
    expect(text).toBe('<rect id="a" x="2" y="2" width="4" height="4"/><rect id="u" x="12" y="2" width="4" height="4" fill="red"/>')
    expect(keys).toEqual([draft.drawing.byId('u').key])
    // It follows its original no more.
    edit.move(draft, [key(draft, 'a')], 5, 5)
    expect(box(draft, 'u')).toEqual([12, 2, 4, 4])
  })

  it('does the same with a group, a turned copy and a symbol', () => {
    expect(detached('<g id="g"><path id="p" d="M0 0h4v4H0z"/><path d="M0 9h4v4H0z"/></g><use id="u" href="#g" transform="translate(9 0)"/>').text).toMatch(/<g id="u" transform="translate\(9\)">/)
    expect(detached('<path id="p" d="M0 0h4v2H0z"/><use id="u" href="#p" transform="rotate(30 2 1)"/>').text).toContain('transform="rotate(30 2 1)"')
    expect(detached('<symbol id="s" viewBox="0 0 10 10"><path d="M1 1h8v8H1z"/></symbol><use id="u" href="#s" x="4" y="4" width="20" height="20"/>').text).toContain('<path d="M6 6h16v16H6z" id="u"/>')
  })

  it('keeps a symbol cut by its view', () => {
    const draft = of('<symbol id="s" viewBox="0 0 10 10"><path d="M-5 -5h20v20h-20z"/></symbol><use id="u" href="#s" x="4" y="4" width="10" height="10"/>')
    edit.detach(draft, [key(draft, 'u')])
    expect(inside(draft)).toMatch(/<svg[^>]* width="10" height="10"[^>]* viewBox="0 0 10 10"/)
  })

  it('says so where its original is not in the drawing', () => {
    expect(() => after('<use id="u" href="other.svg#a"/>', edit.detach, ['u'])).toThrow('What it is a copy of is not in this drawing')
  })
})

describe('a path taken apart', () => {
  const parts = (text) => {
    const draft = of(text)
    return { keys: edit.breakUp(draft, key(draft, 'a')), draft, text: inside(draft) }
  }

  it('leaves together what cuts each other', () => {
    // Two rings across each other: where both are, evenodd leaves a hole.
    expect(parts('<path id="a" fill-rule="evenodd" d="M2 2h8v8H2zM6 6h8v8H6z"/>').keys).toHaveLength(1)
    expect(parts('<path id="a" d="M2 2h8v8H2zM6 6h8v8H6z"/>').keys).toHaveLength(2)
    expect(parts('<path id="a" stroke="red" d="M2 2h8v8H2zM6 6h8v8H6z"/>').keys).toHaveLength(1)
  })

  it('is a group of its parts where others draw it again', () => {
    const { draft, text } = parts('<path id="a" d="M2 2h4v4H2zM12 2h4v4h-4z"/><use href="#a" y="9"/>')
    expect(text).toBe('<g id="a"><path d="M2 2h4v4H2z"/><path d="M12 2h4v4h-4z"/></g><use href="#a" y="9"/>')
    expect(box(draft, uses(draft)[0])).toEqual([2, 11, 14, 4])
  })

  it('goes on having one gradient over all its parts', () => {
    const shade = (more = '') => `<linearGradient id="g"${more}><stop stop-color="red"/><stop offset="1" stop-color="blue"/></linearGradient>`
    const { text } = parts(`${shade()}<path id="a" fill="url(#g)" d="M2 2h4v4H2zM12 2h4v4h-4z"/>`)
    expect(text).toContain('<linearGradient id="g-2" href="#g" x1="2" y1="2" x2="16" y2="2" gradientUnits="userSpaceOnUse"/>')
    expect(text.match(/fill="url\(#g-2\)"/g)).toHaveLength(2)
    // One that goes aslant is stretched with the box, and one that stands where it stands already does.
    expect(parts(`${shade(' y2="1"')}<path id="a" fill="url(#g)" d="M2 2h4v4H2zM12 2h4v4h-4z"/>`).text).toContain('gradientTransform="translate(2 2) scale(14 4)"')
    expect(parts(`${shade(' x2="9" gradientUnits="userSpaceOnUse"')}<path id="a" fill="url(#g)" d="M2 2h4v4H2zM12 2h4v4h-4z"/>`).text).not.toContain('g-2')
  })
})

describe('numbers', () => {
  it('has as many decimals as what is made smaller needs', () => {
    const draft = of('<path id="a" d="M3.3 4.1c2 1 4 3 7 7"/>')
    const was = draft.drawing.text
    const [small, large] = [{ x: 0, y: 0, width: 24, height: 24 }, { x: 0, y: 0, width: 0.24, height: 0.24 }]
    edit.resize(draft, [key(draft, 'a')], small, large)
    edit.resize(draft, [key(draft, 'a')], large, small)
    const numbers = (text) => text.match(/ d="([^"]+)"/)[1].match(/-?(\d+\.?\d*|\.\d+)/g).map(Number)
    numbers(draft.drawing.text).forEach((n, i) => expect(n).toBeCloseTo(numbers(was)[i], 1))
  })

  it('leaves something far off where it is when its size is rounded', () => {
    const draft = of('<path id="a" fill="url(#g)" transform="translate(-21301.3 3579.9) scale(.50255)" d="M42400 -7120h9v9h-9z"/><linearGradient id="g" gradientUnits="userSpaceOnUse"/>')
    const [x, y, width, height] = box(draft, 'a')
    edit.move(draft, [key(draft, 'a')], 2, 3)
    box(draft, 'a').forEach((v, i) => expect(v).toBeCloseTo([x + 2, y + 3, width, height][i], 1))
  })

  it('flips a gradient, and dashes, with their shape', () => {
    const flipped = (text) => after(text, (draft, keys) => edit.flip(draft, keys, 'x'), ['a'])
    expect(flipped('<linearGradient id="g"/><rect id="a" x="2" width="4" height="4" fill="url(#g)"/>')).toContain('transform="translate(8) scale(-1 1)"')
    expect(flipped('<circle id="a" cx="8" cy="8" r="4" stroke="red" stroke-dasharray="4 30"/>')).toContain('scale(-1 1)')
    expect(flipped('<circle id="a" cx="8" cy="8" r="4" stroke="red"/>')).toBe('<circle id="a" cx="8" cy="8" r="4" stroke="red"/>')
  })
})

describe('what is pasted', () => {
  it('has no id that it holds itself already', () => {
    const draft = of('<path id="a" d="M0 0h1"/>')
    edit.add(draft, '<g id="a"><path id="a-2" d="M0 0h2"/></g>')
    const ids = [...draft.drawing.text.matchAll(/\sid="([^"]+)"/g)].map(([, id]) => id)
    expect(ids).toEqual(['a', 'a-3', 'a-2'])
  })
})
