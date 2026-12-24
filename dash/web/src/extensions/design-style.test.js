// Where the design tool writes a change of style: a stand-in for a drawn frame says which rules hold.
import { beforeEach, describe, expect, it } from 'vitest'
import { Board } from '../../../internal/extensions/builtin/design/doc/board.js'
import { value, walk } from '../../../internal/extensions/builtin/design/doc/markup.js'
import { addCss, ownRule, rulesOf, said, setStyle } from '../../../internal/extensions/builtin/design/doc/style.js'
import { sheetsOf } from '../../../internal/extensions/builtin/design/view/frame.js'
import { fakeBridge } from './fake-bridge.js'

const HOME = `<!doctype html>
<html>
  <head>
    <link rel="stylesheet" href="../tokens.css" />
    <style>
      main { display: flex; gap: 8px; padding: 4px 8px; }
      .card { padding: 16px; border: 1px solid red; color: blue }
      .card.wide { color: green; }
      .card .title { font-size: 20px }
      .list { > li { margin: 0 } }
      @media (max-width: 500px) { main { gap: 2px; } }
      .go:hover { color: red; }
    </style>
  </head>
  <body>
    <main>
      <div class="card" id="a"><b class="title">A</b></div>
      <div class="card wide" id="b" style="margin-top: 4px">B</div>
      <a class="go" id="go">Go</a>
      <ul class="list"><li id="one">1</li></ul>
    </main>
  </body>
</html>
`
const FILE = 'frames/home.html'
let project
let board

// A drawn frame as style.js knows it: the page as jsdom has it, with the keys of the board's page.
function drawn(size = { width: 1280, height: 800 }) {
  const page = board.page(FILE)
  const root = document.createElement('div')
  const els = new Map()
  const build = (node, into) => {
    for (const child of node.children) {
      if (child.type !== 'element') continue
      const el = document.createElement(child.tag)
      for (const a of child.attrs) el.setAttribute(a.name, a.value)
      els.set(child.key, el)
      into.append(el)
      build(child, el)
    }
  }
  build(page.root, root)
  return { ...size, scheme: 'light', page, file: FILE, root, sheets: sheetsOf(board, page, FILE), el: (key) => els.get(key) ?? null }
}
const key = (id) => {
  const all = [...walk(board.page(FILE).root)].filter((n) => n.type === 'element')
  return (all.find((n) => value(n, 'id') === id) ?? all.find((n) => n.tag === id)).key
}
const change = (id, values, to) => board.change('Style', 'person', (d) => setStyle(d, drawn(), key(id), values, typeof to === 'string' && to !== 'element' ? rulesOf(drawn(), key(id)).find((e) => e.selector === to) : to))
const now = () => project.text(`shop/${FILE}`)
const expects = (from, to) => expect(now()).toBe(HOME.replace(from, to))

beforeEach(async () => {
  globalThis.CSS ??= { supports: () => true }
  project = fakeBridge({ 'shop/board.json': JSON.stringify({ name: 'Shop', frames: [] }), 'shop/tokens.css': 'body { margin: 0 }\n* { box-sizing: border-box }\n', [`shop/${FILE}`]: HOME })
  board = await Board.open(project.bridge, 'shop')
})

describe('what holds for an element', () => {
  it('is listed by weight, with how many elements each rule is for', () => {
    const rules = rulesOf(drawn(), key('b'))
    expect(rules.map((e) => [e.inline ? 'style=""' : e.selector, e.count, e.own])).toEqual([
      ['*', 12, false],
      ['.card', 2, false],
      ['.card.wide', 1, true],
      ['style=""', 1, true],
    ])
    expect(said(rules, 'color').value).toBe('green')
    expect(said(rules, 'padding-left')).toMatchObject({ value: '16px', decl: { name: 'padding' } })
    expect(said(rules, 'border-top-width').value).toBe('1px')
    expect(said(rules, 'gap')).toBeNull()
    expect(rulesOf(drawn(), key('one')).map((e) => e.selector)).toEqual(['*', '> li'])
  })
  it('depends on the size of the frame', () => {
    expect(said(rulesOf(drawn(), key('main')), 'column-gap').value).toBe('8px')
    expect(said(rulesOf(drawn({ width: 390, height: 800 }), key('main')), 'column-gap').value).toBe('2px')
  })
})

