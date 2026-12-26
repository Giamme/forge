// The SVG studio's hand on a drawing: what is moved, sized, turned, grouped and joined, and how the file then says it.
import { describe, expect, it } from 'vitest'
import { Draft, Drawing } from '../../../internal/extensions/builtin/svg/doc/drawing.js'
import * as edit from '../../../internal/extensions/builtin/svg/doc/edit.js'
import { boxOf } from '../../../internal/extensions/builtin/svg/doc/measure.js'
import { stylesOf } from '../../../internal/extensions/builtin/svg/doc/style.js'
import { attr } from '../../../internal/extensions/builtin/svg/doc/xml.js'

const HEAD = '<svg viewBox="0 0 24 24">'
const of = (inside, head = HEAD) => new Draft(new Drawing(`${head}${inside}</svg>`))
const inside = (draft, head = HEAD) => {
  expect(draft.drawing.text.startsWith(head), draft.drawing.text).toBe(true)
  return draft.drawing.text.slice(head.length, -6)
}
const key = (draft, id) => draft.drawing.byId(id).key
const round = (box) => box && Object.fromEntries(Object.entries(box).map(([name, v]) => [name, Math.round(v * 100) / 100]))
const box = (draft, id) => round(boxOf(draft.drawing, draft.drawing.byId(id)))
const all = (draft) => [...draft.drawing.elements.keys()].slice(1)
// after does one thing to the elements of some ids, all of them when none is named, and answers what the file says.
const after = (text, work, ids = null) => {
  const draft = of(text)
  work(draft, ids ? ids.map((id) => key(draft, id)) : all(draft))
  return inside(draft)
}

describe('moving', () => {
  it('writes a shape’s own numbers', () => {
    const by = (draft, keys) => edit.move(draft, keys, 2, -1)
    expect(after('<rect x="1" y="1" width="3" height="4"/>', by)).toBe('<rect x="3" width="3" height="4" y="0"/>'.replace(' width="3" height="4" y="0"', ' y="0" width="3" height="4"'))
    expect(after('<circle cx="5" cy="6" r="2"/>', by)).toBe('<circle cx="7" cy="5" r="2"/>')
    expect(after('<rect width="3" height="4"/>', by)).toBe('<rect width="3" height="4" x="2" y="-1"/>')
    expect(after('<line x1="1" y1="2" x2="3" y2="4"/>', by)).toBe('<line x1="3" y1="1" x2="5" y2="3"/>')
    expect(after('<polygon points="1 2 3 4, 5 6"/>', by)).toBe('<polygon points="3,1 5,3 7,5"/>')
    // The path says its lines from where it is: only its start moves.
    expect(after('<path d="M3 10l9-7 9 7v11H3z"/>', by)).toBe('<path d="M5 9l9-7 9 7v11H5z"/>')
    expect(after('<text x="4" y="9">Hi <tspan x="4" dy="8">you</tspan></text>', (draft) => edit.move(draft, [all(draft)[0]], 2, -1))).toBe('<text x="6" y="8">Hi <tspan x="6" dy="8">you</tspan></text>')
  })

  it('writes a transform where numbers cannot say it', () => {
    const by = (draft, keys) => edit.move(draft, keys.slice(0, 1), 2, 1)
    expect(after('<g><path d="M0 0h1"/></g>', by)).toBe('<g transform="translate(2 1)"><path d="M0 0h1"/></g>')
    expect(after('<g transform="translate(-2 -1)"><path d="M0 0h1"/></g>', by)).toBe('<g><path d="M0 0h1"/></g>')
    // A clip path stays where it is: the shape takes it along.
    expect(after('<rect id="a" width="4" height="4" clip-path="url(#c)"/><clipPath id="c"><rect width="2" height="2"/></clipPath>', by, ['a'])).toContain('<rect id="a" width="4" height="4" clip-path="url(#c)" transform="translate(2 1)"/>')
  })

  it('goes through the groups around it', () => {
    const draft = of('<g transform="scale(2)"><g transform="rotate(90)"><path id="a" d="M1 1h2"/></g></g>')
    edit.move(draft, [key(draft, 'a')], 4, 2)
    expect(inside(draft)).toBe('<g transform="scale(2)"><g transform="rotate(90)"><path id="a" d="M2 -1h2"/></g></g>')
  })

  it('has a turned shape turn about its new place', () => {
    const draft = of('<rect id="a" x="4" y="4" width="8" height="8" transform="rotate(45 8 8)"/>')
    edit.move(draft, [key(draft, 'a')], 3, 1)
    expect(inside(draft)).toBe('<rect id="a" x="7" y="5" width="8" height="8" transform="rotate(45 11 9)"/>')
  })

  it('moves a group once when what is in it is picked too', () => {
    expect(after('<g><path d="M0 0h1"/></g>', (draft, keys) => edit.move(draft, keys, 1, 0))).toBe('<g transform="translate(1)"><path d="M0 0h1"/></g>')
  })
})

