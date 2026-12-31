import { beforeEach, describe, expect, it } from 'vitest'
import { deskOf, drawsInJsdom } from './design-desk.js'
import { fakeBridge } from './fake-bridge.js'
import { lostSay } from '../../../internal/extensions/builtin/design/ai/words.js'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { copiesOf, refreshAll } from '../../../internal/extensions/builtin/design/doc/components.js'
import { find, outer, value, walk } from '../../../internal/extensions/builtin/design/doc/markup.js'
import { swapCopy, swapIcon } from '../../../internal/extensions/builtin/design/doc/swap.js'

// Another icon, or another component, in the place of one. What the page says there stays.
const FILE = 'frames/home.html'
const page = (body) => `<!doctype html>\n<html>\n  <head>\n    <link rel="stylesheet" href="../components.css" />\n  </head>\n  <body>\n    ${body}\n  </body>\n</html>\n`
const SHEET = `.button { color: white; background: green; }
.button[data-kind="quiet"] { background: none; }
.button.wide { width: 100%; }
.link { color: green; }
.link[data-kind="quiet"] { color: grey; }
.card { display: grid; }
.product { display: grid; }
`
const PARTS = {
  button: '<button type="button" class="button"><svg data-icon="plus" viewBox="0 0 24 24" width="16" height="16"><path d="M5 12h14" /></svg> Label</button>',
  link: '<a class="link" href="#">More</a>',
  card: '<article class="card"><h3>Title</h3><p>Words</p><button type="button" class="button">Do it</button></article>',
  product: '<article class="product" style="padding: 8px"><img src="../assets/none.svg" alt="" /><h3>Product</h3><p>What it is</p><strong>€0</strong><a class="link" href="#">Add</a></article>',
  avatar: '<span class="avatar"><img src="../assets/none.svg" alt="" width="40" /></span>',
  field: '<label class="field"><span>Label</span><input type="text" placeholder="Hint" /></label>',
  area: '<label class="area"><b>Label</b><small>Help</small><textarea placeholder="Hint"></textarea></label>',
}
const lines = '<path d="M1 1" />'
const LIBRARY = new Map([['truck', ['', '<path d="M9 9" />']], ['cart', ['', '<path d="M8 8" />']]])

let shop
async function open(body) {
  const parts = Object.fromEntries(Object.entries(PARTS).map(([name, html]) => [`shop/components/${name}.html`, page(html)]))
  shop = await Board.open(
    fakeBridge({
      'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', frames: [{ id: 'home', title: 'Home', file: FILE, x: 0, y: 0, width: 390, height: 844 }] }),
      'shop/components.css': SHEET,
      ...parts,
      [`shop/${FILE}`]: page(body),
    }).bridge,
    'shop',
  )
}
async function change(work) {
  const draft = shop.draft()
  const got = work(draft)
  refreshAll(draft)
  await shop.commit(draft, { title: 'Change it', by: 'You' }).saved
  return got
}
const body = () => shop.text(FILE).split('<body>')[1].split('</body>')[0].trim()
// swap makes the first copy of a component one of another, and answers the words that had no place.
const swap = (from, to) => change((draft) => swapCopy(draft, FILE, copiesOf(shop, from)[0].key, to)).then((left) => left.map((one) => one.said ?? one.sort))

describe('another icon', () => {
  const show = async (svg, name = 'truck') => {
    await open(svg)
    const from = shop.page(FILE)
    await change((draft) => swapIcon(draft, FILE, find(from.root, (node) => node.tag === 'svg').key, name, LIBRARY))
    return find(shop.page(FILE).root, (node) => node.tag === 'svg')
  }
  const said = (node) => Object.fromEntries(node.attrs.map((one) => [one.name, one.value]))

  it('is as large, in the same colours and classes, and goes by its own name', async () => {
    const node = await show(`<svg data-icon="cart" class="lead" viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="red" stroke-width="2" style="color: red" aria-label="Cart">${lines}</svg>`)
    expect(said(node)).toMatchObject({ 'data-icon': 'truck', class: 'lead', width: '18', height: '18', stroke: 'red', 'stroke-width': '2', style: 'color: red', 'aria-label': 'Cart' })
    expect(body()).toContain('<path d="M9 9" />')
  })
  it('is drawn with a line where the one before was a filled shape', async () => {
    const node = await show(`<svg class="lead" viewBox="0 0 16 16" width="16" height="16" fill="currentColor">${lines}</svg>`)
    expect(said(node)).toMatchObject({ fill: 'none', stroke: 'currentColor', viewbox: '0 0 24 24', width: '16', class: 'lead' })
    const other = await show(`<svg viewBox="0 0 24 24" width="24" height="24" fill="none" stroke="currentColor" stroke-width="2.5">${lines}</svg>`)
    expect(said(other)['stroke-width']).toBe('2.5')
  })
  it('is refused where there is none', async () => {
    await expect(show('<svg></svg>', 'nothing')).rejects.toThrow('No icon is called nothing')
  })
})

