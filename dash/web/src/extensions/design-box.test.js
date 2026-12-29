// Design's sizes and places: what a page says of them in the words of a canvas, and what it says after a change.
import { afterEach, beforeEach, describe, expect, it, onTestFinished, vi } from 'vitest'
import { contentHeight, drop, flowOf, hold, holderOf, isFree, lift, resize, setSizing, settle, shift, sizing } from '../../../internal/extensions/builtin/design/doc/box.js'
import { boardOf, drawnFrame } from './drawn-frame.js'

const CSS = `      .set { width: 320px; height: 40px; }
      .most { width: 200px; max-width: 240px; min-height: 30px; }
      .pinned { position: absolute; right: 20px; bottom: 10px; }
      .both { position: absolute; left: 10px; right: 20px; top: 4px; }
      .shared { position: absolute; left: 12px; }
`
const BODY = `<main id="main">
      <div id="plain">A</div><div id="set" class="set">B</div><div id="most" class="most">C</div><span id="word">D</span>
      <img id="img" src="a.png" width="80" height="60" />
      <p id="half" style="width: 50%">E</p><p id="fit" style="width: fit-content">F</p><p id="all" style="width: 100%">G</p>
      <div id="pinned" class="pinned">H</div><div id="both" class="both">I</div>
      <div id="s1" class="shared">J</div><div id="s2" class="shared">K</div>
    </main>`

let shop
let project
let drawn
const styles = {
  word: { display: 'inline-block' },
  pinned: { position: 'absolute', left: '260px', top: '700px', right: '20px', bottom: '10px' },
  both: { position: 'absolute', left: '10px', right: '20px', top: '4px' },
  s1: { position: 'absolute', left: '12px', top: '100px' },
  s2: { position: 'absolute', left: '12px', top: '100px' },
}
let last
const draw = (more = {}, boxes = {}) => (drawn = drawnFrame(shop, 'home', (last = { styles: { ...styles, ...more }, boxes })))
const held = (id) => hold(drawn.view, drawn.key(id))
const modes = (id) => [sizing(held(id), 'x').mode, sizing(held(id), 'y').mode]
const text = () => project.text('shop/frames/home.html')
const tagOf = (id) => text().match(new RegExp(`<\\w+ id="${id}"[^>]*>`))[0]
const change = async (run) => {
  await shop.change('Change', 'person', run)
  drawn = drawnFrame(shop, 'home', last)
}

beforeEach(async () => {
  ;({ board: shop, project } = await boardOf({ home: [BODY, CSS] }))
  draw()
})
afterEach(() => document.body.replaceChildren())

describe('how an element gets its size', () => {
  it('is read from what its page says', () => {
    expect(modes('plain')).toEqual(['fill', 'hug'])
    expect(sizing(held('set'), 'x')).toEqual({ mode: 'fixed', value: '320px' })
    expect(sizing(held('half'), 'x')).toEqual({ mode: 'fixed', value: '50%' })
    expect(modes('fit')).toEqual(['hug', 'hug'])
    expect(modes('all')).toEqual(['fill', 'hug'])
    expect(modes('word')).toEqual(['hug', 'hug'])
    expect(sizing(held('img'), 'x')).toEqual({ mode: 'fixed', value: '80' })
    expect(modes('both')).toEqual(['fill', 'hug'])
    expect(modes('pinned')).toEqual(['hug', 'hug'])
  })
  it('is read from the row, the column or the grid it stands in', () => {
    draw({ main: { display: 'flex' }, plain: { flexGrow: '1' }, word: { flexBasis: '200px' } })
    expect(modes('plain')).toEqual(['fill', 'fill'])
    expect(sizing(held('word'), 'x')).toEqual({ mode: 'fixed', value: '200px' })
    draw({ main: { display: 'flex', alignItems: 'center' } })
    expect(modes('plain')).toEqual(['hug', 'hug'])
    draw({ main: { display: 'flex', flexDirection: 'column' } })
    expect(modes('plain')).toEqual(['fill', 'hug'])
    draw({ main: { display: 'grid', gridTemplateColumns: '1fr 1fr' }, plain: { justifySelf: 'start' } })
    expect(modes('plain')).toEqual(['hug', 'fill'])
  })
  it('knows which way things go in what holds them', () => {
    const main = () => flowOf(drawn.view, drawn.key('main'))
    expect(main()).toMatchObject({ kind: 'block', along: 'y' })
    draw({ main: { display: 'flex', flexDirection: 'row-reverse' } })
    expect(main()).toMatchObject({ kind: 'flex', along: 'x', back: true, wrap: false })
    draw({ main: { display: 'flex', direction: 'rtl', flexWrap: 'wrap' } })
    expect(main()).toMatchObject({ along: 'x', back: true, wrap: true })
    draw({ main: { display: 'grid', gridTemplateColumns: '120px minmax(0px, 1fr)' } })
    expect(main()).toMatchObject({ kind: 'grid', along: 'x', wrap: true })
    draw({ main: { display: 'contents' } })
    expect(holderOf(drawn.view, drawn.key('plain'))).toBe(drawn.key('body'))
    expect(isFree(drawn.view, drawn.key('both'))).toBe(true)
  })
})