describe('sizing, turning and flipping', () => {
  const twice = { from: { x: 0, y: 0, width: 4, height: 4 }, to: { x: 0, y: 0, width: 8, height: 8 } }
  const grow = (how) => (draft, keys) => edit.resize(draft, keys, twice.from, twice.to, how)
  it('leaves strokes and corners as they are, or takes them along', () => {
    const text = '<rect x="1" y="1" width="2" height="2" rx=".5" stroke="red" stroke-width="2" stroke-dasharray="1 2"/>'
    expect(after(text, grow())).toBe('<rect x="2" y="2" width="4" height="4" rx=".5" stroke="red" stroke-width="2" stroke-dasharray="1 2"/>')
    expect(after(text, grow({ whole: true }))).toBe('<rect x="2" y="2" width="4" height="4" rx="1" stroke="red" stroke-width="4" stroke-dasharray="2 4"/>')
  })

  it('takes lines along where they are said: once for a group, but never beyond it', () => {
    const lines = '<g id="a"><path d="M0 0h4"/><path d="M0 2h4"/></g><path d="M0 4h4"/>'
    const whole = (text) => {
      const draft = of(`<g stroke="red" stroke-width="2">${text}</g>`)
      grow({ whole: true })(draft, [key(draft, 'a')])
      return inside(draft)
    }
    expect(whole(lines)).toBe('<g stroke="red" stroke-width="2"><g id="a" stroke-width="4"><path d="M0 0h8"/><path d="M0 4h8"/></g><path d="M0 4h4"/></g>')
    expect(whole('<g id="a" stroke-width="1"><path d="M0 0h4"/><path stroke-width="3" d="M0 2h4"/></g>')).toBe('<g stroke="red" stroke-width="2"><g id="a" stroke-width="2"><path d="M0 0h8"/><path stroke-width="6" d="M0 4h8"/></g></g>')
    // One that takes a transform for it brings its own line along.
    expect(whole('<g id="a"><path d="M0 0h4"/><use href="#b"/></g>')).toBe('<g stroke="red" stroke-width="2"><g id="a"><path d="M0 0h8" stroke-width="4"/><use href="#b" transform="scale(2)"/></g></g>')
  })

  it('sizes what is in a group', () => {
    expect(after('<g transform="translate(1 1)"><circle cx="1" cy="1" r="1"/><text y="2" font-size="2">a</text></g>', (draft, keys) => edit.resize(draft, keys.slice(0, 1), twice.from, twice.to))).toBe('<g transform="translate(1 1)"><circle cx="3" cy="3" r="2"/><text y="5" font-size="4" x="1">a</text></g>')
  })

  it('makes a circle that is stretched an ellipse', () => {
    expect(after('<circle cx="2" cy="2" r="2"/>', (draft, keys) => edit.resize(draft, keys, twice.from, { x: 0, y: 0, width: 8, height: 4 }))).toBe('<ellipse cx="4" cy="2" rx="4" ry="2"/>')
  })

  it('sizes a turned shape along its own sides', () => {
    const draft = of('<rect id="a" x="4" y="4" width="8" height="8" transform="rotate(45 8 8)"/>')
    edit.reshape(draft, key(draft, 'a'), { x: 4, y: 4, width: 8, height: 8 }, { x: 4, y: 4, width: 4, height: 8 })
    expect(inside(draft)).toBe('<rect id="a" x="4" y="4" width="4" height="8" transform="rotate(45 8 8)"/>')
  })

  it('keeps a turn as a turn, but a right angle', () => {
    expect(after('<rect x="2" y="4" width="8" height="4"/>', (draft, keys) => edit.turn(draft, keys, 30))).toBe('<rect x="2" y="4" width="8" height="4" transform="rotate(30 6 6)"/>')
    expect(after('<rect x="2" y="4" width="8" height="4"/>', (draft, keys) => edit.turn(draft, keys, 90))).toBe('<rect x="4" y="2" width="4" height="8"/>')
    expect(after('<rect x="2" y="4" width="8" height="4" transform="rotate(30 6 6)"/>', (draft, keys) => edit.turn(draft, keys, -30))).toBe('<rect x="2" y="4" width="8" height="4"/>')
  })

  it('flips paths in their numbers, and words by a transform', () => {
    expect(after('<path d="M2 2h4l-2 3z"/>', (draft, keys) => edit.flip(draft, keys, 'x'))).toBe('<path d="M6 2H2l2 3z"/>')
    expect(after('<image width="4" height="2" href="a.png"/>', (draft, keys) => edit.flip(draft, keys, 'x'))).toBe('<image width="4" height="2" href="a.png" transform="translate(4) scale(-1 1)"/>')
  })
})

