// The SVG studio's document: a drawing's text as a tree that knows where each part stands, and changes that touch what
// they change and leave the rest of the file as somebody wrote it.
import { describe, expect, it } from 'vitest'
import { attr, isElement, lineOf, localName, parse, walk } from '../../../internal/extensions/builtin/svg/doc/xml.js'
import { Change, Drawing, unitOf } from '../../../internal/extensions/builtin/svg/doc/drawing.js'

const ICON = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
  <!-- the house -->
  <g id="house" fill="none">
    <path d="M3 10L12 3l9 7" />
    <rect x='5' y="10" width="14" height="10"/>
  </g>
  <circle cx="12" cy="15" r="2"></circle>
</svg>
`

const keysOf = (drawing) => Object.fromEntries([...drawing.elements].map(([key, node]) => [`${node.name}${attr(node, 'id') ? `#${attr(node, 'id')}` : ''}${node.from}`, key]))
const names = (drawing) => [...drawing.elements.values()].map((node) => node.name)
const the = (drawing, name) => [...drawing.elements.values()].find((node) => node.name === name)

describe('an SVG’s text', () => {
  it('is a tree whose every part knows its place', () => {
    const { root, problem } = parse(ICON)
    expect(problem).toBeNull()
    expect(root.kids.filter(isElement).map((n) => n.name)).toEqual(['g', 'circle'])
    const rect = root.kids.filter(isElement)[0].kids.filter(isElement)[1]
    expect(ICON.slice(rect.from, rect.to)).toBe(`<rect x='5' y="10" width="14" height="10"/>`)
    const x = rect.attrs[0]
    expect([ICON.slice(x.from, x.to), ICON.slice(x.valueFrom, x.valueTo)]).toEqual([`x='5'`, '5'])
    const circle = root.kids.filter(isElement)[1]
    expect([ICON.slice(circle.from, circle.head), ICON.slice(circle.tail, circle.to)]).toEqual(['<circle cx="12" cy="15" r="2">', '</circle>'])
  })

  it('reads what files of other tools hold', () => {
    const text = `\ufeff<?xml version="1.0" encoding="utf-8"?>
