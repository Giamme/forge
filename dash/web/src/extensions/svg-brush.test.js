// How a new shape in SVG Studio is painted with no question asked: as what was painted last, as most are, seen on what it
// lies on, and in a line as fine as the drawing is.
import { describe, expect, it } from 'vitest'
import { lineFor, lookFor } from '../../../internal/extensions/builtin/svg/doc/brush.js'
import { Drawing } from '../../../internal/extensions/builtin/svg/doc/drawing.js'

const of = (body, { size = '480 320', more = '' } = {}) => new Drawing(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 ${size}"${more}>${body}</svg>`)
const LINES = ' fill="none" stroke="currentColor" stroke-width="2"'
const NIGHT = '<rect id="sky" width="480" height="320" fill="#1b2a4a"/>'
const last = (drawing, id) => ({ last: drawing.byId(id).key })
const on = (drawing, ids, at = [9, 9]) => ({ on: ids.map((id) => drawing.byId(id).key), at })

describe('the look of a new shape', () => {
  it('is that of what was painted or picked last, then that of most', () => {
    const drawing = of('<path id="a" fill="#c33" d="M0 0h9v9z"/><path id="b" fill="#36c" d="M20 0h9v9z"/><path fill="#36c" d="M40 0h9v9z"/>')
    expect(lookFor(drawing)).toEqual({ fill: '#36c' })
    expect(lookFor(drawing, last(drawing, 'a'))).toEqual({ fill: '#c33' })
    // What is only there for others to use counts for nothing.
    const cut = of('<clipPath><path id="clip" d="M0 0h9v9z"/></clipPath><path fill="#36c" d="M20 0h9v9z"/>')
    expect(lookFor(cut, last(cut, 'clip'))).toEqual({ fill: '#36c' })
  })

  it('says nothing where the page says how its lines are', () => {
    const icon = of('<path id="a" d="M4 4h9" stroke="#c33"/>', { size: '24 24', more: LINES })
    expect(lookFor(icon, last(icon, 'a'))).toEqual({})
    expect(lookFor(icon, { open: true })).toEqual({})
  })

  it('is never in the colour of what lies under it, while the drawing has another', () => {
    const drawing = of(`${NIGHT}<circle id="moon" r="9" cx="40" cy="40" fill="#f4c95d"/>`)
    expect(lookFor(drawing, { ...last(drawing, 'sky'), ...on(drawing, ['sky']) })).toEqual({ fill: '#f4c95d' })
    expect(lookFor(drawing, { ...last(drawing, 'moon'), ...on(drawing, ['moon', 'sky']) })).toEqual({ fill: '#1b2a4a' })
    // On an empty sky it is white, on a light one the colour of the text.
    const night = of(NIGHT)
    expect(lookFor(night, { ...last(night, 'sky'), ...on(night, ['sky']) })).toEqual({ fill: '#ffffff' })
    const day = of(NIGHT.replace('#1b2a4a', '#eef4ff'))
    expect(lookFor(day, { ...last(day, 'sky'), ...on(day, ['sky']) })).toEqual({ fill: 'currentColor' })
    // On a smaller shape its own colour may be meant: a second window in the same wall.
    const wall = of('<rect id="wall" width="90" height="90" fill="#8a2432"/>')
    expect(lookFor(wall, { ...last(wall, 'wall'), ...on(wall, ['wall']) })).toEqual({ fill: '#8a2432' })
  })

  it('takes of a gradient the stop that is told best from what lies there', () => {
    const drawing = of('<defs><linearGradient id="dusk" x2="0" y2="1"><stop stop-color="#1b2a4a"/><stop offset="1" stop-color="#f08a5d"/></linearGradient></defs><rect id="sky" width="480" height="320" fill="url(#dusk)"/>')
    const at = (y) => lookFor(drawing, { ...last(drawing, 'sky'), ...on(drawing, ['sky'], [240, y]) })
    expect([at(5), at(315)]).toEqual([{ fill: '#f08a5d' }, { fill: '#1b2a4a' }])
    expect(lookFor(drawing, last(drawing, 'sky'))).toEqual({ fill: '#1b2a4a' })
  })
})

describe('a line', () => {
  it('is 2 of 24 in an icon, and as fine in a picture', () => {
    expect([[24, 24], [48, 48], [128, 128], [480, 320], [1200, 800]].map(([w, h]) => lineFor(of('', { size: `${w} ${h}` })))).toEqual(['2', '4', '2', '4', '10'])
  })

  it('is as the others here are, and the first one as those of the drawings beside it', () => {
    const drawing = of('<path d="M0 9h9" fill="none" stroke="#111" stroke-width="1.5"/>')
    expect(lookFor(drawing, { open: true, like: { ends: 'round', corners: 'round' } })).toEqual({ fill: 'none', stroke: '#111', 'stroke-width': '1.5' })
    expect(lookFor(of(''), { open: true })).toEqual({ fill: 'none', stroke: 'currentColor', 'stroke-width': '4' })
    expect(lookFor(of(''), { open: true, like: { ends: 'round', corners: 'miter' } })).toEqual({ fill: 'none', stroke: 'currentColor', 'stroke-width': '4', 'stroke-linecap': 'round' })
  })

  it('takes the colour of a shape where no line is, and is seen on the ground', () => {
    const drawing = of(`${NIGHT}<circle id="moon" r="9" cx="40" cy="40" fill="#f4c95d"/>`)
    expect(lookFor(drawing, { open: true, ...last(drawing, 'moon'), ...on(drawing, ['sky']) })).toEqual({ fill: 'none', stroke: '#f4c95d', 'stroke-width': '4' })
    const night = of(NIGHT)
    expect(lookFor(night, { open: true, ...on(night, ['sky']) })).toMatchObject({ stroke: '#ffffff' })
  })
})
