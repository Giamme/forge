// A whole page whose things stand free, laid out with one key: what stands side by side goes into rows and grids of its own,
// and nothing moves by it.
import { afterEach, describe, expect, it } from 'vitest'
import { press } from '../../../internal/extensions/builtin/design/view/commands.js'
import { wayOf } from '../../../internal/extensions/builtin/design/doc/laying.js'
import { elements, value } from '../../../internal/extensions/builtin/design/doc/markup.js'
import { studioOf } from './drawn-frame.js'

const SHIFT_A = new KeyboardEvent('keydown', { key: 'A', shiftKey: true })
const type = { fontSize: '16px', lineHeight: '24px', textAlign: 'start' }

// saysOf are the values that an element says itself, by the names that a browser gives them.
const saysOf = (node) => Object.fromEntries([...(value(node, 'style') ?? '').matchAll(/([\w-]+):\s*([^;]+)/g)].map(([, name, to]) => [name.replace(/-(\w)/g, (_, letter) => letter.toUpperCase()), to]))

// page has the things of a page laid out by Shift A: {id: [tag, x, y, width, height, what else it says, what else its tag says]}, in
// a window of wide by high, or those of them that are picked. It gives back the body. Nothing is laid out here, so every thing stays where it is said to be, and a box that is
// made is around what is in it.
async function page(things, { wide = 1280, high = 800, pick = null } = {}) {
  const ids = Object.keys(things)
  const say = (id, [tag, x, y, , , more = '', name = '']) => `<${tag} id="${id}"${name && ` ${name}`} style="${tag === 'p' ? 'margin: 0; ' : ''}position: absolute; left: ${x}px; top: ${y}px${more && `; ${more}`}"${tag === 'input' ? ' />' : `>${tag === 'div' ? '' : id}</${tag}>`}`
  const board = { forge_design_board: 1, name: 'Shop', tokens: 'tokens.css', frames: [{ id: 'home', title: 'Home', file: 'frames/home.html', x: 0, y: 0, width: wide, height: high }] }
  const it = await studioOf({ home: [ids.map((id) => say(id, things[id])).join('')] }, {}, { 'shop/board.json': JSON.stringify(board), 'shop/tokens.css': ':root {}\n' })
  const { viewOf } = it.studio.canvas
  it.studio.canvas.viewOf = (frame) => {
    const view = viewOf(frame)
    const first = view.style
    view.style = (key) => ({ ...first(key), ...type, ...saysOf(view.page.node(key)) })
    view.box = (key) => {
      const node = view.page.node(key)
      if (node.tag === 'body') return { x: 0, y: 0, width: wide, height: 0 }
      const [, x, y, width, height] = things[value(node, 'id')] ?? []
      if (width) return { x, y, width, height }
      const boxes = elements(node).map((kid) => view.box(kid.key))
      const [left, top] = [Math.min(...boxes.map((box) => box.x)), Math.min(...boxes.map((box) => box.y))]
      return { x: left, y: top, width: Math.max(...boxes.map((box) => box.x + box.width)) - left, height: Math.max(...boxes.map((box) => box.y + box.height)) - top }
    }
    return view
  }
  const said = []
  it.studio.bridge.ui.toast = async ({ title }) => said.push(title)
  it.studio.pick(pick ? pick.map((id) => ({ frame: 'home', key: it.key(id) })) : [{ frame: 'home', key: null }])
  press(it.studio, SHIFT_A)
  const text = await it.text()
  return { it, said, body: text.match(/<body[\s\S]*<\/body>/)[0].replace(/\s*\n\s*/g, '') }
}
afterEach(() => document.body.replaceChildren())


