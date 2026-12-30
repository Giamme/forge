// A slot of a component: what a copy has in there is its own, whatever it is, through every change of the component.
import { beforeEach, describe, expect, it } from 'vitest'
import { fakeBridge } from './fake-bridge.js'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { copiesOf, detach, lostIn, refreshAll, reset } from '../../../internal/extensions/builtin/design/doc/components.js'
import { find, outer, value } from '../../../internal/extensions/builtin/design/doc/markup.js'
import { calledLost } from '../../../internal/extensions/builtin/design/doc/says.js'
import { giverOf, isGiven, setSlot, slotsOf } from '../../../internal/extensions/builtin/design/doc/slots.js'
import { swapCopy } from '../../../internal/extensions/builtin/design/doc/swap.js'

const FILE = 'frames/home.html'
const page = (body) => `<!doctype html>\n<html>\n  <head>\n    <link rel="stylesheet" href="../components.css" />\n  </head>\n  <body>\n    ${body}\n  </body>\n</html>\n`
const CARD = `<article class="card">
      <h3>Title</h3>
      <div class="card-body" data-slot="content"></div>
    </article>`
const HOME = `<main>
      <article class="card" data-component="card" id="one">
        <h3>Tea</h3>
        <div class="card-body" data-slot="content">
          <p id="own">Green tea</p>
          <a class="button" href="tea.html" data-component="button"><b>Buy</b></a>
          <article class="card" data-component="card" id="in">
            <h3>In it</h3>
            <div class="card-body" data-slot="content"><p>Deep</p></div>
          </article>
        </div>
      </article>
      <article class="card" data-component="card" id="two">
        <h3>Title</h3>
        <div class="card-body" data-slot="content"></div>
      </article>
    </main>`
let shop
const byId = (id) => find(shop.page(FILE).root, (node) => value(node, 'id') === id)
const html = (id) => outer(shop.text(FILE), byId(id))
const change = async (work) => {
  const draft = shop.draft()
  work(draft)
  refreshAll(draft)
  await shop.commit(draft, { title: 'Change it', by: 'You' })?.saved
  return lostIn(draft).map(calledLost)
}
const edit = (name, from, to) => change((draft) => draft.write(`components/${name}.html`, draft.text(`components/${name}.html`).replace(from, to)))
beforeEach(async () => {
  shop = await Board.open(
    fakeBridge({
      'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', frames: [{ id: 'home', title: 'Home', file: FILE, x: 0, y: 0, width: 390, height: 844 }] }),
      'shop/components.css': '.card { padding: 8px; }\n.card-body { display: grid; }\n.button { color: red; }\n.panel { padding: 2px; }\n',
      'shop/components/card.html': page(CARD),
      'shop/components/button.html': page('<a class="button" href="#"><b>Go</b></a>'),
      'shop/components/panel.html': page('<section class="panel"><h2>Name</h2><div data-slot="content"><p>Nothing yet</p></div><footer data-slot="foot"></footer></section>'),
      'shop/frames/home.html': page(HOME),
    }).bridge,
    'shop',
  )
})

