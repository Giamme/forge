// The review of a design as a person and an AI have it: each scheme, variant and state, findings by name with their mends, what a
// change does to another frame, and what of an AI's writing is no CSS or none of the board's system.
import { beforeAll, beforeEach, describe, expect, it } from 'vitest'
import { besides } from '../../../internal/extensions/builtin/design/ai/review.js'
import { problemsSay } from '../../../internal/extensions/builtin/design/ai/words.js'
import { whole } from '../../../internal/extensions/builtin/design/doc/bits.js'
import { folded } from '../../../internal/extensions/builtin/design/doc/found.js'
import { checkFrame, reviewing } from '../../../internal/extensions/builtin/design/view/check.js'
import { deskOf, drawsInJsdom } from './design-desk.js'
import { boardOf, drawnFrame } from './drawn-frame.js'

beforeAll(drawsInJsdom)
const [GREY, INK] = ['rgb(200, 200, 200)', 'rgb(20, 20, 20)']

describe('a component is looked at', () => {
  const buy = (css) => ({ 'shop/components.css': css, 'shop/components/buy.html': '<!doctype html><html lang="en"><head><link rel="stylesheet" href="../components.css"></head><body><button class="buy" id="b" style="background-color: rgb(255, 255, 255)">Buy</button></body></html>' })
  const open = async (css, styles) => {
    const { board } = await boardOf({ home: ['<p>Hi</p>'] }, buy(css))
    board.data.frames.push({ id: 'own', file: 'components/buy.html', x: 900, y: 0, width: 400, height: 300 })
    const { view } = drawnFrame(board, 'own', { styles: { b: styles } })
    const seen = []
    const spare = drawnFrame(board, 'own', { styles: { b: styles } }).view
    // The other view is drawn as that variant: its style goes by the guise.
    Object.assign(spare, { stop() {}, * drawing(_board, _file, { guise, scheme }) { seen.push([guise, scheme]); spare.scheme = scheme; now.guise = guise } })
    const now = { guise: null }
    return { board, view, spare, seen, now, found: () => whole(reviewing(board, board.frame('own'), view, spare)) }
  }

  it('as each of its variants, and a finding says of which', async () => {
    const css = '.buy { color: black }\n.buy[data-kind="quiet"] { color: silver }\n.buy[data-size="small"] { padding: 0 }\n'
    const made = await open(css, { color: INK })
    const { style } = made.spare
    made.spare.style = (key) => ({ ...style(key), ...(made.now.guise?.attributes?.['data-kind'] === 'quiet' && { color: GREY }) })
    const found = made.found()
    expect(made.seen.length).toBe(2)
    expect(found).toMatchObject([{ title: 'Hard to read', as: 'quiet', guise: { attributes: { 'data-kind': 'quiet' } } }])
  })

  it('under the pointer and with the focus, where a rule is for that, and stands as it did after', async () => {
    let root
    const isHot = () => (root?.querySelector('#b').getAttribute('data-design') ?? '').includes('hover')
    const made = await open('.buy { color: black }\n.buy:hover { color: silver }\n', { get color() { return isHot() ? GREY : INK } })
    ;({ root } = made.view)
    expect(made.found()).toMatchObject([{ title: 'Hard to read', as: 'under the pointer', state: 'hover' }])
    expect(isHot()).toBe(false)
  })

  it('and where a rule takes the outline of the focus away, unless another one shows it', async () => {
    const of = async (css) => (await open(css, { color: INK })).found().map(({ title, mend }) => [title, mend?.title])
    expect(await of('.buy { outline: none }\n')).toEqual([['The focus does not show', 'Give it an outline']])
    expect(await of('.buy { outline: none }\n.buy:focus-visible { outline: 2px solid red }\n')).toEqual([])
    expect(await of('.buy:focus { outline: 0; box-shadow: 0 0 0 2px red }\n')).toEqual([])
  })
})

it('what a copy has from its component is told on the component alone', () => {
  const one = { title: 'Small to press', text: 'It is 20 × 20 px.' }
  const found = [{ ...one, id: 'a', frame: 'home', copyOf: 'buy' }, { ...one, id: 'b', frame: 'component:buy', part: 'buy' }, { ...one, id: 'c', frame: 'home', copyOf: 'other' }]
  expect(folded(found).map(({ id }) => id)).toEqual(['b', 'c'])
})

