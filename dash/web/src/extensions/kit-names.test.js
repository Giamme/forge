// What somebody calls a thing, as a file is called, whatever they write in.
import { describe, expect, it } from 'vitest'
import { fileName, latin } from '../../../internal/extensions/kit/names.js'

describe('the name of a file', () => {
  it.each([
    ['Arrow (left)', 'arrow-left'],
    ['  Ünder the hood: part 2 ', 'under-the-hood-part-2'],
    ["It’s Ayla's", 'its-aylas'],
    ['Straße', 'strasse'],
    ['Łódź, ÆRØ', 'lodz-aero'],
    ['ĦOBŻ', 'hobz'],
    ['Ａ４ ﬁne', 'a4-fine'],
    ['__init__', 'init'],
  ])('of %j is %j', (text, name) => expect(fileName(text)).toBe(name))

  it.each([
    ['Логотип магазина', 'логотип-магазина'],
    ['Йод и ёлка', 'йод-и-ёлка'],
    ['Το λουλούδι', 'το-λουλούδι'],
    ['東京の店', '東京の店'],
    ['ガラスの瓶', 'ガラスの瓶'],
    ['ガラス'.normalize('NFD'), 'ガラス'],
    ['ｶﾞﾗｽ', 'ガラス'],
    ['한국어 로고', '한국어-로고'],
    ['हिन्दी लोगो', 'हिन्दी-लोगो'],
    ['שלום עולם', 'שלום-עולם'],
    ['می\u200cخواهم', 'می-خواهم'],
  ])('keeps the letters of another script: %j is %j', (text, name) => expect(fileName(text)).toBe(name))

  it('has nothing in it that nobody sees', () => {
    expect(['I ❤️ tea', '👩‍💻 dev', '1️⃣ first', 'a\u00adb', '- \u0301b'].map((text) => fileName(text))).toEqual(['i-tea', 'dev', '1-first', 'ab', 'b'])
  })

  it('is empty where there is no letter and no number', () => {
    expect(['', '★', '???', '❤️', ' - '].map((text) => fileName(text))).toEqual(['', '', '', '', ''])
  })

  it('is as long as a file’s name can be, and cuts no letter in half', () => {
    expect(fileName('a'.repeat(90))).toHaveLength(48)
    expect(fileName('one two three', 8)).toBe('one-two')
    expect(fileName('𠮷'.repeat(9), 3)).toBe('𠮷𠮷𠮷')
  })

  it('is none that Windows keeps for a device', () => {
    expect(['Aux', 'con', 'COM1', 'console', 'lpt'].map((text) => fileName(text))).toEqual(['aux-1', 'con-1', 'com1-1', 'console', 'lpt'])
  })
})

it('Latin letters lose their accents, and no others', () => {
  expect(latin('Città è café, İzmir')).toBe('Citta e cafe, Izmir')
  expect(latin('Große Øre, ẞ')).toBe('Grosse Ore, SS')
  expect(latin('Йод, ガラス, Ελλάδα')).toBe('Йод, ガラス, Ελλάδα')
})
