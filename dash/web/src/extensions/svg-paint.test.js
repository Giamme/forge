// The gradient of a shape in SVG Studio's right pane: its stops on the kit's bar, pulled, added, taken out, taken back.
import { afterEach, beforeEach, expect, it, vi } from 'vitest'
import { Inspector } from '../../../internal/extensions/builtin/svg/view/inspector.js'
import { fakeBridge } from './fake-bridge.js'
import { studioOn } from './svg-studio.js'

const PATH = 'src/icons/sun.svg'
const SUN = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 24 24">
  <defs><linearGradient id="sky"><stop offset="0" stop-color="#ff0000"/><stop offset="100%" stop-color="#0000ff" stop-opacity=".5"/></linearGradient></defs>
  <path id="disc" fill="url(#sky)" d="M4 4h16v16H4z"/>
</svg>
`
let lab
let studio
let el
const ramp = () => el.querySelector('fd-ramp')
const say = (type, value, at, more) => ramp().dispatchEvent(new CustomEvent(type, { detail: { value, at, ...more } }))
const stops = () => [...lab.text(PATH).matchAll(/<stop [^>]*>/g)].map(([tag]) => tag)

beforeEach(async () => {
  vi.stubGlobal('CSS', { supports: () => true })
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ clearRect() {}, fillRect() {}, getImageData: () => ({ data: [0, 0, 0, 255] }) })
  lab = fakeBridge({ [PATH]: SUN })
  el = document.body.appendChild(document.createElement('div'))
  let inspector = null
  studio = studioOn({ ...lab.bridge, ui: { ...lab.bridge.ui, toast: vi.fn(async () => {}) } }, { draw: () => studio.doc && inspector?.draw() })
  await studio.start({ id: 'shop', name: 'Shop', root: '/' })
  await studio.open(PATH)
  studio.canvas = { scene: { el: () => null }, ramp: { here: () => null } }
  inspector = new Inspector(studio, el, { rename: vi.fn(), more() {} })
  studio.pick([studio.doc.drawing.byId('disc').key])
  studio.now()
})
afterEach(() => {
  document.body.replaceChildren()
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})

it('stands on the bar as the file says it, with what lets something through', () => {
  expect(ramp().stops).toEqual([{ at: 0, color: '#ff0000', opacity: 1 }, { at: 1, color: '#0000ff', opacity: 0.5 }])
  expect(ramp().resolve('', ramp().stops[1])).toBe('rgb(0 0 255 / 0.5)')
})

it('shows a pull while it goes on, writes it once, and knows which stop it was', async () => {
  const [red, blue] = ramp().stops
  say('input', [red, { ...blue, at: 0.8 }], 1)
  studio.now()
  expect(ramp().stops[1].at).toBe(0.8)
  expect(stops()[1]).toContain('offset="100%"')
  say('change', [{ ...blue, at: 0.8 }, { ...red, at: 0.9 }], 1)
  studio.now()
  await vi.waitFor(() => expect(stops()).toHaveLength(2))
  await vi.waitFor(() => expect(stops()[0]).toContain('#0000ff'))
  expect(ramp().at).toBe(1)
  expect(ramp().stops[1]).toMatchObject({ at: 0.9, color: '#ff0000' })
})

it('gives a stop that comes in between how much of it shows', async () => {
  const [red, blue] = ramp().stops
  say('change', [red, { at: 0.5, color: '#aa005580' }, blue], 1)
  await vi.waitFor(() => expect(stops()).toHaveLength(3))
  expect(stops()[1]).toBe('<stop offset=".5" stop-color="#a05" stop-opacity=".502"/>')
})

it('is as it was when Escape takes a pull back', () => {
  const before = lab.text(PATH)
  const [red, blue] = ramp().stops
  say('input', [{ ...red, at: 0.4 }, blue], 0)
  studio.now()
  expect(ramp().stops[0].at).toBe(0.4)
  say('change', [red, blue], 0, { back: true })
  studio.now()
  expect(ramp().stops[0].at).toBe(0)
  expect(lab.text(PATH)).toBe(before)
})
