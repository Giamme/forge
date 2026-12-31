import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest'
import { nothing, render } from '../../../internal/extensions/kit/html.js'
import { checkBoard } from '../../../internal/extensions/builtin/design/view/check.js'
import { Inspector } from '../../../internal/extensions/builtin/design/view/inspector.js'
import { tidiedTokens } from '../../../internal/extensions/builtin/design/ai/review.js'
import { righted, saysSlip, slipsIn, tokenSlip, without } from '../../../internal/extensions/builtin/design/doc/slips.js'
import { boardOf, studioOf } from './drawn-frame.js'

// A browser that knows a little CSS: jsdom has no CSS.supports.
const COLOUR = /^(#([\da-f]{3}|[\da-f]{4}|[\da-f]{6}|[\da-f]{8})|red|blue|white|rgb\(.+\)|oklch\(.+\))$/i
const LENGTH = /^(0|-?[\d.]+(px|rem|em|%))$/
const KNOWN = { color: COLOUR, background: COLOUR, 'font-size': LENGTH, padding: LENGTH, width: LENGTH, display: /^(block|flex|grid|none)$/, gap: LENGTH, 'transition-duration': /^[\d.]+m?s$/ }
const supports = (name, value) => (value === undefined ? !/:(hoverr|focuss)|\(\s*[>+~]/.test(name) : name in KNOWN && (/^(initial|inherit)$|var\(/.test(value) || KNOWN[name].test(value)))

beforeEach(() => {
  vi.stubGlobal('CSS', { supports, escape: (text) => text })
  // What a browser knows is told by the names of a style.
  vi.spyOn(document, 'documentElement', 'get').mockReturnValue({ style: Object.fromEntries(['color', 'background', 'fontSize', 'padding', 'width', 'display', 'gap'].map((name) => [name, ''])) })
})
afterEach(() => {
  vi.restoreAllMocks()
  vi.unstubAllGlobals()
})
const told = (text, how) => slipsIn(text, how).map(({ kind, line, near }) => [kind, line, near])

describe('slips of CSS', () => {
  it('are properties, values, at-rules and selectors that no browser takes, each with its line and the word that is near', () => {
    expect(told('p {\n  font-siz: 12px;\n  color: #zzz;\n  colour: red;\n  padding: 12;\n}\n@medai (min-width: 10px) { p { color: red } }\np:hoverr { color: red }')).toEqual([
      ['property', 2, 'font-size'],
      ['value', 3, null],
      ['property', 4, 'color'],
      ['value', 5, '12px'],
      ['at', 7, '@media'],
      ['selector', 8, 'p:hover'],
    ])
  })
  it('are none in what is for one browser, for a build, or the board\'s own', () => {
    expect(told('@tailwind base;\n@theme { --color-ink: 12 }\n:root { --anything: at all }\np { -webkit-line-clamp: 2; color: var(--ink); width: calc(100% - var(--gap)) }\n@font-face { font-family: Inter; src: url(a.woff2) }')).toEqual([])
  })
  it('are none in a selector that goes on from the rule or the scope around it', () => {
    expect(told('.a { > b { color: red } }\n@scope (.a) { + b { color: red } }\n> b { color: red }')).toEqual([['selector', 3, null]])
  })
  it('go, and the rest stays; what was forgotten is put there', () => {
    const text = 'p {\n  font-siz: 12px;\n  color: red;\n}\nb { gap: 4px'
    expect(without(text, slipsIn(text))).toBe('p {\n  color: red;\n}\nb { gap: 4px\n}')
    const open = 'p {\n  color: red\n  gap: 4px;\n}'
    expect(without(open, slipsIn(open))).toBe('p {\n  color: red;\n  gap: 4px;\n}')
  })
  it('become the word that was meant', () => {
    const text = 'font-siz: 12px;\ncolor: red'
    const [slip] = slipsIn(text, { isInline: true })
    expect(saysSlip(slip)).toMatch(/^line 1, font-siz: 12px: .*; font-size\?$/)
    expect(righted(text, () => true, { isInline: true })).toMatch(/^font-size: 12px;\s+color: red$/)
  })
  it('of a token are a value that cannot be what the token was', () => {
    expect(tokenSlip('--ink', '#zzz')).toMatchObject({ kind: 'value', near: null })
    expect(tokenSlip('--ink', 'a1b2c3', '#222')).toMatchObject({ near: '#a1b2c3' })
    expect(tokenSlip('--gap', '12 px')).toMatchObject({ near: '12px' })
    for (const [value, was] of [['#fff', '#222'], ['var(--other)', '#222'], ['12px', '10px'], ['cubic-bezier(0, 0, 1, 1)', null]]) expect(tokenSlip('--x', value, was)).toBe(null)
  })
  it('is asked of what a token is, and not of what it is for', () => {
    const tidied = (to) => tidiedTokens({ ink: to }, () => ({ shows: '#222' }), (word) => `--${word}`)
    expect(tidied({ about: 'Text', instead: '--text' })).toEqual({ set: { ink: { about: 'Text', instead: '--text' } }, says: '' })
    expect(tidied({ value: '#zzz', about: 'Text' })).toEqual({ set: { ink: { about: 'Text' } }, says: expect.stringContaining('--ink: #zzz') })
  })
})

it('of a stylesheet of the board are found by the check, and mended where a word is near', async () => {
  const { board, project } = await boardOf({ home: ['<p>Hi</p>'] }, { 'shop/more.css': 'p { font-siz: 12px; color: red }\n' })
  const found = checkBoard(board).filter(({ title }) => title === 'CSS that no browser takes')
  expect(found).toMatchObject([{ id: expect.stringMatching(/^\w{5}$/), mend: { title: 'Make it font-size' } }])
  await board.change('Mend', 'You', (draft) => found[0].mend.work(draft, []))
  await board.busy
  expect(project.text('shop/more.css')).toContain('font-size: 12px; color: red')
})

describe('the Code tab', () => {
  async function codeOf(css) {
    const it = await studioOf({ home: ['<p id="a">Hi</p>', css] })
    it.studio.drawn = vi.fn()
    it.pick(['a'])
    const el = document.createElement('div')
    const inspector = new Inspector(it.studio, el, { components: () => nothing, board: () => {} })
    const draw = () => {
      inspector.draw()
      const [one] = inspector.fields.items
      render(inspector.code(one), el)
    }
    it.studio.draw = draw
    draw()
    return { ...it, el, draw }
  }
  const rule = (el) => el.querySelector('.css-rule textarea')
  const type = async ({ el, board, draw }, words) => {
    rule(el).value = words
    rule(el).dispatchEvent(new Event('change'))
    await board.busy
    draw()
  }

  it('says of a rule what is no CSS and keeps what was typed, and a press puts it right', async () => {
    const made = await codeOf('p { color: red }\n')
    expect(made.el.querySelector('.slip')).toBe(null)
    await type(made, 'color: red;\nfont-siz: 12px;')
    expect(await made.text()).toContain('font-siz: 12px')
    expect(made.el.querySelector('.slip small').textContent).toContain('line 2, font-siz: 12px')
    made.el.querySelector('.slip button').click()
    await made.board.busy
    made.draw()
    expect(await made.text()).toContain('font-size: 12px')
    expect(made.el.querySelector('.slip')).toBe(null)
  })
  it('tells words that are no declaration, which have no place in the rule', async () => {
    const made = await codeOf('p { color: red }\n')
    await type(made, 'color: red;\nfont-size 12px;')
    expect(made.el.querySelector('.slip small').textContent).toContain('font-size 12px')
    made.el.querySelector('.slip button').click()
    await made.board.busy
    made.draw()
    expect(await made.text()).toContain('font-size: 12px')
    expect(made.el.querySelector('.slip')).toBe(null)
  })
})
