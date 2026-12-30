// The design tool's CSS module (dash/internal/extensions/builtin/design/doc/css.js).
import { afterEach, describe, expect, it, vi } from 'vitest'
import { apply } from '../../../internal/extensions/kit/css.js'
import * as css from '../../../internal/extensions/builtin/design/doc/css.js'

const SHEET = `/* tokens { } */
@import url("base.css") screen;
:root {
  --accent: #2f5fd0; /* the brand */
  --shadow: 0 1px 2px rgb(0 0 0 / 20%), 0 4px 8px;
  --odd: { a: b };
}
.card, .tile > a[href$=".html"] { padding: 4px 8px; color: var(--accent) !important }
@media (min-width: 600px) {
  .card { padding: 1.5rem; background: url(../a;b.png) }
}
@font-face { font-family: "Own"; src: url('own.woff2') }
.menu { color: red; &:hover { color: blue } }
`
const rules = (text) => [...css.walk(css.parse(text).items)].filter((item) => item.kind === 'rule')
const rule = (text, selector, n = 0) => rules(text).filter((r) => r.selector === selector)[n]

afterEach(() => vi.unstubAllGlobals())

describe('parse', () => {
  it('reads rules, declarations and what is nested in them, each with its place', () => {
    expect(rules(SHEET).map((r) => r.selector)).toEqual([':root', '.card, .tile > a[href$=".html"]', '.card', '.menu', '&:hover'])
    const card = rules(SHEET)[1]
    expect(card.items.map((d) => [d.name, d.value, d.important])).toEqual([['padding', '4px 8px', false], ['color', 'var(--accent)', true]])
    const accent = css.declOf(rule(SHEET, ':root'), '--accent')
    expect(SHEET.slice(accent.from, accent.to)).toBe('#2f5fd0')
    expect(css.declOf(rule(SHEET, ':root'), '--odd').value).toBe('{ a: b }')
    expect(css.declOf(rule(SHEET, '.card'), 'background').value).toBe('url(../a;b.png)')
  })
  it('cuts lists outside brackets', () => {
    expect(css.split('rgb(0, 0, 0), url(a,b) , "x,y"')).toEqual(['rgb(0, 0, 0)', 'url(a,b)', '"x,y"'])
    expect(css.split('1px  calc(2px + 3px) var(--a, 1px)', ' ')).toEqual(['1px', 'calc(2px + 3px)', 'var(--a, 1px)'])
  })
})

describe('changes', () => {
  const change = (text, selector, how) => apply(text, how(text, rule(text, selector)))
  const LINES = '.a {\n    color: red;\n    margin: 0;\n}\n'
  it('sets a declaration where it is, else after the last one, as the sheet is written', () => {
    expect(change(LINES, '.a', (t, r) => css.setDecl(t, r, 'color', 'blue'))).toBe('.a {\n    color: blue;\n    margin: 0;\n}\n')
    expect(change(LINES, '.a', (t, r) => css.setDecl(t, r, 'gap', '4px'))).toBe('.a {\n    color: red;\n    margin: 0;\n    gap: 4px;\n}\n')
    expect(change('.a { color: red }', '.a', (t, r) => css.setDecl(t, r, 'gap', '4px'))).toBe('.a { color: red; gap: 4px }')
    expect(change('.a { color: red; }', '.a', (t, r) => css.setDecl(t, r, 'gap', '4px'))).toBe('.a { color: red; gap: 4px; }')
    expect(change('.a { color: red !important }', '.a', (t, r) => css.setDecl(t, r, 'color', 'blue'))).toBe('.a { color: blue }')
    expect(change('.b {\n  x: y;\n}\n.a {}', '.a', (t, r) => css.setDecl(t, r, 'gap', '4px'))).toBe('.b {\n  x: y;\n}\n.a {\n  gap: 4px;\n}')
    expect(css.setDecl(LINES, rule(LINES, '.a'), 'color', 'red')).toEqual([])
  })
  it('takes a declaration out, with its line', () => {
    expect(change(LINES, '.a', (t, r) => css.dropDecl(t, r, 'color'))).toBe('.a {\n    margin: 0;\n}\n')
    expect(change('.a { color: red; gap: 4px }', '.a', (t, r) => css.dropDecl(t, r, 'color'))).toBe('.a { gap: 4px }')
    expect(change('.a { color: red; gap: 4px }', '.a', (t, r) => css.dropDecl(t, r, 'gap'))).toBe('.a { color: red; }')
  })
  it('works on a style attribute too', () => {
    const inline = (text, how) => apply(text, how(text, css.inline(text)))
    expect(inline('', (t, r) => css.setDecl(t, r, 'gap', '4px'))).toBe('gap: 4px')
    expect(inline('gap: 4px', (t, r) => css.setDecl(t, r, 'color', 'red'))).toBe('gap: 4px; color: red')
    expect(inline('gap: 4px; color: red', (t, r) => css.dropDecl(t, r, 'gap'))).toBe('color: red')
    expect(inline('gap: 4px', (t, r) => css.dropDecl(t, r, 'gap'))).toBe('')
  })
  it('adds a rule at the end, or after another', () => {
    expect(apply(LINES, css.addRule(LINES, '.b', { gap: '4px' }))).toBe('.a {\n    color: red;\n    margin: 0;\n}\n.b {\n    gap: 4px;\n}\n')
    expect(apply('', css.addRule('', '.b', { gap: '4px' }))).toBe('.b {\n  gap: 4px;\n}\n')
    const deep = '\n      .a {\n        x: y;\n      }\n    '
    expect(apply(deep, css.addRule(deep, '.b', { gap: '4px' }))).toBe('\n      .a {\n        x: y;\n      }\n      .b {\n        gap: 4px;\n      }\n    ')
  })
})

