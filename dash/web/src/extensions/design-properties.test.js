// What can be set of a copy, and what it says otherwise than its component, one thing at a time.
import { beforeEach, describe, expect, it } from 'vitest'
import { fakeBridge } from './fake-bridge.js'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { copiesOf, refreshAll } from '../../../internal/extensions/builtin/design/doc/components.js'
import { contractOf, setContract } from '../../../internal/extensions/builtin/design/doc/contract.js'
import { besideOf } from '../../../internal/extensions/builtin/design/doc/copy.js'
import { differencesOf, giveUp, matchTo } from '../../../internal/extensions/builtin/design/doc/differs.js'
import { find, outer, value } from '../../../internal/extensions/builtin/design/doc/markup.js'
import { propertiesOf, propertyBy, saidOf, setProperties, setProperty } from '../../../internal/extensions/builtin/design/doc/properties.js'
import { FrameView } from '../../../internal/extensions/builtin/design/view/frame.js'

const FILE = 'frames/home.html'
const page = (body, style = '') => `<!doctype html>\n<html>\n  <head>\n    <link rel="stylesheet" href="../components.css" />${style}\n  </head>\n  <body>\n    ${body}\n  </body>\n</html>\n`
const icon = (name, d) => `<svg data-icon="${name}" viewBox="0 0 24 24" width="16" height="16"><path d="${d}" /></svg>`
const CARD = `<article class="card"><img class="card-photo" src="../assets/none.svg" alt="" /><h3>Title</h3><p class="flex">Words</p>${icon('plus', 'M1 1')}<label><input type="checkbox" /> Keep</label><input type="text" placeholder="Hint" /><div data-slot="content"></div><ul class="card-list"><li>One</li><li>Two</li></ul><a class="card-more" href="#">More</a></article>`
const SHEET = `.card { padding: 8px; color: black; }
.card[data-kind="quiet"] { color: gray; }
.card[data-kind="loud"] { font-weight: 700; }
.card[aria-pressed="true"] { outline: 1px solid; }
.card.wide { width: 100%; }
.card h3 { font-size: 20px; }
`
const LIBRARY = new Map([['truck', ['', '<path d="M9 9" />']]])
const copy = (html, more = '') => html.replace('class="card"', `class="card" data-component="card"${more}`)
let shop
let view
async function open(home, style = '', files = {}) {
  shop = await Board.open(
    fakeBridge({
      'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', frames: [{ id: 'home', title: 'Home', file: FILE, x: 0, y: 0, width: 390, height: 844 }] }),
      'shop/components.css': SHEET,
      'shop/components/card.html': page(CARD),
      [`shop/${FILE}`]: page(home, style),
      ...files,
    }).bridge,
    'shop',
  )
  view = new FrameView(document.body.appendChild(document.createElement('div')))
  view.draw(shop, FILE, { width: 390, height: 844 })
}
const change = async (work) => {
  const draft = shop.draft()
  work(draft)
  refreshAll(draft)
  await shop.commit(draft, { title: 'Change it', by: 'You' })?.saved
  view.draw(shop, FILE, { width: 390, height: 844 })
}
const keys = () => copiesOf(shop, 'card').map(({ key }) => key)
const html = (n = 0) => outer(shop.text(FILE), shop.page(FILE).node(keys()[n]))
const all = () => propertiesOf(shop, 'card')
const says = (n = 0) => {
  const beside = besideOf(shop, FILE, keys()[n])
  return Object.fromEntries(all().map((one) => [one.label, saidOf(beside, one)?.value]))
}
const set = (label, to, more) => change((draft) => setProperty(draft, FILE, keys()[0], propertyBy(all(), label), to, more))

beforeEach(() => open(copy(CARD)))

