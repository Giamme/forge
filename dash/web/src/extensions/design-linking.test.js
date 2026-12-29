import { beforeEach, describe, expect, it } from 'vitest'
import { fakeBridge } from './fake-bridge.js'
import { alike } from '../../../internal/extensions/builtin/design/doc/alike.js'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { copiesOf, refreshAll, renameComponent, reset } from '../../../internal/extensions/builtin/design/doc/components.js'
import { linksOf } from '../../../internal/extensions/builtin/design/doc/edit.js'
import { linkTo } from '../../../internal/extensions/builtin/design/doc/linking.js'
import { makeComponent } from '../../../internal/extensions/builtin/design/doc/making.js'
import { find, outer, value } from '../../../internal/extensions/builtin/design/doc/markup.js'
import { FrameView } from '../../../internal/extensions/builtin/design/view/frame.js'

// Where things lead: a link of their own or one around them, and what a copy of a component keeps of it.
const FILE = 'frames/home.html'
const page = (body, style = '') => `<!doctype html>
<html>
  <head>
    <link rel="stylesheet" href="../components.css" />
    <style>
${style}
    </style>
  </head>
  <body>
    ${body}
  </body>
</html>
`
let shop
let view
async function open(body, { style = '', files = {} } = {}) {
  shop = await Board.open(
    fakeBridge({
      'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', frames: [{ id: 'home', title: 'Home', file: FILE, x: 0, y: 0, width: 390, height: 844 }] }),
      [`shop/${FILE}`]: page(body, style),
      ...files,
    }).bridge,
    'shop',
  )
  draw()
}
function draw() {
  view.draw(shop, FILE, { width: 390, height: 844 })
}
async function change(work) {
  const draft = shop.draft()
  const got = work(draft)
  refreshAll(draft)
  await shop.commit(draft, { title: 'Change it', by: 'You' }).saved
  draw()
  return got
}
const keyOf = (selector, n = 0) => view.find(selector)[n]
const lead = (selector, address, n = 0) => change((draft) => linkTo(draft, view, keyOf(selector, n), address))
const body = () => shop.text(FILE).split('<body>')[1].split('</body>')[0].trim()

beforeEach(() => {
  view = new FrameView(document.body.appendChild(document.createElement('div')))
})

describe('what leads somewhere', () => {
  it('is a link with another address, or stands in a link that has no box', async () => {
    await open('<a id="go" href="#">Go</a>\n    <div id="card"><b>Tea</b></div>')
    await lead('#go', 'bag.html')
    expect(body()).toContain('<a id="go" href="bag.html">Go</a>')
    await lead('#go', null)
    expect(body()).toContain('<a id="go" href="#">Go</a>')
    await lead('#card', 'bag.html')
    expect(body()).toContain('<a href="bag.html" style="display: contents; color: inherit; text-decoration: none">\n      <div id="card"')
    expect(linksOf(shop.page(FILE)).map((link) => link.address)).toEqual(['#', 'bag.html'])
    await lead('#card', null)
    expect(body()).toMatch(/<\/a>\n {4}<div id="card">/)
  })

  it('is a link in the place of a button, and has no line under it', async () => {
    await open('<button type="button" class="go">Go on</button>', { style: '.go { display: inline-flex; color: white; background: green; padding: 8px 16px; border: 0; font: inherit; }' })
    await lead('.go', 'bag.html')
    const link = find(shop.page(FILE).root, (node) => node.tag === 'a')
    expect(value(link, 'type')).toBeNull()
    expect(value(link, 'href')).toBe('bag.html')
    expect(body()).toMatch(/^<a class="go" href="bag\.html"[^>]*>Go on<\/a>$/)
  })

  it('is a button in a link where the page dresses buttons by their tag, at rest or under the pointer', async () => {
    await open('<button class="go">Go on</button>', { style: '.go { color: white; background: green; border: 0; padding: 8px; }\nbutton:hover { opacity: 0.8; }' })
    await lead('.go', 'bag.html')
    expect(body()).toBe('<a href="bag.html" style="display: contents; color: inherit; text-decoration: none">\n      <button class="go" type="button">Go on</button>\n    </a>')
    await lead('.go', null)
    expect(body()).toBe('<button class="go" type="button">Go on</button>')
    const look = '.go { color: white; background: green; border: 0; padding: 8px; }\n'
    for (const style of ['button { background: green; border: 0; padding: 8px; }', `${look}nav button:hover { opacity: 0.8; }`, `${look}button b { color: gold; }`]) {
      await open('<nav><button class="go">Go <b>on</b></button></nav>', { style })
      await lead('.go', 'bag.html')
      expect(body()).toContain('<button class="go" type="button">')
    }
    await open('<nav><button class="go">Go <b>on</b></button></nav>', { style: `${look}nav .go:hover { opacity: 0.8; }\n.go b { color: gold; }` })
    await lead('.go', 'bag.html')
    expect(body()).toContain('<nav><a class="go" href="bag.html"')
  })
})

