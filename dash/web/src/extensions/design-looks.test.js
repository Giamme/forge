// What a thing looks like stays when it goes to another place of its page: into a new box, out of one, or into another one.
// What only the place it stood in said of it, it says itself from then on.
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { moveIn } from '../../../internal/extensions/builtin/design/doc/looks.js'
import { command } from '../../../internal/extensions/builtin/design/view/commands.js'
import { deskOf, drawsInJsdom } from './design-desk.js'
import { studioOf } from './drawn-frame.js'

afterEach(() => {
  vi.unstubAllGlobals()
  document.body.replaceChildren()
})

let on
const open = async (body, css, styles = {}) => (on = await studioOf({ home: [body, css] }, { home: { styles } }))
const text = async () => (await on.board.busy, on.text())
const body = async () => /<body>\s*([\s\S]*?)\s*<\/body>/.exec(await text())[1].replace(/\s+/g, ' ')
const rules = async () => /<style>([\s\S]*?)<\/style>/.exec(await text())[1].replace(/\s+/g, ' ').trim()
const run = async (id, names) => {
  on.pick(names)
  command(id).run(on.studio)
  await on.board.busy
}

const CHIPS = '<div class="chips"><b id="a">All</b><b id="c">Black</b></div>'

describe('a thing that goes into a new box', () => {
  it('says what its old box said of it, and the new box looks like nothing', async () => {
    await open(CHIPS, '.chips > * { padding: 4px 10px; border-radius: 99px; background: teal; }')
    await run('group', ['a'])
    expect(await body()).toBe('<div class="chips"><div style="padding: 0; border-radius: 0; background: none"><b id="a" style="padding: 4px 10px; border-radius: 99px; background: teal">All</b></div><b id="c">Black</b></div>')
  })
  it('says it in the page, by a class, where it holds at some width or while it is pointed at too', async () => {
    await open(CHIPS, '.chips > * { padding: 4px 10px; } .chips > *:hover { color: red; } @media (max-width: 600px) { .chips > * { padding: 2px 6px; } }')
    await run('group', ['a'])
    expect(await body()).toContain('<b id="a" class="all">All</b>')
    expect(await rules()).toContain('.all { padding: 4px 10px; } @media (max-width: 600px) { .all { padding: 2px 6px; } } .all:hover { color: red; }')
  })
  it('shares that class with the others that say the same', async () => {
    await open(CHIPS, '.chips > * { padding: 4px 10px; margin: 0; color: teal; font-weight: 700; }')
    await run('group', ['a', 'c'])
    expect(await body()).toMatch(/<b id="a" class="all">All<\/b><b id="c" class="all">Black<\/b>/)
    expect((await rules()).match(/\.all \{/g)).toHaveLength(1)
  })
  it('leaves to the box what is said of the first one, or of one behind another', async () => {
    await open(CHIPS, '.chips > :first-child { color: red; } .chips > * + * { margin-left: 8px; }')
    await run('group', ['c'])
    expect(await body()).toMatch(/<b id="c">Black<\/b><\/div>/)
    expect(await rules()).toBe('.chips > :first-child { color: red; } .chips > * + * { margin-left: 8px; }')
  })
  it('keeps the colour and the type of its old box where another one gives the new box its own', async () => {
    await open('<main id="m"><div class="tile"><b id="a">All</b></div><div class="note"><b id="c">Black</b><i>and</i></div></main>', '.tile { color: teal; } .note { color: red; font-size: 13px; }')
    await run('group', ['a', 'c'])
    expect(await body()).toMatch(/<div class="tile"><\w+[^>]*><b id="a">All<\/b><b id="c" style="color: red; font-size: 13px">Black<\/b><\/\w+><\/div><div class="note"><i>and<\/i><\/div>/)
  })
  it('says that itself where the box is no such thing', async () => {
    await open('<ul id="list"><li id="a">All</li><li id="c">Black</li><li id="d">Green</li></ul>', 'li + li { border-top: 1px solid teal; }')
    await run('group', ['c', 'd'])
    expect(await body()).toMatch(/<li id="c" style="border-top: 1px solid teal">Black<\/li><li id="d">Green<\/li><\/div>/)
  })
  it('says a look on its tag where a rule of the page would win over a class', async () => {
    await open('<div class="chips" id="top"><b id="a" class="x">All</b><b id="c">Black</b></div>', '#top > b { color: red; } b.x:not(.y) { color: blue; }')
    await run('group', ['a'])
    expect(await body()).toContain('<b id="a" class="x" style="color: red">All</b>')
  })
})

describe('a box that goes', () => {
  it('hands its colour and its type down to what was in it', async () => {
    await open('<main id="m"><div id="box" class="note"><p id="p">Tea</p><i id="i">Fine</i></div></main>', '.note { color: teal; font-size: 13px; padding: 8px; } i { color: red; }')
    await run('ungroup', ['box'])
    expect(await body()).toBe('<main id="m"><p id="p" style="color: teal; font-size: 13px">Tea</p><i id="i" style="font-size: 13px">Fine</i></main>')
  })
  it('says a size of letters that it counts from the one around it as it comes out', async () => {
    await open('<main id="m"><div id="box" class="note"><p id="p">Tea</p></div></main>', '.note { font-size: 0.8em; }', { box: { fontSize: '12.8px' }, p: { fontSize: '12.8px' } })
    await run('ungroup', ['box'])
    expect(await body()).toContain('<p id="p" style="font-size: 12.8px">Tea</p>')
  })
  it('says what the browser says of a button, which no rule of the page does', async () => {
    const FIRM = { fontSize: '13px', color: 'rgb(1, 1, 1)' }
    await open('<main id="m"><button id="go"><span id="s">Go</span><svg id="icon"></svg></button></main>', '', { go: FIRM, s: FIRM, icon: FIRM })
    await run('ungroup', ['go'])
    expect(await body()).toMatch(/<span id="s" style="color: rgb\(1, 1, 1\); font-size: 13px">Go<\/span><svg id="icon" style="color: rgb\(1, 1, 1\)"><\/svg>/)
  })
  it.each([
    ['a drawing', '<svg id="it"><g><path d="M0 0" /></g></svg>'],
    ['a table', '<table id="it"><tr><td>1</td></tr></table>'],
    ['a field of choices', '<select id="it"><option>One</option></select>'],
    ['a group of fields with a name', '<fieldset id="it"><legend>Who</legend><input /></fieldset>'],
    ['what opens', '<details id="it"><summary>More</summary><p>Yes</p></details>'],
  ])('is never %s', async (_, html) => {
    await open(html, '')
    on.pick(['it'])
    expect(command('ungroup').when(on.studio)).toBe(false)
  })
})

describe('a thing that goes into another box', () => {
  const TWO = '<ul id="from" class="list"><li id="one">One</li><li id="two">Two</li></ul><ul id="to"><li id="three">Three</li></ul>'
  const move = (key) => on.board.change('Move', 'person', (draft) => moveIn(draft, { file: 'frames/home.html', view: on.studio.canvas.viewOf('home') }, [on.key(key)], on.key('to'), 0))

  it('keeps the look that its old one gave it, and says how it stands in a row no more', async () => {
    await open(TWO, '.list > li { color: teal; padding: 4px; flex: 1; }')
    await move('one')
    expect(await body()).toContain('<ul id="to"><li id="one" style="color: teal; padding: 4px">One</li>')
    expect(await rules()).toBe('.list > li { color: teal; padding: 4px; flex: 1; }')
  })
  it('takes along a value that only its old box gave a name', async () => {
    await open('<ul id="from" style="--tone: teal; --wide: 9px"><li id="one"><b class="dot">One</b></li></ul><ul id="to" style="--wide: 9px"><li id="three">Three</li></ul>', '.dot { color: var(--tone); padding: var(--wide); background: var(--ink); }')
    await move('one')
    expect(await body()).toContain('<ul id="to" style="--wide: 9px"><li id="one" style="--tone: teal"><b class="dot">One</b></li>')
  })
  it('takes the rule along that dressed nothing else', async () => {
    await open(TWO, '.list > #one { color: teal; } .list { gap: 4px; }')
    await move('one')
    expect(await body()).toContain('<li id="one" style="color: teal">One</li>')
    expect(await rules()).toBe('.list { gap: 4px; }')
  })
})

describe('an element that an AI moves', () => {
  beforeEach(drawsInJsdom)
  it('keeps its look', async () => {
    const desk = deskOf({
      'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', frames: [{ id: 'home', title: 'Home', file: 'frames/home.html', x: 0, y: 0, width: 390, height: 400 }] }),
      'shop/frames/home.html': '<!doctype html><html lang="en"><head><style>.bar a { color: teal; }</style></head><body><nav class="bar"><a href="#x">Orders</a></nav><main><p>Tea</p></main></body></html>',
    })
    await desk.use('move', { frame: 'home', elements: ['.bar a'], to: 'main' })
    expect(desk.text('frames/home.html')).toContain('<main><p>Tea</p><a href="#x" style="color: teal">Orders</a></main>')
  })
})