<!-- Generator: a tool -->
<!DOCTYPE svg PUBLIC "-//W3C//DTD SVG 1.1//EN" "http://www.w3.org/Graphics/SVG/1.1/DTD/svg11.dtd" [
  <!ENTITY ns_svg "http://www.w3.org/2000/svg">
]>
<svg:svg xmlns:svg="&ns_svg;" title="a &amp; b &#x2014; c"><svg:style><![CDATA[ .a > .b { fill: red } ]]></svg:style><svg:text>1 &lt; 2</svg:text></svg:svg>`
    const { root, problem } = parse(text)
    expect(problem).toBeNull()
    expect(attr(root, 'xmlns:svg')).toBe('http://www.w3.org/2000/svg')
    expect(attr(root, 'title')).toBe('a & b — c')
    expect(root.kids.map((n) => localName(n.name))).toEqual(['style', 'text'])
    expect(root.kids[0].kids[0]).toMatchObject({ kind: 'cdata', text: ' .a > .b { fill: red } ' })
    expect(root.kids[1].kids[0].text).toBe('1 < 2')
  })

  it('says where it does not read, and keeps what stands before that', () => {
    const problems = {
      '<svg><g></svg>': [8, '</svg> stands where </g> should'],
      '<svg><path d="M0 0></svg>': [10, 'the tag <path> does not read'],
      '<svg><circle r="1" r="2"/></svg>': [19, 'r is written twice in one tag'],
      '<svg>a & b</svg>': [7, 'an & stands alone: write it as &amp;'],
      '<svg/><svg/>': [6, 'there is a second drawing after the first'],
      '<svg><g>': [5, '<g> is not closed'],
      'hello': [0, 'there is text before the drawing'],
      '': [0, 'there is no drawing in it'],
      '<svg></g></svg>': [5, '</g> stands where </svg> should'],
      '<svg><!-- a </svg>': [5, 'this comment does not end'],
    }
    for (const [text, [at, say]] of Object.entries(problems)) expect(parse(text).problem, text).toEqual({ at, say })
    expect(parse('<svg><path d="M0 0"/><g></svg>').root.kids.map((n) => n.name)).toEqual(['path', 'g'])
    expect(lineOf('ab\ncd\nef', 7)).toEqual({ line: 3, column: 2 })
  })
})

describe('a drawing', () => {
  it('keeps an element’s key when the file was written by somebody else', () => {
    const before = new Drawing(ICON)
    const was = { g: the(before, 'g').key, path: the(before, 'path').key, rect: the(before, 'rect').key, circle: the(before, 'circle').key }
    // A circle comes first, the path goes, the rect is made wider, the group another colour.
    const text = ICON.replace('  <!-- the house -->\n', '  <circle cx="2" cy="2" r="1"/>\n').replace(/ *<path.*\n/, '').replace('width="14"', 'width="12"').replace('fill="none"', 'fill="red"')
    const after = before.follow(text)
    expect(names(after)).toEqual(['svg', 'circle', 'g', 'rect', 'circle'])
    const now = [...after.elements.keys()]
    expect(now[2]).toBe(was.g)
    expect(now[3]).toBe(was.rect)
    expect(now[4]).toBe(was.circle)
    expect(Object.values(was)).not.toContain(now[1])
    expect(before.follow(ICON)).toBe(before)
    expect(new Set(now).size).toBe(now.length)
  })

  it('changes the few characters a change is about', () => {
    const before = new Drawing(ICON)
    const [rect, circle] = [the(before, 'rect'), the(before, 'circle')]
    const after = new Change(before).set(rect, 'x', "6'").set(rect, 'rx', 2).set(rect, 'width', null).set(circle, 'fill', 'a<b&"c"').done()
    expect(after.text).toBe(ICON.replace(`<rect x='5' y="10" width="14" height="10"/>`, `<rect x='6&#39;' y="10" height="10" rx="2"/>`).replace('r="2">', 'r="2" fill="a&lt;b&amp;&quot;c&quot;">'))
    expect(after.problem).toBeNull()
    expect([...after.elements.keys()]).toEqual([...before.elements.keys()])
    expect(attr(the(after, 'circle'), 'fill')).toBe('a<b&"c"')
    // Nothing to change: the same drawing.
    expect(new Change(before).set(rect, 'height', 10).done()).toBe(before)
  })

  it('takes elements out with their lines, and puts others in as their neighbours stand', () => {
    const before = new Drawing(ICON)
    const [g, path] = [the(before, 'g'), the(before, 'path')]
    const out = new Change(before).remove(path).done()
    expect(out.text).toBe(ICON.replace('\n    <path d="M3 10L12 3l9 7" />', ''))
    const more = new Change(before).insert(g, 1, '<line x1="0"/>').done()
    expect(more.text).toBe(ICON.replace(`\n    <rect`, `\n    <line x1="0"/>\n    <rect`))
    const last = new Change(before).insert(g, 9, '<g>\n  <line x1="0"/>\n</g>').done()
    expect(last.text).toBe(ICON.replace(`height="10"/>`, `height="10"/>\n    <g>\n      <line x1="0"/>\n    </g>`))
    // Into one that holds nothing, and into one that is a single tag.
    const empty = new Drawing('<svg viewBox="0 0 1 1">\n  <g></g>\n  <g/>\n</svg>')
    const [a, b] = [...empty.elements.values()].slice(1)
    expect(new Change(empty).insert(a, 0, '<path/>').insert(b, 0, '<path/>').done().text).toBe('<svg viewBox="0 0 1 1">\n  <g>\n    <path/>\n  </g>\n  <g>\n    <path/>\n  </g>\n</svg>')
    // A file on one line stays on one line.
    const line = new Drawing('<svg><path d="a"/><path d="b"/></svg>')
    expect(new Change(line).insert(line.root, 1, '<g/>').done().text).toBe('<svg><path d="a"/><g/><path d="b"/></svg>')
  })

  it('moves elements with their keys and all they hold', () => {
    const before = new Drawing(ICON)
    const [g, circle, rect] = [the(before, 'g'), the(before, 'circle'), the(before, 'rect')]
    const moved = new Change(before).move([circle], g, 1).done()
    expect(moved.text).toBe(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
  <!-- the house -->
  <g id="house" fill="none">
    <path d="M3 10L12 3l9 7" />
    <circle cx="12" cy="15" r="2"></circle>
    <rect x='5' y="10" width="14" height="10"/>
  </g>
</svg>
`)
    expect(the(moved, 'circle').key).toBe(circle.key)
    expect(the(moved, 'rect').key).toBe(rect.key)
    // The group goes to the end: what it holds is laid out as it was.
    const back = new Change(before).move([g], before.root, 9).done()
    expect(back.text).toBe(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
  <!-- the house -->
  <circle cx="12" cy="15" r="2"></circle>
  <g id="house" fill="none">
    <path d="M3 10L12 3l9 7" />
    <rect x='5' y="10" width="14" height="10"/>
  </g>
</svg>
`)
    expect(names(back)).toEqual(['svg', 'circle', 'g', 'path', 'rect'])
    for (const name of ['g', 'path', 'rect', 'circle']) expect(the(back, name).key, name).toBe(the(before, name).key)
  })

  it('puts elements into a new group, and takes a group apart', () => {
    const before = new Drawing(ICON)
    const [g, path, rect] = [the(before, 'g'), the(before, 'path'), the(before, 'rect')]
    // A new group in place of the first of them, with both inside.
    const grouped = new Change(before).group([path, rect], '<g opacity=".5">').done()
    expect(grouped.text).toBe(ICON.replace(/ {4}<path[\s\S]*height="10"\/>/, `    <g opacity=".5">\n      <path d="M3 10L12 3l9 7" />\n      <rect x='5' y="10" width="14" height="10"/>\n    </g>`))
    expect(the(grouped, 'path').key).toBe(path.key)
    expect(the(grouped, 'g').key).toBe(g.key)
    const apart = new Change(before).ungroup(g).done()
    expect(apart.text).toBe(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
  <!-- the house -->
  <path d="M3 10L12 3l9 7" />
  <rect x='5' y="10" width="14" height="10"/>
  <circle cx="12" cy="15" r="2"></circle>
</svg>
`)
    expect(the(apart, 'rect').key).toBe(rect.key)
  })

  it('makes one element another kind, and writes words', () => {
    const before = new Drawing('<svg>\n\t<rect id="a" width="2"/>\n\t<text x="1">Hi</text>\n\t<title/>\n</svg>')
    const [rect, text, title] = ['rect', 'text', 'title'].map((name) => the(before, name))
    const after = new Change(before).name(rect, 'path').set(rect, 'width', null).set(rect, 'd', 'M0 0').words(text, 'A &amp; B').words(title, 'Two').done()
    expect(after.text).toBe('<svg>\n\t<path id="a" d="M0 0"/>\n\t<text x="1">A &amp; B</text>\n\t<title>Two</title>\n</svg>')
    expect(the(after, 'path').key).toBe(rect.key)
    expect(unitOf(before)).toBe('\t')
    expect(unitOf(new Drawing('<svg><g/></svg>'))).toBe('  ')
  })

  it('finds its elements, and walks them in the order they are drawn', () => {
    const drawing = new Drawing(ICON)
    expect(drawing.byId('house').name).toBe('g')
    expect(drawing.byId('nope')).toBeUndefined()
    const seen = []
    walk(drawing.root, (node) => (seen.push(node.name), node.name !== 'g'))
    expect(seen).toEqual(['svg', 'g', 'circle'])
    expect(Object.keys(keysOf(drawing))).toHaveLength(5)
  })
})
