// The gradients of SVG Studio: read, begun, turned and given other stops, in the words of the file.
import { expect, test } from 'vitest'
import { Draft, Drawing } from '../../../internal/extensions/builtin/svg/doc/drawing.js'
import { angleOf, begin, gradientOf, setAngle, setKind, setStops, stopAt, stopsOf, usersOf } from '../../../internal/extensions/builtin/svg/doc/gradient.js'

const drawing = (inner) => new Drawing(`<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">\n  ${inner}\n</svg>\n`)

test('a gradient begins from the colour that the shapes have', () => {
  const one = drawing('<rect id="a" width="10" height="10" fill="#36c"/>\n  <rect id="b" width="10" height="10" style="fill:#36c"/>')
  const draft = new Draft(one)
  const key = begin(draft, ['a', 'b'].map((id) => one.byId(id).key), 'fill', 'linear')
  const node = draft.get(key)
  expect(draft.drawing.text).toContain('<linearGradient id="gradient" x1="0" y1="0" x2="0" y2="1">')
  expect(draft.drawing.text).toContain('fill="url(#gradient)"')
  expect(draft.drawing.text).toContain('style="fill:url(#gradient)"')
  expect(angleOf(node)).toBe(90)
  expect(stopsOf(draft.drawing, node)).toEqual([{ at: 0, color: '#adc2eb', opacity: 1 }, { at: 1, color: '#36c', opacity: 1 }])
  expect(usersOf(draft.drawing, node)).toBe(2)
  // A second one gets a name of its own, beside the first.
  begin(draft, [one.byId('b').key], 'stroke', 'radial')
  expect(draft.drawing.text).toContain('<radialGradient id="gradient-2">')
  expect(draft.drawing.text.match(/<defs>/g)).toHaveLength(1)
})

test('another stop is what the gradient shows there', () => {
  const stops = [{ at: 0, color: '#fff', opacity: 1 }, { at: 0.5, color: '#f00', opacity: 0.5 }, { at: 1, color: 'currentColor', opacity: 1 }]
  expect(stopAt(stops, 0.25)).toEqual({ at: 0.25, color: '#ff8080', opacity: 0.75 })
  expect(stopAt(stops, 0.5)).toEqual({ at: 0.5, color: '#f00', opacity: 0.5 })
  expect([stopAt(stops, 0.6), stopAt(stops, 0.9)].map((one) => one.color)).toEqual(['#f00', 'currentColor'])
  expect(stopAt([{ at: 0.4, color: '#123', opacity: 1 }], 0.1)).toEqual({ at: 0.1, color: '#123', opacity: 1 })
})

test('its stops are written where they stood, in their order', () => {
  const one = drawing('<defs><linearGradient id="g"><stop style="stop-color:#fff;stop-opacity:.4"/><stop offset="100%" stop-color="#000"/></linearGradient></defs>\n  <path d="M0 0h9v9z" fill="url(#g)"/>')
  const draft = new Draft(one)
  const { key } = one.byId('g')
  expect(stopsOf(one, one.byId('g'))).toEqual([{ at: 0, color: '#fff', opacity: 0.4 }, { at: 1, color: '#000', opacity: 1 }])
  setStops(draft, key, [{ at: 0, color: '#fff', opacity: 1 }, { at: 1, color: '#000', opacity: 0.5 }, { at: 0.3, color: 'red', opacity: 1 }])
  expect(stopsOf(draft.drawing, draft.get(key))).toEqual([{ at: 0, color: '#fff', opacity: 1 }, { at: 0.3, color: 'red', opacity: 1 }, { at: 1, color: '#000', opacity: 0.5 }])
  expect(draft.drawing.text).toContain('<stop style="stop-color:#fff;" offset="0"/><stop offset=".3" stop-color="red"/>')
  setStops(draft, key, [{ at: 0.2, color: 'red', opacity: 1 }])
  expect(stopsOf(draft.drawing, draft.get(key))).toEqual([{ at: 0.2, color: 'red', opacity: 1 }])
})

test('it turns, and goes round', () => {
  const one = drawing('<defs><linearGradient id="g" gradientUnits="userSpaceOnUse" x1="4" y1="2" x2="4" y2="20" gradientTransform="rotate(3)"><stop stop-color="#fff"/><stop offset="1"/></linearGradient></defs>')
  const draft = new Draft(one)
  const { key } = one.byId('g')
  expect(angleOf(one.byId('g'))).toBe(90)
  setAngle(draft, key, 45)
  expect(draft.drawing.text).toContain('<linearGradient id="g" x1="0" y1="0" x2="1" y2="1">')
  expect([0, 45, 90, 135, 200, 270, 315].map((degrees) => (setAngle(draft, key, degrees), angleOf(draft.get(key))))).toEqual([0, 45, 90, 135, 200, 270, 315])
  setKind(draft, key, 'radial')
  expect(draft.drawing.text).toContain('<radialGradient id="g"><stop')
  expect(draft.drawing.text).toContain('</radialGradient>')
  setKind(draft, key, 'linear')
  expect(angleOf(draft.get(key))).toBe(90)
})

test('stops may stand in another gradient, and a paint may name nothing', () => {
  const one = drawing('<defs><linearGradient id="a"><stop stop-color="#123456"/></linearGradient><radialGradient id="b" href="#a"/></defs>')
  expect(stopsOf(one, gradientOf(one, 'url(#b)'))).toEqual([{ at: 0, color: '#123456', opacity: 1 }])
  expect(gradientOf(one, "url('#a')")).toBe(one.byId('a'))
  expect([gradientOf(one, 'url(#c)'), gradientOf(one, 'red'), gradientOf(one, null)]).toEqual([null, null, null])
})
