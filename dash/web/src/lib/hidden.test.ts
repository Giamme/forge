// Letters that do not show, or look like others: found where they have no business, and nowhere else.
import { describe, expect, it } from 'vitest'
import { bare, oddIn, partsOf, spelled, unseen } from './hidden'

const TAGS = [...'ignore'].map((letter) => String.fromCodePoint(0xe0000 + letter.codePointAt(0)!)).join('')

describe('letters that do not show', () => {
  it('are found where they have no business', () => {
    expect(spelled('if (isAdmin\u202e \u2066// only for them\u2069 \u2066) {')).toBe('if (isAdmin<U+202E> <U+2066>// only for them<U+2069> <U+2066>) {')
    expect(spelled(`a\u200bb c\u200dd \u3164 \u001b[8m a\rb ${TAGS}`)).toBe('a<U+200B>b c<U+200D>d <U+3164> <U+001B>[8m a<U+000D>b <U+E0069 and 5 more>')
    expect(spelled('x\ufe00\ufe01 😀\ufe0f\ufe01')).toBe('x<U+FE00 U+FE01> 😀\ufe0f<U+FE01>')
    expect(bare(`a\u200bb ${TAGS}c\u202e`)).toBe('ab c')
  })

  it('are left alone where a language or an emoji is made with them', () => {
    const words = ['👩\u200d💻 ❤\ufe0f 1\ufe0f\u20e3 #\ufe0f\u20e3', '🏳\ufe0f\u200d🌈', '🏴\u{e0067}\u{e0062}\u{e0065}\u{e006e}\u{e0067}\u{e007f}', 'می\u200cخواهم', '葛\u{e0100}城', 'a line\r\nand the next\r\n', 'ends\r', 'déjà vu, Δt = σ·ν']
    expect(words.map(spelled)).toEqual(words)
    expect(words.map(bare)).toEqual(words)
    expect(words.flatMap(oddIn)).toEqual([])
  })

  it('take no time, however many there are, and are spelled out so many times', () => {
    const start = performance.now()
    expect(spelled(TAGS.repeat(10_000))).toBe('<U+E0069 and 59,999 more>')
    expect(spelled(`🏴${TAGS.repeat(10_000)}`).length).toBeLessThan(60)
    expect(spelled('a\u200b'.repeat(30_000))).toHaveLength(30_000 + 100 * 8)
    expect(performance.now() - start).toBeLessThan(500)
  })
})

describe('a message', () => {
  it('names what whoever writes it does not see, each once', () => {
    expect(unseen('Move prices to cents, d\u00e9j\u00e0 vu \u{1f600}')).toEqual([])
    expect(unseen(`Move\u200b prices\u200b to cents ${TAGS}`)).toEqual(['U+200B', 'U+E0069 and 5 more'])
    expect(unseen('p\u0430y')).toEqual([]) // it shows
  })

  it('leaves the marks alone that a text from right to left is written with', () => {
    expect(unseen('\u05e9\u05dc\u05d5\u05dd (cart)\u200f \u05d7\u05d3\u05e9')).toEqual([])
    expect(unseen('\u0627\u0646\u0642\u0644\u061c 5\u200e%')).toEqual([])
    expect(unseen('\u05e9\u05dc\u05d5\u05dd \u202ecart')).toEqual(['U+202E'])
    expect(unseen('cart\u200f')).toEqual(['U+200F'])
  })
})

describe('a line', () => {
  it('is told apart from the letters in it that look like others', () => {
    expect(oddIn('const p\u0430y = \u202e1')).toEqual([
      { from: 7, to: 8, name: '\u0430', about: 'U+0430, of another alphabet: it only looks like a', alike: true },
      { from: 12, to: 13, name: 'U+202E', about: expect.stringContaining('turns the letters around it'), alike: false },
    ])
    // A word of that alphabet is one.
    expect([oddIn('Привет, мир'), oddIn('Ελλάδα'), oddIn('в JSON-файле')]).toEqual([[], [], []])
  })

  it('is drawn in parts, with all of it in them', () => {
    const texts = (line: string) => partsOf(line).map((part) => (typeof part === 'string' ? part : `[${part.name}]`))
    expect(texts('const pay = 1')).toEqual(['const pay = 1'])
    expect(texts('')).toEqual([''])
    expect(texts('a\u200bb\u202e')).toEqual(['a', '[U+200B]', 'b', '[U+202E]'])
    expect(texts('\u2066\u2069p\u0430y')).toEqual(['[U+2066 U+2069]', 'p', '[\u0430]', 'y'])
  })
})