describe('what can be set of a component', () => {
  it('is read from its markup and its rules, and called by what it is', () => {
    expect(all().map(({ kind, label }) => `${kind} ${label}`)).toEqual(['choice Kind', 'switch Pressed', 'switch Wide', 'picture Photo', 'text Title', 'text Text', 'icon Icon', 'text Text 2', 'switch Keep', 'text Field', 'slot Content', 'text Text 3', 'text Text 4', 'text More'])
    expect(all()[0]).toMatchObject({ values: ['quiet', 'loud'], first: null, isVariant: true })
  })

  it('goes by the names, the order and the words of components.json, also once the component is built another way', async () => {
    await change((draft) => {
      const list = propertiesOf(draft, 'card')
      const [title, words, kind, content] = ['Title', 'Text', 'Kind', 'Content'].map((label) => propertyBy(list, label))
      setProperties(draft, 'card', [{ ...words, label: 'What it is', about: 'In a line', isSaid: true }, { ...kind, isSaid: true }, { ...content, label: 'Inside', isSaid: true }, title])
    })
    expect(contractOf(shop, 'card').properties).toEqual({ 'What it is': { kind: 'text', about: 'In a line', element: '.flex' }, Kind: { kind: 'choice', attribute: 'data-kind' }, Inside: { kind: 'slot', element: '[data-slot="content"]' } })
    expect(all().slice(0, 4).map(({ label, about }) => [label, about])).toEqual([['What it is', 'In a line'], ['Kind', ''], ['Inside', ''], ['Pressed', '']])
    await change((draft) => draft.write('components/card.html', draft.text('components/card.html').replace('<h3>Title</h3><p class="flex">Words</p>', '<header><p class="lead">Words</p><h3>Title</h3></header>')))
    expect(contractOf(shop, 'card').properties['What it is'].element).toBe('.lead')
    expect(says()['What it is']).toBe('Words')
    expect(() => setProperties(shop.draft(), 'card', [{ ...all()[0], label: 'kind' }, all()[1]])).toThrow('Something of card is called Kind already')
  })

  it('says of a name that means nothing any more that it is gone', async () => {
    await change((draft) => setContract(draft, 'card', { properties: { Price: { kind: 'text', element: '.price' }, Photo: { kind: 'switch', element: 'img', about: 'Whether it shows' } } }))
    expect(all().slice(0, 2)).toMatchObject([{ label: 'Price', isGone: true }, { label: 'Photo', kind: 'switch', isShown: true, about: 'Whether it shows' }])
    await set('Photo', false)
    expect(html()).toContain('style="display: none"')
    expect(says().Photo).toBe(false)
    await set('Photo', true)
    expect(html()).not.toContain('display: none')
  })

  it('is said by a copy, and set as an edit by hand would', async () => {
    expect(says()).toMatchObject({ Kind: null, Pressed: false, Wide: false, Photo: '../assets/none.svg', Title: 'Title', Icon: 'plus', Keep: false, Field: 'Hint', Content: 0, More: 'More' })
    await set('Title', 'Tea & cake')
    await set('kind', 'quiet')
    await set('Pressed', true)
    await set('Wide', true)
    await set('Keep', true)
    await set('Field', 'Your name')
    await set('Photo', '../assets/tea.jpg')
    await set('Icon', 'truck', { library: LIBRARY })
    expect(html()).toMatch(/^<article class="card wide" data-component="card" data-kind="quiet" aria-pressed="true"><img class="card-photo" src="\.\.\/assets\/tea\.jpg" alt="" \/><h3>Tea &amp; cake<\/h3>/)
    expect(html()).toContain('<input type="checkbox" checked /> Keep')
    expect(html()).toContain('data-icon="truck"')
    expect(says()).toMatchObject({ Kind: 'quiet', Pressed: true, Wide: true, Title: 'Tea & cake', Icon: 'truck', Keep: true, Field: 'Your name' })
    await set('Title', '')
    expect([says().Title, html().includes('<h3></h3>')]).toEqual(['', true])
    await set('Title', 'Again')
    await set('Pressed', false)
    await set('Kind', null)
    expect(html()).toMatch(/^<article class="card wide" data-component="card"><img[^>]*><h3>Again<\/h3>/)
  })
})