describe('where things lie', () => {
  const three = '<rect id="a" width="2" height="2"/><rect id="b" x="5" y="6" width="4" height="4"/><rect id="c" x="18" y="1" width="2" height="8"/>'
  it('aligns them to each other, or one to the drawing', () => {
    const draft = of(three)
    edit.align(draft, all(draft), 'middle')
    expect(['a', 'b', 'c'].map((id) => box(draft, id).y)).toEqual([4, 3, 1])
    edit.align(draft, [key(draft, 'b')], 'center')
    expect(box(draft, 'b').x).toBe(10)
  })
  it('spreads them evenly', () => {
    const draft = of(three)
    edit.spread(draft, all(draft), 'x')
    expect(['a', 'b', 'c'].map((id) => box(draft, id).x)).toEqual([0, 8, 18])
  })
  it('puts one over or under the others', () => {
    const order = (to, id) => {
      const draft = of('<title>t</title><path id="a"/><path id="b"/><path id="c"/><path id="d"/>')
      edit.reorder(draft, [key(draft, id)], to)
      expect(draft.drawing.byId('a').key).toBe(draft.drawing.byId('a').key)
      return draft.drawing.root.kids.map((kid) => attr(kid, 'id') ?? '-').join('')
    }
    expect([order('front', 'b'), order('back', 'c'), order('up', 'b'), order('down', 'c'), order('up', 'd'), order('down', 'a')]).toEqual(['-acdb', '-cabd', '-acbd', '-acbd', '-abcd', '-abcd'])
  })
})

describe('groups', () => {
  it('keep how things look and where they lie', () => {
    const draft = of('<g id="old" fill="red" transform="translate(5 5)"><rect id="a" width="2" height="2"/></g><rect id="b" x="1" width="2" height="2"/>')
    const [a, b] = [box(draft, 'a'), box(draft, 'b')]
    const into = edit.group(draft, [key(draft, 'a'), key(draft, 'b')])
    expect(draft.get(into).kids.map((kid) => attr(kid, 'id'))).toEqual(['a', 'b'])
    expect([box(draft, 'a'), box(draft, 'b')]).toEqual([a, b])
    expect(stylesOf(draft.drawing).get(draft.drawing.byId('a'), 'fill')).toBe('red')
    expect(inside(draft)).toBe('<g id="old" fill="red" transform="translate(5 5)"></g><g><rect id="a" width="2" height="2" fill="red" x="5" y="5"/><rect id="b" x="1" width="2" height="2"/></g>')
  })

  it('come apart, and their parts say what the group said', () => {
    const draft = of('<g id="g" fill="red" opacity=".5" transform="translate(2)" clip-path="url(#c)"><rect id="a" width="2" height="2" opacity=".5"/><path id="b" d="M0 0h1" fill="blue"/></g>')
    const out = edit.ungroup(draft, [key(draft, 'g')])
    expect(out).toEqual([key(draft, 'a'), key(draft, 'b')])
    expect(draft.drawing.byId('g')).toBeUndefined()
    const styles = stylesOf(draft.drawing)
    expect(['a', 'b'].map((id) => [styles.get(draft.drawing.byId(id), 'fill'), styles.get(draft.drawing.byId(id), 'opacity'), box(draft, id).x])).toEqual([['red', '.25', 2], ['blue', '.5', 2]])
  })

  it('take something in from another place, in its order', () => {
    const draft = of('<g id="g"><path id="a"/><path id="b"/></g><path id="c"/>')
    edit.moveInto(draft, [key(draft, 'c')], key(draft, 'g'), 1)
    expect(inside(draft)).toBe('<g id="g"><path id="a"/><path id="c"/><path id="b"/></g>')
    edit.moveInto(draft, [key(draft, 'a')], key(draft, 'g'), 2)
    expect(draft.drawing.byId('g').kids.map((kid) => attr(kid, 'id')).join('')).toBe('cab')
    // Into itself it cannot go.
    edit.moveInto(draft, [key(draft, 'g')], key(draft, 'g'))
    expect(draft.drawing.byId('g')).toBeDefined()
  })
})

