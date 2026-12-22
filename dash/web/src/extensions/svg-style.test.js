// The SVG studio on what dresses and measures a drawing: styles, colours, boxes.
import { describe, expect, it } from 'vitest'
import { apart, contrast, fromLab, read, toLab, write } from '../../../internal/extensions/builtin/svg/doc/color.js'
import { colorsOf, nearest, paint, recolor } from '../../../internal/extensions/builtin/svg/doc/colors.js'
import { Change, Drawing } from '../../../internal/extensions/builtin/svg/doc/drawing.js'
import { boxOf, insideOf, viewOf } from '../../../internal/extensions/builtin/svg/doc/measure.js'
import { dress, find, stylesOf } from '../../../internal/extensions/builtin/svg/doc/style.js'

const of = (inside, attrs = 'viewBox="0 0 24 24"') => new Drawing(`<svg xmlns="http://www.w3.org/2000/svg" ${attrs}>${inside}</svg>`)
const the = (drawing, id) => drawing.byId(id)
const round = (box) => box && Object.fromEntries(Object.entries(box).map(([key, v]) => [key, Math.round(v * 100) / 100]))
const bytes = (rgba) => rgba && [...rgba.slice(0, 3).map((v) => Math.round(v * 255)), Math.round(rgba[3] * 100) / 100]

describe('colours', () => {
  it('are read however they are written, and written short', () => {
    expect(bytes(read('red'))).toEqual([255, 0, 0, 1])
    expect(bytes(read('#0a08'))).toEqual([0, 170, 0, 0.53])
    expect(bytes(read(' RGB(10, 20 , 30) '))).toEqual([10, 20, 30, 1])
    expect(bytes(read('rgb(100% 50% 0 / 25%)'))).toEqual([255, 128, 0, 0.25])
    expect(bytes(read('hsl(210, 50%, 40%)'))).toEqual([51, 102, 153, 1])
    expect(bytes(read('hwb(120 20% 40%)'))).toEqual([51, 153, 51, 1])
    expect(bytes(read('oklch(0.628 0.2577 29.23)'))).toEqual([255, 0, 0, 1])
    expect(bytes(read('transparent'))).toEqual([0, 0, 0, 0])
    expect(['none', 'currentColor', 'url(#a)', 'var(--x)', '', undefined, '#12'].map(read)).toEqual(Array(7).fill(null))
    expect([[1, 1, 1], [0.2, 0.4, 0.6], [0.5, 0.4, 0.6]].map(write)).toEqual(['#fff', '#369', '#806699'])
  })

  it('are as far apart as they look', () => {
    expect(bytes([...fromLab(toLab(read('#c86432'))), 1])).toEqual([200, 100, 50, 1])
    expect(apart(read('#000'), read('#fff'))).toBeCloseTo(1, 2)
    expect(apart(read('#ff0000'), read('#fe0202'))).toBeLessThan(0.01)
    expect(contrast(read('#fff'), read('#000'))).toBeCloseTo(21)
    expect(nearest('#fd0101', ['#00f', '#f00', '#0f0']).color).toBe('#f00')
  })
})

