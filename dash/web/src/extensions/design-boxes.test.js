// A new box around things, and its end: nothing on the page moves by it, whatever lays the things out.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { strung } from '../../../internal/extensions/builtin/design/doc/wrap.js'
import { value } from '../../../internal/extensions/builtin/design/doc/markup.js'
import { COMMANDS, command, press } from '../../../internal/extensions/builtin/design/view/commands.js'
import { studioOf } from './drawn-frame.js'

afterEach(() => document.body.replaceChildren())

let on
const open = async (body, styles = {}, boxes = {}, css = '') => (on = await studioOf({ home: [body, css], cart: ['<p id="p">Bag</p>', ''] }, { home: { styles, boxes } }))
const run = (id) => command(id).run(on.studio)
const text = async () => (await on.board.busy, on.text())
// tagOf is the tag right around an element.
const around = async (id) => (await text()).match(new RegExp(`<\\w+[^>]*>(?=\\s*<\\w+ (?:[^>]* )?id="${id}")`))?.[0]
const tag = async (id) => (await text()).match(new RegExp(`<\\w+ (?:[^>]* )?id="${id}"[^>]*>`))?.[0]
const picked = () => on.studio.items.map(({ node }) => value(node, 'id') ?? node.tag)

const ROW = '<div id="row"><i id="a">A</i><i id="b">B</i><i id="c">C</i><i id="d">D</i></div>'
const flex = (more) => ({ display: 'flex', columnGap: '16px', rowGap: '16px', justifyContent: 'normal', ...more })
const item = (more) => ({ minWidth: 'auto', minHeight: 'auto', ...more })
const cell = (x, width, more = {}) => ({ box: [x, 0, width, 40], ...more })

describe('a box in a row', () => {
  const four = async (own, each, boxes) => {
    const ids = ['a', 'b', 'c', 'd']
    await open(ROW, { row: flex(own), ...Object.fromEntries(ids.map((id, i) => [id, item(Array.isArray(each) ? each[i] : each)])) }, { row: [0, 0, 700, 40], ...Object.fromEntries(ids.map((id, i) => [id, boxes[i].box])) })
  }
  const even = [cell(0, 100), cell(116, 100), cell(232, 100), cell(348, 100)]

  it('has the gap of the row it is in', async () => {
    await four({}, {}, even)
    on.pick(['b', 'c'])
    run('group')
    expect(await around('b')).toBe('<div style="display: flex; gap: 16px">')
    expect(picked()).toEqual(['div'])
  })
  it('says the gap by its token where the row does', async () => {
    on = await studioOf({ home: [ROW, '      #row { display: flex; gap: var(--space-4); }\n'] }, { home: { styles: { row: flex({ alignItems: 'center' }), a: item(), b: item() }, boxes: { a: even[0].box, b: even[1].box } } })
    on.pick(['a', 'b'])
    run('group')
    expect(await around('a')).toBe('<div style="display: flex; gap: var(--space-4); align-items: center">')
  })
  it('takes the share of the room they had, the gap between them with it', async () => {
    const card = { flexGrow: '1', flexBasis: '0%', paddingLeft: '12px', paddingRight: '12px' }
    await four({}, card, even)
    on.pick(['a', 'b'])
    run('group')
    expect(await around('a')).toBe('<div style="flex: 2 1 64px; display: flex; gap: 16px">')
  })
  it('stands in the place of the only one in it, which fills it', async () => {
    await four({ alignItems: 'center' }, [{ flexGrow: '1', flexBasis: '0%', alignSelf: 'flex-end' }, {}, {}, { flexShrink: '0' }], even)
    on.pick(['a'])
    run('group')
    expect(await around('a')).toBe('<div style="flex: 1; align-self: flex-end; display: grid">')
    on.pick(['d'])
    run('group')
    expect(await around('d')).toBe('<div style="flex: none; display: grid">')
  })
  it('takes over how a row spreads or breaks into lines when it takes in all of it', async () => {
    await four({ justifyContent: 'space-between' }, {}, [cell(0, 50), cell(200, 50), cell(400, 50), cell(650, 50)])
    on.pick(['a', 'b', 'c', 'd'])
    run('group')
    expect(await around('a')).toBe('<div style="flex: 1 1 auto; display: flex; gap: 166.67px; justify-content: space-between">')
    await four({ flexWrap: 'wrap' }, {}, [cell(0, 100), cell(116, 100), cell(0, 100), cell(116, 100)])
    on.pick(['a', 'b', 'c', 'd'])
    run('group')
    expect(await around('a')).toBe('<div style="flex: 1 1 auto; display: flex; flex-wrap: wrap; gap: 16px">')
  })
  it('lays them out from the start when a person asks for a line', async () => {
    await four({ alignItems: 'center' }, {}, even)
    on.pick(['b', 'c'])
    run('layout')
    expect(await around('b')).toBe('<div style="display: flex; gap: 16px; align-items: center">')
  })
})

