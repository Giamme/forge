// A copy that is detached looks as it did, and nothing that its component says later reaches it. A component that is duplicated
// goes its own way from there.
import { beforeEach, describe, expect, it } from 'vitest'
import { fakeBridge } from './fake-bridge.js'
import { duplicateComponent } from '../../../internal/extensions/builtin/design/doc/apart.js'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { componentsOf, copiesOf, detach, dropComponent, refreshAll } from '../../../internal/extensions/builtin/design/doc/components.js'
import { contractOf, setContract } from '../../../internal/extensions/builtin/design/doc/contract.js'
import { calledGuise } from '../../../internal/extensions/builtin/design/doc/guise.js'
import { find, outer, value } from '../../../internal/extensions/builtin/design/doc/markup.js'
import { guisesOf } from '../../../internal/extensions/builtin/design/doc/variants.js'
import { mergeComponents } from '../../../internal/extensions/builtin/design/doc/swap.js'

const FILE = 'frames/home.html'
const page = (body, style = '') => `<!doctype html>\n<html>\n  <head>\n    <link rel="stylesheet" href="../tokens.css" />\n    <link rel="stylesheet" href="../components.css" />${style}\n  </head>\n  <body>\n    ${body}\n  </body>\n</html>\n`
const SHEET = `.button { padding: 8px; background: url("assets/dot.svg"); animation: rise 1s; }
.button:hover { opacity: 0.9; }
.button b { font-weight: 700; }
.button[data-kind="quiet"] { background: none; }
.button[data-kind="danger"] { background: red; }
[data-component="button"] { cursor: pointer; }
@media (max-width: 500px) {
  .button, .link { padding: 4px; }
}
.card { display: grid; }
.card .button { width: 100%; }
.card-title:where(.card, .card *) { margin: 0; }
@keyframes rise { from { opacity: 0; } }
.link { color: green; }
`
const files = (home, style) => ({
  'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', tokens: 'tokens.css', frames: [{ id: 'home', title: 'Home', file: FILE, x: 0, y: 0, width: 390, height: 844 }, { id: 'component-button', title: 'Component: button', file: 'components/button.html', x: 900, y: 0, width: 200, height: 40 }] }),
  'shop/tokens.css': ':root { --ink: #222; }\n',
  'shop/components.css': SHEET,
  'shop/components/button.html': page('<a class="button"><b>Go</b></a>'),
  'shop/components/link.html': page('<a class="link" href="#">More</a>'),
  'shop/components/card.html': page('<article class="card"><h3 class="card-title">Title</h3><a class="button" data-component="button"><b>Buy</b></a></article>'),
  'shop/frames/home.html': page(home, style),
})
const HOME = `<main>
      <a class="button wide" id="one" data-component="button" data-kind="quiet" style="margin: 4px"><b>One</b></a>
      <a class="button" id="two" data-component="button"><b>Two</b></a>
      <article class="card" id="card" data-component="card"><h3 class="card-title">Tea</h3><a class="button" data-component="button"><b>Buy</b></a></article>
    </main>`
const STYLE = '\n    <style>\n      .wide { flex: 1; }\n    </style>'
let shop
const open = async (home = HOME, style = STYLE) => (shop = await Board.open(fakeBridge(files(home, style)).bridge, 'shop'))
const change = async (work) => {
  const draft = shop.draft()
  const got = work(draft)
  refreshAll(draft)
  await shop.commit(draft, { title: 'Change it', by: 'You' })?.saved
  return got
}
const byId = (id) => find(shop.page(FILE).root, (node) => value(node, 'id') === id)
const html = (id) => outer(shop.text(FILE), byId(id))
const style = () => /<style>([\s\S]*?)<\/style>/.exec(shop.text(FILE))[1].replace(/\s+/g, ' ').trim()
beforeEach(() => open())

