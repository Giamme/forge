// Elements that go from one page to another look there as they did: what dresses them goes along, and nothing on the
// other page changes for it.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { pack, unpack } from '../../../internal/extensions/builtin/design/doc/carry.js'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { boardOf, drawnFrame } from './drawn-frame.js'

const CSS = `      .card { padding: 16px; }
      .card:hover { color: red; }
      .card .title { font-weight: 700; }
      .title::before { content: '#'; }
      .list > .card { margin: 4px; }
      @media (max-width: 500px) { .card { padding: 8px; } }
      @media (min-width: 900px) { .card { padding: 24px; } }
      .other { color: blue; }
`
const HOME = [`<main><div class="list"><div class="card" id="one"><b class="title">One</b></div><div class="card" id="two">Two</div></div></main>`, CSS]
const CART = [`<main id="cart"><p>Bag</p></main>`, '']

let shop
let project
const open = async (pages, files) => ({ board: shop, project } = await boardOf(pages, files))
const text = (name) => project.text(`shop/frames/${name}.html`)
const styles = (name) => /<style>([\s\S]*?)<\/style>/.exec(text(name))[1].replace(/\s+/g, ' ').trim()
const packed = (...ids) => {
  const { view, key } = drawnFrame(shop, 'home')
  return JSON.parse(JSON.stringify(pack(view, ids.map(key))))
}
const put = (what, into = 'cart', board = shop, index = 0, tag = 'main') => {
  const { key } = drawnFrame(board, into)
  let made
  return board.change('Paste', 'person', (d) => (made = unpack(d, `frames/${into}.html`, key(tag), index, what))).then(() => made)
}

beforeEach(() => open({ home: HOME, cart: CART }))
afterEach(() => document.body.replaceChildren())

describe('what is put on another page', () => {
  it('comes with all that dresses it: at other widths, in other states, and the parts that no tag stands for', async () => {
    const [made] = await put(packed('one'))
    expect(made).toBeTruthy()
    expect(text('cart')).toMatch(/<main id="cart">\s*<div class="card" id="one" style="margin: 4px"><b class="title">One<\/b><\/div>\s*<p>Bag<\/p><\/main>/)
    expect(styles('cart')).toBe(".card { padding: 16px; } .card:hover { color: red; } .card .title { font-weight: 700; } .title::before { content: '#'; } @media (max-width: 500px) { .card { padding: 8px; } } @media (min-width: 900px) { .card { padding: 24px; } }")
  })

  it('comes a second time without saying it again', async () => {
    await put(packed('one'))
    const once = styles('cart')
    await put(packed('two'))
    expect(styles('cart')).toBe(once)
    expect(text('cart')).toMatch(/<div class="card" id="two" style="margin: 4px">Two<\/div>\s*<div class="card" id="one"/)
  })

  it('says no more on its own page than what it had from its place, and has no id that the first one has', async () => {
    await put(packed('one'), 'home', shop, 1)
    expect(text('home')).toMatch(/<\/div>\s*<div class="card" style="margin: 4px"><b class="title">One<\/b><\/div>\s*<\/main>/)
    expect(styles('home')).toBe(CSS.replace(/\s+/g, ' ').trim())
    await put(packed('two'), 'home', shop, 0, 'div')
    expect(text('home')).toMatch(/<div class="list">\s*<div class="card">Two<\/div>\s*<div class="card" id="one">/)
  })

  it('is written in the order of its page, whatever was picked first', async () => {
    await put(packed('two', 'one'))
    expect(text('cart')).toMatch(/id="one" style="margin: 4px"[\s\S]*id="two" style="margin: 4px"/)
  })

  it('needs no copy of a stylesheet that the page links too', async () => {
    await open({ home: [HOME[0], ''], cart: CART }, { 'shop/tokens.css': '.card { padding: 16px; }\n' })
    await put(packed('one'))
    expect(text('cart')).not.toContain('padding: 16px')
  })
})

describe('a class that means something else there', () => {
  const both = (cart, home = HOME) => open({ home, cart })

  it('gets another name, and what is there stays as it is', async () => {
    await both([`<main><div class="card" id="mine">Mine</div></main>`, '      .card { padding: 40px; }\n'])
    await put(packed('one'))
    expect(text('cart')).toContain('<div class="card-2" id="one" style="margin: 4px"><b class="title">One</b></div>')
    expect(text('cart')).toContain('<div class="card" id="mine">Mine</div>')
    expect(styles('cart')).toContain('.card { padding: 40px; } .card-2 { padding: 16px; }')
    expect(styles('cart')).toContain('.card-2 .title { font-weight: 700; }')
    const once = styles('cart')
    await put(packed('two'))
    expect(text('cart')).toContain('<div class="card-2" id="two"')
    expect(styles('cart')).toBe(once)
  })

  it('does so where something wears it that nothing dresses', async () => {
    await both([`<main><i class="title">Mine</i></main>`, ''])
    await put(packed('one'))
    expect(text('cart')).toContain('<b class="title-2">One</b>')
    expect(styles('cart')).toContain('.card .title-2 { font-weight: 700; }')
    expect(text('cart')).toContain('<i class="title">Mine</i>')
  })

  it('keeps its name where it means the same', async () => {
    await both([`<main><div class="card">Mine</div></main>`, CSS])
    await put(packed('one'))
    expect(text('cart')).toContain('<div class="card" id="one" style="margin: 4px">')
    expect(styles('cart')).toBe(CSS.replace(/\s+/g, ' ').trim())
  })
})

