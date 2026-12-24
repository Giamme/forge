// A page that is made for a phone: what is alike gives way alike, in one rule, and what stands in a copy does so in its
// component, so that every page that has one fits there.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { checkFrame } from '../../../internal/extensions/builtin/design/view/check.js'
import { giveWay } from '../../../internal/extensions/builtin/design/view/framing.js'
import { give } from '../../../internal/extensions/builtin/design/view/giving.js'
import { studioOf } from './drawn-frame.js'

const HEADER = '<header id="top" class="site-header" data-component="site-header"><b id="name">Harbour Tea</b><nav id="nav"><a id="one" href="#">Shop</a><a id="two" href="#">Growers</a></nav></header>'
const LOOKS = `.site-header {
  display: flex;
  gap: 24px;
  padding: 16px 40px;
}

.site-header nav {
  display: flex;
  gap: 24px;
  margin-left: auto;
}
`
const alone = (copy) => copy.replace(' data-component="site-header"', '') // as it stands in the component's own page
const page = (body, css = '') => `<!doctype html>\n<html lang="en">\n  <head>\n    <link rel="stylesheet" href="../components.css" />${css && `\n    <style>\n${css}    </style>`}\n  </head>\n  <body>\n    ${body}\n  </body>\n</html>\n`
const FRAMES = [['home', 1280], ['home-phone', 390]].map(([id, width], i) => ({ id, title: id, file: 'frames/home.html', x: i * 2000, y: 0, width, height: 800 }))
const files = (more = {}) => ({
  'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', frames: FRAMES }),
  'shop/components.css': LOOKS,
  'shop/components/site-header.html': page(alone(HEADER).replace('Growers', 'About')),
  'shop/frames/bag.html': page(HEADER),
  ...more,
})

let lengths // what a thing says of its width, by its id
beforeEach(() => {
  lengths = {}
  HTMLElement.prototype.computedStyleMap = function () {
    return new Map([
      ['width', lengths[this.id] ? { value: lengths[this.id], unit: 'px' } : { value: 'auto' }],
      ['height', { value: 'auto' }],
      ['margin-left', { value: this.localName === 'nav' ? 'auto' : 0 }],
      ['margin-right', { value: 0 }],
    ])
  }
  vi.spyOn(HTMLCanvasElement.prototype, 'getContext').mockReturnValue({ clearRect() {}, fillRect() {}, getImageData: () => ({ data: [0, 0, 0, 0] }) })
})
afterEach(() => {
  delete HTMLElement.prototype.computedStyleMap
  document.body.replaceChildren()
})

// phone is a page as its two frames show it. fit has what has too little room on the phone give way there, and answers what did.
async function phone(body, wide, narrow, { css = '', more = {} } = {}) {
  const it = await studioOf({ home: [body, css] }, { home: wide, 'home-phone': narrow }, files({ 'shop/frames/home.html': page(body, css), ...more }))
  const { board, studio } = it
  const [large, small] = ['home', 'home-phone'].map((id) => studio.canvas.viewOf(id))
  const read = async (path) => (await board.busy, it.project.text(`shop/${path}`))
  const fit = async (keeps) => {
    let ways
    await board.change('Phone', 'You', (draft) => (ways = giveWay(draft, board, board.frame('home-phone'), small, large, keeps)))
    return ways.map(({ node, how, n, name }) => [name, small.el(node.key).id || node.tag, how, n].filter(Boolean).join(' '))
  }
  // only is what the page's own <style> says for the phone, without the spaces.
  const only = async () => (await read('frames/home.html')).split('@media (max-width: 768px) {')[1]?.split('</style>')[0].replace(/\s+/g, ' ').trim() ?? ''
  return { ...it, large, small, read, fit, only }
}

