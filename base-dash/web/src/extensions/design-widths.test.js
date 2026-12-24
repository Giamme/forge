// A page in several frames, as an AI works on it: a style given on the phone's frame holds on phones alone, and each answer says
// where what it did holds.
import { beforeEach, describe, expect, it } from 'vitest'
import { waysSay } from '../../../internal/extensions/builtin/design/ai/widths.js'
import { deskOf, drawsInJsdom } from './design-desk.js'

const page = (css, body) => `<!doctype html>\n<html>\n  <head>\n    <link rel="stylesheet" href="../components.css" />\n    <style>\n${css}    </style>\n  </head>\n  <body>\n    ${body}\n  </body>\n</html>\n`
const filesOf = (css, body, frames = [['home', 1280], ['home-phone', 390]]) => ({
  'shop/board.json': JSON.stringify({
    forge_design_board: 1,
    name: 'Shop',
    frames: [
      ...frames.map(([id, width], i) => ({ id, title: id, file: 'frames/home.html', x: i * 2000, y: 0, width, height: 800 })),
      { id: 'about', title: 'About', file: 'frames/about.html', x: 9000, y: 0, width: 1280, height: 800 },
    ],
  }),
  'shop/components.css': '.card {\n  width: 384px;\n}\n',
  'shop/frames/home.html': page(css, body),
  'shop/frames/about.html': page('', '<p>About</p>'),
})
const CARDS = '<main id="m" style="display: flex"><h1 class="t">Tea</h1><div class="card" data-component="card">A</div><div class="card" data-component="card">B</div></main>'

beforeEach(drawsInJsdom)