describe('a page laid out as it stands', () => {
  it('keeps in its middle what stands there, at any size of the window', async () => {
    const { body } = await page({ title: ['p', 440, 356, 400, 48], words: ['p', 500, 420, 280, 24] })
    expect(body).toBe('<body style="display: flex; flex-direction: column; gap: 16px; align-items: center; justify-content: center; padding: 24px; min-height: 100vh"><p id="title" style="margin: 0;">title</p><p id="words" style="margin: 0;">words</p></body>')
  })
  it('puts what is in the middle only together, as a form is, into one box, which gives way on a phone', async () => {
    const { body } = await page({
      title: ['p', 460, 280, 180, 40],
      mail: ['input', 460, 344, 360, 44, 'width: 360px'],
      word: ['input', 460, 404, 360, 44, 'width: 360px'],
      go: ['button', 460, 472, 360, 48, 'width: 360px; height: 48px'],
    })
    expect(body).toBe(
      '<body style="display: flex; flex-direction: column; align-items: center; justify-content: center; padding: 24px; min-height: 100vh">' +
        '<div style="width: 360px; display: flex; flex-direction: column; gap: 16px; align-items: flex-start; max-width: 100%">' +
        '<p id="title" style="margin: 0;">title</p><input id="mail" style="align-self: stretch; margin-top: 8px" /><input id="word" style="align-self: stretch" /><button id="go" style="height: 48px; align-self: stretch; margin-top: 8px">go</button></div></body>',
    )
    // What a wide screen shows between two margins is the same.
    const wide = (y, height) => ['div', 160, y, 960, height, `width: 960px; height: ${height}px`]
    const between = await page({ top: wide(40, 80), mid: wide(152, 300), low: wide(484, 200) })
    expect(between.body).toContain('<body style="display: flex; flex-direction: column; align-items: center; padding: 40px 24px"><div style="width: 960px; display: flex; flex-direction: column; gap: 32px; max-width: 100%"><div id="top" style="height: 80px"></div>')
  })
  it('keeps at its foot what stands there, and a button as wide as it was made', async () => {
    const { body } = await page({ title: ['p', 40, 60, 400, 48], words: ['p', 40, 124, 500, 48], go: ['button', 40, 712, 200, 48, 'width: 200px; height: 48px'] })
    expect(body).toContain('<body style="display: flex; flex-direction: column; gap: 16px; align-items: flex-start; padding: 60px 40px 40px; min-height: 100vh">')
    expect(body).toContain('<button id="go" style="width: 200px; height: 48px; margin-top: auto">')
    // A long page has no foot that anybody sees.
    const long = await page({ title: ['p', 40, 60, 400, 48], words: ['p', 40, 124, 500, 48], go: ['button', 40, 2312, 200, 48, 'width: 200px; height: 48px'] }, { high: 2400 })
    expect(long.body).not.toContain('min-height')
  })
  it('makes a row of a header, puts a text beside a picture, and makes a grid of cards', async () => {
    const card = (x, y) => ['div', x, y, 384, 120, 'width: 384px; height: 120px']
    const { it: made, body } = await page({
      f: card(856, 588),
      trips: ['p', 1184, 24, 56, 24],
      name: ['p', 40, 24, 120, 24],
      trains: ['p', 1092, 24, 60, 24],
      photo: ['div', 680, 96, 560, 300, 'width: 560px; height: 300px'],
      title: ['p', 40, 120, 480, 104, 'width: 480px'],
      words: ['p', 40, 240, 480, 48, 'width: 480px'],
      book: ['button', 40, 312, 160, 44, 'width: 160px; height: 44px'],
      see: ['p', 220, 322, 100, 24],
      a: card(40, 444),
      b: card(448, 444),
      c: card(856, 444),
      d: card(40, 588),
      e: card(448, 588),
    })
    expect(body).toBe(
      '<body style="display: flex; flex-direction: column; gap: 48px; padding: 24px 40px">' +
        '<div style="display: flex; justify-content: space-between;"><p id="name" style="margin: 0;">name</p>' +
        '<div style="display: flex; gap: 32px"><p id="trains" style="margin: 0;">trains</p><p id="trips" style="margin: 0;">trips</p></div></div>' +
        '<div style="display: flex; align-items: flex-start; justify-content: space-between;">' +
        '<div style="width: 480px; display: flex; flex-direction: column; gap: 16px; align-items: flex-start; max-width: 100%; margin-top: 24px"><p id="title" style="margin: 0; align-self: stretch;">title</p><p id="words" style="margin: 0; align-self: stretch;">words</p>' +
        '<div style="display: flex; gap: 20px; align-items: center; margin-top: 8px"><button id="book" style="width: 160px; height: 44px">book</button><p id="see" style="margin: 0;">see</p></div></div>' +
        '<div id="photo" style="width: 560px; height: 300px"></div></div>' +
        `<div style="display: grid; grid-template-columns: repeat(3, 1fr); gap: 24px;">${[...'abcdef'].map((id) => `<div id="${id}" style="height: 120px"></div>`).join('')}</div></body>`,
    )
    expect(made.board.steps.list.map(({ title }) => title)).toEqual(['Lay out Home'])
  })
  it('goes from margin to margin also where the letters of a text end a pixel off, as they do in another browser', async () => {
    const photo = (y) => ['div', 40, y, 1200, 200, 'width: 1200px; height: 200px']
    const { body } = await page({ name: ['p', 40, 24, 120, 24], trips: ['p', 1184, 24, 57, 24], photo: photo(80), other: photo(312) })
    expect(body).toBe('<body style="display: flex; flex-direction: column; gap: 32px; padding: 24px 40px"><div style="display: flex; justify-content: space-between;"><p id="name" style="margin: 0;">name</p><p id="trips" style="margin: 0;">trips</p></div><div id="photo" style="height: 200px"></div><div id="other" style="height: 200px"></div></body>')
  })
  it('keeps what stands further in, and a gap that is a little wider, as they are', async () => {
    const { body } = await page({ title: ['p', 40, 40, 400, 48], more: ['p', 72, 96, 300, 24], last: ['p', 40, 132, 300, 24] })
    expect(body).toBe('<body style="display: flex; flex-direction: column; gap: 8px; align-items: flex-start; padding: 40px"><p id="title" style="margin: 0;">title</p><p id="more" style="margin: 0 0 0 32px;">more</p><p id="last" style="margin: 4px 0 0;">last</p></body>')
  })
  it('has no line to lay things out in that lie over each other, and says so', async () => {
    const heap = { a: ['div', 40, 40, 300, 200], b: ['div', 200, 120, 300, 200] }
    const { it: tried, body, said } = await page(heap)
    expect(body).toContain('position: absolute; left: 200px; top: 120px')
    expect(tried.board.steps.list).toEqual([])
    expect(said).toEqual(['What stands in Home lies over each other, so there is no line to lay it out in'])
  })
})