describe('a box in a grid', () => {
  const GRID = '<div id="grid"><p id="a">A</p><p id="b">B</p><p id="c">C</p><p id="d">D</p></div>'
  const grid = (more) => ({ display: 'grid', gridTemplateColumns: '100px 100px', columnGap: '10px', rowGap: '10px', ...more })
  const boxes = { a: [0, 0, 100, 40], b: [110, 0, 100, 40], c: [0, 50, 100, 40], d: [110, 50, 100, 40] }

  it('spans the columns it takes in, and has them for its own', async () => {
    await open(GRID, { grid: grid() }, boxes)
    on.pick(['a', 'b'])
    run('group')
    expect(await around('a')).toBe('<div style="grid-column: span 2; display: grid; grid-template-columns: subgrid">')
  })
  it('goes over every row of what it takes in', async () => {
    await open(GRID, { grid: grid() }, boxes)
    on.pick(['a', 'b', 'c', 'd'])
    run('group')
    expect(await around('a')).toBe('<div style="grid-column: 1 / -1; display: grid; grid-template-columns: subgrid; row-gap: 10px">')
  })
  it('stands where the only one in it said it does, and gives that back', async () => {
    await open(GRID.replace('<p id="b">', '<p id="b" style="grid-column: span 2">'), { grid: grid(), b: { gridColumnStart: 'span 2', gridColumnEnd: 'auto' } }, boxes)
    on.pick(['b'])
    run('group')
    expect(await around('b')).toBe('<div style="grid-column: span 2; display: grid">')
    expect(await tag('b')).toBe('<p id="b" style="grid-column: auto">')
    on.said.home.styles.b = { gridColumnStart: 'auto', gridColumnEnd: 'auto' }
    run('ungroup')
    expect(await tag('b')).toBe('<p id="b" style="grid-column: span 2">')
    expect(await around('b')).toBeUndefined()
  })
  it('is a line of its own when a person asks for one, each as wide as it was', async () => {
    await open(GRID, { grid: grid() }, boxes)
    on.pick(['a', 'b'])
    run('layout')
    expect(await around('a')).toBe('<div style="grid-column: span 2; display: flex; gap: 10px">')
  })
})

