import { beforeEach, describe, expect, it } from 'vitest'
import { fakeBridge } from './fake-bridge.js'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { componentsOf, copiesOf, detach, dropComponent, makeComponent, markupOf, refreshAll, reset } from '../../../internal/extensions/builtin/design/doc/components.js'
import { setLocked } from '../../../internal/extensions/builtin/design/doc/edit.js'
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
    expect(file).toContain('<a class="button buy-button" href="bag.html"><span>Buy</span><b>now</b></a>')
    const sheet = shop.text('components.css')
    expect(sheet).toContain('.buy-button {\n  padding: 8px 12px;\n}')
    expect(sheet).toContain('.button {\n  color: white;\n  background: var(--accent);\n}')
    expect(sheet).toContain('.button b {\n  font-weight: 800;\n}')
  })

  it('leaves a copy that says which it is, in its place, on a page without the rules that moved', async () => {
    await make()
    const home = shop.text('frames/home.html')
    expect(home).toContain('<a class="button buy-button" href="bag.html" data-component="buy-button" style="margin-top: 20px"><span>Buy</span><b>now</b></a>')
    expect(home).toContain('<link rel="stylesheet" href="../components.css" />')
    expect(home).not.toContain('.button')
    expect(home).toContain('main { display: grid; }\n      p { margin: 0; }')
    expect(componentsOf(shop).map((one) => one.name)).toEqual(['buy-button'])
    expect(copiesOf(shop, 'buy-button')).toHaveLength(1)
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
    expect(copy()).toContain('style="margin-top: 20px"><span>Buy</span><i>new</i><b>today</b></a>')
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

  it('leaves its copies on the board when it goes', async () => {
    await make()
    await change((draft) => dropComponent(draft, 'buy-button'))
    expect(shop.text('components/buy-button.html')).toBeNull()
    const page = shop.page('frames/home.html')
    expect(elements(node(page, 'main')).map((n) => n.tag)).toEqual(['a', 'p'])
    expect(copiesOf(shop, 'buy-button')).toHaveLength(0)
  })
})