describe('what dresses an element', () => {
  const drawing = of(
    `<style>.a, .b { fill: #f00; stroke-width: 3 } g > .a { fill: #0f0 } #late { opacity: .5 !important } @media (prefers-color-scheme: dark) { g > .a { fill: #fff } } path:hover { fill: pink }</style>
<g id="g" fill="blue" stroke="#123" opacity=".9"><path id="a" class="a" fill="black"/><path id="b" class="b" style="stroke: none; fill: navy"/><path id="c"/><path id="late" style="opacity: 1"/></g>`,
  )
  it('is its style, the sheet, its attribute, its group’s, in that order', () => {
    const styles = stylesOf(drawing)
    const say = (id, name) => styles.get(the(drawing, id), name)
    expect(['a', 'b', 'c'].map((id) => say(id, 'fill'))).toEqual(['#0f0', 'navy', 'blue'])
    expect(['a', 'b', 'c'].map((id) => say(id, 'stroke'))).toEqual(['#123', 'none', '#123'])
    expect(['a', 'c'].map((id) => say(id, 'stroke-width'))).toEqual(['3', '1'])
    expect(say('c', 'opacity')).toBe('1') // a group's opacity is not its kids'
    expect(say('late', 'opacity')).toBe('.5')
    expect(stylesOf(drawing, 'dark').get(the(drawing, 'a'), 'fill')).toBe('#fff')
    expect(styles.from(the(drawing, 'c'), 'fill')).toMatchObject({ node: the(drawing, 'g'), said: { where: 'attribute' } })
    expect(styles.said(the(drawing, 'a'), 'fill').where).toBe('rule')
    expect(styles.from(the(drawing, 'c'), 'stroke-linecap')).toBeNull()
  })

  it('is changed where it is said', () => {
    const change = new Change(drawing)
    dress(change, the(drawing, 'a'), 'fill', '#abc')
    dress(change, the(drawing, 'b'), 'fill', '#abc')
    dress(change, the(drawing, 'b'), 'stroke', null)
    dress(change, the(drawing, 'c'), 'fill', '#abc')
    dress(change, the(drawing, 'c'), 'mix-blend-mode', 'multiply')
    dress(change, the(drawing, 'g'), 'opacity', null)
    const { text } = change.done()
    expect(text).toContain('<path id="a" class="a" fill="black" style="fill: #abc"/>')
    expect(text).toContain('<path id="b" class="b" style="fill: #abc"/>')
    expect(text).toContain('<path id="c" fill="#abc" style="mix-blend-mode: multiply"/>')
    expect(text).toContain('<g id="g" fill="blue" stroke="#123">')
  })

  it('finds elements by a selector', () => {
    const ids = (text) => find(drawing, text)?.map((node) => node.attrs.find((a) => a.name === 'id')?.value ?? node.name)
    expect(ids('path')).toEqual(['a', 'b', 'c', 'late'])
    expect(ids('g > path:not(.a):not([style])')).toEqual(['c'])
    expect(ids('.a + .b, svg #late')).toEqual(['b', 'late'])
    expect(ids('.a ~ path')).toEqual(['b', 'c', 'late'])
    expect(ids('path:nth-child(2n + 1)')).toEqual(['a', 'c'])
    expect(ids('path:last-child')).toEqual(['late'])
    expect(ids('[fill="black"], [style*="navy"]')).toEqual(['a', 'b'])
    expect(ids('path::before')).toBeUndefined()
    expect(ids('p[')).toBeUndefined()
  })
})

describe('a drawing’s colours', () => {
  it('are found wherever they are said, and changed there', () => {
    const drawing = of('<style><![CDATA[.a{fill:#FF0000}]]></style><path class="a" stroke="red"/><path style="fill:rgb(255,0,0)"/><circle r="1"/><g fill="currentColor"><path fill="none"/><rect/></g><linearGradient id="g"><stop stop-color="#00f"/></linearGradient><path fill="url(#g)"/>')
    const list = colorsOf(drawing)
    expect(list.map(({ key, count }) => [key, count])).toEqual([['#ff0000', 3], ['#000000', 1], ['currentcolor', 1], ['#0000ff', 1]])
    const change = new Change(drawing)
    recolor(change, list[0], '#0a0')
    recolor(change, list[1], 'currentColor')
    expect(change.done().text).toBe('<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24" fill="currentColor"><style><![CDATA[.a{fill:#0a0}]]></style><path class="a" stroke="#0a0"/><path style="fill:#0a0"/><circle r="1"/><g fill="currentColor"><path fill="none"/><rect/></g><linearGradient id="g"><stop stop-color="#00f"/></linearGradient><path fill="url(#g)"/></svg>')
  })

  it('are none where nothing is filled: on lines, and on a path of straight ones', () => {
    expect(colorsOf(of('<line x2="4"/><path d="M0 0h4M0 2h4"/><polyline points="0,0 4,4"/><path/>'))).toEqual([])
    expect(colorsOf(of('<path d="M0 0h4v4"/>')).map((one) => one.key)).toEqual(['#000000'])
  })

  it('say their opacity beside them', () => {
    const drawing = of('<path id="a"/>')
    expect(paint(new Change(drawing), the(drawing, 'a'), 'fill', '#ff000080').done().text).toContain('<path id="a" fill-opacity="0.5" fill="#f00"/>')
  })
})

