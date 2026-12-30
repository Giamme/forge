// Text styles in Design: a whole way of setting text as one token, made from a text, given to others, changed, and let go of.
import { afterEach, beforeEach, describe, expect, it } from 'vitest'
import { apartAs, newStyle, readFont, setPart, styleFrom, styleNamed, styleOn, textStyles, wornAs, writeFont } from '../../../internal/extensions/builtin/design/doc/lettering.js'
import { rulesOf, setStyle } from '../../../internal/extensions/builtin/design/doc/style.js'
import { tokensOf } from '../../../internal/extensions/builtin/design/doc/tokens.js'
import { studioOf } from './drawn-frame.js'

const TOKENS = `:root {
  --font-sans: "Inter", sans-serif;
  --type-title: 650 28px/1.2 var(--font-sans); /* The name of a page */
  --type-title-tracking: -0.01em;
  --type-body: 400 16px/1.5 var(--font-sans);
}
`
let on
const styles = () => textStyles(tokensOf(on.board))
const style = (title) => styles().find((one) => one.title === title)
const view = () => on.studio.canvas.viewOf('home')
const items = (...ids) => ids.map((id) => ({ view: view(), key: on.key(id), rules: rulesOf(view(), on.key(id)) }))
const wear = (draft, ids, style) => items(...ids).forEach(({ view: on, key, rules }) => setStyle(draft, on, key, wornAs(style), null, rules))
const change = (work) => on.board.change('A change', 'person', work)
const tag = async (id) => (await on.text()).match(new RegExp(`<\\w+ id="${id}"[^>]*>`))[0]

beforeEach(async () => {
  on = await studioOf(
    { home: ['<h1 id="name" style="font-size: 40px; letter-spacing: 1px">Tea</h1><p id="lead" class="lead">Slow</p><p id="plain">Tea</p><p id="late">Late</p>', '      .lead { font: var(--type-body); }\n      #late { font: var(--type-body); font-size: 18px; letter-spacing: 2px }\n'] },
    { home: { styles: { name: { fontSize: '40px', fontWeight: '700', lineHeight: '48px', letterSpacing: '-0.8px', textTransform: 'uppercase', fontFamily: '"Inter", sans-serif', fontStyle: 'normal' } } } },
    { 'shop/tokens.css': TOKENS },
  )
})
afterEach(() => document.body.replaceChildren())

describe('the shorthand of a style', () => {
  it.each([
    ['650 28px/1.2 var(--font-sans)', { slant: null, weight: '650', size: '28px', line: '1.2', family: 'var(--font-sans)' }],
    ['italic 1rem / 24px "D-DIN Condensed", serif', { slant: 'italic', weight: null, size: '1rem', line: '24px', family: '"D-DIN Condensed", serif' }],
    ['var(--w) var(--s)/var(--l) var(--f)', { slant: null, weight: 'var(--w)', size: 'var(--s)', line: 'var(--l)', family: 'var(--f)' }],
    ['var(--w) var(--s) var(--f)', { slant: null, weight: 'var(--w)', size: 'var(--s)', line: null, family: 'var(--f)' }],
    ['bold clamp(1rem, 2vw, 3rem)/1 serif', { slant: null, weight: 'bold', size: 'clamp(1rem, 2vw, 3rem)', line: '1', family: 'serif' }],
  ])('%s', (text, parts) => {
    expect(readFont(text)).toEqual(parts)
    expect(readFont(writeFont(parts))).toEqual(parts)
  })
  it('is none where a size or a typeface is missing', () => {
    expect([readFont('28px'), readFont('var(--title)'), readFont('serif')]).toEqual([null, null, null])
  })
})

it('the board’s styles are listed with their parts', () => {
  expect(styles().map(({ title, size, tracking }) => [title, size, tracking])).toEqual([['title', '28px', '-0.01em'], ['body', '16px', null]])
  expect(style('title').token.about).toBe('The name of a page')
  expect(styleNamed('Page title')).toBe('--type-page-title')
})

describe('a part of a style', () => {
  it('is changed in its place, for always and in a mode', async () => {
    await change((draft) => setPart(draft, '--type-title', 'size', '32px'))
    await change((draft) => setPart(draft, '--type-title', 'tracking', '-0.02em'))
    await change((draft) => setPart(draft, '--type-title', 'size', '20px', 'density=compact'))
    expect(await on.project.text('shop/tokens.css')).toBe(TOKENS.replace('28px', '32px').replace('-0.01em', '-0.02em') + '\n:root[data-density="compact"] {\n  --type-title: 650 20px/1.2 var(--font-sans);\n}\n')
  })
  it('that is new stands behind the style, and what wears it takes it', async () => {
    await change((draft) => setPart(draft, '--type-body', 'case', 'uppercase'))
    expect(on.project.text('shop/tokens.css')).toContain('  --type-body: 400 16px/1.5 var(--font-sans);\n  --type-body-case: uppercase;\n')
    expect(await on.text()).toContain('.lead { font: var(--type-body); text-transform: var(--type-body-case); }')
  })
})

describe('a text', () => {
  it('takes a style in one word, and what it said itself goes', async () => {
    await change((draft) => wear(draft, ['name', 'plain'], style('title')))
    expect(await tag('name')).toBe('<h1 id="name" style="letter-spacing: var(--type-title-tracking); font: var(--type-title)">')
    expect(await tag('plain')).toBe('<p id="plain" style="font: var(--type-title); letter-spacing: var(--type-title-tracking)">')
    await change((draft) => wear(draft, ['name'], style('body')))
    expect(await tag('name')).toBe('<h1 id="name" style="font: var(--type-body)">')
  })
  it('says which one it has, and what it says over that', () => {
    const [lead, late, name] = items('lead', 'late', 'name').map(({ rules }) => styleOn(tokensOf(on.board), rules))
    expect([lead.style.title, lead.other]).toEqual(['body', []])
    expect([late.style.title, late.other]).toEqual(['body', ['size', 'tracking']])
    expect(name).toBeNull()
  })
  it('lets go of it with each part by itself', () => {
    expect(apartAs(style('title'))).toEqual({ font: null, 'font-size': '28px', 'font-weight': '650', 'line-height': '1.2', 'font-family': 'var(--font-sans)', 'letter-spacing': '-0.01em' })
  })
  it('becomes a style as it is drawn, with the tokens that are its parts', async () => {
    const [name] = items('name')
    const from = styleFrom(tokensOf(on.board), { rules: name.rules, shows: (one) => name.view.shows(name.key, one) })
    expect(from).toEqual({ slant: null, weight: '700', size: '40px', line: '1.2', family: 'var(--font-sans)', tracking: '1px', case: 'uppercase' })
    await change((draft) => newStyle(draft, 'tokens.css', '--type-shout', from))
    expect(on.project.text('shop/tokens.css')).toContain('  --type-shout: 700 40px/1.2 var(--font-sans);\n  --type-shout-tracking: 1px;\n  --type-shout-case: uppercase;\n')
  })
})
