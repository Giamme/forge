// What a person or an AI does to a board's elements and frames.
import { beforeEach, describe, expect, it } from 'vitest'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import * as edit from '../../../internal/extensions/builtin/design/doc/edit.js'
import { value, walk } from '../../../internal/extensions/builtin/design/doc/markup.js'
import { fakeBridge } from './fake-bridge.js'

const HOME = `<!doctype html>
<html>
  <head>
    <title>Home</title>
  </head>
  <body>
    <ul>
      <li id="a">A</li>
      <li id="b">B</li>
      <li id="c">C</li>
      <li id="d">D</li>
    </ul>
    <button id="go" type="button">Go</button>
    <div class="card" id="card"><h2>Title</h2><p>Words <em>here</em></p></div>
    <p id="p">Text</p>
  </body>
</html>
`
const FILE = 'frames/home.html'
let project
let board
const node = (id) => {
  const all = [...walk(board.page(FILE).root)].filter((n) => n.type === 'element')
  return all.find((n) => value(n, 'id') === id) ?? all.find((n) => n.tag === id)
}
const keys = (...ids) => ids.map((id) => node(id).key)
const change = async (work) => {
  let got
  await board.change('Change', 'person', (d) => (got = work(d)))
  return got
}
const now = () => project.text(`shop/${FILE}`)
const list = () => /<ul>([\s\S]*)<\/ul>/.exec(now())[1].match(/>\w</g).join('').replace(/[<>]/g, '')

beforeEach(async () => {
  project = fakeBridge({
    'shop/board.json': JSON.stringify({ name: 'Shop', start: 'home', frames: [{ id: 'home', title: 'Home', file: FILE, x: 0, y: 0, width: 1280, height: 800 }] }, null, 2),
    'shop/tokens.css': ':root {}\n',
    [`shop/${FILE}`]: HOME,
  })
  board = await Board.open(project.bridge, 'shop')
})

describe('elements', () => {
  it('have a name and a selector of their own', () => {
    const page = board.page(FILE)
    expect(['a', 'card', 'p', 'ul'].map((id) => edit.nameOf(page, node(id)))).toEqual(['A', 'card', 'Text', 'List'])
    expect(['b', 'card', 'h2', 'em', 'ul', 'body'].map((id) => edit.refOf(page, node(id)))).toEqual(['#b', '#card', 'h2', 'em', 'ul', 'body'])
    const called = (style, within = '') => {
      const drawn = page.edit([{ start: node('card').start, end: node('card').start, text: `<div style="${style}">${within}</div>` }])
      return edit.nameOf(drawn, [...walk(drawn.root)].find((one) => one.type === 'element' && value(one, 'style')))
    }
    const round = 'width: 20px; border-radius: 50%; background: red'
    expect([called(round), called(round, '<b></b><p>In it</p>'), called('border-radius: 4px')]).toEqual(['Ellipse', 'Box', 'Box'])
    const twice = board.page(FILE).edit([{ start: node('card').start, end: node('card').start, text: '<div class="card"><h2>One</h2></div>' }])
    const h2 = [...walk(twice.root)].filter((n) => n.tag === 'h2').map((n) => edit.refOf(twice, n))
    expect(h2).toEqual(['.card:nth-of-type(1) > h2', '#card > h2'])
    // The rows of a table stand in a tbody once a browser has read them.
    const table = board.page(FILE).edit([{ start: node('p').start, end: node('p').start, text: '<table><tr><td>1</td></tr><tr><td>2</td></tr></table>' }])
    expect([...walk(table.root)].filter((n) => n.tag === 'tr').map((n) => edit.refOf(table, n))).toEqual(['table tr:nth-of-type(1)', 'table tr:nth-of-type(2)'])
  })

  it('move in the order they stood, wherever they came from', async () => {
    const ul = node('ul').key
    await change((d) => edit.moveTo(d, FILE, keys('c', 'a'), ul, 4))
    expect(list()).toBe('BDAC')
    await change((d) => edit.moveTo(d, FILE, keys('a', 'c'), ul, 0))
    expect(list()).toBe('ACBD')
    await change((d) => edit.moveTo(d, FILE, keys('d', 'p'), ul, 1))
    expect(list()).toBe('ADCB') // the paragraph is not one letter
    expect(now()).toContain('<li id="d">D</li>\n      <p id="p">Text</p>\n      <li id="c">')
  })

  it('are copied, without their ids, removed, grouped and let out', async () => {
    const [copy] = await change((d) => edit.copyOf(d, FILE, keys('b')))
    expect(list()).toBe('ABBCD')
    expect(value(board.page(FILE).node(copy), 'id')).toBeNull()
    await change((d) => edit.removeAll(d, FILE, [copy, ...keys('a')]))
    expect(list()).toBe('BCD')
    const box = await change((d) => edit.group(d, FILE, keys('d', 'b')))
    expect(now()).toContain('<div>\n        <li id="b">B</li>\n        <li id="d">D</li>\n      </div>\n      <li id="c">')
    const out = await change((d) => edit.ungroup(d, FILE, box))
    expect(out).toEqual(keys('b', 'd'))
    expect(list()).toBe('BDC')
  })

  it('are grouped from several boxes, and one that only held them goes with it, not one that shows something', async () => {
    const boxes = '<div style="display: flex; gap: 8px"><span id="x">X</span></div><div style="background: red"><i id="y">Y</i></div><div class="keep"><i id="z">Z</i></div><div><span><b id="w">W</b></span></div>'
    await change((d) => edit.setHtml(d, FILE, keys('p')[0], `<section id="all">${boxes}</section>`))
    await change((d) => edit.group(d, FILE, keys('go', 'x', 'y', 'z', 'w')))
    expect(now().replace(/\s*\n\s*/g, '')).toContain('<section id="all"><div style="background: red"></div><div class="keep"></div></section>')
  })

  it('come in clean', async () => {
    const [key] = await change((d) => edit.insertHtml(d, FILE, node('ul').key, 0, '<meta charset="utf-8"><li onclick="x()" class="new">New<script>alert(1)</script></li>'))
    expect(now()).toContain('<ul>\n      <li class="new">New</li>\n')
    expect(edit.nameOf(board.page(FILE), board.page(FILE).node(key))).toBe('New')
  })

  it('lead somewhere from a form, by the button that sends it', async () => {
    await change((d) => edit.setHtml(d, FILE, keys('card')[0], '<form action="thanks.html"><input><button type="button">Clear</button><button id="pay">Pay</button><button formaction="later.html">Later</button></form>'))
    const page = board.page(FILE)
    const list = edit.linksOf(page).filter(({ address }) => address.endsWith('.html'))
    expect(list.map(({ key, address }) => [edit.nameOf(page, page.node(key)), address])).toEqual([['Pay', 'thanks.html'], ['Later', 'later.html']])
  })

  it('go into the nearest one that takes them', () => {
    const page = board.page(FILE)
    expect(edit.containerOf(page, node('em').key)).toBe(node('card'))
    expect(edit.containerOf(page, node('a').key)).toBe(node('ul'))
    expect(edit.containerOf(page, node('p').key)).toBe(page.body)
  })
})

