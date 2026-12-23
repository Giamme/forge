// What can go from an extension's page to the app (~kit/fit.js).
import { describe, expect, it } from 'vitest'
import { unfit } from '../../../internal/extensions/kit/fit.js'

const limits = { message: 1000, depth: 5 }
const nested = (levels) => Array.from({ length: levels }).reduce((inner) => [inner], 'x')

describe('what can go from a page to the app', () => {
  it('is any value that a message has room for', () => {
    for (const value of [undefined, null, 0, 'a text '.repeat(1000), [], { a: [1, { b: new Date(0) }] }, new Map([[1, 2]]), new Blob(['x']), new Uint8Array(900), nested(5)]) {
      expect(unfit(value, limits)).toBe('')
    }
  })
  it('is none that nests too deep, or goes in a circle', () => {
    expect(unfit(nested(6), limits)).toBe('deep')
    const circle = {}
    circle.self = circle
    expect(unfit(circle, limits)).toBe('deep')
  })
  it('is none with more in it than that, however small it is to send', () => {
    let twice = 'x'
    for (let i = 0; i < 100; i++) twice = [twice, twice]
    expect(unfit(twice, { message: 1000, depth: 200 })).toBe('large')
    expect(unfit(new Array(4e9), limits)).toBe('large') // a list of places with nothing in them
    expect(unfit({ bytes: new Uint8Array(1001) }, limits)).toBe('large')
  })
})
