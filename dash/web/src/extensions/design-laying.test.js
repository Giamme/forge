import { describe, expect, it, vi } from 'vitest'
import { atSize, press } from '../../../internal/extensions/builtin/design/view/commands.js'
import { laidOut } from '../../../internal/extensions/builtin/design/view/boxes.js'
import { inOldWords } from '../../../internal/extensions/builtin/design/view/frame.js'
import { studioOf } from './drawn-frame.js'

// What gives way on a narrower page is told in design-framing.test.js.
vi.mock('../../../internal/extensions/builtin/design/view/framing.js', async (original) => ({ ...(await original()), showAll: () => [] }))
// The page as a narrower frame would show it, before there is one: narrow.box says where its things are.
const narrow = vi.hoisted(() => ({ box: () => null }))
vi.mock('../../../internal/extensions/builtin/design/view/spare.js', () => ({
  spareView: () => ({
    draw(board, file, { width }) {
      this.width = width
    },
    stop() {},
    box: (key) => narrow.box(key),
  }),
}))

const free = (x, y, more = '') => `position: absolute; left: ${x}px; top: ${y}px${more}`
const loose = { position: 'absolute' }
const key = (keys) => Object.assign(new KeyboardEvent('keydown', { key: keys.at(-1), shiftKey: keys.length > 1 }), {})

// A card of 300 × 220 at 40, 500 with things that stand free in it: {id: [x, y, width, height]} in the card's own pixels.
async function card(things, { own = '', tags = {}, more = {}, wide = 0, words = {}, tokens = ':root { --space-3: 12px; --space-6: 24px; }\n' } = {}) {
  const kids = Object.entries(things).map(([id, [x, y]]) => `<${tags[id] ?? 'p'} id="${id}" style="margin: 0; ${free(x, y, wide ? `; width: ${wide}px` : '')}">${words[id] ?? id}</${tags[id] ?? 'p'}>`)
  const styles = { card: { ...loose, paddingLeft: '0px' }, ...Object.fromEntries(Object.keys(things).map((id) => [id, { ...loose, left: `${things[id][0]}px`, top: `${things[id][1]}px` }])), ...more }
  const boxes = { card: [40, 500, 300, 220], ...Object.fromEntries(Object.entries(things).map(([id, [x, y, w, h]]) => [id, [40 + x, 500 + y, w, h]])) }
  const it = await studioOf({ home: [`<div id="card" style="${free(40, 500, `; width: 300px; height: 220px${own}`)}">${kids.join('')}</div>`] }, { home: { styles, boxes } }, { 'shop/tokens.css': tokens })
  const says = async (id) => {
    const text = await it.text()
    return new RegExp(`id="${id}"(?: style="([^"]*)")?`).exec(text)?.[1] ?? null
  }
  const order = async () => [...(await it.text()).matchAll(/id="(\w+)"/g)].map(([, id]) => id).slice(1)
  const lay = (way) => laidOut(it.studio, way, `Lay it out as a ${way}`, { display: 'flex' })
  return { ...it, says, order, lay }
}