describe('another size', () => {
  it('is written where the size is said', async () => {
    await change((d) => setSizing(d, held('set'), 'x', 'fixed', 300))
    expect(text()).toContain('.set { width: 300px; height: 40px; }')
    await change((d) => setSizing(d, held('plain'), 'x', 'fixed', '50%'))
    expect(tagOf('plain')).toBe('<div id="plain" style="width: 50%">')
  })
  it('leaves room for padding and borders where a size does not count them', async () => {
    draw({ plain: { boxSizing: 'content-box', paddingLeft: '10px', paddingRight: '10px', borderLeftWidth: '1px', borderRightWidth: '1px' } })
    await change((d) => setSizing(d, held('plain'), 'x', 'fixed', 122))
    expect(tagOf('plain')).toContain('width: 100px')
  })
  it('has what would hold it back give way', async () => {
    draw({ most: { maxWidth: '240px', minHeight: '30px' } }, { most: [0, 0, 200, 30] })
    await change((d) => resize(d, held('most'), { x: 0, y: 0, width: 300, height: 20 }))
    expect(text()).toContain('.most { width: 300px; max-width: none; min-height: 0; height: 20px; }')
    draw({ main: { display: 'flex' }, plain: { flexGrow: '1' } })
    await change((d) => setSizing(d, held('plain'), 'x', 'fixed', 90))
    expect(tagOf('plain')).toContain('width: 90px; flex: none')
  })
  it('fills what holds it, or hugs what is in it', async () => {
    draw({ main: { display: 'flex' } })
    await change((d) => setSizing(d, held('set'), 'x', 'fill'))
    expect(text()).toMatch(/\.set \{ height: 40px; flex: 1 1 0; min-width: 0;? \}/)
    draw()
    await change((d) => setSizing(d, held('all'), 'x', 'hug'))
    expect(tagOf('all')).toContain('style="width: fit-content"')
    await change((d) => setSizing(d, held('both'), 'x', 'fill'))
    expect(text()).toContain('.both { position: absolute; left: 0; right: 0; top: 4px; }')
  })
})

