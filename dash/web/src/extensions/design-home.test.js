import { beforeEach, describe, expect, it } from 'vitest'
import { fakeBridge } from './fake-bridge.js'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { refreshAll } from '../../../internal/extensions/builtin/design/doc/components.js'
import { markIn } from '../../../internal/extensions/builtin/design/doc/home.js'
import { elements, find, value } from '../../../internal/extensions/builtin/design/doc/markup.js'
import { addCss, isApart, ownRule, rulesOf, setStyle } from '../../../internal/extensions/builtin/design/doc/style.js'
import { checkBoard } from '../../../internal/extensions/builtin/design/view/check.js'
import { FrameView } from '../../../internal/extensions/builtin/design/view/frame.js'

const SHEET = `/* What dresses the components. */
.button { padding: 8px; background: navy; }

.card { display: grid; }

.card .name { color: black; }

.card span { color: gray; }
`
const page = (body, head = '') => `<!doctype html>
<html>
  <head>
    <link rel="stylesheet" href="../components.css" />${head}
  </head>
  <body>
    ${body}
  </body>
</html>
`
const BUTTON = '<a class="button">Go</a>'
const CARD = '<article class="card"><h2 class="name">A tea</h2><p>Words</p><span>one</span><span>two</span><a class="button" data-component="button">Buy</a></article>'
const FILES = {
  'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', tokens: 'tokens.css', frames: [{ id: 'home', title: 'Home', file: 'frames/home.html', x: 0, y: 0, width: 390, height: 844 }] }),
  'shop/tokens.css': ':root { --accent: #2f5fd0; }\n',
  'shop/components.css': SHEET,
  'shop/components/button.html': page(BUTTON),
  'shop/components/card.html': page(CARD),
  'shop/frames/home.html': page(`<main>
      <a class="button" data-component="button">One</a>
      <a class="button" style="margin-top: 20px" data-component="button">Two</a>
      <p class="note">Words</p>
      ${CARD.replace('class="card"', 'class="card" data-component="card"')}
    </main>`),
}

let shop
let draft
const views = new Map()
const drawn = (file) => {
  if (!views.has(file)) views.set(file, new FrameView(document.body.appendChild(document.createElement('div'))))
  const view = views.get(file)
  view.draw(shop, file, { width: 390, height: 844 })
  return view
}
const key = (view, fits) => find(view.page.root, fits).key
const top = (view) => elements(view.page.body)[0].key
const written = async () => {
  refreshAll(draft)
  const before = new Map(shop.texts)
  await shop.commit(draft, { title: 'Change it', by: 'You' }).saved
  return [...shop.texts].filter(([path, text]) => before.get(path) !== text).map(([path]) => path)
}
const begin = async (files = {}) => {
  views.clear()
  shop = await Board.open(fakeBridge({ ...FILES, ...files }).bridge, 'shop')
  draft = shop.draft()
}
beforeEach(() => begin())