describe('a box whose things stand free lays them out itself', () => {
  it('with the gap and the room around them that they had, in the words of the board where one is as good', async () => {
    const it = await card({ price: [23, 63, 80, 60], name: [23, 23, 100, 30], words: [23, 135, 277, 48] })
    it.pick(['card'])
    it.lay('column')
    expect(await it.says('card')).toBe('position: absolute; left: 40px; top: 500px; width: 300px; height: 220px; display: flex; flex-direction: column; gap: var(--space-3); align-items: flex-start; padding: var(--space-6)')
    expect(await it.order()).toEqual(['name', 'price', 'words'])
    for (const id of ['name', 'price', 'words']) expect(await it.says(id)).toBe('margin: 0;')
  })
  it('keeps what is further away from the rest there, and at the far end what stands there', async () => {
    const it = await card({ name: [20, 20, 100, 30], price: [20, 58, 80, 30], go: [20, 160, 120, 40] })
    it.pick(['card'])
    it.lay('column')
    expect(await it.says('card')).toMatch(/gap: 8px; align-items: flex-start; padding: 20px$/)
    expect(await it.says('go')).toBe('margin: auto 0 0;')
    const lower = await card({ name: [20, 20, 100, 30], price: [20, 58, 80, 30], go: [20, 120, 120, 40] })
    lower.pick(['card'])
    lower.lay('column')
    expect(await lower.says('go')).toBe('margin: var(--space-6) 0 0;')
  })
  it('spreads two things that stand at the two ends', async () => {
    const it = await card({ nav: [180, 20, 100, 24], name: [20, 20, 30, 24] })
    it.pick(['card'])
    it.lay('row')
    expect(await it.says('card')).toMatch(/display: flex; align-items: flex-start; justify-content: space-between; padding: 20px$/)
    expect(await it.order()).toEqual(['name', 'nav'])
  })
  it('lets a picture reach from edge to edge, and the others keep their distance', async () => {
    const it = await card({ photo: [0, 0, 300, 100], name: [24, 116, 100, 30], price: [24, 150, 80, 30] }, { tags: { photo: 'div' } })
    it.pick(['card'])
    it.lay('column')
    expect(await it.says('card')).toMatch(/flex-direction: column; gap: 4px; align-items: flex-start; padding: 0 0 var\(--space-6\)$/)
    expect(await it.says('photo')).toBe('margin: 0; align-self: stretch;')
    expect(await it.says('name')).toBe('margin: var(--space-3) var(--space-6) 0;')
  })
  it('leaves a ground under them, and what lies on one of them, where it is', async () => {
    const it = await card({ ground: [0, 0, 300, 220], photo: [20, 20, 260, 100], badge: [30, 30, 40, 20], name: [20, 132, 100, 30] })
    it.pick(['card'])
    it.lay('column')
    expect(await it.says('ground')).toBe('margin: 0; position: absolute; left: 0px; top: 0px')
    expect(await it.says('badge')).toBe('margin: 0; position: absolute; left: 30px; top: 30px')
    expect(await it.says('photo')).toMatch(/^margin: 0; position: relative/)
    expect(await it.says('name')).toMatch(/^margin: 0; position: relative/)
  })
  it('lets a text that goes on in the next line be less wide where there is less room', async () => {
    const type = { fontSize: '16px', lineHeight: '24px', textAlign: 'start' }
    const more = Object.fromEntries(['one', 'two', 'mid'].map((id) => [id, { ...loose, ...type, ...(id === 'mid' && { textAlign: 'center' }) }]))
    const it = await card({ one: [20, 20, 200, 24], two: [20, 52, 200, 48], mid: [20, 108, 200, 48] }, { more, wide: 200, words: { mid: 'a<br>b' } })
    it.pick(['card'])
    it.lay('column')
    expect(await it.says('one')).toMatch(/width: 200px;?$/)
    expect(await it.says('two')).toMatch(/max-width: 200px;?$/)
    expect(await it.says('two')).not.toMatch(/; width|^width/)
    expect(await it.says('mid')).toMatch(/[^-]width: 200px;?$/)
  })
  it('stays as large as it was, where the room around its things would come on top of its size', async () => {
    const it = await card({ name: [20, 20, 100, 30], price: [20, 58, 80, 30] }, { more: { card: { ...loose, paddingLeft: '0px', boxSizing: 'content-box' } } })
    it.pick(['card'])
    it.lay('column')
    expect(await it.says('card')).toMatch(/width: 300px; height: 220px; .*padding: 20px; box-sizing: border-box$/)
    const edged = await card({ name: [20, 20, 100, 30], price: [20, 58, 80, 30] }, { more: { card: { ...loose, paddingLeft: '0px', boxSizing: 'content-box', borderLeftWidth: '2px', borderRightWidth: '2px' } } })
    edged.pick(['card'])
    edged.lay('column')
    // Its width was that of what is in it, its height that of all of it: it has no edge above.
    expect(await edged.says('card')).toMatch(/width: 300px; height: 220px; .*box-sizing: border-box$/)
  })
  it('puts them into the cells of a grid by where they stand', async () => {
    const it = await card({ d: [156, 88, 124, 60], a: [20, 20, 124, 60], b: [156, 20, 124, 60], c: [20, 88, 124, 60] }, { tags: { a: 'div', b: 'div', c: 'div', d: 'div' } })
    it.pick(['card'])
    it.lay('grid')
    expect(await it.says('card')).toMatch(/display: grid; grid-template-columns: repeat\(2, 1fr\); gap: 8px var\(--space-3\); padding: 20px$/)
    expect(await it.order()).toEqual(['a', 'b', 'c', 'd'])
  })
  it('is one step, by its key in the pane or with Shift A, which finds the way by itself', async () => {
    const it = await card({ name: [20, 20, 100, 30], price: [20, 58, 80, 30] })
    it.pick(['card'])
    press(it.studio, key(['Shift', 'A']))
    expect(await it.says('card')).toMatch(/flex-direction: column; gap: 8px/)
    expect(it.board.steps.list.map(({ title }) => title)).toEqual(['Lay out card'])
  })
  it('puts a page’s own things into its flow, and one box with nothing free in it into another box', async () => {
    const page = await studioOf({ home: [`<h1 id="title" style="${free(40, 60)}">Hello</h1><p id="words" style="margin: 0; ${free(40, 120)}">Words</p>`] }, { home: { styles: { title: { ...loose, marginTop: '20px' }, words: loose }, boxes: { title: [40, 60, 200, 40], words: [40, 120, 200, 24], body: [0, 0, 400, 0] } } })
    page.studio.pick([{ frame: 'home', key: null }])
    press(page.studio, key(['Shift', 'A']))
    expect(await page.text()).toContain('<body style="display: flex; flex-direction: column; gap: 20px; align-items: flex-start; padding: 60px 40px">')
    expect(await page.text()).toContain('<h1 id="title" style="margin: 0">')
    const flowing = await studioOf({ home: ['<div id="box"><p id="a">A</p></div>'] })
    flowing.pick(['box'])
    press(flowing.studio, key(['Shift', 'A']))
    expect(await flowing.text()).toMatch(/<div style="display: flex[^"]*">\s*<div id="box">/)
  })
})

