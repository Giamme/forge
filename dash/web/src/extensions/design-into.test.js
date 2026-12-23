// Free things and boxes, as designers know them from frames in Figma: what is dragged onto a box goes into it, what is dragged
// off one goes out of it, and a box that is drawn around things holds them.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { inside, value } from '../../../internal/extensions/builtin/design/doc/markup.js'
import { handsOn, studioOf } from './drawn-frame.js'

const free = (id, [x, y, width, height], { tag = 'div', words = '', more = '' } = {}) => `<${tag} id="${id}" style="position: absolute; left: ${x}px; top: ${y}px; width: ${width}px; height: ${height}px"${more}>${words}</${tag}>`
const BOXES = {
  body: [0, 0, 400, 800],
  card: [40, 300, 240, 160],
  inner: [60, 320, 80, 40],
  badge: [40, 40, 60, 24],
  wide: [40, 80, 320, 40],
  one: [40, 140, 100, 24],
  two: [40, 180, 100, 24],
  copy: [40, 600, 240, 100],
}
const PAGE = free('card', BOXES.card, { words: free('inner', [20, 20, 80, 40]) }) + ['badge', 'wide'].map((id) => free(id, BOXES[id])).join('') + free('one', BOXES.one, { tag: 'p', words: 'One' }) + free('two', BOXES.two, { tag: 'p', words: 'Two' }) + free('copy', BOXES.copy, { more: ' data-component="band"' })

let on
let styles
beforeEach(async () => {
  styles = Object.fromEntries(Object.keys(BOXES).filter((id) => id !== 'body').map((id) => [id, { position: 'absolute', left: '0px', top: '0px' }]))
  on = handsOn(await studioOf({ home: [PAGE] }, { home: { boxes: BOXES, styles } }))
  vi.stubGlobal('requestAnimationFrame', (run) => (run(0), 0)) // a pull is seen at once
  const frame = on.board.frame('home')
  // What is under the pointer, from the innermost out: jsdom lays nothing out, so the boxes say it.
  on.canvas.at = ({ clientX: x, clientY: y }) => {
    const view = on.studio.canvas.viewOf('home')
    const keys = ['inner', 'card', 'badge', 'wide', 'one', 'two', 'copy', 'body'].filter((id) => {
      const [left, top, width, height] = BOXES[id]
      return x >= left && y >= top && x <= left + width && y <= top + height
    })
    return { p: { x, y }, frame, view, keys: keys.map((id) => on.key(id)) }
  }
  Object.assign(on.canvas, { isSmall: () => false, hostOf: () => document.body.appendChild(document.createElement('div')), snapsTo: () => [] })
})
afterEach(() => {
  vi.unstubAllGlobals()
  document.body.innerHTML = ''
})

const middle = (id) => [BOXES[id][0] + BOXES[id][2] / 2, BOXES[id][1] + BOXES[id][3] / 2]
// drag has a thing go by so many pixels, and answers what it stands in then and the last step.
async function drag(id, [x, y], keys = {}) {
  const { canvas, event, studio } = on
  const from = middle(id)
  on.pick([id])
  canvas.down(event('pointerdown', ...from))
  const shown = []
  for (const part of [0.5, 1]) {
    canvas.el.dispatchEvent(event('pointermove', from[0] + x * part, from[1] + y * part, keys))
    shown.push(studio.gesture?.into ?? null)
  }
  canvas.el.dispatchEvent(event('pointerup', from[0] + x, from[1] + y, keys))
  await studio.board.busy
  return { shown, ...now(id) }
}
const parentOf = (id) => {
  const page = on.board.page('frames/home.html')
  const { parent } = page.node(on.key(id))
  return value(parent, 'id') ?? parent.tag
}
const now = (id) => ({ parent: parentOf(id), title: on.board.steps.list.at(-1)?.title })

describe('a free thing that is dragged', () => {
  it('onto a box goes into it, which is outlined before it is let go', async () => {
    const { shown, parent, title } = await drag('badge', [100, 330])
    expect(parent).toBe('card')
    expect(title).toMatch(/^Move .+ into /)
    expect(shown).toEqual([null, { x: 40, y: 300, width: 240, height: 160 }])
    expect(on.studio.items.map(({ node }) => value(node, 'id'))).toEqual(['badge'])
  })
  it('stays where it was drawn with Ctrl, or where it is larger than the box, or on a copy of a component', async () => {
    expect(await drag('badge', [100, 330], { ctrlKey: true })).toMatchObject({ parent: 'body', shown: [null, null] })
    expect(await drag('wide', [0, 290])).toMatchObject({ parent: 'body', shown: [null, null] })
    expect(await drag('badge', [100, 600])).toMatchObject({ parent: 'body' })
    expect(on.board.steps.list.every(({ title }) => !/ into /.test(title))).toBe(true)
  })
  it('off its box goes out of it', async () => {
    const { parent, title } = await drag('inner', [160, 160])
    expect(parent).toBe('body')
    expect(title).toMatch(/^Move .+ out of /)
  })
  it('with Alt leaves a copy in the box', async () => {
    const before = on.key('badge')
    await drag('badge', [100, 330], { altKey: true })
    const page = on.board.page('frames/home.html')
    const card = page.node(on.key('card'))
    expect(card.children.filter((child) => child.type === 'element')).toHaveLength(2)
    expect(inside(page.node(before), card)).toBe(false)
    expect(on.board.steps.list.at(-1).title).toMatch(/^Copy .+ into /)
  })
})

describe('a box that is drawn', () => {
  const pull = async (from, to, keys = {}) => {
    const { canvas, event, studio } = on
    studio.tool = 'box'
    canvas.down(event('pointerdown', ...from, keys))
    canvas.el.dispatchEvent(event('pointermove', ...to, keys))
    const said = studio.gesture?.words
    canvas.el.dispatchEvent(event('pointerup', ...to, keys))
    await studio.board.busy
    return said
  }
  it('around things holds them, and says so while it is pulled', async () => {
    expect(await pull([30, 130], [160, 220])).toBe('130 × 90 around 2 things')
    const page = on.board.page('frames/home.html')
    const box = page.node(on.key('one')).parent
    expect(page.node(on.key('two')).parent).toBe(box)
    expect(box.tag).toBe('div')
    expect(value(box, 'style')).toMatch(/^position: absolute; .*width: 130px; height: 90px; background: #\w+$/)
    expect(on.board.steps.list.map(({ title }) => title)).toEqual(['Draw a box around 2 things'])
    expect(on.studio.tool).toBe('move')
  })
  it('over a part of one leaves that alone', async () => {
    expect(await pull([60, 130], [160, 220])).toBe('100 × 90')
    expect([parentOf('one'), parentOf('two')]).toEqual(['body', 'body'])
    expect(on.board.steps.list.map(({ title }) => title)).toEqual(['Draw a box'])
  })
})
