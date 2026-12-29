// The program that runs the small model, as WebKit needs it (model/engine.js): what runs often there gets so large that the
// browser leaves it as it is, and does what it did.
import { afterEach, describe, expect, it, vi } from 'vitest'
import { calm, fitted } from '../../../internal/extensions/builtin/svg/model/engine.js'

const text = (word) => [word.length, ...new TextEncoder().encode(word)]
const section = (kind, ...bytes) => [kind, bytes.length, ...bytes]
const body = (...commands) => [commands.length + 2, 0, ...commands, 0x0b] // no variables of its own
// Three functions of one whole number each: n + 1; 7 when n is not 0, and else 2 * n; n + 3.
const FUNCTIONS = [body(0x20, 0, 0x41, 1, 0x6a), body(0x20, 0, 0x04, 0x40, 0x41, 7, 0x0f, 0x0b, 0x20, 0, 0x41, 2, 0x6c), body(0x20, 0, 0x41, 3, 0x6a)]
const AFTER = section(0, ...text('after'), 10, 10, 10)
const program = new Uint8Array([
  0, 0x61, 0x73, 0x6d, 1, 0, 0, 0,
  ...section(1, 1, 0x60, 1, 0x7f, 1, 0x7f),
  ...section(3, 3, 0, 0, 0),
  ...section(7, 3, ...['one', 'two', 'three'].flatMap((name, i) => [...text(name), 0, i])),
  ...section(10, 3, ...FUNCTIONS.flat()),
  ...AFTER,
])
const answersOf = async (bytes) => {
  const { instance } = await WebAssembly.instantiate(bytes)
  return ['one', 'two', 'three'].flatMap((name) => [0, 5].map((n) => instance.exports[name](n)))
}

describe('the program that runs the small model', () => {
  afterEach(() => vi.unstubAllGlobals())

  it('does what it did once a function is made large, and all else in it stays', async () => {
    expect(await answersOf(program)).toEqual([1, 6, 0, 7, 3, 8])
    const calmed = calm(program, new Set([1]))
    expect(await answersOf(calmed)).toEqual([1, 6, 0, 7, 3, 8])
    // The function is one byte too large for WebKit, and a number that large takes three bytes, at the function and before all.
    const [was] = FUNCTIONS[1]
    expect(calmed.length - program.length).toBe(100_001 - was + 2 + 2)
    expect([...calmed.subarray(-AFTER.length - FUNCTIONS[2].length)]).toEqual([...FUNCTIONS[2], ...AFTER])
    expect(calm(program, new Set())).toEqual(program)
  })

  it('is made so for WebKit alone', () => {
    vi.stubGlobal('navigator', { vendor: 'Google Inc.' })
    expect(fitted(program)).toBe(program)
    vi.stubGlobal('navigator', { vendor: 'Apple Computer, Inc.' })
    expect(fitted(program)).toEqual(program) // of these three none runs often
    expect(fitted(program)).not.toBe(program)
  })
})