describe('a change of a component', () => {
  it('goes to the rule that its copies read, and to no page', async () => {
    const view = drawn('components/button.html')
    setStyle(draft, view, top(view), { 'background-color': 'teal', color: 'white' })
    expect(await written()).toEqual(['components.css'])
    expect(shop.text('components.css')).toContain('.button { padding: 8px; background: teal; color: white; }')
  })

  it('goes to the rule of what stands in it', async () => {
    const view = drawn('components/card.html')
    setStyle(draft, view, key(view, (n) => n.tag === 'h2'), { color: 'navy' })
    expect(await written()).toEqual(['components.css'])
    expect(shop.text('components.css')).toContain('.card .name { color: navy; }')
  })

  it('makes a rule for what has none, by a class that every copy gets', async () => {
    const view = drawn('components/card.html')
    setStyle(draft, view, key(view, (n) => n.tag === 'p'), { 'font-size': '15px' })
    expect(await written()).toEqual(['components.css', 'components/card.html', 'frames/home.html'])
    expect(shop.text('components.css')).toContain('.card-p {\n  font-size: 15px;\n}')
    for (const file of ['components/card.html', 'frames/home.html']) expect(shop.text(file)).toContain('<p class="card-p">Words</p>')
  })

  it('is said on the element where a rule for more than it would win', async () => {
    const view = drawn('components/card.html')
    setStyle(draft, view, key(view, (n) => n.tag === 'span'), { color: 'red', opacity: '0.5' })
    await written()
    expect(shop.text('frames/home.html')).toContain('<span class="card-span" style="color: red">one</span><span>two</span>')
    expect(shop.text('components.css')).toContain('.card-span {\n  opacity: 0.5;\n}')
  })

  it('leaves a copy that stands in it to the component that one is of', async () => {
    const view = drawn('components/card.html')
    const nested = key(view, (n) => n.tag === 'a')
    expect(rulesOf(view, nested).map(({ selector, own }) => [selector, own])).toEqual([['.button', false]])
    setStyle(draft, view, nested, { background: 'red' })
    await written()
    expect(shop.text('components.css')).toContain('.button { padding: 8px; background: navy; }')
    expect(shop.text('components.css')).toContain('.card-button {\n  background: red;\n}')
    expect(shop.text('frames/home.html')).toContain('<a class="button card-button" data-component="button">Buy</a></article>')
    // What is its own is found again.
    const next = drawn('components/card.html')
    expect(rulesOf(next, nested).findLast((entry) => entry.own).selector).toBe('.card-button')
  })

  it('has its states in the same place', async () => {
    const view = drawn('components/button.html')
    expect(ownRule(draft, view, top(view), { background: 'black' }, { name: 'go', state: 'hover' })).toBe('.button:hover')
    expect(await written()).toEqual(['components.css'])
    expect(shop.text('components.css')).toContain('.button:hover {\n  background: black;\n}')
  })

  it('keeps where it stands in its own page to itself', async () => {
    const view = drawn('components/button.html')
    setStyle(draft, view, top(view), { 'margin-left': '40px' })
    expect(await written()).toEqual(['components/button.html'])
    expect(shop.text('components/button.html')).toContain('<a class="button" style="margin-left: 40px">Go</a>')
  })

  it('leaves the page around it alone', async () => {
    const view = drawn('components/button.html')
    setStyle(draft, view, view.page.body.key, { 'background-color': 'wheat' })
    expect(await written()).toEqual(['components/button.html'])
    expect(shop.text('components/button.html')).toContain('<body style="background-color: wheat">')
  })

  it('reaches a copy that has a style of its own, which stays', async () => {
    await begin({ 'shop/components/button.html': page('<a class="button" style="color: white; opacity: 1">Go</a>'), 'shop/frames/home.html': FILES['shop/frames/home.html'].replace('style="margin-top: 20px"', 'style="margin-top: 20px; color: white; opacity: 0.5"') })
    const view = drawn('components/button.html')
    setStyle(draft, view, top(view), { color: 'gold', opacity: '0.9' })
    await written()
    expect(shop.text('frames/home.html')).toContain('style="color: gold; opacity: 0.5; margin-top: 20px"')
  })
})

