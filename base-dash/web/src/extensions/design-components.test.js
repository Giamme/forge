import { beforeEach, describe, expect, it } from 'vitest'
import { fakeBridge } from './fake-bridge.js'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { componentsOf, copiesOf, detach, dropComponent, markupOf, refreshAll, renameComponent, reset } from '../../../internal/extensions/builtin/design/doc/components.js'
import { setLocked } from '../../../internal/extensions/builtin/design/doc/edit.js'
import { makeComponent } from '../../../internal/extensions/builtin/design/doc/making.js'
import { elements, find, outer, value } from '../../../internal/extensions/builtin/design/doc/markup.js'
import { FrameView } from '../../../internal/extensions/builtin/design/view/frame.js'

const HOME = `<!doctype html>
<html>
  <head>
    <link rel="stylesheet" href="../tokens.css" />
    <style>
      main { display: grid; }
      .button { color: white; background: var(--accent); }
      .button b { font-weight: 800; }
      p { margin: 0; }
    </style>
  </head>
  <body>
    <main>
      <a class="button" id="go" href="bag.html" style="padding: 8px 12px; margin-top: 20px"><span>Buy</span><b>now</b></a>
      <p>Words</p>
    </main>
  </body>
</html>
`
const board = (files = {}) =>
  Board.open(
    fakeBridge({
      'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', tokens: 'tokens.css', frames: [{ id: 'home', title: 'Home', file: 'frames/home.html', x: 0, y: 0, width: 390, height: 844 }] }),
      'shop/tokens.css': ':root { --accent: #2f5fd0; }\n',
      'shop/frames/home.html': HOME,
      ...files,
    }).bridge,
    'shop',
  )

let shop
let view
const node = (page, tag) => find(page.root, (n) => n.tag === tag)
const make = async () => {
  const draft = shop.draft()
  const name = makeComponent(draft, view, node(view.page, 'a').key, 'Buy button')
  await shop.commit(draft, { title: 'Make a component', by: 'You' }).saved
  return name
}
beforeEach(async () => {
  shop = await board()
  view = new FrameView(document.body.appendChild(document.createElement('div')))
  view.draw(shop, 'frames/home.html', { width: 390, height: 844 })
})

describe('makeComponent', () => {
  it('takes an element and what dresses it to a page and a stylesheet of their own', async () => {
    expect(await make()).toBe('buy-button')
    const file = shop.text('components/buy-button.html')
    expect(file).toContain('<link rel="stylesheet" href="../tokens.css" />\n    <link rel="stylesheet" href="../components.css" />')
    expect(file).toContain('\n    <a class="button buy-button" href="../frames/bag.html"><span>Buy</span><b>now</b></a>\n  </body>')
    const sheet = shop.text('components.css')
    expect(sheet).toContain('.buy-button {\n  padding: 8px 12px;\n}')
    expect(sheet).toContain('.button {\n  color: white;\n  background: var(--accent);\n}')
    expect(sheet).toContain('.button b {\n  font-weight: 800;\n}')
  })

  it('leaves a copy that says which it is, in its place, on a page without the rules that moved', async () => {
    await make()
    const home = shop.text('frames/home.html')
    expect(home).toContain('<a class="button buy-button" id="go" href="bag.html" style="margin-top: 20px" data-component="buy-button"><span>Buy</span><b>now</b></a>')
    expect(home).toContain('<link rel="stylesheet" href="../components.css" />')
    expect(home).not.toContain('.button')
    expect(home).toContain('main { display: grid; }\n      p { margin: 0; }')
    expect(componentsOf(shop).map((one) => one.name)).toEqual(['buy-button'])
    expect(copiesOf(shop, 'buy-button')).toHaveLength(1)
  })
})