describe('another component in the place of a copy', () => {
  it('has its words, its name and its place, and nothing of the look before', async () => {
    await open('<button type="button" class="button lead" id="go" data-component="button" data-name="Buy" style="margin-top: 8px; background: red; width: 200px"><svg data-icon="plus" viewBox="0 0 24 24" width="16" height="16"><path d="M5 12h14" /></svg> Order <b>now</b></button>')
    const key = copiesOf(shop, 'button')[0].key
    expect(await swap('button', 'link')).toEqual([])
    expect(body()).toMatch(/^<a class="link lead" href="#"[^>]*>Order <b>now<\/b><\/a>$/)
    const now = find(shop.page(FILE).root, (node) => node.tag === 'a')
    expect(now.key).toBe(key)
    expect(['id', 'data-name', 'data-component', 'style'].map((name) => value(now, name))).toEqual(['go', 'Buy', 'link', 'margin-top: 8px; width: 200px'])
  })

  it('is the variant that the copy was, where it has such a one', async () => {
    await open('<button type="button" class="button wide" data-component="button" data-kind="quiet">Go</button>')
    await swap('button', 'link')
    expect(body()).toMatch(/^<a class="link" href="#" data-component="link" data-kind="quiet">Go<\/a>$/)
    await open('<a class="link" href="#" data-component="link" data-kind="loud">Go</a>')
    await swap('link', 'button')
    expect(body()).toMatch(/^<button type="button" class="button" data-component="button"><svg[\s\S]*<\/svg> Go<\/button>$/)
  })

  it('gets each thing that the copy says where it has such a thing, and tells what has no place', async () => {
    await open('<article class="card" data-component="card"><h3>Earl Grey</h3><p>Black tea with <b>bergamot</b></p><button type="button" class="button">Put in the bag</button></article>')
    expect(await swap('card', 'product')).toEqual([])
    expect(body()).toContain('<h3>Earl Grey</h3><p>Black tea with <b>bergamot</b></p><strong>€0</strong><a class="link" href="#">Put in the bag</a>')
    expect(body()).toContain('<article class="product" style="padding: 8px" data-component="product">')
    expect(await swap('product', 'button')).toEqual(['Earl Grey', 'Black tea with <b>bergamot</b>', '€0', 'picture'])
    expect(body()).toMatch(/<\/svg> Put in the bag<\/button>$/)
  })

  it('leads where the copy led', async () => {
    await open('<a class="link" href="bag.html" data-component="link">Bag</a>')
    const key = copiesOf(shop, 'link')[0].key
    await swap('link', 'button')
    expect(body()).toMatch(/^<a href="bag\.html" style="display: contents; color: inherit; text-decoration: none">\s*<button [^>]*data-component="button"[^>]*>[\s\S]*Bag<\/button>\s*<\/a>$/)
    expect(copiesOf(shop, 'button')[0].key).toBe(key)
    await swap('button', 'link')
    expect(body()).toMatch(/<a class="link" href="#" data-component="link">Bag<\/a>\s*<\/a>$/)
  })

  it('leads there from within, and as a link where it is one', async () => {
    await open('<article class="card" data-component="card"><h3>Mint</h3><p>Green</p><a class="button" href="mint.html">Open</a></article>')
    await swap('card', 'product')
    expect(body()).toContain('<a class="link" href="mint.html">Open</a>')
    await swap('product', 'card')
    expect(body()).toMatch(/<a href="mint\.html" style="display: contents; color: inherit; text-decoration: none"><button type="button" class="button">Open<\/button><\/a>/)
  })

  it('shows the pictures of the copy, what is in its fields, and an icon of its own', async () => {
    await open('<span class="avatar" data-component="avatar"><img src="../assets/ada.jpg" alt="Ada" width="40" /></span>')
    await swap('avatar', 'product')
    expect(body()).toContain('<img src="../assets/ada.jpg" alt="Ada" />')
    await open('<label class="field" data-component="field"><span>Your name</span><input type="text" placeholder="Ada" value="Bo" /></label>')
    await swap('field', 'area')
    expect(body()).toContain('<b>Your name</b><small>Help</small><textarea placeholder="Ada" value="Bo"></textarea>')
    await change((draft) => draft.write('components/link.html', draft.text('components/link.html').replace('More</a>', '<svg data-icon="cart" class="tail" viewBox="0 0 24 24" width="12" height="12"><path d="M8 8" /></svg> More</a>')))
    const own = '<svg data-icon="truck" viewBox="0 0 24 24" width="16" height="16"><path d="M9 9" /></svg>'
    await change((draft) => draft.write(FILE, page(`<button type="button" class="button" data-component="button">${own} Send</button>`)))
    await swap('button', 'link')
    expect(body()).toContain('<svg data-icon="truck" viewBox="0 0 24 24" width="12" height="12" class="tail"><path d="M9 9" /></svg> Send</a>')
    await change((draft) => draft.write(FILE, page(PARTS.button.replace('type="button"', 'type="button" data-component="button"'))))
    await swap('button', 'link')
    expect(body()).toContain('data-icon="cart"')
  })

  it('is refused where there is no such component, or it would stand in itself', async () => {
    await open('<a class="link" href="#" data-component="link">Bag</a>')
    await expect(swap('link', 'nothing')).rejects.toThrow('There is no component nothing on the board')
    await change((draft) => draft.write('components/card.html', draft.text('components/card.html').replace(/<button.*<\/button>/, '<a class="link" href="#" data-component="link">Do it</a>')))
    const inCard = [...walk(shop.page('components/card.html').root)].find((node) => node.type === 'element' && value(node, 'data-component') === 'link')
    expect(() => swapCopy(shop.draft(), 'components/card.html', inCard.key, 'card')).toThrow('A component cannot stand in itself')
    const draft = shop.draft()
    swapCopy(draft, 'components/card.html', inCard.key, 'button')
    expect(outer(draft.text('components/card.html'), draft.page('components/card.html').node(inCard.key))).toContain('data-component="button"')
  })
})

