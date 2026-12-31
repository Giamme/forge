// The finer looks: the tracks and areas of a grid, filters, transitions, lines of text and the part of a picture that shows. What
// the pane writes is plain CSS, and what it cannot read stays as it is.
import { beforeEach, describe, expect, it, vi } from 'vitest'
import { focusFor, focusOf, FILTERS, inSight, linesOf, plain, readFilter, readTransition, saysFocus, writeFilter, writeTransition } from '../../../internal/extensions/builtin/design/doc/finer.js'
import { areasIn, asManyAs, named, placeIn, pulled, saysAreas, saysMany, saysPlace, saysTracks, tracksIn } from '../../../internal/extensions/builtin/design/doc/tracks.js'
import { around, callAreas, saidOf } from '../../../internal/extensions/builtin/design/view/cells.js'
import { Inspector } from '../../../internal/extensions/builtin/design/view/inspector.js'
import { drawsInJsdom } from './design-desk.js'
import { studioOf } from './drawn-frame.js'

describe('the tracks of a grid', () => {
  it('are read as a list and written as short as it goes', () => {
    expect(tracksIn('repeat(3, 1fr)')).toEqual(['1fr', '1fr', '1fr'])
    expect(tracksIn('240px minmax(0, 1fr) repeat(2, auto 8px)')).toEqual(['240px', 'minmax(0, 1fr)', 'auto', '8px', 'auto', '8px'])
    for (const other of ['subgrid', '[full-start] 1fr [full-end]', 'repeat(auto-fit, minmax(200px, 1fr))']) expect(tracksIn(other)).toBeNull()
    expect([saysTracks(['1fr', '1fr', '1fr']), saysTracks(['1fr', '2fr']), saysTracks([])]).toEqual(['repeat(3, 1fr)', '1fr 2fr', 'none'])
  })
  it('take as many as fit, and none wider than the grid', () => {
    expect(asManyAs('repeat(auto-fit, minmax(200px, 1fr))')).toEqual({ least: '200px', fill: false })
    const said = saysMany({ least: '200px', fill: true })
    expect(said).toBe('repeat(auto-fill, minmax(min(200px, 100%), 1fr))')
    expect(asManyAs(said)).toEqual({ least: '200px', fill: true })
    expect(asManyAs('repeat(3, 1fr)')).toBeNull()
  })
  it('share what they shared when the line between them is pulled, and a fixed one gets its size', () => {
    expect(pulled(['1fr', '1fr'], 0, 100, [200, 200])).toEqual(['1.5fr', '0.5fr'])
    expect(pulled(['240px', '1fr'], 0, 20, [240, 700])).toEqual(['260px', '1fr'])
    expect(pulled(['1fr', '240px'], 0, 20, [700, 240])).toEqual(['1fr', '220px'])
    expect(pulled(['auto'], 0, -500, [100])).toEqual(['8px'])
  })
  it('hold areas, each a block, and one that is cut in two loses its name', () => {
    const size = { columns: 3, rows: 2 }
    const head = named([], 'head', { column: 0, row: 0, columns: 3, rows: 1 }, size)
    expect(saysAreas(head)).toBe('"head head head" ". . ."')
    expect(saysAreas(named(head, 'side', { column: 0, row: 0, columns: 1, rows: 2 }, size))).toBe('"side . ." "side . ."')
    expect(areasIn(saysAreas(head))).toEqual(head)
    expect(saysAreas(named(head, null, { column: 0, row: 0, columns: 1, rows: 1 }, size))).toBe('none')
  })
  it('say where a thing stands in them', () => {
    expect([placeIn('2', 'span 2'), placeIn('1', '-1').isWhole, placeIn('auto', 'auto'), placeIn('2', '5').span]).toMatchObject([{ at: 2, span: 2 }, true, { at: null, span: 1 }, 3])
    expect([saysPlace({ at: 2, span: 2 }), saysPlace({ span: 3 }), saysPlace({}), saysPlace({ isWhole: true })]).toEqual(['2 / span 2', 'span 3', null, '1 / -1'])
  })
})