describe('what dresses a component', () => {
  const page = (body, css) => `<!doctype html>\n<html>\n  <head>\n    <link rel="stylesheet" href="../tokens.css" />\n    <style>\n${css}    </style>\n  </head>\n  <body>\n    ${body}\n  </body>\n</html>\n`
  const styles = (text) => (/<style>([\s\S]*?)<\/style>/.exec(text)?.[1] ?? text).replace(/\s+/g, ' ').trim()
  const of = async (body, css, { id = 'it', name = 'Card', files = {} } = {}) => {
    shop = await board({ 'shop/frames/home.html': page(body, css), ...files })
    view.draw(shop, 'frames/home.html', { width: 390, height: 844 })
    const draft = shop.draft()
    const made = makeComponent(draft, view, find(view.page.root, (n) => value(n, 'id') === id).key, name)
    await shop.commit(draft, { title: 'Make a component', by: 'You' }).saved
    return { made, home: shop.text('frames/home.html'), sheet: styles(shop.text('components.css')), own: styles(shop.text('frames/home.html')), html: /<body>\s*([\s\S]*?)\s*<\/body>/.exec(shop.text(`components/${made}.html`))[1] }
  }

  it('goes with it at every width and in every state, and leaves the page', async () => {
    const { sheet, own } = await of('<div class="card" id="it"><b>A</b></div><p>B</p>', '      p { margin: 0; }\n      .card { padding: 16px; }\n      .card:hover { color: red; }\n      .card b::before { content: "x"; }\n      @media (max-width: 700px) { .card { padding: 8px; } }\n      @media (min-width: 900px) { .card { padding: 24px; } p { margin: 1px; } }\n')
    expect(sheet).toBe('.card { padding: 16px; } .card:hover { color: red; } .card b::before { content: "x"; } @media (max-width: 700px) { .card { padding: 8px; } } @media (min-width: 900px) { .card { padding: 24px; } }')
    expect(own).toBe('p { margin: 0; } @media (min-width: 900px) { p { margin: 1px; } }')
  })

  it('has a name of its own where something else wears the class', async () => {
    const { sheet, own, home, html } = await of('<div class="card" id="it"><b class="title">A</b></div><div class="card"><b class="title">B</b></div>', '      .card { padding: 16px; }\n      .card .title { color: red; }\n')
    expect(home).toContain('<div class="card-2" id="it" data-component="card"><b class="card-title">A</b></div><div class="card"><b class="title">B</b></div>')
    expect(html).toBe('<div class="card-2"><b class="card-title">A</b></div>')
    expect(sheet).toBe('.card-2 { padding: 16px; } .card-2 .card-title { color: red; }')
    expect(own).toBe('.card { padding: 16px; } .card .title { color: red; }')
  })

  it('has one where another page says something else of the class', async () => {
    const { home } = await of('<div class="card" id="it">A</div>', '      .card { padding: 16px; }\n', { name: 'Tea', files: { 'shop/frames/bag.html': page('<p>B</p>', '      .card { padding: 1px; }\n') } })
    expect(home).toContain('<div class="tea" id="it" data-component="tea">A</div>')
  })

  it('wears the class of a sheet of every page beside its own', async () => {
    const { home, sheet } = await of('<div class="card" id="it">A</div>', '      .card { color: red; }\n', { name: 'Tea', files: { 'shop/tokens.css': '.card { padding: 16px; }\n' } })
    expect(home).toContain('<div class="card tea" id="it" data-component="tea">A</div>')
    expect(sheet).toBe('.tea { color: red; }')
  })

  it('is by a class for what the page says of tags, and for what stood on them', async () => {
    const { home, html, sheet, own } = await of('<main><ul id="it"><li>A</li><li>B</li><li style="color: red">C</li></ul><ul><li>D</li></ul></main>', '      ul { margin: 0; padding: 0; }\n      li { padding: 4px; }\n      main li:hover { color: blue; }\n', { name: 'List' })
    expect(home).toContain('<ul id="it" class="list" data-component="list">')
    expect(html).toBe('<ul class="list"><li class="list-li">A</li><li class="list-li">B</li><li class="list-li-2">C</li></ul>')
    expect(sheet).toBe('.list { margin: 0; padding: 0; } .list-li { padding: 4px; } .list-li:hover { color: blue; } .list-li-2 { padding: 4px; color: red; }')
    expect(own).toBe('ul { margin: 0; padding: 0; } li { padding: 4px; } main li:hover { color: blue; }')
  })

  it('leaves its place, and what is around it, to the copy', async () => {
    const { home, sheet } = await of('<main class="page"><div class="card" id="it" style="flex: 1; color: red">A</div></main>', '      .page > .card { margin: 4px; color: blue; padding: 2px; }\n')
    expect(home).toMatch(/<div class="card" id="it" style="margin: 4px; flex: 1" data-component="card">/)
    expect(sheet).toBe('.card { padding: 2px; color: red; }')
  })

  it('leaves its place to the copy where a rule of its own says it beside its looks', async () => {
    const { home, sheet, own } = await of('<main><div class="note" id="it"><i>A</i></div></main>', '      .note { padding: 16px; position: absolute; left: 521px; top: 288px; width: 678px; }\n      .note i { position: absolute; top: 0; }\n', { name: 'Note' })
    expect(home).toContain('<div class="note" id="it" data-component="note" style="position: absolute; left: 521px; top: 288px"><i>A</i></div>')
    // What stands free in it hangs on it, also in a copy that stands in the flow.
    expect(sheet).toBe('.note { padding: 16px; width: 678px; } .note i { position: absolute; top: 0; } .note { position: relative; }')
    expect(own).toBe('')
  })

  it('leaves it by a class where it is said at some width too', async () => {
    const { home, sheet, own } = await of('<main><div class="note" id="it" style="z-index: 2">A</div></main>', '      .note { padding: 16px; margin: 8px 0; }\n      @media (max-width: 600px) { .note { padding: 8px; margin: 0; } }\n', { name: 'Note' })
    expect(home).toContain('<div class="note note-place" id="it" style="z-index: 2" data-component="note">A</div>')
    expect(sheet).toBe('.note { padding: 16px; } @media (max-width: 600px) { .note { padding: 8px; } }')
    expect(own).toBe('.note-place { margin: 8px 0; } @media (max-width: 600px) { .note-place { margin: 0; } }')
  })

  it('looks the same where a rule of the page still says otherwise of it', async () => {
    const { home, sheet } = await of('<main><i class="mark" id="it">A</i><i>B</i></main>', '      main i { width: 100%; height: 100%; }\n      main .mark { width: 44px; color: red; }\n      main .mark { font-size: 9px; }\n', { name: 'Mark' })
    expect(sheet).toBe('.mark { height: 100%; width: 44px; color: red; font-size: 9px; }')
    // main i is weaker than a class: nothing to say.
    expect(home).toContain('<i class="mark" id="it" data-component="mark">A</i><i>B</i>')
    const other = await of('<main class="page"><i class="mark" id="it">A</i><i>B</i></main>', '      .page i { width: 100%; height: 100%; }\n      .page .mark { width: 44px; color: red; }\n', { name: 'Mark' })
    expect(other.home).toContain('<i class="mark" id="it" data-component="mark" style="width: 44px">A</i><i>B</i>')
  })

  it('has no class that says nothing but a place', async () => {
    const { home, html, own } = await of('<main><a class="button right" id="it">A</a><i class="right">B</i></main>', '      .button { padding: 16px; }\n      .right { margin-left: auto; }\n', { name: 'Button' })
    expect(html).toBe('<a class="button">A</a>')
    expect(home).toContain('<a class="button" id="it" data-component="button" style="margin-left: auto">A</a><i class="right">B</i>')
    expect(own).toBe('.right { margin-left: auto; }')
  })

  it('goes by a class that a stylesheet can name, whatever it is called', async () => {
    const { made, html, sheet } = await of('<main><p id="it">50 g</p></main>', '      p { color: red; }\n', { name: '50 g' })
    expect(made).toBe('50-g')
    expect(html).toBe('<p class="p-50-g">50 g</p>')
    expect(sheet).toBe('.p-50-g { margin: 0; color: red; }')
  })

  it('leaves what is said of nothing on the page there, and takes the steps of a movement', async () => {
    const { own, sheet } = await of('<div class="card" id="it">A</div>', '      .card, .later { animation: rise 1s; }\n      @keyframes rise { from { opacity: 0; } }\n')
    expect(own).toBe('.later { animation: rise 1s; } @keyframes rise { from { opacity: 0; } }')
    expect(sheet).toBe('@keyframes rise { from { opacity: 0; } } .card { animation: rise 1s; }')
  })
})