describe('a style that an AI gives', () => {
  const css = (on) => /<style>\n([\s\S]*?) *<\/style>/.exec(on.text('frames/home.html'))[1].replace(/^ {6}/gm, '')

  it('on the phone’s frame holds on phones alone, and the answer says so', async () => {
    const on = deskOf(filesOf('      .t { font-size: 60px; }\n', CARDS))
    const said = await on.use('change', { frame: 'home-phone', changes: [{ element: 'main', style: { 'flex-direction': 'column' } }, { element: '.card', style: { width: 'auto' } }, { element: '.t', style: { 'font-size': '32px' } }] })
    expect(css(on)).toBe('.t { font-size: 60px; }\n@media (max-width: 768px) {\n  .m {\n    flex-direction: column;\n  }\n  .t {\n    font-size: 32px;\n  }\n}\n')
    // A rule that has the selector by name is the one that is meant, in its own sheet.
    expect(on.text('components.css')).toBe('.card {\n  width: 384px;\n}\n@media (max-width: 768px) {\n  .card {\n    width: auto;\n  }\n}\n')
    expect(said).toContain('The style holds up to 768 px: home looks as it did. With sizes "every" it holds there, too.')
    expect(await on.steps()).toEqual(['Claude Code: Change 4 elements, up to 768 px'])
  })

  it('goes to several things as one rule with the selector that was said', async () => {
    const on = deskOf(filesOf('', '<ul><li>A</li><li>B</li></ul><p>P</p>'))
    await on.use('change', { frame: 'home-phone', changes: [{ element: 'ul > li', style: { padding: '8px' } }] })
    expect(css(on)).toBe('@media (max-width: 768px) {\n  ul > li {\n    padding: 8px;\n  }\n}\n')
    // Two selectors are no one rule's: each has its own.
    await on.use('change', { frame: 'home-phone', changes: [{ element: 'li:first-child, p', style: { margin: '1px' } }] })
    expect(css(on)).toBe('@media (max-width: 768px) {\n  ul > li {\n    padding: 8px;\n  }\n  .a {\n    margin: 1px;\n  }\n  .p {\n    margin: 1px;\n  }\n}\n')
  })

  it('holds at every size when it says so, and there too', async () => {
    const on = deskOf(filesOf('      .t { font-size: 60px; }\n', CARDS))
    await on.use('change', { frame: 'home-phone', changes: [{ element: '.t', style: { 'font-size': '32px', margin: '0' } }] })
    const said = await on.use('change', { frame: 'home-phone', changes: [{ element: '.t', style: { 'font-size': '40px' }, sizes: 'every' }] })
    expect(css(on)).toBe('.t { font-size: 40px; }\n@media (max-width: 768px) {\n  .t {\n    margin: 0;\n  }\n}\n')
    expect(said).not.toContain('The style holds')
  })

  it('is for a state there, too', async () => {
    const on = deskOf(filesOf('      .t { font-size: 60px; }\n', CARDS))
    await on.use('change', { frame: 'home-phone', changes: [{ element: '.t', style: { color: 'red' }, state: 'hover' }] })
    expect(css(on)).toBe('.t { font-size: 60px; }\n@media (max-width: 768px) {\n  .t:hover {\n    color: red;\n  }\n}\n')
  })

  it('on the first frame is for every size, and is told of what a phone keeps', async () => {
    const on = deskOf(filesOf('      .t { font-size: 60px; margin: 0; }\n      @media (max-width: 640px) {\n        .t { font-size: 32px; }\n      }\n', CARDS))
    const said = await on.use('change', { frame: 'home', changes: [{ element: '.t', style: { 'font-size': '72px', margin: '4px' } }] })
    expect(css(on)).toBe('.t { font-size: 72px; margin: 4px; }\n@media (max-width: 640px) {\n  .t { font-size: 32px; }\n}\n')
    expect(said).toContain('Up to 640 px, as on home-phone, the page says another font-size, and that stays: change it there.')
    await expect(on.use('change', { frame: 'home', changes: [{ element: '.t', style: { margin: 0 }, sizes: 'here' }] })).rejects.toThrow('What a page looks like at every size is said on home, the first of its frames. For another width alone, change it on home-phone.')
    await expect(on.use('change', { frame: 'about', changes: [{ element: 'p', style: { margin: 0 }, sizes: 'here' }] })).rejects.toThrow('No other frame shows the page of about: copy, with same_page and a size, makes one')
  })

  it('in css holds as it is written, and the answer says where', async () => {
    const on = deskOf(filesOf('', CARDS))
    expect(await on.use('change', { frame: 'home-phone', css: '.t { margin: 0 }' })).toContain('What css says outside a condition holds at every size, on home too.')
    expect(await on.use('change', { frame: 'home-phone', css: '@media (max-width: 768px) { .t { margin: 0 } }' })).not.toContain('holds at every size')
    expect(await on.use('change', { frame: 'home', css: '.t { padding: 0 }' })).not.toContain('holds at every size')
  })
})