describe('CSS that is written for a component', () => {
  it('changes the rule that is there', async () => {
    addCss(draft, 'components/card.html', '.card .name { color: teal; font-weight: 600 }')
    expect(await written()).toEqual(['components.css'])
    expect(shop.text('components.css')).toContain('.card .name { color: teal; font-weight: 600; }')
    expect(shop.text('components/card.html')).not.toContain('<style>')
  })

  it('finds nothing outside of its copies', async () => {
    addCss(draft, 'components/card.html', '.card { gap: 8px }\n.note { color: red }\n.fresh { color: blue }\np, a::before { margin: 0 }\n@media (max-width: 500px) { h2 { font-size: 14px } }')
    await written()
    const said = shop.text('components.css')
    expect(said).toContain('.card { display: grid; gap: 8px; }')
    expect(said).toContain('.note:where(.card, .card *) { color: red }')
    expect(said).toContain('.fresh { color: blue }')
    expect(said).toContain('p:where(.card, .card *), a:where(.card, .card *)::before { margin: 0 }')
    expect(said).toContain('@media (max-width: 500px) {\n  h2:where(.card, .card *) { font-size: 14px }\n}')
  })

  it('is found again when it is written a second time', async () => {
    addCss(draft, 'components/card.html', 'p { margin: 0 }')
    addCss(draft, 'components/card.html', 'p { margin: 4px }')
    await written()
    expect(shop.text('components.css').match(/where/g)).toHaveLength(1)
    expect(shop.text('components.css')).toContain('p:where(.card, .card *) { margin: 4px }')
  })

  it('says of the page itself what only that page needs', async () => {
    addCss(draft, 'components/card.html', 'body { padding: 24px }')
    expect(await written()).toEqual(['components/card.html'])
    expect(shop.text('components/card.html')).toContain('<style>\n      body { padding: 24px }\n    </style>')
  })

  it('counts its addresses from the sheet, and leaves the steps of a movement as they are', async () => {
    addCss(draft, 'components/card.html', '.card { background: url("../assets/leaf.svg") }\n@keyframes rise { from { top: 9px } to { top: 0 } }')
    await written()
    expect(shop.text('components.css')).toContain('background: url("assets/leaf.svg")')
    expect(shop.text('components.css')).toContain('@keyframes rise { from { top: 9px } to { top: 0 } }')
  })

  it('has every page with a copy read the sheet', async () => {
    await begin({ 'shop/components.css': '', 'shop/components/button.html': '<a>Go</a>\n', 'shop/frames/home.html': '<main><a data-component="button">Go</a></main>\n' })
    addCss(draft, 'components/button.html', 'a { color: red }')
    await written()
    expect(shop.text('components.css')).toContain('a:where(.button, .button *) { color: red }')
    expect(shop.text('components/button.html')).toBe('<link rel="stylesheet" href="../components.css" />\n<a class="button">Go</a>\n')
    expect(shop.text('frames/home.html')).toBe('<link rel="stylesheet" href="../components.css" />\n<main><a class="button" data-component="button">Go</a></main>\n')
  })
})

describe('settle', () => {
  it('takes what a component said in a page of its own to its copies', async () => {
    await begin({ 'shop/components/button.html': page(BUTTON, '\n    <style>\n      body { padding: 8px; }\n      .button { color: white; }\n      .button b { color: gold; }\n    </style>') })
    expect(checkBoard(shop).filter((one) => one.mend).map((one) => one.title)).toEqual(['The copies of button look different'])
    checkBoard(shop).find((one) => one.mend).mend.work(draft)
    await written()
    expect([isApart(shop, 'components/button.html'), checkBoard(shop).some((one) => one.mend)]).toEqual([false, false])
    expect(shop.text('components.css')).toContain('.button { padding: 8px; background: navy; color: white; }')
    expect(shop.text('components.css')).toContain('.button b { color: gold; }')
    expect(shop.text('components/button.html')).toContain('<style>\n      body { padding: 8px; }\n    </style>')
  })

  it('leaves no empty style behind, and sees to it whenever the CSS of the component changes', async () => {
    await begin({ 'shop/components/button.html': page(BUTTON, '\n    <style>\n      .button { color: white; }\n    </style>') })
    addCss(draft, 'components/button.html', '.button { color: gold }')
    expect(await written()).toEqual(['components.css', 'components/button.html'])
    expect(shop.text('components/button.html')).toBe(page(BUTTON))
  })
})

describe('markIn', () => {
  it('is the class that the rules of a component go by, and no other component does', async () => {
    expect([markIn(shop, 'button'), markIn(shop, 'card'), markIn(shop, 'gone')]).toEqual(['button', 'card', null])
    await begin({ 'shop/components/big-card.html': page('<article class="wide card big">Words</article>'), 'shop/components.css': `${SHEET}\n.big { padding: 40px; }\n` })
    expect(markIn(shop, 'big-card')).toBe('big')
    await begin({ 'shop/components/plain.html': page('<p class="note own">Words</p>') })
    expect(markIn(shop, 'plain')).toBe('own')
    expect(value(elements(shop.page('components/plain.html').body)[0], 'class')).toBe('note own')
  })
})