describe('a component that changes', () => {
  const change = async (work) => {
    const draft = shop.draft()
    work(draft)
    const n = refreshAll(draft)
    await shop.commit(draft, { title: 'Change it', by: 'You' }).saved
    return n
  }
  const copy = () => {
    const page = shop.page('frames/home.html')
    const it = find(page.root, (n) => value(n, 'data-component') === 'buy-button')
    return outer(page.text, it)
  }
  const inComponent = (from, to) => (draft) => draft.write('components/buy-button.html', draft.text('components/buy-button.html').replace(from, to))

  it('has its copies follow it', async () => {
    await make()
    expect(await change(inComponent('<b>now</b>', '<i>new</i><b>today</b>'))).toBe(1)
    expect(copy()).toMatch(/ style="margin-top: 20px"[^>]*><span>Buy<\/span><i>new<\/i><b>today<\/b><\/a>/)
  })

  it('leaves a copy its own words, link and classes', async () => {
    await make()
    await change((draft) => draft.write('frames/home.html', draft.text('frames/home.html').replace('<span>Buy</span>', '<span>Pay €30</span>').replace('href="bag.html"', 'href="pay.html"').replace('class="button buy-button"', 'class="button buy-button wide"')))
    await change(inComponent('<b>now</b>', '<b>today</b>'))
    expect(copy()).toContain('<span>Pay €30</span><b>today</b>')
    expect(copy()).toContain('href="pay.html"')
    expect(copy()).toContain('class="button buy-button wide"')
  })

  it('gives a copy with its own words the new drawing beside them', async () => {
    await make()
    await change(inComponent('<span>Buy</span><b>now</b>', '<svg viewBox="0 0 8 8"><path d="M0 0" /></svg> Buy'))
    await change((draft) => draft.write('frames/home.html', draft.text('frames/home.html').replace('</svg> Buy', '</svg> Pay')))
    await change(inComponent('M0 0', 'M8 8'))
    expect(copy()).toContain('<path d="M8 8" /></svg> Pay</a>')
  })

  it('leaves a copy its own icon and what it says of itself, and gives it a new one where it had the old', async () => {
    const icon = (d) => `<svg viewBox="0 0 8 8"><path d="${d}" /></svg>`
    await make()
    await change(inComponent('<span>Buy</span>', `${icon('M1 1')}<span>Buy</span>`))
    const home = (from, to) => (draft) => draft.write('frames/home.html', draft.text('frames/home.html').replace(from, to))
    await change(home(icon('M1 1'), '<svg viewBox="0 0 8 8"><rect width="3" /></svg>'))
    await change(home('data-component="buy-button"', 'data-component="buy-button" aria-current="true"'))
    await change(inComponent('<b>now</b>', '<b>today</b>'))
    expect(copy()).toContain('<svg viewBox="0 0 8 8"><rect width="3" /></svg><span>Buy</span><b>today</b>')
    expect(copy()).toContain('aria-current="true"')
    await change((draft) => reset(draft, 'frames/home.html', copiesOf(shop, 'buy-button')[0].key))
    await change(inComponent(icon('M1 1'), icon('M2 2')))
    expect(copy()).toContain('M2 2')
  })

  it('leaves each copy its own lock, and gives it to no other', async () => {
    await make()
    await change((draft) => setLocked(draft, 'frames/home.html', copiesOf(shop, 'buy-button')[0].key, true))
    await change(inComponent('<b>now</b>', '<b>today</b>'))
    expect(copy()).toMatch(/^<a [^>]*data-locked[^>]*><span>Buy<\/span><b>today<\/b>/)
    expect(shop.text('components/buy-button.html')).not.toContain('data-locked')
    await change(inComponent('<b>today</b>', '<b data-locked>today</b>'))
    expect(markupOf(componentsOf(shop)[0])).toContain('<b>today</b>')
    expect(copy()).toContain('<b>today</b>')
  })

  it('leaves the lock on the element it was made of', async () => {
    await change((draft) => setLocked(draft, 'frames/home.html', node(shop.page('frames/home.html'), 'a').key, true))
    view.draw(shop, 'frames/home.html', { width: 390, height: 844 })
    await make()
    expect(copy()).toMatch(/^<a [^>]*data-locked/)
    expect(shop.text('components/buy-button.html')).not.toContain('data-locked')
  })

  it('takes a class off the copies when it loses it', async () => {
    await make()
    await change(inComponent('class="button buy-button"', 'class="buy-button"'))
    expect(copy()).toContain('class="buy-button"')
    expect(copy()).not.toContain('button buy-button')
  })

  it('is what a copy says again when it is reset, and lets go of one that is detached', async () => {
    await make()
    await change((draft) => draft.write('frames/home.html', draft.text('frames/home.html').replace('<span>Buy</span>', '<span>Pay</span>')))
    const key = () => copiesOf(shop, 'buy-button')[0].key
    await change((draft) => reset(draft, 'frames/home.html', key()))
    expect(copy()).toContain('<span>Buy</span>')
    expect(copy()).toContain('margin-top: 20px')
    await change((draft) => detach(draft, 'frames/home.html', key()))
    expect(copiesOf(shop, 'buy-button')).toHaveLength(0)
  })

  it('takes its copies and its frame along to another name', async () => {
    await make()
    await change((draft) => draft.addFrame({ id: 'component-buy-button', title: 'Component: buy-button', file: 'components/buy-button.html', x: 0, y: 0, width: 200, height: 40 }))
    await change((draft) => expect(renameComponent(draft, 'buy-button', 'Große Taste')).toBe('grosse-taste'))
    expect(componentsOf(shop).map((one) => one.name)).toEqual(['grosse-taste'])
    expect(copiesOf(shop, 'grosse-taste')).toHaveLength(1)
    expect(shop.text('components/buy-button.html')).toBeNull()
    expect(shop.text('components/grosse-taste.html')).toContain('<title>grosse-taste</title>')
    expect(shop.frame('component-buy-button')).toMatchObject({ title: 'Component: grosse-taste', file: 'components/grosse-taste.html' })
    await change((draft) => draft.write('components/other.html', shop.text('components/grosse-taste.html')))
    expect(() => renameComponent(shop.draft(), 'grosse-taste', 'Other')).toThrow('There is a component other already')
    expect(renameComponent(shop.draft(), 'grosse-taste', ' ')).toBe('grosse-taste')
  })

  it('leaves its copies on the board when it goes', async () => {
    await make()
    await change((draft) => dropComponent(draft, 'buy-button'))
    expect(shop.text('components/buy-button.html')).toBeNull()
    const page = shop.page('frames/home.html')
    expect(elements(node(page, 'main')).map((n) => n.tag)).toEqual(['a', 'p'])
    expect(copiesOf(shop, 'buy-button')).toHaveLength(0)
  })
})
