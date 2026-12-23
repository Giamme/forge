// Drawings that become bodies: SVG files as SVG Studio, Illustrator, Figma and icon sets write them.
import { describe, expect, it } from 'vitest'
import { readScene, walk } from '../../../extensions/model/doc/scene.js'
import { signed } from '../../../extensions/model/geo/path.js'
import { outlinesOf } from '../../../extensions/model/geo/shapes.js'
import { bodiesOf } from '../../../extensions/model/in/drawing.js'

const drawing = (inside, more = '') => `<svg xmlns="http://www.w3.org/2000/svg" xmlns:xlink="http://www.w3.org/1999/xlink" viewBox="0 0 100 100" ${more}>${inside}</svg>`
// made is what a drawing gives: its bodies by name, each { shape, color, area } with the area as parts of the height squared.
function made(text, how) {
  const { objects, materials } = bodiesOf(text, { height: 1, bevel: 0, ...how })
  const { scene, problems } = readScene(JSON.stringify({ forge_model: 1, objects, materials }))
  expect(problems).toEqual([])
  const out = {}
  walk(scene, ({ name, shape, path, material }) => {
    if (shape) out[name] = { shape, color: scene.materials[material]?.color, ...(path ? { area: Math.round(outlinesOf(path, 'medium').flat().reduce((sum, loop) => sum + signed(loop), 0) * 1e4) / 1e4 } : {}) }
  })
  return out
}
const square = (x, y, wide, high = wide) => `M${x} ${y}h${wide}v${high}h-${wide}z`

describe('a drawing', () => {
  it('has bars that cross as one body, and a hole where its own rule leaves one', () => {
    expect(made(drawing(`<path d="${square(40, 0, 20, 100)}${square(0, 40, 100, 20)}"/>`))).toEqual({ Drawing: { shape: 'extrude', color: '#1a1a1a', area: 0.36 } })
    const within = square(0, 0, 100) + square(25, 25, 50)
    expect(made(drawing(`<path d="${within}"/>`)).Drawing.area).toBe(1)
    expect(made(drawing(`<path fill-rule="evenodd" d="${within}"/>`)).Drawing.area).toBe(0.75)
    expect(made(drawing(`<g fill-rule="evenodd"><path d="${within}"/></g>`)).Drawing.area).toBe(0.75)
  })

  it('is painted as its own style sheet says, before what an element says and after its own style', () => {
    const style = '<style>/* made by hand */ @media print { .a { fill: #000 } } .a, .b { fill: #ff0000 } .b { fill: #00ff00 !important; } #c { fill: none; stroke: #0000ff; stroke-width: 4 }</style>'
    const shapes = `<path id="one" class="a" fill="#123456" d="${square(0, 0, 100)}"/><path id="two" class="b" d="${square(0, 0, 50)}"/><path id="three" class="a" style="fill: #ffffff" d="${square(50, 50, 50)}"/><path id="c" d="M0 0L100 100"/>`
    expect(made(drawing(style + shapes))).toMatchObject({ one: { color: '#ff0000' }, two: { color: '#00ff00' }, three: { color: '#ffffff' }, 'c line': { shape: 'tube', color: '#0000ff' } })
  })

  it('has what it uses in several places in each of them', () => {
    const bolt = `<defs><path id="bolt" d="${square(0, 0, 10)}"/></defs><symbol id="nut"><path d="${square(0, 0, 20)}"/></symbol>`
    const got = made(drawing(`${bolt}<path id="plate" d="${square(0, 0, 100)}"/><use href="#bolt" x="10" y="10" fill="#ff0000"/><use xlink:href="#bolt" x="80" y="80"/><use href="#nut" transform="translate(40 40)"/><use href="#gone"/>`))
    expect(Object.entries(got).map(([name, { color, area }]) => [name, color, area])).toEqual([['plate', '#1a1a1a', 1], ['bolt', '#ff0000', 0.01], ['bolt 2', '#1a1a1a', 0.01], ['nut', '#1a1a1a', 0.04]])
  })

  it('that uses itself ends', () => {
    expect(() => made(drawing('<g id="round"><use href="#round"/></g>'))).toThrow('the drawing has no shapes in it')
    const twice = `<g id="a"><path d="${square(0, 0, 10)}"/><use href="#b"/></g><g id="b"><use href="#a"/></g>`
    expect(Object.keys(made(drawing(twice))).length).toBeLessThan(12)
  })
})