describe('a change of style', () => {
  it('goes to the rule that says it when that is this element’s alone', async () => {
    await change('main', { gap: '12px' })
    expects('gap: 8px', 'gap: 12px')
  })
  it('goes to a rule of the element’s own for what nothing says yet', async () => {
    await change('main', { 'align-items': 'center' })
    expects('padding: 4px 8px;', 'padding: 4px 8px; align-items: center;')
  })
  it('stays on the element when the rule that says it is for others too', async () => {
    await change('a', { color: 'black' })
    expects('id="a"', 'id="a" style="color: black"')
  })
  it('goes on where the element says it itself', async () => {
    await change('b', { 'margin-top': '10px', color: 'black' })
    expect(now()).toBe(HOME.replace('margin-top: 4px', 'margin-top: 10px').replace('color: green', 'color: black'))
  })
  it('goes to the rule a person picked, and nothing of the element’s own hides it', async () => {
    await change('a', { padding: '9px' }, 'element')
    expects('id="a"', 'id="a" style="padding: 9px"')
    await change('a', { padding: '24px' }, '.card')
    expects('.card { padding: 16px;', '.card { padding: 24px;')
  })
  it('changes one side of a shorthand in it', async () => {
    await change('main', { 'padding-left': '20px' })
    expects('padding: 4px 8px', 'padding: 4px 8px 4px 20px')
    await change('main', { padding: '6px' })
    expects('padding: 4px 8px', 'padding: 6px')
    await change('a', { 'border-width': '3px' }, '.card')
    expect(now()).toContain('border: 3px solid red')
    await change('a', { 'border-color': 'var(--line)' }, '.card')
    expect(now()).toContain('border: 3px solid var(--line)')
  })
  it('takes away what is the element’s own, and nothing else', async () => {
    await change('b', { 'margin-top': null })
    expects(' style="margin-top: 4px"', '')
    await change('a', { padding: null })
    expects(' style="margin-top: 4px"', '')
    await change('main', { gap: null })
    expect(now()).toContain('main { display: flex; padding: 4px 8px; }')
  })
  it('takes away what a shorthand of the element’s own says, and leaves the rest of it', async () => {
    await change('main', { 'padding-left': null })
    expects('padding: 4px 8px;', 'padding-top: 4px; padding-right: 8px; padding-bottom: 4px;')
    await change('b', { background: 'red', 'padding-inline': '2px' }, 'element')
    await change('b', { 'background-color': null, 'padding-left': null })
    expect(now()).toContain('id="b" style="margin-top: 4px; padding-right: 2px"')
    // Each on a line of its own where the shorthand stood on one.
    await change('go', { 'color': null })
    await board.change('Own', 'person', (d) => ownRule(d, drawn(), key('go'), { font: 'italic 16px serif', padding: '1px 2px' }, { name: 'link' }))
    const rules = () => rulesOf(drawn(), key('go')).find((entry) => entry.selector === '.link')
    await board.change('Style', 'person', (d) => setStyle(d, drawn(), key('go'), { 'font-style': null, 'padding-top': null }, rules()))
    expect(now()).toContain('      .link {\n        font: 16px serif;\n        padding-right: 2px;\n        padding-bottom: 1px;\n        padding-left: 2px;\n      }\n')
  })
  it('changes what a background says in its place', async () => {
    await change('main', { background: 'url("../assets/a.png") center / cover, #fff' })
    await change('main', { 'background-color': 'var(--card)' })
    expect(now()).toContain('background: url("../assets/a.png") center / cover, var(--card);')
    await change('main', { 'background-image': 'linear-gradient(red, blue)', 'background-size': null, 'background-position': null })
    expect(now()).toContain('background: linear-gradient(red, blue) var(--card);')
    await change('main', { 'background-image': null })
    expect(now()).toContain('background: var(--card);')
    await change('main', { 'background-color': null })
    expect(now()).toBe(HOME)
  })
  it('knows a token that is a gradient from one that is a colour', async () => {
    project.put('shop/tokens.css', ':root { --hero: linear-gradient(red, blue); --card: #fff }\n')
    await board.follow()
    await change('main', { background: 'var(--hero)' })
    await change('main', { 'background-color': '#eee' })
    expect(now()).toContain('background: var(--hero) #eee;')
  })
  it('says an address as the file it goes to counts it', async () => {
    project.put('shop/parts.css', '.go { background: url(assets/rope.png) center / cover; }\n')
    project.put(`shop/${FILE}`, HOME.replace('<style>', '<link rel="stylesheet" href="../parts.css" />\n    <style>'))
    board = await Board.open(project.bridge, 'shop')
    const rules = () => rulesOf(drawn(), key('go'))
    // What the stylesheet beside the pages says, the page says from its own folder.
    expect(said(rules(), 'background-image').value).toBe('url("../assets/rope.png")')
    const parts = rules().find((entry) => entry.sheet?.path === 'parts.css')
    await board.change('Style', 'person', (d) => setStyle(d, drawn(), key('go'), { 'background-image': 'url("../assets/cup.png")' }, parts))
    expect(project.text('shop/parts.css')).toBe('.go { background: url("assets/cup.png") center / cover; }\n')
    await board.change('Style', 'person', (d) => setStyle(d, drawn(), key('go'), { 'background-image': 'url("../assets/cup.png")' }, 'element'))
    expect(now()).toContain('id="go" style="background-image: url(&quot;../assets/cup.png&quot;)"')
  })

  it('gives an element a class of its own for a state', async () => {
    await board.change('Hover', 'person', (d) => ownRule(d, drawn(), key('a'), { color: 'red' }, { name: 'card', state: 'hover' }))
    expect(now()).toContain('class="card card-2"')
    expect(now()).toContain('      .go:hover { color: red; }\n      .card-2:hover {\n        color: red;\n      }\n    </style>')
  })
  it('makes a <style> where a page has none', async () => {
    project.put(`shop/${FILE}`, '<p id="p">Hi</p>\n')
    await board.follow()
    await board.change('Own', 'person', (d) => ownRule(d, drawn(), key('p'), { color: 'red' }, { name: 'lead' }))
    expect(now()).toBe('<style>\n  .lead {\n    color: red;\n  }\n</style>\n<p id="p" class="lead">Hi</p>\n')
  })
})

