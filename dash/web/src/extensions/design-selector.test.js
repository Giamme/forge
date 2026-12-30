// What a selector says, in Design: names with anything in them, as class libraries have them, states, and the parts of an element
// that no tag stands for (doc/selector.js); and what each weighs (kit/css.js).
import { describe, expect, it } from 'vitest'
import { weight } from '../../../internal/extensions/kit/css.js'
import * as select from '../../../internal/extensions/builtin/design/doc/selector.js'

describe('a class with more than letters in its name', () => {
  const NAMES = ['md:flex', 'w-1/2', 'p-1.5', '[&>p]:mt-4', 'dark:hover:x', 'before:content-["*"]', '2xl:p-8', '-2', 'p-6!', 'h-[calc(100%-2rem)]', 'größe', '@md:grid', 'a b'.slice(0, 1)]
  it.each(NAMES)('%s is read as it is worn, and written so that a browser finds it', (name) => {
    const text = select.classText(name)
    expect(select.classesIn(`div${text}:hover > .other`)).toEqual([name, 'other'])
    const el = document.createElement('p')
    el.className = name
    expect(el.matches(text)).toBe(true)
  })
  it('gets another name whole, or goes, and one that begins alike stays', () => {
    const names = new Map([['md:flex', 'lg:w-1/2'], ['gone', null]])
    expect(select.renamed('.md\\:flex.gone:hover > .md, .md\\:flex-1[title=".md\\:flex"]', names)).toBe('.lg\\:w-1\\/2:hover > .md, .md\\:flex-1[title=".md\\:flex"]')
  })
  it('is plain only as a person would give one', () => {
    expect(NAMES.filter(select.isPlainName)).toEqual(['a'])
  })
})

describe('a selector', () => {
  it.each([
    ['.dark\\:hover\\:x:hover', { text: '.dark\\:hover\\:x', state: ':hover' }],
    ['.a:not(.b):focus-visible', { text: '.a:not(.b)', state: ':focus-visible' }],
    ['.a:is(:hover, :focus)', { text: '.a', state: ':is(:hover, :focus)' }],
    ['.a[data-open="x y"]', { text: '.a', state: '[data-open="x y"]' }],
    [':hover', { text: '*', state: ':hover' }],
    ['.group:hover .a', { text: '.group .a', state: null }],
    ['.a:is(:where(.group):hover *)', { text: '.a:is(:where(.group) *)', state: null }],
    ['a[href="x:hover"]', { text: 'a[href="x:hover"]', state: '' }],
  ])('%s is of an element at any time, and of a state', (selector, said) => {
    expect(select.lasting(selector)).toEqual(said)
  })
  it.each([
    ['.a::before', { base: '.a', drawn: '::before' }],
    ['.a > :after', { base: '.a > *', drawn: '::after' }],
    ['.before\\:x::before', { base: '.before\\:x', drawn: '::before' }],
    ['.before\\:x', { base: '.before\\:x', drawn: null }],
    ['.a:hover::before', { base: '.a:hover', drawn: '::before' }],
  ])('%s is of an element or of a part drawn with it', (selector, said) => {
    expect(select.drawnIn(selector)).toEqual(said)
  })
  it('names a state, and not by a class that reads like one', () => {
    expect(['.a:hover', '.hover\\:x', '.a:focus-visible', '.a:not(:hover)', 'a[href=":hover"]', '.x\\:y:active'].map(select.stateIn)).toEqual(['hover', null, 'focus', null, null, 'active'])
  })
  it('of a component is held to what is in it, and is known again', () => {
    const part = select.held('.md\\:flex:hover::before', 'w-1/2', () => false)
    expect(part).toBe('.md\\:flex:hover:where(.w-1\\/2, .w-1\\/2 *)::before')
    expect(select.holder(part)).toBe('w-1/2')
    expect(select.held('.w-1\\/2 b', 'w-1/2', (name) => name === 'w-1/2')).toBe('.w-1\\/2 b')
  })
})

it.each([
  ['.md\\:w-\\#x', 100],
  [':is(.a, #b) p', 10001],
  [':not(.a.b):hover', 300],
  ['a:has(> .b)::before', 102],
  ['a:before', 2],
  ['li:nth-child(2n + 1 of .a, #b)', 10101],
])('%s weighs %i', (selector, n) => {
  const [a, b, c] = [Math.floor(n / 10000), Math.floor((n % 10000) / 100), n % 100]
  // Only how they stand to one another counts.
  const like = `${'#i'.repeat(a)}${'.c'.repeat(b)}${' p'.repeat(c)}`.trim() || '*'
  expect(weight(selector)).toBe(weight(like))
})