describe('a lock', () => {
  const locks = (id) => edit.locksOf(node(id)).map((n) => n.tag)
  it('stands in the file, and holds what is in it', async () => {
    await change((d) => edit.setLocked(d, FILE, node('card').key, true))
    expect(now()).toContain('<div class="card" id="card" data-locked><h2>')
    expect([locks('card'), locks('em'), locks('p')]).toEqual([['div'], ['div'], []])
    expect([edit.isLocked(node('h2')), edit.isLocked(node('body'))]).toEqual([true, false])
    expect(edit.lockIn(node('body'))).toBe(node('card'))
    expect(edit.lockIn(node('h2'))).toBeNull()
    await change((d) => edit.setLocked(d, FILE, node('card').key, false))
    expect(now()).toBe(HOME)
  })
  it('goes from an element and all in it at once', async () => {
    await change((d) => ['card', 'h2', 'em'].forEach((id) => edit.setLocked(d, FILE, node(id).key, true)))
    expect(now().match(/data-locked/g)).toHaveLength(3)
    await change((d) => edit.unlockIn(d, FILE, node('card').key))
    expect(now()).toBe(HOME)
  })
})

describe('frames', () => {
  it('are made beside the others, with a page that links the tokens', async () => {
    const id = await change((d) => edit.addFrame(d, { title: 'Home', width: 390, height: 844 }))
    expect(board.frame(id)).toMatchObject({ id: 'home-2', title: 'Home', file: 'frames/home-2.html', x: 1400, y: 0 })
    expect(project.text('shop/frames/home-2.html')).toContain('<link rel="stylesheet" href="../tokens.css" />')
    expect(project.text('shop/frames/home-2.html')).not.toContain('components.css')
  })
  it('are copied with their page, or show the same one at another size', async () => {
    const copy = await change((d) => edit.copyFrame(d, 'home'))
    expect(board.frame(copy)).toMatchObject({ title: 'Home copy', file: 'frames/home-copy.html', x: 1400 })
    expect(project.text('shop/frames/home-copy.html')).toBe(HOME)
    const phone = await change((d) => edit.copyFrame(d, 'home', { same: true, width: 390, height: 844, title: 'Home, phone' }))
    expect(board.frame(phone)).toMatchObject({ file: FILE, x: 2800, width: 390 })
    expect(board.frames.map((f) => f.id)).toEqual(['home', phone, copy])
  })
  it('stay within what board.json takes, in whole pixels', async () => {
    const id = await change((d) => edit.addFrame(d, { title: 'Dot', width: 0.4, height: 12.6, x: 10.5, y: -3e9 }))
    expect(board.frame(id)).toMatchObject({ x: 11, y: -200000, width: 16, height: 16 })
    await change((d) => d.set(id, { width: 390.4, height: 99999, y: 12.2, note: 'Long' }))
    expect(board.frame(id)).toMatchObject({ x: 11, y: 12, width: 390, height: 20000, note: 'Long' })
  })
  it('that grow have the rows under them make room, and no more than that', async () => {
    const add = (title, x, y) => change((d) => edit.addFrame(d, { title, width: 1280, height: 800, x, y }))
    const under = await add('Under', 0, 960)
    const beside = await add('Beside it', 1400, 960)
    const right = await add('Right', 1400, 0)
    const at = (id) => [board.frame(id).x, board.frame(id).y]
    await change((d) => edit.setHeight(d, 'home', 860))
    expect(at(under)).toEqual([0, 960])
    await change((d) => edit.setHeight(d, 'home', 1000))
    expect([at(under), at(beside), at(right)]).toEqual([[0, 1100], [1400, 1100], [1400, 0]])
    expect(edit.spotFor(board.draft(), { width: 390, height: 844 }, board.frame(right), { under: true })).toEqual({ x: 2800, y: 960 })
  })
})