describe('another place', () => {
  it('is counted from the sides that hold it', async () => {
    await change((d) => shift(d, held('pinned'), { x: 5, y: -3 }))
    expect(text()).toContain('.pinned { position: absolute; right: 15px; bottom: 13px; }')
    await change((d) => shift(d, held('both'), { x: 5, y: 0 }))
    expect(text()).toContain('.both { position: absolute; left: 15px; right: 15px; top: 4px; }')
  })
  it('is whole where only a browser counts in parts of a pixel: Firefox in sixtieths, Chrome in 64ths', async () => {
    await change((d) => shift(d, held('pinned'), { x: 5 + 1 / 60, y: -3 - 1 / 64 }))
    expect(text()).toContain('.pinned { position: absolute; right: 15px; bottom: 13px; }')
    await change((d) => shift(d, held('both'), { x: 0.25, y: 0 }))
    expect(text()).toContain('.both { position: absolute; left: 10.25px; right: 19.75px; top: 4px; }')
  })
  it('is one element’s alone where others share the rule', async () => {
    await change((d) => shift(d, held('s1'), { x: 8, y: 0 }))
    expect(tagOf('s1')).toContain('style="left: 20px"')
    expect(tagOf('s2')).not.toContain('style')
  })
  it('goes with a size drawn from the left or the top', async () => {
    draw({}, { both: [10, 4, 200, 50] })
    await change((d) => resize(d, held('both'), { x: 30, y: 4, width: 180, height: 50 }))
    expect(text()).toContain('.both { position: absolute; left: 30px; right: 20px; top: 4px; }')
  })
  it('leaves the flow and stands where it stood, and goes back into it', async () => {
    draw({}, { plain: [16, 80, 200, 30] })
    await change((d) => lift(d, held('plain')))
    expect(tagOf('plain')).toContain('style="position: absolute; left: 0; top: 0; width: 200px"')
    draw({ plain: { position: 'absolute', left: '0px', top: '0px' } }, { plain: [8, 8, 200, 30] })
    await change((d) => settle(d, drawn.view, drawn.key('plain'), { x: 16, y: 80 }))
    expect(tagOf('plain')).toContain('left: 8px; top: 72px')
    draw({ plain: { position: 'absolute', left: '8px', top: '72px' } })
    await change((d) => drop(d, held('plain')))
    expect(tagOf('plain')).toBe('<div id="plain" style="width: 200px">')
    await change((d) => drop(d, held('s1')))
    expect(tagOf('s1')).toContain('position: static; left: auto')
  })
})

it('a page goes as far down as the last thing on it', () => {
  draw({ body: { paddingBottom: '24px' } }, { plain: [0, 900, 100, 40], both: [0, 1200, 100, 0] })
  expect(contentHeight(drawn.view)).toBe(964)
})

describe('all that shows of an element', () => {
  const at = (x, y, width, height) => new DOMRect(x, y, width, height)
  const ink = async (body, places, words = []) => {
    const { board } = await boardOf({ home: [body, ''] })
    const boxes = Object.fromEntries(Object.entries(places).map(([id, one]) => [id, [one.x, one.y, one.width, one.height]]))
    const { view, key } = drawnFrame(board, 'home', { boxes })
    vi.spyOn(Element.prototype, 'getBoundingClientRect').mockImplementation(function () {
      return places[this.id] ?? at(0, 0, 0, 0)
    })
    const lines = Range.prototype.getClientRects
    Range.prototype.getClientRects = () => words
    onTestFinished(() => {
      vi.restoreAllMocks()
      Range.prototype.getClientRects = lines
    })
    return view.ink(key('it'))
  }

  it('is its box, and the letters that are higher than their lines are apart', async () => {
    const it = { it: at(20, 30, 200, 40) }
    expect(await ink('<h1 id="it">Tea</h1>', it, [at(20, 32, 60, 30)])).toEqual({ x: 20, y: 30, width: 200, height: 40 })
    expect(await ink('<h1 id="it">Tea</h1>', it, [at(20, 26, 60, 50)])).toEqual({ x: 20, y: 26, width: 200, height: 50 })
  })
  it('takes in its shadow and what it holds, as far as the frame goes', async () => {
    const shadow = 'style="box-shadow: rgba(0, 0, 0, 0.2) 0px 10px 20px 4px, rgb(0, 0, 0) 0px 0px 90px 0px inset"'
    expect(await ink(`<div id="it" ${shadow}></div>`, { it: at(100, 100, 50, 50) })).toEqual({ x: 76, y: 86, width: 98, height: 98 })
    expect(await ink(`<div id="it" ${shadow}></div>`, { it: at(10, 5, 50, 50) })).toEqual({ x: 0, y: 0, width: 84, height: 89 })
    expect(await ink('<div id="it"><b id="mark"></b></div>', { it: at(100, 100, 50, 50), mark: at(140, 90, 30, 20) })).toEqual({ x: 100, y: 90, width: 70, height: 60 })
  })
  it('leaves out what it cuts off, and what does not show', async () => {
    const places = { it: at(100, 100, 50, 50), mark: at(140, 90, 30, 20) }
    const box = { x: 100, y: 100, width: 50, height: 50 }
    expect(await ink('<div id="it" style="overflow: hidden"><b id="mark"></b></div>', places)).toEqual(box)
    expect(await ink('<div id="it"><b id="mark" style="visibility: hidden"></b></div>', { ...places, mark: at(140, 90, 30, 20) })).toEqual(box)
  })
})