describe('where things are', () => {
  it('knows a drawing’s own size', () => {
    expect(viewOf(of('', 'viewBox="0 0 24 12" width="48"'))).toMatchObject({ x: 0, y: 0, width: 24, height: 12, said: true, size: { width: 48, height: 24 } })
    expect(viewOf(of('', 'width="2in" height="50%"'))).toMatchObject({ width: 192, height: 150, said: false })
    expect(viewOf(of('', 'viewBox="0,0,0,0"'))).toMatchObject({ width: 300, height: 150, said: false })
  })

  it('measures shapes through all their transforms', () => {
    const drawing = of(
      '<g transform="translate(2 2)"><g transform="scale(2)"><rect id="r" x="1" y="1" width="3" height="2" transform="rotate(90 1 1)" stroke="red" stroke-width="1"/></g></g><g id="hidden" display="none"><rect width="9" height="9"/></g><defs><symbol id="s" viewBox="0 0 10 10"><rect width="10" height="10"/></symbol><circle id="dot" r="2"/></defs><use id="u" href="#s" x="4" y="4" width="8" height="4"/><use id="v" xlink:href="#dot" x="3" y="3"/><svg id="n" x="10" y="10" width="10" height="10" viewBox="0 0 100 100"><rect id="in" width="50" height="50"/></svg><use id="loop" href="#loop"/>',
    )
    const box = (id, how) => round(boxOf(drawing, the(drawing, id), how))
    expect(box('r')).toEqual({ x: 0, y: 4, width: 4, height: 6 })
    expect(box('r', { ink: true })).toEqual({ x: -1, y: 3, width: 6, height: 8 })
    expect(box('hidden')).toBeNull()
    expect(box('u')).toEqual({ x: 6, y: 4, width: 4, height: 4 })
    expect(box('v')).toEqual({ x: 1, y: 1, width: 4, height: 4 })
    expect(box('in')).toEqual({ x: 10, y: 10, width: 5, height: 5 })
    expect(box('loop')).toBeNull()
    expect(insideOf(drawing, the(drawing, 'in'))).toEqual([0.1, 0, 0, 0.1, 10, 10])
    expect(round(boxOf(drawing, drawing.root))).toEqual({ x: 0, y: 1, width: 15, height: 14 })
  })

  it('sees no more of a part than what cuts it leaves', () => {
    const drawing = of(
      '<defs><clipPath id="small"><rect x="2" y="2" width="4" height="4"/></clipPath><clipPath id="both" clip-path="url(#small)"><rect width="5" height="9"/></clipPath><mask id="lined"><path d="M4 0v20" stroke="#fff" stroke-width="2"/></mask><clipPath id="loop" clip-path="url(#loop)"><rect width="3" height="3"/></clipPath><clipPath id="own" clipPathUnits="objectBoundingBox"><rect width=".5" height=".5"/></clipPath></defs><g id="g" transform="translate(10 0)" clip-path="url(#small)"><rect id="in" width="20" height="20"/></g><rect id="b" width="20" height="20" clip-path="url(#both)"/><rect id="m" width="20" height="20" mask="url(#lined)"/><rect id="l" width="20" height="20" clip-path="url(#loop)"/><rect id="o" width="20" height="20" clip-path="url(#own)"/><rect id="away" x="9" width="5" height="5" clip-path="url(#small)"/>',
    )
    const box = (id, how) => boxOf(drawing, the(drawing, id), how)
    const ink = (id) => box(id, { ink: true })
    expect(ink('g')).toEqual({ x: 12, y: 2, width: 4, height: 4 })
    expect(ink('b')).toEqual({ x: 2, y: 2, width: 3, height: 4 })
    expect(ink('m')).toEqual({ x: 3, y: 0, width: 2, height: 20 })
    expect(ink('l')).toEqual({ x: 0, y: 0, width: 3, height: 3 })
    expect(ink('away')).toBeNull()
    // One that goes by the size of what it cuts is left out of account, and where a part lies is as before.
    expect(ink('o')).toMatchObject({ width: 20, height: 20 })
    expect(box('g')).toEqual({ x: 10, y: 0, width: 20, height: 20 })
  })

  it('measures words line by line', () => {
    const drawing = of('<text id="t" x="12" y="10" text-anchor="middle" font-size="10">Hello <tspan x="12" dy="12">there you</tspan></text><text id="e"> </text>')
    const { x, y, width, height } = boxOf(drawing, the(drawing, 't'))
    expect(round({ x, y, width, height })).toEqual({ x: -13.2, y: 0.8, width: 50.4, height: 23.6 })
    expect(boxOf(drawing, the(drawing, 'e'))).toBeNull()
  })
})