describe('what is said of a look in several parts', () => {
  const [brightness] = FILTERS
  const hue = FILTERS.find(({ name }) => name === 'hue-rotate')
  it('is changed in one of them, and the others stay', () => {
    expect([readFilter('blur(4px) brightness(0.8)', brightness), readFilter('none', brightness), readFilter('brightness(var(--x))', brightness), readFilter('hue-rotate(90deg)', hue)]).toEqual([80, 100, null, 90])
    expect(writeFilter('brightness(0.8) blur(4px)', brightness, 120)).toBe('brightness(120%) blur(4px)')
    expect(writeFilter('brightness(0.8) blur(4px)', brightness, 100)).toBe('blur(4px)')
    expect(writeFilter('brightness(0.8)', brightness, 100)).toBeNull()
    expect(writeFilter('none', hue, 40)).toBe('hue-rotate(40deg)')
  })
  it('is how it changes, all of it in one way, with tokens', () => {
    const kindOf = (name) => ({ '--quick': 'time', '--soft': 'ease' })[name]
    expect(readTransition('color var(--quick) var(--soft), background-color var(--quick) var(--soft)', kindOf)).toEqual({ what: 'color, background-color', time: 'var(--quick)', ease: 'var(--soft)', wait: '' })
    expect(readTransition('opacity 200ms ease-in 50ms')).toEqual({ what: 'opacity', time: '200ms', ease: 'ease-in', wait: '50ms' })
    expect([readTransition('none'), readTransition(null), readTransition('color 1s, width 2s')]).toEqual([null, null, undefined])
    expect(writeTransition({ what: 'color, opacity', time: '150ms', ease: 'ease-out' })).toBe('color 150ms ease-out, opacity 150ms ease-out')
  })
  it('is found among those to choose, however a browser says it', () => {
    expect(plain('linear-gradient(rgb(0, 0, 0) 70%, rgba(0, 0, 0, 0))')).toBe('linear-gradient(#000 70%, transparent)')
    expect(plain('circle(50% at 50% 50%)')).toBe('circle(50%)')
  })
  it('is how lines break and how many show', () => {
    const of = (said) => linesOf((name) => said[name] ?? '')
    expect(of({})).toEqual({ wrap: 'wrap', most: null })
    expect(of({ 'white-space': 'nowrap', 'text-overflow': 'ellipsis' }).wrap).toBe('cut')
    expect(of({ 'text-wrap-style': 'balance', '-webkit-line-clamp': '3' })).toEqual({ wrap: 'balance', most: 3 })
  })
  it('is the part of a picture that shows, in both directions', () => {
    expect([focusOf('50% 0%'), focusOf('left bottom'), focusOf('center'), focusOf('10px 20px')]).toEqual([{ x: 50, y: 0 }, { x: 0, y: 100 }, { x: 50, y: 50 }, null])
    const part = inSight({ width: 400, height: 200 }, { width: 100, height: 100 }, { x: 25, y: 50 })
    expect(part).toEqual({ x: 0.125, y: 0, width: 0.5, height: 1 })
    expect(saysFocus(focusFor(part))).toBe('25% 50%')
    expect(saysFocus({ x: 50, y: 50 })).toBeNull()
  })
})

describe('in the pane', () => {
  let on
  let pane
  beforeEach(async () => {
    drawsInJsdom()
    vi.stubGlobal('ResizeObserver', class { observe() {} disconnect() {} })
    on = await studioOf({ home: ['<div class="grid" id="grid"><b id="a">A</b><i id="b">B</i></div>', '.grid { display: grid; grid-template-columns: repeat(auto-fit, minmax(200px, 1fr)); grid-template-areas: "a b"; }\n#a:hover { color: red }'] }, { home: { styles: { grid: { display: 'grid', gridTemplateColumns: '200px 200px' } } } })
    pane = new Inspector(on.studio, document.body.appendChild(document.createElement('div')), { components: () => '', board: () => '' })
  })
  it('a grid is found from what stands in it, and what it says is read', () => {
    on.pick(['a'])
    const { item, child } = around(on.studio.one)
    expect([on.studio.called(item), child.node.tag]).toEqual(['grid', 'b'])
    expect(saidOf(on.studio, item)).toMatchObject({ x: { many: { least: '200px' }, tracks: null }, areas: '"a b"' })
  })
  it('how it changes is said of the thing itself, also while a state of it is looked at', async () => {
    on.pick(['a'])
    on.studio.setState('hover')
    pane.draw()
    const add = [...pane.el.querySelectorAll('button')].find((one) => one.getAttribute('aria-label') === 'Let it take a moment')
    add.click()
    await on.board.busy
    const text = await on.text()
    expect(text).toMatch(/transition: all 150ms/)
    expect(/#a:hover \{([^}]*)\}/.exec(text)[1]).not.toMatch(/transition/)
    expect(on.studio.state).toBe('hover')
  })
  it('its areas stand under one another at a width where it has other columns', async () => {
    const wide = { styles: { grid: { display: 'grid', gridTemplateColumns: '1fr 200px' } } }
    on = await studioOf({ home: ['<div class="grid" id="grid"><b id="a">A</b><i id="b">B</i></div>', '.grid { display: grid; grid-template-columns: 1fr 200px }\n@media (max-width: 320px) { .grid { grid-template-columns: 1fr } }'] }, { home: wide })
    on.pick(['grid'])
    const phone = async () => /320px\) \{([^]*?\})/.exec(await on.text())[1]
    await callAreas(on.studio, on.studio.one, 'Call it', [['main', 'side']])
    await on.board.busy
    expect(await on.text()).toMatch(/200px; grid-template-areas: "main side"/)
    expect(await phone()).toMatch(/grid-template-areas: "main" "side"/)
    await callAreas(on.studio, on.studio.one, 'Take it away', [['.', 'side']])
    await on.board.busy
    expect(await phone()).toMatch(/grid-template-areas: "side"/)
    // What somebody has said for it stays.
    await on.board.change('By hand', 'You', (draft) => draft.write('frames/home.html', draft.text('frames/home.html').replace('grid-template-areas: "side"', 'grid-template-areas: "side ."')))
    await callAreas(on.studio, on.studio.one, 'Call it', [['main', 'side']])
    await on.board.busy
    expect(await phone()).toMatch(/"side \."/)
  })
})
