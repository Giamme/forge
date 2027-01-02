import { describe, expect, it, vi } from 'vitest'
import { Board, SYSTEM } from '../../../internal/extensions/builtin/design/doc/board.js'
import { health, isStrict, usersOf } from '../../../internal/extensions/builtin/design/doc/health.js'
import { goesAlong, mendAll } from '../../../internal/extensions/builtin/design/doc/found.js'
import { far, read, SAME } from '../../../internal/extensions/builtin/design/doc/hues.js'
import { askedOnly, askOnly, isOnly, strays } from '../../../internal/extensions/builtin/design/doc/only.js'
import { keep } from '../../../internal/extensions/builtin/design/doc/project.js'
import { Pane } from '../../../internal/extensions/builtin/design/view/pane.js'
import { boardOf, studioOf } from './drawn-frame.js'
import { fakeBridge } from './fake-bridge.js'

const TOKENS = `:root {
  --ink: #222222;
  --paper: #ffffff;
  --accent: #2f5fd0;
  --accent-hot: #305fd0;
  --space-2: 8px;
  --space-4: 16px;
  --space-6: 24px;
  --radius: 6px;
  --space-old: 40px; /* deprecated: use --space-6 */
  --spare: #00aa00;
}
`
const board = async (pages, files) => (await boardOf(pages, { 'shop/tokens.css': TOKENS, ...files })).board
const found = (one, how) => health(one, how).findings.map(({ rule, title, mend }) => [rule, title, mend?.title ?? null])
const of = (rule, one, how) => health(one, how).findings.filter((finding) => finding.rule === rule)
async function mended(one, list) {
  let said
  await one.change('Mend', 'You', (draft) => (said = mendAll(draft, list)))
  return said
}
const three = (css, body = '<p>Hi</p>') => ({ home: [body, css], cart: ['<p>a</p>'], pay: ['<p>b</p>'] })

it('one colour is one, however it is written, and two that nobody tells apart are near', () => {
  const white = ['#fff', '#ffffff', 'white', 'rgb(255 255 255)', 'hsl(0, 0%, 100%)', 'oklch(1 0 0)'].map(read)
  for (const one of white) expect(far(white[0], one)).toBeLessThan(SAME)
  expect(far(read('#2f5fd0'), read('#c0392b'))).toBeGreaterThan(0.1)
  expect(read('blurple')).toBe(null)
})