describe('a box among words and blocks', () => {
  it('is a span around words, and leaves the line as it is', async () => {
    await open('<p id="p">Tea <b id="b">of the day</b> and <a id="a" href="#">more</a></p>', { b: { display: 'inline' }, a: { display: 'inline' } })
    on.pick(['b', 'a'])
    run('group')
    expect(await text()).toContain('<p id="p">Tea <span><b id="b">of the day</b> and <a id="a" href="#">more</a></span></p>')
  })
  it('in a line, has the space between them as its gap and the space around them around it', async () => {
    const margins = (top, bottom) => ({ marginTop: `${top}px`, marginBottom: `${bottom}px` })
    await open('<h1 id="h">Tea</h1><p id="p">Of the day</p><p id="q">And more</p>', { h: margins(20, 20), p: margins(16, 16), q: margins(16, 16) }, { h: [0, 20, 400, 40], p: [0, 80, 400, 20], q: [0, 116, 400, 20] })
    on.pick(['h', 'p'])
    run('layout')
    expect(await around('h')).toBe('<div style="margin-top: 20px; margin-bottom: 16px; display: flex; flex-direction: column; gap: 20px">')
    expect(await tag('p')).toBe('<p id="p" style="margin-top: 0; margin-bottom: 0">')
  })
  const KEY = { display: 'inline', lineHeight: '24px', paddingTop: '2px', paddingBottom: '2px', borderTopWidth: '1px', borderBottomWidth: '1px' }
  it('leaves a key as high as its letters, and stands on the line as what is in it did', async () => {
    await open('<p id="p">Press <kbd id="k">Ctrl</kbd> to go on, <a id="a" href="#">or not</a></p>', { k: { ...KEY, verticalAlign: '-3.2px' }, a: { display: 'inline', lineHeight: '24px' } }, { k: [40, 0, 50, 23], a: [140, 2, 40, 20] })
    on.pick(['k'])
    run('layout')
    expect(await around('k')).toBe('<span style="vertical-align: -3.2px; display: inline-flex">')
    expect(await tag('k')).toBe('<kbd id="k" style="line-height: normal">')
    on.pick(['a'])
    run('layout')
    expect(await tag('a')).toBe('<a id="a" href="#">')
  })
  it('leaves the lines of a mark that goes over several of them as they are', async () => {
    await open('<p id="p">Tea <mark id="k">of the day, and of the next one</mark> and more</p>', { k: { display: 'inline', lineHeight: '24px', backgroundColor: 'rgb(255, 255, 0)' } }, { k: [40, 0, 50, 48] })
    on.pick(['k'])
    run('layout')
    expect(await tag('k')).toBe('<mark id="k">')
  })
  it('has a word that is lifted out of its line stay where it is, and a key as high as it is', async () => {
    const word = { display: 'inline', lineHeight: '24px' }
    await open('<p id="p">Tea <b id="b">of the day</b> and <kbd id="k">Ctrl</kbd></p>', { b: word, k: KEY }, { b: [40, 102, 50, 18], k: [140, 100, 50, 23] })
    const { home } = on.said
    // As a box of its own the word is as high as a line.
    const lifted = { styles: { ...home.styles, b: { ...word, display: 'block', position: 'absolute', left: '0px', top: '0px' } }, boxes: { ...home.boxes, b: [0, 0, 50, 24] } }
    Object.defineProperty(on.said, 'home', { get: () => (/absolute/.test(on.board.page('frames/home.html').text) ? lifted : home) })
    on.pick(['b'])
    run('free')
    expect(await tag('b')).toBe('<b id="b" style="position: absolute; left: 40px; top: 99px; width: 50px">')
    on.pick(['k'])
    run('free')
    expect(await tag('k')).toMatch(/line-height: normal/)
  })
  it.each([
    ['the table', '<table><tr id="it"><td id="t">Oolong</td></tr></table>'],
    ['the table', '<table><tr><td id="it">Oolong</td></tr></table>'],
    ['the field', '<select><option id="it">Oolong</option></select>'],
    ['the group', '<fieldset><legend id="it">Tea</legend></fieldset>'],
    ['the box', '<details><summary id="it">More</summary></details>'],
  ])('does not take a part out of what it stands in: pick %s', async (what, html) => {
    await open(html)
    on.pick(['it'])
    for (const id of ['group', 'layout', 'free']) expect(() => run(id)).toThrow(`pick ${what}`)
  })
})