describe('the way things go', () => {
  const at = (...boxes) => boxes.map(([x, y, width = 100, height = 40], i) => ({ key: i, box: { x, y, width, height } }))
  it.each([
    ['one below the other', at([0, 0], [0, 60], [40, 120]), 'column'],
    ['side by side', at([0, 0], [120, 10], [240, 0]), 'row'],
    ['in even lines', at([0, 0], [120, 0], [0, 60], [120, 60]), 'grid'],
    ['in lines of several kinds', at([0, 0], [0, 60], [120, 60], [240, 60]), 'column'],
    ['one alone', at([10, 10]), 'column'],
    ['over each other', at([0, 0], [50, 20]), null],
    ['with the lines of a large type reaching over the next', at([0, 0, 300, 64], [0, 60, 300, 24]), 'column'],
  ])('%s', (_, things, way) => expect(wayOf(things)).toBe(way))
})

describe('what lies on a card', () => {
  const card = (x, name) => ['div', x, 40, 300, 240, 'width: 300px; height: 240px; background: #fff', name]
  const things = {
    one: card(40),
    two: card(364),
    art: ['div', 52, 52, 276, 120, 'width: 276px; height: 120px'],
    icon: ['div', 166, 88, 48, 48, 'width: 48px; height: 48px'],
    name: ['p', 56, 188, 120, 24],
    cost: ['p', 56, 216, 60, 24],
    other: ['p', 380, 60, 100, 24],
  }
  const ONE = 'width: 300px; background: #fff; display: flex; flex-direction: column; gap: 4px; align-items: flex-start; padding: 12px 12px 40px; max-width: 100%'
  const ART = '<div id="art" style="display: flex; flex-direction: column; align-items: center; padding: 36px 24px; align-self: stretch"><div id="icon" style="width: 48px; height: 48px"></div></div>'
  const WORDS = '<p id="name" style="margin: 12px 0 0 4px;">name</p><p id="cost" style="margin: 0 0 0 4px;">cost</p>'

  it('goes into it with the page, the innermost first, and every card lays out its own', async () => {
    const { it: made, body } = await page(things)
    expect(body).toBe(
      '<body style="display: flex; gap: 24px; align-items: flex-start; padding: 40px">' +
        `<div id="one" style="${ONE}">${ART}${WORDS}</div>` +
        // One that is high for its own sake stays so.
        '<div id="two" style="width: 300px; background: #fff; display: flex; flex-direction: column; align-items: flex-start; padding: 20px 16px; max-width: 100%; min-height: 240px"><p id="other" style="margin: 0;">other</p></div></body>',
    )
    expect(made.board.steps.list.map(({ title }) => title)).toEqual(['Lay out Home'])
  })
  it('goes into it where all of it is picked, and no other box comes around that', async () => {
    const { it: made, body } = await page(things, { pick: ['cost', 'one', 'art', 'name'] })
    expect(body).toContain(`<div id="one" style="position: absolute; left: 40px; top: 40px; ${ONE}"><div id="art"`)
    expect(body).toContain(`${WORDS}</div>`)
    expect(body.match(/<div/g)).toHaveLength(4)
    expect(made.studio.words()).toMatchObject([{ element: '#one' }])
  })
  it('stays where it is where it lies over each other, and counts its place from the card', async () => {
    const { body } = await page({ one: card(40), two: card(364), art: things.art, icon: ['div', 200, 150, 48, 48, 'width: 48px; height: 48px'], name: ['p', 220, 140, 80, 48] })
    expect(body).toContain('<div id="one" style="position: relative; width: 300px; height: 240px; background: #fff"><div id="art" style="position: absolute; ')
    expect(body).toContain('<p id="name" style="margin: 0; position: absolute; left: 220px; top: 140px">name</p></div><div id="two"')
  })
  it('stays beside a copy of a component, a picture and the ground of the page', async () => {
    const { body } = await page({ ground: ['div', 0, 0, 1280, 800, 'width: 1280px; height: 800px'], one: card(40, 'data-component="card"'), photo: ['img', 364, 40, 300, 240, 'width: 300px; height: 240px'], name: ['p', 56, 60, 120, 24], other: things.other })
    expect(body).toContain('width: 1280px; height: 800px"></div>')
    expect(body).toMatch(/<div id="one" data-component="card" style="[^"]*"><\/div>/)
  })
})