describe('new elements and shapes made of others', () => {
  it('get ids of their own', () => {
    const draft = of('<path id="a" fill="url(#g)"/><linearGradient id="g"/>')
    const [one] = edit.add(draft, '<g id="a"><use href="#g"/><path fill="url(#g)"/><linearGradient id="g"/></g>')
    expect(draft.drawing.source(draft.get(one))).toBe('<g id="a-2"><use href="#g-2"/><path fill="url(#g-2)"/><linearGradient id="g-2"/></g>')
    expect(() => edit.add(draft, '<g>')).toThrow('This is no SVG')
    const [copy] = edit.duplicate(draft, [key(draft, 'a')], [1, 0])
    expect(attr(draft.get(copy), 'id')).toBe('a-3')
  })

  it('are copied with what they take from around them', () => {
    const draft = of('<g fill="red" transform="translate(3)"><rect id="a" width="2" height="2" stroke="url(#g)"/></g><linearGradient id="g" href="#h"/><linearGradient id="h"/>')
    expect(edit.copyOf(draft.drawing, [draft.drawing.byId('a')])).toEqual({ markup: ['<rect id="a" width="2" height="2" stroke="url(#g)" fill="red" x="3"/>'], defs: ['<linearGradient id="g" href="#h"/>', '<linearGradient id="h"/>'] })
  })

  it('become paths, and one shape', () => {
    expect(after('<rect id="r" x="1" y="1" width="4" height="2" fill="red"/>', (draft, keys) => edit.asPath(draft, keys[0]))).toBe('<path id="r" fill="red" d="M1 1h4v2H1z"/>')
    const draft = of('<rect id="a" width="4" height="4"/><rect id="b" x="2" width="4" height="4" fill="red"/>')
    const one = edit.combine(draft, all(draft), 'union')
    expect(one).toBe(key(draft, 'b'))
    expect(round(boxOf(draft.drawing, draft.get(one)))).toEqual({ x: 0, y: 0, width: 6, height: 4 })
    expect(all(draft)).toHaveLength(1)
    // Its line goes all around, also at the corner where the path begins.
    expect(attr(draft.get(one), 'd')).toMatch(/^M[^Mz]*z$/)
    const apart = of('<rect width="2" height="2"/><rect x="4" width="2" height="2"/>')
    expect(edit.combine(apart, all(apart), 'intersect')).toBeNull()
    expect(all(apart)).toEqual([])
  })

  it('count as one where they are a group, when shapes are joined', () => {
    // Two bars less a square in the middle of both: the group loses it, as one shape in the look of its highest.
    const bars = of('<g id="bars" fill="red"><rect width="10" height="4"/><rect y="6" width="10" height="4" fill="blue"/></g><rect id="cut" x="4" width="2" height="10"/>')
    const one = edit.combine(bars, all(bars), 'subtract')
    expect(inside(bars)).toBe('<path fill="blue" d="M4 10V6H0v4zm2-4v4h4V6zM4 4V0H0v4zm2-4v4h4V0z" id="bars"/>')
    expect(one).toBe(key(bars, 'bars'))
    // What they share is what the box shares with either of the group, but for the one that is hidden.
    const share = of('<rect id="a" width="4" height="10"/><g transform="translate(2)"><rect width="4" height="2"/><g><rect y="4" width="4" height="2"/></g><rect y="8" width="9" height="2" display="none"/></g>')
    const some = edit.combine(share, [key(share, 'a'), all(share)[1]], 'intersect')
    expect(round(boxOf(share.drawing, share.get(some)))).toEqual({ x: 2, y: 0, width: 2, height: 6 })
    expect(share.drawing.text).toContain('display="none"')
    // Its words stay, and so does the group then.
    const words = of('<g id="key"><rect width="4" height="4"/><text>K</text></g><rect id="b" x="2" width="4" height="4"/>')
    edit.combine(words, all(words), 'union')
    expect(inside(words)).toBe('<g id="key"><text>K</text></g><path id="b" d="M0 0v4h6V0z"/>')
    // Of a group alone, what it holds is joined.
    const alone = of('<g id="g"><rect width="4" height="4"/><rect x="2" width="4" height="4"/></g>')
    edit.combine(alone, all(alone), 'union')
    expect(inside(alone)).toBe('<path d="M0 0v4h6V0z" id="g"/>')
    expect(() => edit.combine(alone, all(alone), 'union')).toThrow('two shapes or more')
  })
})

