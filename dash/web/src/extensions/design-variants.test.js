import { beforeEach, describe, expect, it } from 'vitest'
import { fakeBridge } from './fake-bridge.js'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { refreshAll, reset } from '../../../internal/extensions/builtin/design/doc/components.js'
import { calledGuise, calledProp, calledValue, guiseIn } from '../../../internal/extensions/builtin/design/doc/guise.js'
import { elements, find, value } from '../../../internal/extensions/builtin/design/doc/markup.js'
import { ownRule, rulesOf, setStyle } from '../../../internal/extensions/builtin/design/doc/style.js'
import { dropVariant, guisesOf, makeVariant, renameVariant, variantsOf, wear } from '../../../internal/extensions/builtin/design/doc/variants.js'
import { FrameView } from '../../../internal/extensions/builtin/design/view/frame.js'

const SHEET = `.button { padding: 8px; background: navy; }

.button:hover { opacity: 0.9; }

.button[data-kind="quiet"] { background: transparent; }

.button[data-kind="quiet"]:hover, .link { text-decoration: underline; }

.button[data-kind=danger][data-size="small"] b { color: red; }

.button.wide { width: 100%; }

.note { color: gray; }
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
const FILES = {
  'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', tokens: 'tokens.css', frames: [{ id: 'home', title: 'Home', file: 'frames/home.html', x: 0, y: 0, width: 390, height: 844 }] }),
  'shop/tokens.css': ':root { --accent: #2f5fd0; }\n',
  'shop/components.css': SHEET,
  'shop/components/button.html': page('<a class="button"><b>Go</b><i>on</i></a>'),
  'shop/frames/home.html': page(`<main>
      <a class="button" data-component="button"><b>One</b><i>on</i></a>
      <a class="button wide" data-component="button" data-kind="quiet"><b>Two</b><i>on</i></a>
      <a class="button own" style="margin-top: 20px; color: white; border: 0" data-component="button"><b style="font-size: 20px">Three</b><i>on</i></a>
    </main>`, '\n    <style>\n      .own { background: teal; align-self: end; }\n      .own:hover { background: green; }\n      @media (max-width: 500px) {\n        .own { padding: 4px; }\n      }\n    </style>'),
}

let shop
let draft
const views = new Map()
const drawn = (file, guise = null) => {
  if (!views.has(file)) views.set(file, new FrameView(document.body.appendChild(document.createElement('div'))))
  const view = views.get(file)
  view.draw(shop, file, { width: 390, height: 844, guise })
  return view
}
const guise = (attributes, words = []) => ({ name: 'button', attributes, words })
const quiet = guise({ 'data-kind': 'quiet' })
const loud = guise({ 'data-kind': 'loud' })
const top = (view) => elements(view.page.body)[0].key
const inside = (view, tag) => find(view.page.root, (node) => node.tag === tag).key
const written = async () => {
  refreshAll(draft)
  const before = new Map(shop.texts)
  await shop.commit(draft, { title: 'Change it', by: 'You' }).saved
  draft = shop.draft()
  return [...shop.texts].filter(([path, text]) => before.get(path) !== text).map(([path]) => path)
}
const begin = async (files = {}) => {
  views.clear()
  shop = await Board.open(fakeBridge({ ...FILES, ...files }).bridge, 'shop')
  draft = shop.draft()
}
beforeEach(() => begin())

describe('variantsOf', () => {
  it('reads them from what the rules ask of the component', () => {
    expect(variantsOf(shop, 'button')).toEqual({
      props: [
        { attribute: 'data-kind', values: ['quiet', 'danger'], first: null },
        { attribute: 'data-size', values: ['small'], first: null },
      ],
      words: ['wide'],
    })
    expect(guisesOf(shop, 'button').map(calledGuise)).toEqual(['Quiet', 'Wide', 'Danger, small'])
    expect(variantsOf(shop, 'gone')).toEqual({ props: [], words: [] })
  })

  it('knows a rule in a rule, a group, and what an element says of its state', async () => {
    const said = `.button {\n  &[data-kind="quiet"] { color: red; b { color: blue; } }\n  &:is([aria-current]) { font-weight: 600; }\n}\n:where(.button)[disabled] { opacity: 0.5; }\n.button:not(.wide):not([data-size]) { gap: 4px; }\n:is(.button, .chip.tall) { margin: 0; }\n[data-component="button"][data-tone="warm"] { color: gold; }\n.button [data-name="x"], .button[data-locked] { color: red; }\n.note[data-kind="odd"] { color: red; }\n`
    await begin({ 'shop/components.css': said })
    expect(variantsOf(shop, 'button')).toEqual({
      props: [
        { attribute: 'data-kind', values: ['quiet'], first: null },
        { attribute: 'aria-current', values: ['true'], first: null },
        { attribute: 'disabled', values: [''], first: null },
        { attribute: 'data-tone', values: ['warm'], first: null },
      ],
      words: [],
    })
  })

  it('begins with what the component says itself', async () => {
    await begin({ 'shop/components/button.html': page('<a class="button" data-kind="plain">Go</a>') })
    expect(variantsOf(shop, 'button').props[0]).toEqual({ attribute: 'data-kind', values: ['plain', 'quiet', 'danger'], first: 'plain' })
  })

  it('says them as a person does', () => {
    expect([calledProp('data-kind'), calledProp('aria-current'), calledProp('data-icon-side')]).toEqual(['Kind', 'Current', 'Icon side'])
    expect([null, '', 'true', 'extra-small'].map(calledValue)).toEqual(['Default', 'On', 'On', 'Extra small'])
    expect(calledGuise({ attributes: { 'data-kind': 'quiet', disabled: '' }, words: ['wide'] })).toBe('Quiet, disabled, wide')
    expect(calledGuise({ attributes: {}, words: [] })).toBe('Default')
  })
})

describe('a copy', () => {
  const copies = () => [...shop.page('frames/home.html').root.children].length && find(shop.page('frames/home.html').root, (node) => node.tag === 'main').children.filter((node) => node.tag === 'a')

  it('says which variant it is, and wears a word', async () => {
    const [one, two] = copies()
    expect(guiseIn(two, variantsOf(shop, 'button'))).toEqual({ attributes: { 'data-kind': 'quiet' }, words: ['wide'] })
    wear(draft, 'frames/home.html', one.key, ['data-kind', 'danger'])
    wear(draft, 'frames/home.html', one.key, [null, 'wide'])
    wear(draft, 'frames/home.html', two.key, ['data-kind', 'quiet'], false)
    wear(draft, 'frames/home.html', two.key, [null, 'wide'], false)
    await written()
    expect(shop.text('frames/home.html')).toContain('<a class="button wide" data-component="button" data-kind="danger"><b>One')
    expect(shop.text('frames/home.html')).toContain('<a class="button" data-component="button"><b>Two')
  })

  it('stays that variant when the component changes, and when it is reset', async () => {
    draft.edit('components/button.html', [{ start: shop.text('components/button.html').indexOf('on</i>'), end: shop.text('components/button.html').indexOf('on</i>') + 2, text: 'off' }])
    await written()
    expect(shop.text('frames/home.html')).toContain('<a class="button wide" data-component="button" data-kind="quiet"><b>Two</b><i>off</i></a>')
    reset(draft, 'frames/home.html', copies()[1].key)
    await written()
    expect(shop.text('frames/home.html')).toContain('<a class="button wide" data-component="button" data-kind="quiet"><b>Go</b><i>off</i></a>')
  })

  it('can say nothing where the component says something itself', async () => {
    await begin({ 'shop/components/button.html': page('<a class="button" data-kind="plain"><b>Go</b><i>on</i></a>') })
    draft.edit('components/button.html', [{ start: shop.text('components/button.html').indexOf('on</i>'), end: shop.text('components/button.html').indexOf('on</i>') + 2, text: 'off' }])
    await written()
    expect(shop.text('frames/home.html')).toContain('<a class="button" data-component="button"><b>One</b><i>off</i></a>')
  })
})

describe('makeVariant', () => {
  it('begins with a rule that says nothing, beside the others of the component', async () => {
    makeVariant(draft, 'button', loud)
    makeVariant(draft, 'button', quiet)
    expect(await written()).toEqual(['components.css'])
    expect(shop.text('components.css')).toContain('.button.wide { width: 100%; }\n\n.button[data-kind="loud"] {\n}\n\n.note')
    expect(shop.text('components.css').match(/quiet/g)).toHaveLength(2)
    expect(variantsOf(shop, 'button').props[0].values).toEqual(['quiet', 'danger', 'loud'])
  })

  it('looks as the copy did that it is made of, at every width and in every state', async () => {
    const view = drawn('frames/home.html')
    const key = view.find('.own')[0]
    makeVariant(draft, 'button', loud, { view, key })
    expect(await written()).toEqual(['components.css', 'frames/home.html'])
    const said = shop.text('components.css')
    expect(said).toContain('.button[data-kind="loud"] {\n  background: teal;\n  color: white;\n  border: 0;\n}')
    expect(said).toContain('.button[data-kind="loud"]:hover {\n  background: green;\n}')
    expect(said).toContain('.button[data-kind="loud"] b {\n  font-size: 20px;\n}')
    expect(said).toContain('@media (max-width: 500px) {\n  .button[data-kind="loud"] {\n    padding: 4px;\n  }\n}')
    const home = shop.text('frames/home.html')
    expect(home).toContain('<a class="button own" style="margin-top: 20px;" data-component="button" data-kind="loud"><b>Three</b><i>on</i></a>')
    expect(home).toContain('<style>\n      .own { align-self: end; }\n    </style>')
  })
})

describe('a component that is seen as a variant', () => {
  it('has the look of it', () => {
    const view = drawn('components/button.html', quiet)
    expect(view.el(top(view)).getAttribute('data-kind')).toBe('quiet')
    expect(rulesOf(view, top(view)).map(({ selector, own }) => [selector, own])).toEqual([['.button', false], ['.button[data-kind="quiet"]', true]])
    drawn('components/button.html', { name: 'button', attributes: {}, words: ['wide'] })
    expect([view.el(top(view)).getAttribute('data-kind'), view.el(top(view)).className]).toEqual([null, 'button wide'])
    drawn('components/button.html')
    expect(view.el(top(view)).outerHTML).toBe('<a class="button" tabindex="-1"><b>Go</b><i>on</i></a>')
  })

  it('is changed for that one alone', async () => {
    const view = drawn('components/button.html', quiet)
    setStyle(draft, view, top(view), { color: 'navy', background: 'white', padding: null })
    setStyle(draft, view, inside(view, 'b'), { 'font-weight': '500' })
    ownRule(draft, view, top(view), { color: 'black' }, { name: 'go', state: 'hover' })
    expect(await written()).toEqual(['components.css'])
    const said = shop.text('components.css')
    expect(said).toContain('.button { padding: 8px; background: navy; }')
    expect(said).toContain('.button[data-kind="quiet"] { background: white; color: navy; }')
    expect(said).toContain('.button[data-kind="quiet"] b {\n  font-weight: 500;\n}')
    expect(said).toContain('.button[data-kind="quiet"]:hover {\n  color: black;\n}')
  })

  it('takes what its tag said itself to the rule of them all', async () => {
    await begin({ 'shop/components/button.html': page('<a class="button" style="color: white; margin-left: 9px"><b style="opacity: 0.5">Go</b><i>on</i></a>') })
    const view = drawn('components/button.html', quiet)
    setStyle(draft, view, top(view), { color: 'navy' })
    setStyle(draft, view, inside(view, 'b'), { opacity: '1' })
    await written()
    const said = shop.text('components.css')
    expect(said).toContain('.button { padding: 8px; background: navy; color: white; }')
    expect(said).toContain('.button[data-kind="quiet"] { background: transparent; color: navy; }')
    expect(said).toContain('.button b {\n  opacity: 0.5;\n}')
    expect(said).toContain('.button[data-kind="quiet"] b {\n  opacity: 1;\n}')
    expect(shop.text('components/button.html')).toContain('<a class="button" style="margin-left: 9px"><b>Go</b><i>on</i></a>')
  })
})

describe('another name, and none', () => {
  it('goes to every rule and every copy', async () => {
    renameVariant(draft, 'button', ['data-kind', 'quiet'], 'calm')
    renameVariant(draft, 'button', [null, 'wide'], 'full')
    expect(await written()).toEqual(['components.css', 'frames/home.html'])
    expect(guisesOf(shop, 'button').map(calledGuise)).toEqual(['Calm', 'Full', 'Danger, small'])
    expect(shop.text('components.css')).toContain('.button[data-kind="calm"]:hover, .link { text-decoration: underline; }')
    expect(shop.text('frames/home.html')).toContain('<a class="button full" data-component="button" data-kind="calm"><b>Two')
  })

  it('takes its rules away, and leaves the copies as the component is', async () => {
    dropVariant(draft, 'button', guise({ 'data-kind': 'quiet' }))
    dropVariant(draft, 'button', guise({}, ['wide']))
    dropVariant(draft, 'button', guise({ 'data-size': 'small' }))
    await written()
    expect(shop.text('components.css')).toBe('.button { padding: 8px; background: navy; }\n\n.button:hover { opacity: 0.9; }\n\n.link { text-decoration: underline; }\n\n.note { color: gray; }\n')
    expect(value(find(shop.page('frames/home.html').root, (node) => node.tag === 'a'), 'class')).toBe('button')
    expect(shop.text('frames/home.html')).toContain('<a class="button" data-component="button"><b>Two')
  })
})