it('a change says what it does to another frame of the same page, and only what is new there', async () => {
  const { board } = await boardOf({ home: ['<section style="background-color: rgb(255, 255, 255)"><p id="a">One</p><p id="b">Two</p></section>'] })
  board.data.frames.push({ ...board.frame('home'), id: 'phone', x: 900, width: 390 })
  const styles = { a: { color: GREY }, b: { color: INK } }
  const { view } = drawnFrame(board, 'phone', { styles })
  const sheet = { board, draw: async () => view }
  const said = await besides(sheet, board.frame('home'))
  expect(await said()).toBe('')
  styles.b = { color: GREY, fontSize: '24px' }
  const words = await said()
  expect(words).toContain('phone, which shows the same page')
  expect(words).toMatch(/- phone #b: Hard to read/)
  // What the frame itself has as well is told of that one.
  expect(await said(new Set(checkFrame(board, board.frame('home'), view).map(({ id }) => id)))).toBe('')
})

describe('an AI', () => {
  const page = (body) => `<!doctype html>\n<html lang="en">\n  <head>\n    <link rel="stylesheet" href="../tokens.css" />\n    <style>\n      p { color: #222; padding: 15px }\n    </style>\n  </head>\n  <body>\n    ${body}\n  </body>\n</html>\n`
  const BODY = '<h1>Tea</h1><h3>Green</h3><button><svg data-icon="trash-2"></svg></button><p>Hi</p>'
  const frame = (id, x, file = id) => ({ id, title: id, file: `frames/${file}.html`, x, y: 0, width: 400, height: 800 })
  let use, text, steps, project, call
  beforeEach(() => {
    ;({ use, text, steps, project, call } = deskOf({
      'shop/board.json': JSON.stringify({ forge_design_board: 1, name: 'Shop', tokens: 'tokens.css', frames: [frame('home', 0), frame('phone', 500, 'home'), frame('cart', 1000)] }),
      'shop/tokens.css': ':root {\n  --ink: #222222;\n  --space-4: 16px;\n}\n',
      'shop/frames/home.html': page(BODY),
      'shop/frames/cart.html': page(BODY),
    }))
  })
  const ids = (said) => [...said.matchAll(/- (.*) \[(\w{5})\]/g)].map(([, line, id]) => [id, line])

  it('gets each finding once, with its frames, its mend and a name that stays', async () => {
    const said = await use('check')
    const steps2 = ids(said).filter(([, line]) => line.includes('A heading skips a step'))
    expect(steps2).toHaveLength(1)
    expect(steps2[0][1]).toMatch(/home.*cart.*Mend: Put them in order/)
    expect(ids(await use('check')).map(([id]) => id)).toEqual(ids(said).map(([id]) => id))
    expect(said).toContain('The design system:')
    expect(await use('check', { frame: 'cart' })).not.toContain('The design system:')
  })

  it('mends by name as one step, and hears what is left', async () => {
    const [[id]] = ids(await use('check')).filter(([, line]) => line.includes('A heading skips a step'))
    const said = await use('mend', { ids: [id, 'zzzzz'] })
    expect(said).toMatch(new RegExp(`^Nothing is called zzzzz any more.*\\nMended, as one step: ${id} `))
    expect(said).toMatch(/\d+ left: check lists them/)
    for (const name of ['home', 'cart']) expect(text(`frames/${name}.html`)).toMatch(/<h1>Tea<\/h1><h2[^>]*>Green<\/h2><button><svg/)
    expect(await steps()).toEqual(['Claude Code: Mend 2 things the check found'])
  })

  it('mends all that can go without asking, on one frame or on all, and takes nothing away', async () => {
    await use('mend', { frame: 'cart', ids: 'all' })
    expect(text('frames/cart.html')).toContain('<button aria-label="Delete">')
    expect(text('frames/home.html')).not.toContain('aria-label')
    await use('mend', { ids: 'all' })
    expect(text('frames/home.html')).toContain('p { color: var(--ink); padding: var(--space-4) }')
    expect(text('tokens.css')).toContain('--ink')
    expect(await use('mend', { ids: 'all' })).toContain('Nothing was mended')
  })

  it('leaves what the user locked as it is, and says so', async () => {
    project.put('shop/frames/cart.html', page(BODY.replace('<button>', '<button data-locked>')))
    const said = await use('mend', { frame: 'cart', ids: 'all' })
    expect(said).toContain('the user locked it')
    expect(text('frames/cart.html')).not.toContain('aria-label')
  })

  it('is not drowned: what is over the limit is counted', () => {
    const many = Array.from({ length: 90 }, (_, i) => ({ id: `x${i}`, frame: 'home', keys: [], title: `Thing ${i}`, text: 'So and so.', grave: false }))
    const said = problemsSay(many, new Map()).split('\n')
    expect(said).toHaveLength(41)
    expect(said.at(-1)).toMatch(/^50 more: ask with frame/)
  })

  it('hears of CSS that no browser takes, with its line, and the rest is done', async () => {
    const said = await use('change', { frame: 'cart', css: 'p { gap: 4px }\nb { color: blurple;\n  margin: 4px }' })
    expect(said).toMatch(/line 2, color: blurple/)
    expect(text('frames/cart.html')).toContain('margin: 4px')
    expect(text('frames/cart.html')).not.toContain('blurple')
    await expect(use('set_tokens', { set: { '--ink': '#zzz' } })).rejects.toThrow(/--ink: #zzz[^]*Nothing was changed/)
    expect(await use('set_tokens', { set: { '--ink': '#zzz', '--space-4': '20px' } })).toContain('--ink: #zzz')
    expect(text('tokens.css')).toBe(':root {\n  --ink: #222222;\n  --space-4: 20px;\n}\n')
  })

  it('names a colour in all of its spellings', async () => {
    await use('change', { frame: 'cart', css: 'b { color: #fff; background: white }\ni { fill: rgb(255 255 255) }' })
    expect(await use('read', { of: 'tokens' })).toContain('#fff = white = rgb(255 255 255) (3)')
    await use('set_tokens', { name_colors: { white: 'paper' } })
    expect(text('frames/cart.html')).toContain('b { color: var(--paper); background: var(--paper) }')
    expect(text('frames/cart.html')).toContain('i { fill: var(--paper) }')
  })

  it('hears what of its writing is not of the system once the board is held to it, and it is written all the same', async () => {
    const css = 'b { color: #222; padding: 15px; gap: 90px }'
    expect(await use('change', { frame: 'cart', css })).not.toContain('Our system only')
    await call.store.set({ key: 'only:shop', scope: 'project', value: true })
    const said = await use('change', { frame: 'cart', css: css.replace('b {', 'i {') })
    expect(said).toContain('i: color: #222 → color: var(--ink)')
    expect(said).toContain('i: padding: 15px → padding: var(--space-4)')
    expect(said).toContain('no token says 90px; the nearest is --space-4 (16px)')
    expect(text('frames/cart.html')).toContain('i { color: #222; padding: 15px; gap: 90px }')
  })
})