describe('a stylesheet brought into a page', () => {
  const bring = (css, path) => board.change('Style', 'an AI', (d) => addCss(d, FILE, css, path))
  const style = () => /<style>([\s\S]*?)<\/style>/.exec(now())[1]

  it('gives the rules that are there the new values, in their place', async () => {
    await bring('.card { padding: 24px; gap: 4px }\n.go:hover{color:green}')
    expect(style()).toContain('      .card { padding: 24px; border: 1px solid red; color: blue; gap: 4px }\n')
    expect(style()).toContain('.go:hover { color: green; }')
    expect(style().match(/\.card \{/g)).toHaveLength(1)
  })

  it('puts new ones at the end, as deep as the others', async () => {
    await bring('  .note {\n    color: red;\n  }\n  @keyframes turn {\n    to { rotate: 1turn }\n  }')
    expect(style()).toMatch(/\n {6}\.note \{\n {8}color: red;\n {6}\}\n {6}@keyframes turn \{\n {8}to \{ rotate: 1turn \}\n {6}\}\n {4}$/)
  })

  it('keeps apart what holds under a condition', async () => {
    await bring('@media (max-width: 500px) { main { gap: 0; padding: 0 } }')
    expect(style()).toContain('@media (max-width: 500px) { main { gap: 0; padding: 0; } }')
    expect(style()).toContain('main { display: flex; gap: 8px;')
    // The media rule stands before .go:hover: a rule that is new goes behind that one, not into it.
    await bring('@media (max-width: 500px) { .list { gap: 1px } }\n@media (max-width: 500px) { .go { gap: 2px } }')
    expect(style().match(/@media/g)).toHaveLength(2)
    expect(style()).toMatch(/\.go:hover[^}]*\}\n {6}@media \(max-width: 500px\) \{\n {8}\.list \{ gap: 1px \}\n {8}\.go \{ gap: 2px \}\n {6}\}/)
  })

  it('makes the style of a page that has none, and a stylesheet of the board', async () => {
    project.put(`shop/${FILE}`, '<!doctype html>\n<html>\n  <head>\n    <title>Home</title>\n  </head>\n  <body></body>\n</html>\n')
    await board.follow()
    await bring('.a { color: red; }')
    expect(now()).toContain('    <title>Home</title>\n    <style>\n      .a { color: red; }\n    </style>\n  </head>')
    await bring('.b { color: red; }\n.b { gap: 0; }', 'components.css')
    expect(project.text('shop/components.css')).toBe('.b { color: red; gap: 0; }\n')
  })
})