describe('a slot', () => {
  it('keeps what a copy has in it when the component changes, also in another place', async () => {
    const was = html('own')
    expect(await edit('card', /<h3>Title<\/h3>\n\s*(<div.*<\/div>)/, '<div class="in">\n        $1\n      </div>\n      <h3>Title</h3>\n      <small>New</small>')).toEqual([])
    expect(html('own')).toBe(was)
    expect(html('one')).toMatch(/<div class="in">\s*<div class="card-body" data-slot="content">\s*<p id="own">Green tea<\/p>[\s\S]*<h3>Tea<\/h3>\s*<small>New<\/small>\s*<\/article>$/)
    // A copy in it, of the same component too, follows its own.
    expect(html('in')).toMatch(/<div class="in">\s*<div class="card-body" data-slot="content"><p>Deep<\/p><\/div>\s*<\/div>\s*<h3>In it<\/h3>/)
    await edit('button', '<b>Go</b>', '<i>→</i><b>Go</b>')
    expect(html('one')).toContain('<a class="button" href="tea.html" data-component="button"><i>→</i><b>Buy</b></a>')
    expect(html('two')).toContain('<div class="card-body" data-slot="content"></div>')
  })

  it('stays as it is written, however often its component changes', async () => {
    const inner = () => {
      const { text } = shop.page(FILE)
      const slot = slotsOf(byId('one')).get('content')
      return text.slice(slot.open, slot.close).replace(/<article[\s\S]*/, '')
    }
    const was = inner()
    for (const word of ['one', 'two', 'three']) await edit('card', /class="card[^"]*"/, `class="card ${word}"`)
    expect(byId('one') && value(byId('one'), 'class')).toBe('card three')
    expect(inner()).toBe(was)
  })

  it('goes by another name, begins where a copy has something, and ends without a loss', async () => {
    await edit('card', 'data-slot="content"', 'data-slot="body"')
    expect(html('one')).toMatch(/data-slot="body">\s*<p id="own">/)
    await edit('card', ' data-slot="body"', '')
    expect(slotsOf(byId('one')).size).toBe(0)
    expect(html('own')).toBe('<p id="own">Green tea</p>')
    const root = find(shop.page('components/card.html').root, (node) => value(node, 'class') === 'card-body')
    await change((draft) => setSlot(draft, 'components/card.html', root.key, 'content'))
    expect(html('one')).toMatch(/data-slot="content">\s*<p id="own">Green tea<\/p>/)
    expect(await edit('card', /<div.*<\/div>/, '')).toEqual(['“Deep”', '“Green tea”', '“Buy”', '“In it”'])
  })

  it('stays through a reset, and another component in the place of this one', async () => {
    await change((draft) => reset(draft, FILE, byId('one').key))
    expect(html('one')).toMatch(/<h3>Title<\/h3>\s*<div class="card-body" data-slot="content">\s*<p id="own">Green tea<\/p>/)
    const left = []
    await change((draft) => left.push(...swapCopy(draft, FILE, byId('one').key, 'panel')))
    expect(left.map(calledLost)).toEqual([])
    expect(html('one')).toMatch(/^<section class="panel"[^>]*><h2>Title<\/h2><div data-slot="content">\s*<p id="own">Green tea<\/p>/)
    expect(html('one')).not.toContain('Nothing yet')
    // An empty one takes what the other component has there.
    await change((draft) => swapCopy(draft, FILE, byId('two').key, 'panel'))
    expect(html('two')).toContain('<div data-slot="content"><p>Nothing yet</p></div>')
    // One without a slot has no place for it, and says so.
    await change((draft) => left.push(...swapCopy(draft, FILE, byId('one').key, 'button')))
    expect(left.map(calledLost)).toEqual(['“Title”', '“Green tea”', '“In it”', '“Deep”'])
    expect(html('one')).toContain('<b>Buy</b>')
  })

  it('is none any more in a copy that is detached, but for what is in it', async () => {
    await change((draft) => detach(draft, FILE, byId('one').key))
    expect(html('one')).toMatch(/<h3>Tea<\/h3>\s*<div class="card-body-own">\s*<p id="own">/)
    expect(html('in')).toContain('data-slot="content"')
    expect(copiesOf(shop, 'card').map(({ key }) => value(shop.page(FILE).node(key), 'id'))).toEqual(['in', 'two'])
  })
})

it('is the page’s own, and the rest of a copy is given', () => {
  const at = (id, tag) => find(byId(id), (node) => node.tag === tag)
  expect(['one', 'own', 'in'].map((id) => isGiven(byId(id)))).toEqual([false, false, false])
  expect([isGiven(at('one', 'h3')), isGiven(at('one', 'div')), isGiven(at('one', 'a')), isGiven(at('one', 'b'))]).toEqual([true, false, false, true])
  expect(value(giverOf(at('in', 'h3')), 'id')).toBe('in')
})

it('knows the slots of a copy in it, that are filled there, from its own', async () => {
  await change((draft) => draft.write('components/box.html', page('<div class="box"><section class="panel" data-component="panel"><h2>Name</h2><div data-slot="content"><p>Given</p><div id="mine" data-slot="more"></div></div><footer data-slot="foot"></footer></section></div>')))
  const box = find(shop.page('components/box.html').root, (node) => value(node, 'class') === 'box')
  expect([...slotsOf(box).keys()]).toEqual(['more'])
})