describe('a copy that leads somewhere', () => {
  const component = (name, markup) => ({ [`shop/components/${name}.html`]: page(markup) })
  const files = (...parts) => ({ 'shop/components.css': '.button { color: white; background: green; border: 0; padding: 8px; }\n.card { display: grid; }\n', ...Object.assign({}, ...parts) })
  const button = '<button type="button" class="button">Buy</button>'
  const edit = (name, from, to) => change((draft) => draft.write(`components/${name}.html`, draft.text(`components/${name}.html`).replace(from, to)))

  it('leads there still when its component changes, as the link that it is', async () => {
    await open('<button type="button" class="button" data-component="button">Pay</button>', { files: files(component('button', button)) })
    await lead('.button', 'bag.html')
    expect(body()).toMatch(/^<a class="button" data-component="button" href="bag\.html"/)
    await edit('button', '>Buy<', ' title="Now">Buy<')
    expect(body()).toMatch(/^<a class="button" title="Now" data-component="button" href="bag\.html"[^>]*>Pay<\/a>$/)
    // A component that is a link itself by now has its copy be one.
    await edit('button', /<button type="button" (.*)<\/button>/, '<a $1</a>')
    expect(body()).toMatch(/^<a class="button" title="Now" data-component="button" href="bag\.html"[^>]*>Pay<\/a>$/)
    // One that is neither goes into a link.
    await edit('button', /<a (.*)<\/a>/, '<div $1</div>')
    expect(body()).toMatch(/^<a href="bag\.html" style="display: contents; color: inherit; text-decoration: none">\s*<div class="button" title="Now" data-component="button"[^>]*>Pay<\/div>\s*<\/a>$/)
  })

  it('leads there from within it', async () => {
    const card = (words, more = '') => `<article class="card"${more}><h3>${words}</h3><button type="button" class="button">Add</button><p>Loose</p></article>`
    await open(card('Mint', ' data-component="card"'), { files: files(component('card', card('Tea'))) })
    await lead('.button', 'bag.html')
    await lead('p', 'tea.html')
    await edit('card', '<h3>', '<small>New</small><h3>')
    expect(body()).toMatch(/<small>New<\/small><h3>Mint<\/h3><a class="button" href="bag\.html"[^>]*>Add<\/a><a href="tea\.html" style="display: contents; color: inherit; text-decoration: none"><p>Loose<\/p><\/a><\/article>$/)
  })

  it('leads there after it is reset', async () => {
    await open('<button type="button" class="button" data-component="button">Pay</button>', { files: files(component('button', button)) })
    await lead('.button', 'bag.html')
    await change((draft) => reset(draft, FILE, copiesOf(shop, 'button')[0].key))
    // What stands in a link looks as the component does, whatever a link has of its own.
    expect(body()).toMatch(/^<a href="bag\.html" style="display: contents; color: inherit; text-decoration: none">\s*<button type="button" class="button" data-component="button">Buy<\/button>\s*<\/a>$/)
  })

  it('is like another that does not, and becomes a copy of the same component with it', async () => {
    const row = (words) => `<li class="row"><b>${words}</b><button type="button" class="button">Add</button></li>`
    await open(`<ul>${row('Mint')}${row('Earl Grey')}${row('Rooibos')}</ul>`, { files: files(), style: '.row { display: flex; }' })
    await lead('.button', 'mint.html', 0)
    await lead('.row', 'tea.html', 2)
    const rows = () => { const from = shop.page(FILE); return view.find('.row').map((key) => from.node(key)) }
    expect(alike(shop.page(FILE), rows()[0])).toEqual(rows().slice(1))
    await change((draft) => makeComponent(draft, view, rows()[0].key, 'Row', rows().slice(1).map((node) => node.key)))
    expect(copiesOf(shop, 'row')).toHaveLength(3)
    const said = rows().map((node) => outer(shop.page(FILE).text, node))
    expect(said[0]).toMatch(/<b>Mint<\/b><a class="button" href="mint\.html"/)
    expect(said[1]).toMatch(/<b>Earl Grey<\/b><a class="button"(?! href)[^>]*>Add<\/a>/)
    expect(linksOf(shop.page(FILE)).map((link) => link.address)).toEqual(['mint.html', 'tea.html'])
  })

  it('is told apart from one that has less than the component it becomes a copy of', async () => {
    const row = (words, more = '') => `<li class="row"><input type="checkbox"${more} /><b>${words}</b></li>`
    await open(`<ul>${row('Mint', ' checked')}${row('Earl Grey')}</ul>`, { files: files(), style: '.row { display: flex; }' })
    const [mint, grey] = view.find('.row')
    const name = await change((draft) => makeComponent(draft, view, mint, 'Row', [grey]))
    expect(body().match(/ checked/g)).toHaveLength(1)
    await change((draft) => renameComponent(draft, name, 'Line'))
    expect(copiesOf(shop, 'line')).toHaveLength(2)
    expect(body().match(/ checked/g)).toHaveLength(1)
  })
})