describe('a page on which everything was only placed, shown on a phone', () => {
  const HAND = `<h1 id="title" style="margin: 0; ${free(20, 20)}">The quiet harbour</h1><p id="lead" style="margin: 0; ${free(20, 70)}">Boats leave</p><div id="pic" style="${free(20, 120, '; width: 360px; height: 160px')}"></div>`
  async function onPhone(width, there = {}) {
    const boxes = { body: [0, 0, 400, 300], title: [20, 20, 160, 30], lead: [20, 70, 160, 30], pic: [20, 120, 360, 160] }
    const it = await studioOf({ home: [HAND] }, { home: { styles: { title: loose, lead: loose, pic: loose }, boxes } })
    const drawn = it.studio.canvas.viewOf('home')
    narrow.box = (key) => {
      const [x, y, wide, high] = there[Object.keys(boxes).find((id) => id !== 'body' && it.key(id) === key)] ?? []
      return x === undefined ? drawn.box(key) : { x, y, width: wide, height: high }
    }
    const toast = vi.spyOn(it.studio.bridge.ui, 'toast')
    atSize(it.studio, it.board.frame('home'), { title: 'Phone', width, height: 300 })
    return { ...it, toast }
  }

  it('is laid out first, in the same step, and says so: what only stands somewhere makes no room', async () => {
    const it = await onPhone(300)
    expect(await it.text()).toMatch(/<body style="display: flex; [^"]*padding: 20px/)
    expect(await it.text()).not.toContain('position: absolute')
    expect(it.board.steps.list.map(({ title }) => title)).toEqual(['home as phone'])
    expect(it.board.frames.map(({ width }) => width)).toEqual([400, 300])
    expect(it.toast).toHaveBeenCalledWith({ title: 'home is laid out in rows and columns now', description: expect.stringContaining('Nothing on it has moved') })
  })
  it('so where its things would lie over each other there, and not where all of them have room', async () => {
    const over = await onPhone(390, { title: [20, 20, 160, 60] })
    expect(await over.text()).toContain('<body style="display: flex')
    const fits = await onPhone(390)
    expect(await fits.text()).toContain('<body>')
    expect(fits.toast).not.toHaveBeenCalled()
  })
})

