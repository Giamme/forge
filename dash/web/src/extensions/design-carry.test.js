// Elements that go from one page to another take along the rules that dress them, and only those.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { pack, unpack } from '../../../internal/extensions/builtin/design/doc/carry.js'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { boardOf, drawnFrame } from './drawn-frame.js'

const CSS = `      .card { padding: 16px; }
      .card:hover { color: red; }
      .card .title { font-weight: 700; }
      .list > .card { margin: 4px; }
      @media (max-width: 500px) { .card { padding: 8px; } }
      .other { color: blue; }
`
const HOME = [`<main><div class="list"><div class="card" id="one"><b class="title">One</b></div><div class="card" id="two">Two</div></div></main>`, CSS]
const CART = [`<main id="cart"><p>Bag</p></main>`, '']

let shop
let project
const text = (name) => project.text(`shop/frames/${name}.html`)
const packed = (...ids) => {
  const { view, key } = drawnFrame(shop, 'home')
  return pack(view, ids.map(key))
}
const put = (into, what, board = shop, index = 0) => {
  const { key } = drawnFrame(board, into)
  let made
  return board.change('Paste', 'person', (d) => (made = unpack(d, `frames/${into}.html`, key('main'), index, what))).then(() => made)
}

beforeEach(async () => ({ board: shop, project } = await boardOf({ home: HOME, cart: CART })))
afterEach(() => document.body.replaceChildren())

describe('what is packed', () => {
  it('is the HTML as its file has it, with the rules that hold for it anywhere', () => {
    const { html, rules } = packed('one')
    expect(html).toBe('<div class="card" id="one"><b class="title">One</b></div>')
    expect(rules.map(({ selector, wraps, decls }) => [...wraps, selector, ...decls.map((d) => d.join(': '))].join(' '))).toEqual(['.card padding: 16px', '.card .title font-weight: 700', '@media (max-width: 500px) .card padding: 8px'])
  })
  it('has what a rule says only of the place it stands in written on it', () => {
    expect(packed('one').dressed).toBe('<div class="card" id="one" style="margin: 4px"><b class="title">One</b></div>')
  })
  it('keeps the page’s order, whatever was picked first', () => {
    expect(packed('two', 'one').html).toMatch(/One[\s\S]*Two/)
    expect(packed('two', 'one').dressed.match(/style="margin: 4px"/g)).toHaveLength(2)
  })
})

describe('what is put on another page', () => {
  it('comes with its rules, once', async () => {
    const [made] = await put('cart', packed('one'))
    expect(made).toBeTruthy()
    expect(text('cart')).toMatch(/<main id="cart">\s*<div class="card" id="one" style="margin: 4px"><b class="title">One<\/b><\/div>\s*<p>Bag<\/p><\/main>/)
    expect(text('cart')).toMatch(/\.card \{\s*padding: 16px;?\s*\}/)
    expect(text('cart')).toMatch(/@media \(max-width: 500px\) \{\s*\.card \{\s*padding: 8px;?\s*\}\s*\}/)
    expect(text('cart')).not.toContain('.other')
    const once = text('cart').split('.card {').length
    await put('cart', packed('two'))
    expect(text('cart').split('.card {')).toHaveLength(once)
  })
  it('stays as it is on its own page', async () => {
    await put('home', packed('one'), shop, 1)
    expect(text('home')).toMatch(/<\/div>\s*<div class="card" id="one"><b class="title">One<\/b><\/div>\s*<\/main>/)
    expect(text('home').split('.card {')).toHaveLength(HOME[1].split('.card {').length)
  })
  it('needs no copy of a stylesheet that the page links too', async () => {
    ;({ board: shop, project } = await boardOf({ home: [HOME[0], ''], cart: CART }, { 'shop/tokens.css': '.card { padding: 16px; }\n' }))
    const what = packed('one')
    await put('cart', what)
    expect(text('cart')).not.toContain('padding: 16px')
    // Another board has a stylesheet of its own under that name.
    project.put('other/board.json', project.text('shop/board.json'))
    project.put('other/tokens.css', ':root { --ink: #222; }\n')
    project.put('other/frames/cart.html', text('home').replace(/<div class="list">.*<\/div><\/main>/, '</main>'))
    const other = await Board.open(project.bridge, 'other')
    await put('cart', what, other)
    expect(project.text('other/frames/cart.html')).toMatch(/\.card \{\s*padding: 16px;?\s*\}/)
  })
})