describe('what a copy says otherwise than its component', () => {
  const list = (n = 0) => differencesOf(shop, FILE, keys()[n], view).map(({ sort, title, mine, its }) => [sort, title, mine, its])

  it('is nothing at first, and nothing of where it stands or what is in its slots', async () => {
    await open(copy(CARD.replace('<div data-slot="content"></div>', '<div data-slot="content"><p>Mine</p></div>'), ' id="one" style="margin: 4px"'))
    expect(list()).toEqual([])
  })

  it('is listed one thing at a time, and each can be given up alone', async () => {
    const own = CARD.replace('<h3>Title</h3>', '<h3 style="color: red; padding-left: 2px; padding-top: 2px">Tea</h3>').replace('none.svg', 'tea.jpg').replace(icon('plus', 'M1 1'), icon('truck', 'M9 9')).replace('<li>Two</li>', '<li>Two</li><li>Three</li>').replace('href="#"', 'href="tea.html"').replace('<label>', '<em class="new">New</em><label>')
    await open(copy(own, ' data-kind="quiet" id="one"'), '\n    <style>\n      #one { background: teal; margin: 8px; }\n    </style>')
    expect(list()).toEqual([
      ['variant', 'Kind', 'Quiet', 'Default'],
      ['words', 'Title', 'Tea', 'Title'],
      ['picture', 'Photo', 'tea.jpg', 'none.svg'],
      ['icon', 'Icon', 'truck', 'plus'],
      ['link', 'Link of More', 'tea.html', '#'],
      ['rows', 'Rows of List', '3', '2'],
      ['added', 'New', 'Added', null],
      ['style', 'Fill', 'teal', null],
      ['style', 'Text colour of Title', 'red', null],
      ['style', 'Padding of Title', '2px, 2px', null],
    ])
    const titles = list().map(([, title]) => title)
    for (const title of titles) {
      const n = list().length
      await change((draft) => giveUp(draft, FILE, keys()[0], title, view))
      expect([title, list().length, list().some(([, one]) => one === title)]).toEqual([title, n - 1, false])
    }
    expect(html()).toBe(copy(CARD, ' id="one"'))
    expect(shop.text(FILE)).toContain('#one { margin: 8px; }')
    expect(() => giveUp(shop.draft(), FILE, keys()[0], 'Title', view)).toThrow('This copy says nothing of its own of Title')
  })

  it('goes to the component, and so to all copies that say nothing of their own of it', async () => {
    const own = CARD.replace('<h3>Title</h3>', '<h3 style="color: red">Tea</h3>').replace(icon('plus', 'M1 1'), icon('truck', 'M9 9')).replace('<li>Two</li>', '<li>Two</li><li>Three</li>').replace('<label>', '<em class="new" id="new">New</em><label>')
    await open(`<main>${copy(own)}${copy(CARD)}${copy(CARD.replace('Title', 'Milk'))}</main>`)
    const match = (title) => change((draft) => matchTo(draft, FILE, keys()[0], title, view))
    await match('Title')
    expect([says(0).Title, says(1).Title, says(2).Title]).toEqual(['Tea', 'Tea', 'Milk'])
    await match('Icon')
    await match('Rows of List')
    await match('New')
    for (const n of [1, 2]) for (const said of ['data-icon="truck"', '<li>Three</li>', '<em class="new">New</em>']) expect(html(n)).toContain(said)
    expect(html(0).match(/New/g)).toHaveLength(1)
    await match('Text colour of Title')
    expect(shop.text('components.css')).toContain('.card h3 { font-size: 20px; color: red; }')
    expect(html(0)).toContain('<h3>Tea</h3>')
    expect([list(0), list(1), list(2)]).toEqual([[], [], [['words', 'Title', 'Milk', 'Tea']]])
  })

  it('goes to the variant that the copy is, where that says something of the same', async () => {
    await open(copy(CARD, ' data-kind="quiet" style="color: navy; padding: 2px"'))
    await change((draft) => matchTo(draft, FILE, keys()[0], 'Text colour', view))
    await change((draft) => matchTo(draft, FILE, keys()[0], 'Padding', view))
    expect(shop.text('components.css')).toContain('.card { padding: 2px; color: black; }\n.card[data-kind="quiet"] { color: navy; }')
    expect(html()).toMatch(/^<article class="card" data-component="card" data-kind="quiet">/)
  })

  it('is one class for another, where utilities say how it looks', async () => {
    const card = (colour) => `<article class="card ${colour}">Words</article>`
    await open(`${copy(card('red').replace('class="card red"', 'class="card" x'), '').replace('class="card" data-component="card" x', 'class="card red" data-component="card"')}`, '\n    <style>\n      .red { color: red; }\n      .blue { color: blue; }\n      p { margin: 0; }\n    </style>', { 'shop/components/card.html': page(card('blue')) })
    expect(differencesOf(shop, FILE, keys()[0]).map(({ sort, mine, its }) => [sort, mine, its])).toEqual([['class', 'red', 'blue']])
    await change((draft) => giveUp(draft, FILE, keys()[0], 'Class'))
    expect(html()).toContain('class="card blue"')
  })

  it('is nothing of what is no copy', () => {
    expect(differencesOf(shop, FILE, find(shop.page(FILE).root, (node) => node.tag === 'h3').key)).toEqual([])
    expect(value(shop.page(FILE).node(keys()[0]), 'data-component')).toBe('card')
  })
})