describe('the drawing itself', () => {
  it('shows another part of its plane', () => {
    const draft = of('<path d="M0 0h1"/>', '<svg width="48" height="48" viewBox="0 0 24 24">')
    edit.setView(draft, { x: -2, y: 0, width: 12, height: 24 })
    expect(draft.drawing.text).toBe('<svg width="24" height="48" viewBox="-2 0 12 24"><path d="M0 0h1"/></svg>')
  })

  it('is made larger with its strokes, where they are said', () => {
    const draft = of('<style>.t { stroke-width: 1.5px }</style><path d="M4 4l16 16"/><g stroke-width="1"><circle class="t" cx="12" cy="12" r="10"/></g>', '<svg viewBox="0 0 24 24" width="24" height="24" stroke="currentColor" stroke-width="2">')
    edit.rescale(draft, { width: 48, height: 48 })
    expect(draft.drawing.text).toBe('<svg viewBox="0 0 48 48" width="48" height="48" stroke="currentColor" stroke-width="4"><style>.t { stroke-width: 3 }</style><path d="M8 8l32 32"/><g stroke-width="2"><circle class="t" cx="24" cy="24" r="20"/></g></svg>')
  })

  it('keeps what is turned turned, about the same place, with as many decimals as its size needs', () => {
    const draft = of('<rect x="4" y="10" width="16" height="4" transform="rotate(-45 12 12)"/><g transform="translate(3) rotate(30)"><path d="M1 1h6"/></g>')
    edit.rescale(draft, { width: 48, height: 48 })
    expect(inside(draft, '<svg viewBox="0 0 48 48">')).toBe('<rect x="8" y="20" width="32" height="8" transform="rotate(-45 24 24)"/><g transform="rotate(30 3 11.2)"><path d="M2 2h12"/></g>')
    const large = new Draft(new Drawing('<svg viewBox="0 0 512 512"><path d="M100 100l71 33v201z"/></svg>'))
    edit.rescale(large, { width: 16, height: 16 })
    expect(large.drawing.text).toBe('<svg viewBox="0 0 16 16"><path d="M3.125 3.125l2.219 1.031v6.282z"/></svg>')
  })

  it('takes its clip paths and gradients along', () => {
    const draft = of('<g clip-path="url(#c)"><path d="M0 0h24" stroke="url(#g)"/></g><defs><clipPath id="c"><path d="M0 0h24v24H0z"/></clipPath><linearGradient id="g" x1="0" y1="0" x2="24" y2="0" gradientUnits="userSpaceOnUse"/></defs>')
    edit.rescale(draft, { width: 12, height: 12 })
    expect(draft.drawing.text).toBe('<svg viewBox="0 0 12 12" stroke-width=".5"><g clip-path="url(#c)"><path d="M0 0h12" stroke="url(#g)"/></g><defs><clipPath id="c"><path d="M0 0h12v12H0z"/></clipPath><linearGradient id="g" x1="0" y1="0" x2="12" y2="0" gradientUnits="userSpaceOnUse"/></defs></svg>')
  })

  it('gets another size too while it has only what it will be made with', () => {
    const draft = of('<defs><g id="a"><path d="M0 0h4v4H0z"/></g><filter id="f"><feOffset dx="1"/></filter></defs>', '<svg viewBox="0 0 24 24" width="24" height="24">')
    edit.rescale(draft, { width: 48, height: 48 })
    expect(draft.drawing.text).toMatch(/^<svg viewBox="0 0 48 48" width="48" height="48"><defs>.*<\/defs><\/svg>$/)
  })

  it('is wrapped where its numbers cannot say it, and fills its size without the empty edge', () => {
    const draft = of('<defs><path id="p" d="M0 0h4v4H0z"/></defs><use href="#p" x="4"/>')
    edit.rescale(draft, { width: 48, height: 48 })
    expect(inside(draft, '<svg viewBox="0 0 48 48">')).toBe('<defs><path id="p" d="M0 0h4v4H0z"/></defs><g transform="scale(2)"><use href="#p" x="4"/></g>')
    const tight = of('<rect x="8" y="8" width="8" height="4"/>')
    edit.rescale(tight, { width: 24, height: 24 }, { tight: true, margin: 2 })
    expect(inside(tight)).toBe('<rect x="2" y="7" width="20" height="10"/>')
  })
})