describe('scoped', () => {
  const env = { width: 390, height: 844, scheme: 'light' }
  const said = (text, e = env, files) => css.scoped(text, e, files).css.replace(/\s+/g, ' ').trim()
  it('answers media queries for the frame, not for the window', () => {
    const holds = (query, e = env) => css.media(query, e)
    expect(['(max-width: 600px)', 'screen and (min-width: 24em)', '(390px <= width < 400px)', '(orientation: portrait)', 'not print', 'print, (max-width: 400px)', '(min-width: 900px) or (max-height: 900px)', ''].map((q) => holds(q))).toEqual(Array(8).fill(true))
    expect(['(min-width: 600px)', 'print', 'not all and (max-width: 600px)', '(prefers-color-scheme: dark)', '(prefers-reduced-motion: reduce)', '(width > 390px)'].map((q) => holds(q))).toEqual(Array(6).fill(false))
    expect(holds('(prefers-color-scheme: dark)', { ...env, scheme: 'dark' })).toBe(true)
    expect(said('@media (min-width: 600px) { a { b: c } } @media (max-width: 600px) { d { e: f } }')).toBe('d { e: f; }')
  })
  it('counts lengths from the frame, and makes addresses whole', () => {
    expect(said('a { width: 50vw; height: calc(100dvh - 2rem); background: url(x.png) }', env, { url: (u) => `/files/${u}` })).toBe(
      'a { width: calc(50 * var(--design-vw)); height: calc(calc(100 * var(--design-vh)) - calc(2 * var(--design-rem))); background: url("/files/x.png"); }',
    )
    expect(said('a { content: "2rem"; grid-area: a2vw }')).toBe('a { content: "2rem"; grid-area: a2vw; }')
  })
  it('makes the page the root, and shows the pointer’s states only when asked', () => {
    expect(said(':root { a: b } html.dark body { c: d } .x:hover, .y:focus-visible { e: f } .z:focus-within { g: h }')).toBe(
      ':is(html, .design-root) { a: b; } html.dark body { c: d; } .x[data-design~="hover"], .y[data-design~="focus"] { e: f; } .z:not(*) { g: h; }',
    )
  })
  it('brings imported sheets in, and gives fonts apart', () => {
    const files = { url: (u) => `/a/${u}`, sheet: (href) => (href === 'base.css' ? { text: 'i { j: url(k.png) } @font-face { src: url(l.woff2) }', url: (u) => `/b/${u}` } : null) }
    const out = css.scoped('@import "base.css"; @import "gone.css"; @font-face { src: url(m.woff2) }', env, files)
    expect(out.css.trim()).toBe('i { j: url("/b/k.png"); }')
    expect(out.fonts.map((f) => f.replace(/\s+/g, ' '))).toEqual(['@font-face { src: url("/b/l.woff2"); }', '@font-face { src: url("/a/m.woff2"); }'])
  })
})