describe('what dresses it only in its place', () => {
  const at = async (home, id, cart = CART) => {
    await open({ home, cart })
    await put(packed(id))
    return text('cart')
  }

  it('is written on it, past what is stronger', async () => {
    expect(await at([`<main><h1 id="h" class="big" style="color: red">Hi</h1></main>`, '      h1 { margin: 0; font-size: 40px; color: blue; }\n      main h1 { margin: 8px 4px; }\n      .big { font-size: 72px; margin-top: 1px; }\n'], 'h')).toContain('<h1 id="h" class="big" style="margin-right: 4px; margin-bottom: 8px; margin-left: 4px; color: red">Hi</h1>')
  })

  it('is what holds at any width, where the width it is shown at says something else', async () => {
    const html = await at([`<main class="hero"><h1 id="h">Hi</h1></main>`, '      .hero h1 { font-size: 72px; }\n      @media (max-width: 700px) { .hero h1 { font-size: 42px; } }\n      .hero h1:hover { color: red; }\n'], 'h')
    expect(html).toContain('<h1 id="h" class="h">Hi</h1>')
    expect(styles('cart')).toBe('.h { font-size: 72px; } @media (max-width: 700px) { .h { font-size: 42px; } } .h:hover { color: red; }')
  })

  it('goes without saying where the new place says it too', async () => {
    const html = await at(HOME, 'one', [`<main class="list"><p>Bag</p></main>`, CSS])
    expect(html).toContain('<div class="card" id="one"><b class="title">One</b></div>')
  })

  it('is also a value that only the old place gives a name', async () => {
    const card = (more) => [`<main class="hero"><p id="p" class="in">In</p>${more}</main>`, '      .hero { --gap: var(--step); --step: 4px; --ink: #fff; }\n      .in { padding: var(--gap); color: var(--ink); }\n']
    // A token of the board is said by the new place.
    expect(await at(card(''), 'p')).toContain('<p id="p" class="in" style="--gap: var(--step); --step: 4px">In</p>')
    expect(await at(card(''), 'p', card('<b>Bag</b>'))).toContain('<p id="p" class="in">In</p>')
  })

  it('has a rule for tags hold for what came, and for nothing else', async () => {
    const html = await at([`<main><section id="s"><p>In</p><a href="#">Go</a></section></main>`, '      p { margin: 0; }\n      a:hover { color: red; }\n      * { box-sizing: border-box; }\n'], 's')
    expect(html).toContain('<section id="s" class="s" style="box-sizing: border-box"><p>In</p><a href="#">Go</a></section>')
    expect(html).toContain('<p>Bag</p>')
    expect(styles('cart')).toBe(':where(.s) p { margin: 0; } :where(.s) a:hover { color: red; } :where(.s) * { box-sizing: border-box; }')
  })
})

describe('movement', () => {
  const moves = (steps) => `      .in { animation: rise 1s both; }\n      @keyframes rise { from { opacity: ${steps}; } }\n`

  it('goes along with its steps, under another name where that one is another', async () => {
    await open({ home: [`<main><p id="p" class="in">In</p></main>`, moves(0)], cart: [`<main></main>`, '      @keyframes rise { to { top: 0; } }\n'] })
    await put(packed('p'))
    expect(styles('cart')).toBe('@keyframes rise { to { top: 0; } } @keyframes rise-2 { from { opacity: 0; } } .in { animation: rise-2 1s both; }')
  })
})

describe('another board', () => {
  const other = async (tokens = ':root { --ink: #222; }\n') => {
    project.put('other/board.json', project.text('shop/board.json'))
    project.put('other/tokens.css', tokens)
    project.put('other/frames/cart.html', text('cart'))
    return Board.open(project.bridge, 'other')
  }

  it('gets the rules of a stylesheet that it has under the same name, and says otherwise', async () => {
    await open({ home: [HOME[0], ''], cart: CART }, { 'shop/tokens.css': '.card { padding: 16px; }\n' })
    await put(packed('one'), 'cart', await other())
    expect(project.text('other/frames/cart.html')).toMatch(/\.card \{\s*padding: 16px;\s*\}/)
  })

  it('gets the tokens it has not, in the light and in the dark, and keeps its own', async () => {
    await open({ home: [`<main><p id="p" style="color: var(--warm); background: var(--ink)">In</p></main>`, ''], cart: CART }, { 'shop/tokens.css': ':root { --ink: #111; --sun: #fc0; --warm: var(--sun); --unused: 1px; }\n@media (prefers-color-scheme: dark) { :root { --sun: #cc0; } }\n' })
    await put(packed('p'), 'cart', await other())
    const tokens = project.text('other/tokens.css').replace(/\s+/g, ' ')
    expect(tokens).toContain('--ink: #222; --warm: var(--sun); --sun: #fc0;')
    expect(tokens).toMatch(/dark\) \{ :root \{ --sun: #cc0; \} \}/)
    expect(tokens).not.toContain('unused')
  })

  it('has no copy of a component that stands on the first', async () => {
    await open({ home: [`<main><p id="p" data-component="say">In</p></main>`, ''], cart: CART })
    await put(packed('p'), 'cart', await other())
    expect(project.text('other/frames/cart.html')).toContain('<p id="p">In</p>')
  })
})