describe('a header that is a component', () => {
  const PADS = { paddingLeft: '40px', paddingRight: '40px' }
  const drawn = (width, nav, pads = PADS) => ({
    styles: { top: { display: 'flex', columnGap: '24px', rowGap: '24px', ...pads }, nav: { display: 'flex', columnGap: '24px' } },
    boxes: { top: [0, 0, width, 64], name: [40, 20, 110, 24], nav: [174, 20, nav, 24], one: [174, 20, 60, 24], two: [258, 20, nav - 84, 24] },
  })
  const NARROW = { paddingLeft: '24px', paddingRight: '24px' }

  it('gives way in the component, for the phone alone, and the page says nothing of it', async () => {
    const it = await phone(HEADER, drawn(1280, 420), drawn(390, 420))
    expect(await it.fit()).toEqual(['site-header top edges'])
    expect(await it.read('components.css')).toBe(`${LOOKS}\n@media (max-width: 768px) {\n  .site-header {\n    padding-left: 24px;\n    padding-right: 24px;\n  }\n}\n`)
    expect(await it.only()).toBe('')
    expect(await it.read('components/site-header.html')).toBe(files()['shop/components/site-header.html'])
  })

  it('goes one under another there, what is in it too, in the rule that is there already', async () => {
    const it = await phone(HEADER, drawn(1280, 420, NARROW), drawn(390, 420, NARROW), { more: { 'shop/components.css': `${LOOKS}\n@media (max-width: 768px) {\n  .site-header {\n    color: red;\n  }\n}\n` } })
    expect(await it.fit()).toEqual(['site-header top stack'])
    expect((await it.read('components.css')).split('(max-width: 768px)')[1]).toBe(' {\n  .site-header {\n    color: red;\n    flex-direction: column;\n    align-items: stretch;\n  }\n  .site-header nav {\n    margin-left: 0;\n    margin-right: 0;\n  }\n}\n')
    expect(await it.only()).toBe('')
  })

  it('has the page say where the copy itself stands', async () => {
    lengths = { top: 1200 }
    const more = { 'shop/components.css': LOOKS.replace('  gap: 24px;\n  padding', '  width: 1200px;\n  padding') }
    const row = (one) => ({ ...one, styles: { ...one.styles, main: { display: 'flex' } } })
    const it = await phone(`<main id="main">${HEADER}</main>`, row(drawn(1280, 420, NARROW)), row(drawn(390, 420, NARROW)), { more })
    await it.board.change('x', 'You', (draft) => give(draft, it.board, it.small, [{ key: it.key('top'), how: 'fill' }], it.large))
    // As wide as there is room is how it looks, and along a row only here.
    expect((await it.read('components.css')).split('@media')[1]).toBe(' (max-width: 768px) {\n  .site-header {\n    width: auto;\n  }\n}\n')
    expect(await it.only()).toMatch(/^\.site-header(-\w+)? \{ align-self: stretch; \} \}$/)
  })

  it('says it on the page where the component said it already, and that was not enough', async () => {
    const it = await phone(HEADER, drawn(1280, 420), drawn(390, 420))
    const draft = it.board.draft()
    const again = () => giveWay(draft, it.board, it.board.frame('home-phone'), it.small, it.large).map(({ name, how }) => [name, how])
    expect([again(), again()]).toEqual([[['site-header', 'edges']], [[null, 'edges']]])
    expect(draft.text('frames/home.html')).toMatch(/@media \(max-width: 768px\) \{\n +\.site-header(-2)? \{\n +padding-left: 24px;/)
  })

  it('has a class of its own where no rule finds it alone, on every page that has a copy', async () => {
    const plain = '<header id="top" data-component="site-header"><b id="name">Harbour Tea</b><nav id="nav" style="display: flex; margin-left: auto"><a id="one" href="#">Shop</a><a id="two" href="#">Growers</a></nav></header>'
    const it = await phone(plain, drawn(1280, 420, NARROW), drawn(390, 420, NARROW), { more: { 'shop/components.css': '', 'shop/components/site-header.html': page(alone(plain)), 'shop/frames/bag.html': page(plain) } })
    expect(await it.fit()).toEqual(['site-header top stack'])
    const css = await it.read('components.css')
    const name = /\.([\w-]+) \{\n {4}margin-left: 0;/.exec(css)[1]
    // What the tag said, which wins over any rule, is said for every size in a rule.
    expect(css).toContain(`.${name} {\n  margin-left: auto;\n}`)
    for (const path of ['components/site-header.html', 'frames/home.html', 'frames/bag.html']) {
      expect(await it.read(path)).toMatch(new RegExp(`<nav id="nav"[^>]* class="${name}"|<nav [^>]*class="${name}"[^>]*>`))
      expect(await it.read(path)).toMatch(/<nav [^>]*style="display: flex;?"/)
    }
  })

  it('stays as it is where the user locked it, and a copy of nothing is a thing of the page', async () => {
    const it = await phone(HEADER, drawn(1280, 420), drawn(390, 420))
    const isTheirs = (node) => node?.tag === 'header' || (!!node?.parent && isTheirs(node.parent))
    expect(await it.fit(isTheirs)).toEqual([])
    const lost = await phone(HEADER.replaceAll('site-header', 'gone'), drawn(1280, 420), drawn(390, 420), { css: '      #top { padding: 0 40px; }\n' })
    expect(await lost.fit()).toEqual(['top edges'])
    expect(await lost.only()).toBe('#top { padding-left: 24px; padding-right: 24px; } }')
  })

  it('is mended by the check in the component as well, which says so', async () => {
    const wide = { styles: drawn(390, 420, NARROW).styles, boxes: { ...drawn(390, 420, NARROW).boxes, body: [0, 0, 390, 800] } }
    const it = await phone(HEADER, drawn(1280, 420, NARROW), wide)
    const [one] = checkFrame(it.board, it.board.frame('home-phone'), it.small, ['size'])
    expect(one.mend.title).toBe('Put them one under another, in the component')
    await it.board.change('x', 'You', (draft) => one.mend.work(draft, one.keys))
    expect(await it.read('components.css')).toContain('@media (max-width: 768px) {\n  .site-header {\n    flex-direction: column;')
    expect(await it.only()).toBe('')
  })
})

describe('things that are alike', () => {
  // Three rows of a list: a tick, a name and how much of it. at(name) is where the names stand.
  const LIST = `<ul id="list">${[1, 2, 3].map((n) => `<li><label id="r${n}"><input id="i${n}" type="checkbox" /><b id="b${n}">First flush Darjeeling</b><span id="s${n}">50 g</span></label></li>`).join('')}</ul>`
  const CSS = '      li label { display: grid; grid-template-columns: 24px 1fr auto; gap: 16px; }\n'
  const rows = (width, names, high = [24, 24, 24]) => {
    const each = [1, 2, 3].flatMap((n) => [
      [`r${n}`, [24, n * 100, width, 60]], [`i${n}`, [24, n * 100, 24, 24]], [`b${n}`, [64, n * 100, names, high[n - 1]]], [`s${n}`, [80 + names, n * 100, 40, 24]],
    ])
    const grid = { display: 'grid', columnGap: '16px', gridTemplateColumns: `24px ${names}px 40px` }
    return { styles: Object.fromEntries([1, 2, 3].map((n) => [`r${n}`, grid])), boxes: Object.fromEntries(each) }
  }

  it('as the rows of a list stay rows, whose words go on in a second line', async () => {
    const it = await phone(LIST, rows(700, 604), rows(342, 246, [48, 24, 24]), { css: CSS })
    expect(await it.fit()).toEqual([])
    const small = await phone(LIST, rows(700, 604), rows(228, 132, [48, 24, 24]), { css: CSS })
    expect(await small.fit()).toEqual([])
    // Alone it is no list: there the words are what counts.
    const one = LIST.replace(/<li><label id="r[23]".*?<\/li>/g, '')
    expect(await (await phone(one, rows(700, 604), rows(228, 132, [48, 24, 24]), { css: CSS })).fit()).toEqual(['r1 stack'])
  })

  it('give way together where one of them has to, in one rule', async () => {
    const it = await phone(LIST, rows(700, 604), rows(180, 84, [72, 24, 24]), { css: CSS })
    expect(await it.fit()).toEqual(['r1 stack', 'r2 stack', 'r3 stack'])
    expect(await it.only()).toBe('li label { grid-template-columns: 1fr; } }')
  })

  it('share a rule for what stands in them too, by a class that they alone have', async () => {
    const cards = `<main id="main">${['a', 'b', 'c'].map((id) => `<div id="${id}" class="card"><p id="p${id}">Tea</p></div>`).join('')}</main>`
    lengths = { a: 340, b: 340, c: 340 }
    const at = (width, x) => ({ styles: { main: { display: 'flex', columnGap: '24px' } }, boxes: { main: [24, 0, width, 100], ...Object.fromEntries(['a', 'b', 'c'].map((id, i) => [id, [24 + i * x, 0, 340, 100]])), ...Object.fromEntries(['pa', 'pb', 'pc'].map((id, i) => [id, [24 + i * x, 0, 340, 24]])) } })
    const it = await phone(cards, at(1232, 364), at(342, 364), { css: '      main { display: flex; gap: 24px; }\n      .card { width: 340px; }\n' })
    expect(await it.fit()).toEqual(['main stack'])
    expect(await it.only()).toBe('main { flex-direction: column; align-items: stretch; } .card { width: auto; align-self: stretch; } }')
  })
})