describe('what an AI reads', () => {
  it('says of a page in several frames where a style holds that it gives there', async () => {
    const on = deskOf(filesOf('', CARDS, [['home', 1280], ['home-tablet', 834], ['home-phone', 390]]))
    const all = await on.use('read')
    expect(all).toContain('frames/home.html, where the prototype starts, the same page as home-tablet and home-phone: a style that change gives here holds at every size')
    expect(all).toContain('the same page as home and home-tablet: a style that change gives here holds up to 640 px')
    expect(await on.use('read', { frame: 'home-tablet' })).toContain('the same page as home and home-phone: a style that change gives here holds up to 1024 px')
    expect(await on.use('read', { frame: 'about' })).not.toContain('same page')
  })

  it('says of the rules at which widths they hold', async () => {
    const on = deskOf(filesOf('      .t { margin: 0; }\n      @media (max-width: 640px) {\n        .t { font-size: 32px; }\n      }\n', CARDS))
    expect(await on.use('read', { frame: 'home-phone', element: '.t', as: 'styles' })).toContain('  the page: .t { margin: 0 }\n  the page, up to 640 px: .t { font-size: 32px }\n')
    expect(await on.use('read', { frame: 'home', element: '.t', as: 'styles' })).toContain('  the page: .t { margin: 0 }\n\nAt other widths:\n  the page, up to 640 px: .t { font-size: 32px }\n')
  })

  it('hears of a frame at another size what holds there', async () => {
    const on = deskOf(filesOf('', CARDS, [['home', 1280]]))
    expect(await on.use('copy', { frame: 'home', size: 'phone', same_page: true })).toContain('the same page as home: a style that change gives here holds up to 768 px. Words, and what you put in, show in both.')
  })

  it('hears what gave way there, last what a component says for all of its copies', () => {
    expect(waysSay([])).toBe('')
    const ways = [
      { how: 'stack', n: 1, name: 'site-header', ref: '.site-header' },
      { how: 'columns', n: 3, ref: '.teas' },
      { how: 'edges', ref: 'main' },
      { how: 'fill', name: 'site-header', ref: '.site-header nav' },
      { how: 'columns', n: 2, ref: '.teas' },
    ]
    expect(waysSay(ways)).toBe(
      'What had too little room there gave way, at its width alone: .teas in 2 columns; main with narrower edges; in the component site-header, for all of its copies at that width, .site-header one under another; .site-header nav as wide as the room there is. Look at it, and change there what should be different.',
    )
    // A row that gave way twice stands as it did the second time, whatever it did first.
    expect(waysSay([{ how: 'scroll', ref: '.tabs' }, { how: 'hug', ref: '.row' }, { how: 'stack', ref: '.row' }, { how: 'hug', ref: '.line' }])).toBe(
      'What had too little room there gave way, at its width alone: .tabs scrolls sideways; .row one under another; .line with columns as wide as what is in them. Look at it, and change there what should be different.',
    )
  })
})

describe('body, as an AI says it', () => {
  // tokens.css says something of the body of every page of the board.
  const board = (tokens = 'body {\n  margin: 0;\n  padding: 8px;\n}\n') => {
    const files = filesOf('', '<p>Tea</p>')
    for (const name of ['home', 'about']) files[`shop/frames/${name}.html`] = files[`shop/frames/${name}.html`].replace('<link', '<link rel="stylesheet" href="../tokens.css" />\n    <link')
    return deskOf({ ...files, 'shop/tokens.css': tokens })
  }

  it('is the page of that frame, and no other page of the board changes', async () => {
    const on = board()
    const said = await on.use('change', { frame: 'about', changes: [{ element: 'body', style: { padding: '40px', background: 'red' } }] })
    expect(on.text('tokens.css')).toBe('body {\n  margin: 0;\n  padding: 8px;\n}\n')
    expect(on.text('frames/about.html')).toContain('<body style="padding: 40px; background: red">')
    expect(said).not.toContain('too.')
  })

  it('needs no class for what it says on the phone alone', async () => {
    const on = board()
    await on.use('change', { frame: 'home-phone', changes: [{ element: 'body', style: { padding: '20px' } }] })
    expect(on.text('tokens.css')).toBe('body {\n  margin: 0;\n  padding: 8px;\n}\n')
    expect(on.text('frames/home.html')).toContain('@media (max-width: 768px) {\n        body {\n          padding: 20px;\n        }\n      }')
    expect(on.text('frames/home.html')).toContain('<body>')
    // What it says for every size after that lies in a rule, too: on the tag it would win on the phone.
    await on.use('change', { frame: 'home', changes: [{ element: 'body', style: { padding: '60px' } }] })
    expect(on.text('frames/home.html')).toMatch(/body \{\s+padding: 60px;\s+\}\s+@media \(max-width: 768px\) \{\s+body \{\s+padding: 20px;/)
    expect(on.text('frames/home.html')).toContain('<body>')
  })

  it('is told apart from a rule in a sheet that other pages have, too', async () => {
    const on = board('body {\n  margin: 0;\n}\n.lead {\n  color: red;\n}\n')
    await on.use('change', { frame: 'home', changes: [{ element: 'p', attributes: { class: 'lead' } }] })
    const said = await on.use('change', { frame: 'home', changes: [{ element: '.lead', style: { color: 'blue' } }] })
    expect(on.text('tokens.css')).toContain('.lead {\n  color: blue;\n}')
    expect(said).toContain('This is said in tokens.css, so it holds on about too.')
  })
})