describe('a copy that is detached', () => {
  it('has what dressed it on its own page, before what that says already', async () => {
    await change((draft) => detach(draft, FILE, byId('one').key))
    expect(html('one')).toBe('<a class="button-own wide button-own-2" id="one" data-kind="quiet" style="margin: 4px"><b>One</b></a>')
    expect(style()).toBe('.button-own { padding: 8px; background: url("../assets/dot.svg"); animation: rise-own 1s; } .button-own:hover { opacity: 0.9; } .button-own b { font-weight: 700; } .button-own[data-kind="quiet"] { background: none; } .button-own-2 { cursor: pointer; } @media (max-width: 500px) { .button-own { padding: 4px; } } .wide { flex: 1; } @keyframes rise-own { from { opacity: 0; } }')
    expect(shop.text('components.css')).toBe(SHEET)
  })

  it('is reached by nothing of the component any more, and the others are', async () => {
    await change((draft) => detach(draft, FILE, byId('two').key))
    const [was, said] = [html('two'), style()]
    await change((draft) => draft.write('components/button.html', page('<a class="button strong"><i>→</i><b>Go</b></a>')))
    await change((draft) => draft.write('components.css', `${SHEET}.button { color: red; }\n.button b { color: blue; }\n`))
    expect([html('two'), style()]).toEqual([was, said])
    expect(was).not.toMatch(/class="[^"]*\bbutton\b(?!-)/)
    expect(html('one')).toContain('<i>→</i>')
  })

  it('leaves what stands in it to its own component, but for how this one dressed that', async () => {
    await change((draft) => detach(draft, FILE, byId('card').key))
    expect(html('card')).toBe('<article class="card-own" id="card"><h3 class="card-title-own">Tea</h3><a class="button" data-component="button"><b>Buy</b></a></article>')
    expect(style()).toBe('.card-own { display: grid; } .card-own .button { width: 100%; } .card-title-own:where(.card-own, .card-own *) { margin: 0; } .wide { flex: 1; }')
    expect(copiesOf(shop, 'button').filter(({ file }) => file === FILE)).toHaveLength(3)
  })
})

describe('a component once more', () => {
  it('has the same looks and variants under names of its own, and what is said of it', async () => {
    await change((draft) => setContract(draft, 'button', { about: 'What can be pressed' }))
    expect(await change((draft) => duplicateComponent(draft, 'button', 'Big button'))).toBe('big-button')
    expect(shop.text('components/big-button.html')).toContain('<a class="big-button"><b>Go</b></a>')
    const sheet = shop.text('components.css')
    expect(sheet.startsWith(SHEET)).toBe(true)
    expect(guisesOf(shop, 'big-button').map(calledGuise)).toEqual(['Quiet', 'Danger'])
    for (const said of ['.big-button b {', '.big-button:hover {', '.card .big-button {', '[data-component="big-button"] {']) expect(sheet).toContain(said)
    expect(sheet).toMatch(/@media \(max-width: 500px\) \{\n {2}\.big-button \{\n {4}padding: 4px;/)
    expect(contractOf(shop, 'big-button').about).toBe('What can be pressed')
    // Another one that is called so has a number.
    expect(await change((draft) => duplicateComponent(draft, 'button', 'Big button'))).toBe('big-button-2')
  })
})

describe('two components that become one', () => {
  it('has every copy of the first be one of the second, with its words, and tells what is lost', async () => {
    await open(`<main>
      <a class="link" id="one" data-component="link" href="tea.html">Tea</a>
      <article class="card" id="two" data-component="card"><h3 class="card-title">Milk</h3><a class="button" data-component="button"><b>Order</b></a></article>
    </main>`)
    const lost = await change((draft) => mergeComponents(draft, 'link', 'button'))
    expect(lost).toEqual([])
    expect(html('one')).toBe('<a class="button" data-component="button" id="one" href="tea.html"><b>Tea</b></a>')
    expect(componentsOf(shop).map(({ name }) => name)).toEqual(['button', 'card'])
    const more = await change((draft) => mergeComponents(draft, 'card', 'button'))
    expect(more.map(({ said, file }) => [said, file])).toEqual([['Milk', FILE]])
    expect(html('two')).toContain('<b>Order</b>')
    expect(() => mergeComponents(shop.draft(), 'button', 'button')).toThrow()
  })
  it('is refused where the second is made of the first', () => {
    expect(() => mergeComponents(shop.draft(), 'button', 'card')).toThrow('card is made of button')
  })
})

it('stays as it looks when its component goes', async () => {
  await change((draft) => dropComponent(draft, 'button'))
  expect(html('one')).toBe('<a class="button wide" id="one" data-kind="quiet" style="margin: 4px"><b>One</b></a>')
  expect([shop.text('components.css'), shop.frame('component-button')]).toEqual([SHEET, null])
})