describe('several things that stand free', () => {
  // row has things of a page laid out in a new box around them.
  const row = async (boxes, tokens = ':root { --space-6: 24px; }\n') => {
    const ids = Object.keys(boxes)
    const kids = ids.map((id) => `<div id="${id}" style="${free(boxes[id][0], boxes[id][1])}">${id}</div>`)
    const it = await studioOf({ home: [kids.join('')] }, { home: { styles: Object.fromEntries(ids.map((id) => [id, { ...loose, left: `${boxes[id][0]}px`, top: `${boxes[id][1]}px` }])), boxes } }, { 'shop/tokens.css': tokens })
    it.pick(ids)
    press(it.studio, key(['Shift', 'A']))
    return it.text()
  }
  it('go into a new box that lays them out, with the gap in the board’s words and more room where there was more', async () => {
    const text = await row({ a: [40, 500, 100, 60], b: [165, 500, 100, 60], c: [340, 500, 100, 60] })
    expect(text).toMatch(/<div style="position: absolute; left: [^;]+; top: [^;]+; display: flex; gap: var\(--space-6\)">\s*<div id="a">a<\/div>/)
    expect(text).toContain('<div id="c" style="margin-left: 50px">')
  })
  it('stand level by what was the most level of them', async () => {
    expect(await row({ a: [40, 500, 100, 264], b: [164, 500, 100, 266] })).toContain('gap: var(--space-6); align-items: flex-start"')
    expect(await row({ a: [40, 508, 16, 16], b: [64, 504, 100, 24] })).toContain('gap: 8px; align-items: center"')
  })
  it('go into a box and stay where they are when they lie over each other all the way', async () => {
    const text = await row({ a: [40, 500, 100, 60], b: [40, 500, 100, 60] })
    expect(text).toMatch(/<div style="position: absolute; left: [^;]+; top: [^;]+; width: 100px; height: 60px">\s*<div id="a" style="position: absolute;[^"]*">a<\/div>\s*<div id="b" style="position: absolute;/)
  })
  it('keep the ground under them, and the size that it has', async () => {
    const text = await row({ ground: [40, 500, 300, 100], name: [64, 524, 200, 30] })
    expect(text).toMatch(/<div style="[^"]*width: 300px; height: 100px; display: flex;[^"]*padding: var\(--space-6\)">/)
    expect(text).toMatch(/<div id="ground" style="position: absolute;/)
    expect(text).toMatch(/<div id="name" style="position: relative;?">/)
  })
})

describe('things that stand in several boxes', () => {
  const BODY = '<header id="head"><p id="name" style="margin: 0">Night train</p><div style="display: flex; gap: 32px"><p id="trains">Trains</p><p id="trips">Trips</p></div></header>'
  const DRAWN = {
    styles: { head: { display: 'flex', columnGap: '741px', alignItems: 'center' }, div: { display: 'flex', columnGap: '32px' }, trains: { marginTop: '10px' } },
    boxes: { head: [0, 0, 1000, 24], div: [860, 0, 140, 24], name: [0, 0, 100, 24], trains: [860, 0, 50, 24], trips: [942, 0, 58, 24] },
  }
  for (const [way, event] of [['a row of their own', key(['Shift', 'A'])], ['a group', new KeyboardEvent('keydown', { key: 'g', ctrlKey: true })]]) {
    it(`go into ${way} where they stand, and the box that held some of them goes`, async () => {
      const it = await studioOf({ home: [BODY] }, { home: DRAWN }, { 'shop/tokens.css': ':root { --space-8: 32px; }\n' })
      it.pick(['trips', 'name', 'trains'])
      press(it.studio, event)
      const text = (await it.text()).replace(/\s*\n\s*/g, '')
      expect(text).toContain('<header id="head"><div style="display: flex; gap: var(--space-8)"><p id="name" style="margin: 0">Night train</p><p id="trains" style="margin: 0 0 0 728px">Trains</p><p id="trips">Trips</p></div></header>')
    })
  }
})

describe('a box that lets its things stand as text does', () => {
  it('leaves what stands free in it where it is', async () => {
    const it = await card({ name: [20, 20, 100, 30], price: [20, 58, 80, 30] })
    it.pick(['card'])
    laidOut(it.studio, 'block', 'As text flows', { display: null, gap: null })
    expect(await it.says('name')).toMatch(/left: 20px; top: 20px$/)
    expect(await it.says('card')).not.toMatch(/display/)
  })
})

describe('what a browser says of an alignment', () => {
  it('is read in the words that every browser knows', () => {
    const newer = { alignItems: 'flow-start', justifyContent: 'safe flow-end', display: 'flow-root', length: 3, getPropertyValue: (name) => (name === 'align-items' ? 'flow-start' : 'normal') }
    const style = inOldWords(newer, true)
    expect([style.alignItems, style.justifyContent, style.display, style.length]).toEqual(['flex-start', 'safe flex-end', 'flow-root', 3])
    expect([style.getPropertyValue('align-items'), style.getPropertyValue('gap')]).toEqual(['flex-start', 'normal'])
    expect(inOldWords(newer, false)).toBe(newer)
  })
})