describe('what stands free', () => {
  const free = (left, top, more) => ({ position: 'absolute', left: `${left}px`, top: `${top}px`, ...more })
  const LOOSE = '<main id="main"><i id="a" style="position: absolute; left: 200px; top: 10px">A</i><i id="b" style="position: absolute; left: 10px; top: 10px">B</i><i id="c" style="position: absolute; right: 20px; top: 10px">C</i></main>'

  it('is laid out in the order it stands in on the canvas', async () => {
    await open(LOOSE, { a: free(200, 10), b: free(10, 10) }, { a: [200, 10, 50, 20], b: [10, 10, 40, 20] })
    on.pick(['a', 'b'])
    run('layout')
    const said = await text()
    expect(said.indexOf('id="b"')).toBeLessThan(said.indexOf('id="a"'))
    expect(said).toMatch(/<div style="position: absolute; left: [^"]*display: flex; gap: 150px">/)
    expect(await tag('a')).toBe('<i id="a" style="position: static; left: auto; top: auto">'.replace(/ style="[^"]*"/, '')) // nothing of its place is left
  })
  it('keeps the side it is held by', async () => {
    await open(LOOSE, { c: free(0, 10, { left: '330px', right: '20px' }) }, { c: [330, 10, 50, 20] })
    on.pick(['c'])
    run('group')
    expect(await tag('c')).toMatch(/right: /)
    expect(await tag('c')).not.toMatch(/left: /)
  })
})

describe('what is hidden', () => {
  it('has no place: what needs one says so, and nothing is half made', async () => {
    await open('<p id="a" style="display: none">A</p><p id="b">B</p>', { a: { display: 'none' } })
    const said = vi.spyOn(on.studio.bridge.ui, 'toast')
    on.pick(['a'])
    for (const id of ['group', 'layout', 'free', 'left', 'middle']) {
      said.mockClear()
      await on.studio.attempt(() => run(id))
      expect(said.mock.calls[0]?.[0].title, id).toBe('Show A first: what is hidden has no place')
      expect(on.board.over).toBeNull()
    }
    expect(on.board.steps.list).toEqual([])
  })
  it('goes along into a box with what is shown', async () => {
    await open('<p id="a">A</p><p id="b" style="display: none">B</p>', { b: { display: 'none' } })
    on.pick(['a', 'b'])
    run('group')
    expect(await text()).toMatch(/<div>\s*<p id="a">A<\/p>\s*<p id="b" style="display: none">B<\/p>\s*<\/div>/)
  })
})

describe('a command that fails', () => {
  it('leaves the board as it is, and what others write comes in', async () => {
    await open('<p id="a">A</p>')
    await on.studio.attempt(() => {
      const draft = on.board.draft()
      draft.edit('frames/home.html', [{ start: 0, end: 0, text: '<!-- half -->' }])
      on.studio.show(draft)
      throw new Error('No')
    })
    expect(on.board.text('frames/home.html')).not.toContain('half')
    on.project.put('shop/frames/home.html', '<p id="a">Theirs</p>')
    await on.studio.follow()
    expect(on.board.text('frames/home.html')).toContain('Theirs')
  })
  it('one frame has nothing to line up with, and its key does nothing', async () => {
    await open('<p id="a">A</p>')
    on.studio.pick([{ frame: 'home' }])
    const lines = COMMANDS.filter((c) => c.title.startsWith('Align'))
    expect(lines).toHaveLength(6)
    expect(lines.filter((c) => c.when(on.studio))).toEqual([])
    // It stays Design's all the same: neither the app nor the browser gets it.
    expect(press(on.studio, { key: 'a', code: 'KeyA', altKey: true })).toBe(true)
    expect(on.board.undoes).toBeNull()
    on.studio.pick([{ frame: 'home' }, { frame: 'cart' }])
    expect(lines.every((c) => c.when(on.studio))).toBe(true)
  })
})

it('boxes in a line are read as a designer reads them', () => {
  const box = (x, y, width, height) => ({ x, y, width, height })
  expect(strung([box(0, 0, 50, 20), box(60, 0, 50, 20), box(120, 0, 50, 20)])).toEqual({ axis: 'x', gap: 10, align: null })
  expect(strung([box(0, 0, 20, 20), box(30, 5, 80, 10)])).toEqual({ axis: 'x', gap: 10, align: 'center' })
  expect(strung([box(0, 0, 80, 20), box(0, 28, 40, 20)])).toEqual({ axis: 'y', gap: 8, align: 'flex-start' })
  expect(strung([box(0, 0, 80, 20), box(40, 28, 40, 20)])).toEqual({ axis: 'y', gap: 8, align: 'flex-end' })
  expect(strung([box(0, 0, 40, 40), box(50, 7, 80, 20), box(140, 3, 30, 11)], { loose: 'baseline' }).align).toBe('baseline')
  expect(strung([box(5, 5, 300, 10)], { along: 'y' }).axis).toBe('y')
})