describe('an AI', () => {
  const frame = (id, x) => ({ id, title: id, file: `frames/${id}.html`, x, y: 0, width: 390, height: 844 })
  let use
  let text
  beforeEach(() => {
    drawsInJsdom()
    const parts = Object.fromEntries(Object.entries(PARTS).map(([name, html]) => [`shop/components/${name}.html`, page(html.replace(/<img[^>]*>/, ''))]))
    ;({ use, text } = deskOf({
      'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', frames: [frame('home', 0), frame('bag', 500)] }),
      'shop/components.css': SHEET,
      ...parts,
      'shop/frames/home.html': page(`<main>
      <article class="card" data-component="card" id="one"><h3>Darjeeling</h3><p>First flush</p><button type="button" class="button">Buy it</button></article>
      <article class="card" data-component="card" id="two"><h3>Oolong</h3><p>Roasted &amp; dark</p><button type="button" class="button">Buy it</button></article>
      <p id="words">Words</p>
    </main>`),
      'shop/frames/bag.html': page('<p>Bag</p>'),
    }))
  })
  const swapped = (element, component, more = {}) => use('change', { frame: 'home', changes: [{ element, component, ...more }] })

  it('has copies become copies of another component, and hears what had no place in it', async () => {
    const said = await swapped('.card', 'product')
    expect(said).not.toContain('has no place')
    expect(text(FILE)).toMatch(/<article class="product"[^>]*data-component="product"[^>]*id="one"[^>]*>.*Darjeeling.*First flush.*Buy it/s)
    expect(await swapped('#two', 'link')).toContain('link has no place for "Oolong", "Roasted & dark", "€0", so that is gone from there. history with do "undo" takes it back.')
    expect(text(FILE)).toMatch(/<a class="link" href="#" data-component="link" id="two">Buy it<\/a>/)
  })
  it('says in the same breath what the new one says, where it leads and which variant it is', async () => {
    await swapped('#one', 'component:link', { text: 'To the bag', leads_to: 'bag', variant: 'quiet' })
    expect(text(FILE)).toMatch(/<a class="link" href="bag.html" data-component="link" id="one" data-kind="quiet">To the bag<\/a>/)
  })
  it('has what is no copy become one, with its words and who it is', async () => {
    await swapped('#words', 'link')
    expect(text(FILE)).toMatch(/<a class="link" href="#" data-component="link" id="words">Words<\/a>/)
  })
  it('is told of pictures, fields and icons too, each once', () => {
    const lost = [{ sort: 'words', said: 'Order <b>now</b>' }, { sort: 'icon' }, { sort: 'picture' }, { sort: 'field' }, { sort: 'icon' }]
    expect(lostSay('link', lost)).toBe('link has no place for "Order now", an icon, a picture, a field, so that is gone from there. history with do "undo" takes it back.')
    expect(lostSay('link', [])).toBe('')
  })
  it('hears why not', async () => {
    await expect(swapped('#one', 'none')).rejects.toThrow('There is no component none. The components are area, avatar, button, card, field, link, product.')
    await expect(swapped('#one', 'link', { style: { color: 'red' } })).rejects.toThrow('Give it a style of its own in another call')
    expect(await swapped('#one', 'card')).toBe('Nothing changed: it was so already.')
  })
})