describe('scoped, of what a newer sheet says', () => {
  const env = { width: 1000, height: 800, scheme: 'light' }
  const said = (text, more = {}, e = env) => css.scoped(text, e, more).css.replace(/\s+/g, ' ').trim()
  it('keeps the layer of what is imported, and leaves out what the browser does not know', () => {
    vi.stubGlobal('CSS', { supports: (condition) => !/nonsense/.test(condition) })
    const sheet = (href) => ({ text: `.${href} { top: 1px }`, url: (u) => u })
    expect(said('@layer a, b; @import "x" layer(b) (min-width: 900px); @import "y" layer; @import "z" supports(display: nonsense); @import "w" layer(c) print; @import "gone" layer(d);', { sheet: (href) => (href === 'gone' ? null : sheet(href)) })).toBe('@layer a, b; @layer b { .x { top: 1px; } } @layer { .y { top: 1px; } } @layer d;')
  })
  it('asks a container in pixels, for its page has its own rem', () => {
    expect(said('@container side (width >= 20rem) { a { top: 1px } }', {}, { ...env, rem: 10 })).toBe('@container side (width >= 200px) { a { top: 1px; } }')
  })
  it('finds what is escaped or stands in a rule, with a state that is only shown', () => {
    expect(said('.hover\\:x { &:hover { @media (width > 999px) { top: 1px } } }')).toBe('.hover\\:x { &[data-design~="hover"] { top: 1px; } }')
  })
  it('has a scope that names no beginning start at what holds its sheet', () => {
    expect(said('@scope { :scope { top: 1px } } @scope (.a:hover) to (.end) { b { top: 1px } }', { around: 'body > :nth-child(2)' })).toBe('@scope (body > :nth-child(2)) { :scope { top: 1px; } } @scope (.a[data-design~="hover"]) to (.end) { b { top: 1px; } }')
  })
})

describe('what a value comes to', () => {
  it.each([
    ['calc(4px * 6)', 24],
    ['calc((1rem - 2px) / 2)', 9],
    ['min(40rem, 100px)', 100],
    ['clamp(1px, 3em, 20px)', 20],
    ['1.5rem', 30],
    ['0', 0],
  ])('%s is %i pixels', (text, n) => {
    expect(css.lengthOf(text, { em: 10, rem: 20 })).toBe(n)
  })
  it('is nothing where only a box can say', () => {
    expect(['50%', 'auto', 'calc(100% - 2px)', 'var(--a)'].map((text) => css.lengthOf(text, { em: 10, rem: 16 }))).toEqual([NaN, NaN, NaN, NaN])
  })
  it('is in the longhands of what says it by the way of the text, or all of it at once', () => {
    expect(css.expand('padding-inline', '1px 2px')).toEqual({ 'padding-left': '1px', 'padding-right': '2px' })
    expect(css.expand('margin-block-end', '3px')).toEqual({ 'margin-bottom': '3px' })
    expect(css.expand('font', 'inherit')).toMatchObject({ 'font-size': 'inherit', 'line-height': 'inherit' })
    expect(css.expand('font', 'italic 600 13px/calc(1.45 - 0.1) "A B", serif')).toMatchObject({ 'font-size': '13px', 'line-height': 'calc(1.45 - 0.1)', 'font-family': '"A B", serif', 'font-weight': '600', 'font-style': 'italic' })
  })
})

