// Several files as one, for a person to save: a zip that others open.
import { crc32 } from 'node:zlib'
import { expect, it } from 'vitest'
import { zipOf } from '../../../internal/extensions/builtin/design/doc/zip.js'

it('a zip has each file as it is, with its sum, and a list of them at the end', () => {
  const files = [{ name: 'light.tokens.json', text: '{"a": "é"}\n' }, { name: 'empty.css', text: '' }]
  const bytes = zipOf(files)
  const view = new DataView(bytes.buffer)
  const words = (from, n) => new TextDecoder().decode(bytes.slice(from, from + n))
  const end = bytes.length - 22
  expect([view.getUint32(end, true), view.getUint16(end + 10, true)]).toEqual([0x06054b50, 2])
  let at = view.getUint32(end + 16, true)
  for (const { name, text } of files) {
    const data = new TextEncoder().encode(text)
    expect([view.getUint32(at, true), view.getUint32(at + 16, true), view.getUint32(at + 24, true)]).toEqual([0x02014b50, crc32(data), data.length])
    const long = view.getUint16(at + 28, true)
    expect(words(at + 46, long)).toBe(name)
    const from = view.getUint32(at + 42, true)
    expect([view.getUint32(from, true), words(from + 30 + long, data.length)]).toEqual([0x04034b50, text])
    at += 46 + long
  }
  expect(at).toBe(end)
})