describe('the health of a design system', () => {
  it('names what is written out though a token says it, or nearly does, and a press says the token', async () => {
    const one = await board(three('p { color: #222; background: WHITE; padding: 15px; border-radius: 6px }\nb { background: rgb(255, 255, 255); margin: 8px 16px }\n'))
    expect(found(one).filter(([rule]) => rule === 'written').map(([, title, mend]) => [title, mend])).toEqual(
      expect.arrayContaining([['#222 is --ink', 'Say --ink'], ['WHITE and rgb(255, 255, 255) are --paper', 'Say --paper'], ['15px is nearly --space-4', 'Say --space-4'], ['6px is --radius', 'Say --radius'], ['8px is --space-2', 'Say --space-2']]),
    )
    const { left } = await mended(one, of('written', one))
    expect(left).toEqual([])
    expect(one.text('frames/home.html')).toContain('p { color: var(--ink); background: var(--paper); padding: var(--space-4); border-radius: var(--radius) }\nb { background: var(--paper); margin: var(--space-2) var(--space-4) }')
    expect(of('written', one)).toEqual([])
  })

  it('says a token of bare numbers in the function that it stands in', async () => {
    const one = await board(three('p { color: hsl(var(--brand)); background: #2f5fd0 }\n'), { 'shop/tokens.css': ':root {\n  --brand: 222.1 63.1% 50%;\n}\n' })
    const [written] = of('written', one)
    expect(written.title).toBe('#2f5fd0 is --brand')
    await mended(one, [written])
    expect(one.text('frames/home.html')).toContain('p { color: hsl(var(--brand)); background: hsl(var(--brand)) }')
  })

  it('names sizes that no step is near, without a mend', async () => {
    const one = await board(three('p { padding: 51px; gap: 0 }\n'))
    expect(of('off', one)).toMatchObject([{ title: 'Gaps off the scale', text: expect.stringContaining('51px'), at: [{ file: 'frames/home.html', selector: 'p' }] }])
    expect(of('off', one)[0].mend).toBeUndefined()
  })

  it('merges a token into one that nobody tells from it, wherever it is said', async () => {
    const one = await board(three('p { color: var(--accent); fill: var(--accent) }\nb { color: var(--brand) }\n'), { 'shop/tokens.css': TOKENS.replace('--accent-hot: #305fd0', '--brand: #3462d2') })
    const [same] = of('same', one)
    expect(same.mend.title).toBe('Merge it into --accent')
    await mended(one, [same])
    expect(one.text('tokens.css')).not.toContain('--brand')
    expect(one.text('frames/home.html')).toContain('b { color: var(--accent) }')
  })
  it('leaves two names for one value as they are, until somebody wants them to be one', async () => {
    const [twins] = of('twins', await board(three(''), { 'shop/tokens.css': TOKENS.replace('--accent-hot', '--brand') }))
    expect(twins.text).toContain('--accent and --brand')
    expect(goesAlong(twins)).toBe(false)
  })
  it('takes two that a mode tells apart for two', async () => {
    const tokens = `${TOKENS.replace('--accent-hot', '--brand')}:root[data-theme="leaf"] {\n  --brand: #2f8f4a;\n}\n`
    expect(of('twins', await board(three(''), { 'shop/tokens.css': tokens })).filter(({ about }) => about.includes('--brand'))).toEqual([])
  })

  it('has what is outdated give way to what its note names', async () => {
    const one = await board(three('p { padding: var(--space-old) }\n'))
    const [old] = of('outdated', one)
    expect(old).toMatchObject({ title: '--space-old is outdated', mend: { title: 'Take --space-6' } })
    await mended(one, [old])
    expect(one.text('frames/home.html')).toContain('padding: var(--space-6)')
  })

  it('asks no name for a colour that is none, however it is written', async () => {
    const one = await board(three('p { box-shadow: 0 0 #0000; background: rgb(0 0 0 / 0); color: #123456 }\n'))
    expect(of('off', one).concat(of('written', one)).flatMap(({ text, title }) => [title, text]).join(' ')).not.toMatch(/#0000|rgb\(0 0 0/)
    expect(health(one, { strict: true }).findings.map(({ text }) => text).join(' ')).toContain('#123456')
    expect(health(one, { strict: true }).findings.map(({ text }) => text).join(' ')).not.toMatch(/#0000|rgb\(0 0 0/)
  })

  it('never deletes what nobody uses without being asked, and leaves the steps of a scale out', async () => {
    const one = await board(three('p { padding: var(--space-2) }\n'))
    const [unused] = of('unused', one)
    expect(unused.text).toContain('--spare')
    expect(unused.text).not.toContain('--space-4')
    expect(goesAlong(unused)).toBe(false)
    // A board that has just begun is not told of it.
    expect(of('unused', await board({ home: ['<p>Hi</p>'] }))).toEqual([])
  })

  it('leaves out what the project\'s own code says, on the board and once its pane knows of it', async () => {
    const files = { 'shop/tokens.css': TOKENS.replace('--spare: #00aa00;', '--spare: #00aa00;\n  --lost: #aa00aa;') }
    const [unused] = of('unused', await board(three(''), files), { ofCode: () => new Set(['--spare']) })
    expect(unused.about).toContain('--lost')
    expect(unused.about).not.toContain('--spare')

    const { studio } = await studioOf(three(''), {}, files)
    await keep(studio.own ?? studio.bridge, 'shop', { files: ['src/app.css'], tokens: [{ name: '--spare', value: '#00aa00', from: 'src/app.css' }] })
    const pane = new Pane(studio)
    const told = () => pane.check().kept?.findings.find(({ rule }) => rule === 'unused')?.about
    await vi.waitFor(() => expect(told()).toContain('--lost'))
    await vi.waitFor(() => expect(told()).not.toContain('--spare'))
    studio.close()
  })

  it('sees what is drawn again and again, and copies that differ much', async () => {
    const card = (n) => `<article class="card"><h2>Tea ${n}</h2><p>Green</p></article>`
    expect(of('again', await board(three('', card(1) + card(2) + card(3))))).toMatchObject([{ title: 'Drawn again and again', at: [{}, {}, {}] }])
    const copy = '<button class="buy" data-component="buy" style="color: red; padding: 1px; margin: 2px; width: 3px; height: 4px">Buy</button>'
    const one = await board(three('', copy), { 'shop/components/buy.html': '<!doctype html><html><body><button class="buy">Buy</button></body></html>' })
    expect(of('far', one)).toMatchObject([{ title: 'A copy of buy that differs much' }])
  })

  it('says in words how much goes by the system, and has the same name for a finding each time', async () => {
    const good = await board(three('p { color: var(--ink); padding: var(--space-2) }\n'))
    const poor = await board(three('p { color: #123; padding: 51px }\n'))
    expect(health(good).score).toMatchObject({ named: 2, out: 0 })
    expect(health(poor).score).toMatchObject({ named: 0, out: 2 })
    expect(health(good).score.word).not.toBe(health(poor).score.word)
    expect(health(poor).findings.map(({ id }) => id)).toEqual(health(poor).findings.map(({ id }) => id))
  })
})

describe('our system only', () => {
  const buy = { 'shop/components/buy.html': '<!doctype html><html><body><button class="buy">Buy</button></body></html>' }
  const writing = { css: '.bar { border: 1px solid #222; color: hotpink; padding: 15px 24px }', styles: [{ element: 'p', style: { gap: '8px', width: '33px' } }], html: '<div><button class="cta">Go</button><button data-component="buy">Buy</button></div>' }

  it('names the declaration to write instead, the nearest step of what has none, and the component to take', async () => {
    const { values, drawn } = strays(await board(three(''), buy), writing)
    expect(values).toEqual([
      { selector: '.bar', name: 'border', was: '1px solid #222', to: '1px solid var(--ink)', foreign: [] },
      { selector: '.bar', name: 'color', was: 'hotpink', to: null, foreign: [{ said: 'hotpink', token: null, says: null }] },
      { selector: '.bar', name: 'padding', was: '15px 24px', to: 'var(--space-4) var(--space-6)', foreign: [] },
      { selector: 'p', name: 'gap', was: '8px', to: 'var(--space-2)', foreign: [] },
    ])
    const [{ foreign }] = strays(await board(three('')), { css: 'p { gap: 60px }' }).values
    expect(foreign).toEqual([{ said: '60px', token: '--space-6', says: '24px' }])
    expect(drawn.map(({ name, node }) => [name, node.tag])).toEqual([['buy', 'button']])
  })

  it('holds for a board of the project\'s system, and for another once somebody says so', async () => {
    const { board: one, project } = await boardOf(three(''), buy)
    expect(await isOnly(project.bridge, one)).toBe(false)
    await askOnly(project.bridge, one, true)
    expect([await askedOnly(project.bridge, one), await isOnly(project.bridge, one)]).toEqual([true, true])
    await askOnly(project.bridge, one, false)
    expect(await askedOnly(project.bridge, one)).toBe(null)
    one.data.system = true
    expect(await isOnly(project.bridge, one)).toBe(true)
  })

  it('takes no title row of a part for the header of the page', async () => {
    const site = { 'shop/components/site-header.html': '<!doctype html><html><body><header class="site-header"><a href="#">Shop</a><a href="#">Teas</a></header></body></html>' }
    const row = '<header><h2>Your bag</h2><a class="close" href="#">Close</a></header>'
    expect(of('by hand', await board(three('', `<main>${row}<p>Tea</p></main>`), site), { strict: true })).toEqual([])
    expect(of('by hand', await board(three('', `${row}<main><p>Tea</p></main>`), site), { strict: true })).toMatchObject([{ about: ['site-header'] }])
  })

  it('is told of in the health, too: colours of no token, and what a component does', async () => {
    const one = await board(three('p { color: hotpink }\n', '<div><button>Go</button></div>'), buy)
    expect(of('by hand', one)).toEqual([])
    expect(of('by hand', one, { strict: true })).toMatchObject([{ grave: true, at: [{ file: 'frames/home.html' }] }])
    expect(of('foreign', one, { strict: true })).toMatchObject([{ grave: true, text: expect.stringContaining('hotpink') }])
  })
})

describe('with the project\'s design system', () => {
  const page = (body, css = '') => `<!doctype html><html lang="en"><head><style>${css}</style></head><body>${body}</body></html>`
  const frame = (id) => ({ id, title: id, file: `frames/${id}.html`, x: 0, y: 0, width: 400, height: 800 })
  const project = (css = '') => fakeBridge({
    'design/system/board.json': JSON.stringify({ forge_design_board: 1, kind: 'system', name: 'System', tokens: 'tokens.css', frames: [] }),
    'design/system/tokens.css': TOKENS,
    'design/system/components.css': '.buy { color: #222 }\n.old { color: var(--ink) }\n',
    'design/system/components/buy.html': page('<button class="buy">Buy</button>'),
    'design/system/components/old.html': page('<p class="old">Old</p>'),
    'design/boards/shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', system: true, tokens: 'tokens.css', frames: [frame('home')] }),
    'design/boards/shop/tokens.css': ':root {\n  --mine: #123456;\n}\n',
    'design/boards/shop/frames/home.html': page('<div><button class="buy" data-component="buy">Buy</button><button>Go</button></div>', css),
  }, { rooted: true })

  it('a board is held to it, by its tokens and its components, and what the system itself writes out is its own matter', async () => {
    const { bridge } = project('p { color: #222; padding: var(--space-2) }')
    const one = await Board.open(bridge, 'shop')
    expect(await isOnly(bridge, one)).toBe(true)
    const all = health(one, { strict: isStrict(one) }).findings
    expect(all.filter(({ rule }) => rule === 'written')).toMatchObject([{ title: '#222 is --ink', n: 1, at: [{ file: 'frames/home.html' }] }])
    expect(all.find(({ rule }) => rule === 'by hand')).toMatchObject({ title: expect.stringContaining('buy'), at: [{ file: 'frames/home.html' }] })
    const { values: [value], drawn: [drawn] } = strays(one, { css: 'b { background: #fff }', html: '<button>Go</button>' })
    expect([value.to, drawn.name]).toEqual(['var(--paper)', 'buy'])
  })

  it('a mend that would change every board is left for somebody to ask for by name', async () => {
    const one = await Board.open(project().bridge, 'shop')
    const found = [{ id: 'a', title: 'A', mend: { title: 'There', work: (draft) => draft.write('../../system/components.css', '') } }, { id: 'b', title: 'B', mend: { title: 'Here', work: (draft) => draft.write('tokens.css', '') } }]
    const draft = one.draft()
    const { done, left } = mendAll(draft, found)
    expect([done.map(({ id }) => id), left.map(({ id }) => id)]).toEqual([['b'], ['a']])
    expect(draft.text('../../system/components.css')).toContain('.buy')
    expect(mendAll(one.draft(), found, { isNamed: true }).left).toEqual([])
    // What two frames have in common is mended once, and left on both where it cannot be.
    const both = (list) => list.flatMap((it) => ['home', 'phone'].map((id) => ({ ...it, frame: id, once: it.id })))
    const twice = mendAll(one.draft(), both(found))
    expect([twice.done.map(({ id }) => id), twice.left.map(({ id }) => id)]).toEqual([['b', 'b'], ['a', 'a']])
  })

  it('the system hears from the boards that use it what none of them does, and takes no name away that they know', async () => {
    const { bridge } = project('p { padding: var(--space-2) }')
    const system = await Board.open(bridge, SYSTEM)
    const { findings } = health(system, { users: await usersOf(bridge) })
    const unused = findings.find(({ rule }) => rule === 'unused')
    expect(unused.text).toContain('--spare')
    expect(unused.mend).toBeUndefined()
    expect(findings.find(({ rule }) => rule === 'idle').text).toMatch(/^old /)
    // Alone it cannot tell.
    expect(health(system).findings.filter(({ rule }) => /unused|idle/.test(rule))).toEqual([])
  })
})