describe('selectors and values', () => {
  it('tells a sheet that has only other colours', () => {
    const sheet = '#fade { color: #123456; border: 1px solid rgb(0 0 0 / 10%) }\n@media (width > 600px) { #fade { background: linear-gradient(#fff, oklch(70% 0.1 200)) } }\n'
    const like = (from, to) => css.isRecolored(sheet, sheet.replace(from, to))
    expect([like('#123456', '#abc'), like('rgb(0 0 0 / 10%)', '#0001'), like('oklch(70% 0.1 200)', 'hsl(200 50% 50%)')]).toEqual([true, true, true])
    // What it is for, a length, and a value that has no colour before or after.
    expect([like('#fade', '#face'), like('1px', '2px'), like('#123456', 'var(--ink)'), like('600px', '700px')]).toEqual([false, false, false, false])
    expect([css.isRecolored(undefined, sheet), css.isRecolored(sheet, null)]).toEqual([false, false])
  })

  it('weighs selectors as the browser does', () => {
    const order = ['*', 'a', 'a b', 'a::before', '.x', 'a.x', '.x.y', ':is(a, .x) b', '#i', '#i .x']
    const weights = order.map(css.weight)
    expect(weights).toEqual([0, 1, 2, 2, 1000, 1001, 2000, 1001, 1000000, 1001000])
    expect(css.weight(':where(#i) a')).toBe(1)
    expect(css.weight('li:nth-child(2 of .x)')).toBe(2001)
    expect(css.weight('a[href], b')).toBe(1001)
  })
  it('says what a shorthand sets, and writes it again with a side changed', () => {
    expect(css.expand('padding', 'var(--a) 8px')).toEqual({ 'padding-top': 'var(--a)', 'padding-right': '8px', 'padding-bottom': 'var(--a)', 'padding-left': '8px' })
    expect(css.expand('border', '1px solid var(--line)')).toMatchObject({ 'border-top-width': '1px', 'border-left-style': 'solid', 'border-right-color': 'var(--line)' })
    expect(css.expand('background', 'linear-gradient(red, blue)')['background-image']).toBe('linear-gradient(red, blue)')
    expect(css.expand('font', '600 14px/1.4 var(--sans), serif')).toEqual({ 'font-size': '14px', 'line-height': '1.4', 'font-family': 'var(--sans), serif', 'font-weight': '600', 'font-style': 'normal' })
    expect(css.merge('padding', '4px 8px', { 'padding-left': '2px' })).toBe('4px 8px 4px 2px')
    expect(css.merge('padding', '4px 8px 4px 2px', { 'padding-left': '8px' })).toBe('4px 8px')
    expect(css.merge('border-radius', '4px', { 'border-top-left-radius': '0' })).toBe('0 4px 4px')
    expect(css.merge('gap', '4px 8px', { 'column-gap': '4px' })).toBe('4px')
    expect(css.covers('padding-left')).toEqual(['padding-inline-start', 'padding-inline', 'padding'])
  })
  it('reads a background into its layers, and writes it again as short as it goes', () => {
    const parts = (value) => Object.fromEntries(Object.entries(css.expand('background', value)).filter(([name, said]) => said !== css.FIRST[name]).map(([name, said]) => [name.slice(11), said]))
    expect(parts('#fff')).toEqual({ color: '#fff' })
    expect(parts('var(--card)')).toEqual({ color: 'var(--card)' })
    expect(parts('none')).toEqual({})
    expect(parts('url(a b.png) center / cover no-repeat, #fff')).toEqual({ color: '#fff', image: 'url(a b.png), none', position: 'center, 0% 0%', size: 'cover, auto', repeat: 'no-repeat, repeat' })
    expect(parts('linear-gradient(red, blue) 10px 20px/50% auto fixed padding-box text var(--ink)')).toEqual({ color: 'var(--ink)', image: 'linear-gradient(red, blue)', position: '10px 20px', size: '50% auto', attachment: 'fixed', clip: 'text' })
    const merge = (value, change) => css.merge('background', value, change)
    expect(merge('#fff', { 'background-color': 'red' })).toBe('red')
    expect(merge('var(--card)', { 'background-image': 'linear-gradient(red, blue)' })).toBe('linear-gradient(red, blue) var(--card)')
    expect(merge('url(a.png) center / cover no-repeat, #fff', { 'background-color': 'transparent' })).toBe('url(a.png) center / cover no-repeat, none')
    expect(merge('url(a.png) no-repeat', { 'background-size': 'cover' })).toBe('url(a.png) 0 0 / cover no-repeat')
    expect(merge('url(a.png) content-box, url(b.png) text', {})).toBe('url(a.png) content-box, url(b.png) text')
    expect(merge('red', { 'background-color': 'transparent' })).toBe('none')
    // Words that could be anything stay as they are.
    expect(merge('url(a.png) var(--spot) var(--c)', { 'background-size': 'cover' })).toBeNull()
    expect(css.merge('background', 'var(--hero)', { 'background-color': '#fff' }, (value) => value === 'var(--hero)')).toBe('var(--hero) #fff')
    expect(css.merge('background', 'var(--hero), url(a.png) no-repeat', { 'background-color': 'var(--card)' }, (value) => value === 'var(--hero)')).toBe('var(--hero), url(a.png) no-repeat var(--card)')
    // A browser that does not know text there throws the whole of it away.
    expect(merge('linear-gradient(red, blue)', { 'background-clip': 'text' })).toBeNull()
  })
  it('takes one of its longhands out of a shorthand', () => {
    expect(css.without('padding', '4px 8px', 'padding-left')).toEqual({ 'padding-top': '4px', 'padding-right': '8px', 'padding-bottom': '4px' })
    expect(css.without('background', 'red', 'background-color')).toEqual({})
    expect(css.without('background', 'url(a.png) center, red', 'background-image')).toEqual({ background: 'red' })
    expect(css.without('font', 'italic 600 14px/1.4 serif', 'font-style')).toEqual({ font: '600 14px/1.4 serif' })
    expect(css.without('font', 'italic 600 14px/1.4 serif', 'font-weight')).toEqual({ font: 'italic 14px/1.4 serif' })
    expect(css.without('place-items', 'center', 'align-items')).toEqual({ 'justify-items': 'center' })
    expect(css.without('flex-flow', 'column wrap', 'flex-wrap')).toEqual({ 'flex-direction': 'column' })
  })
})
