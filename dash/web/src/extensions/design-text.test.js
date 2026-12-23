// The design tool's changes to JSON files, and what it keeps of a change to take it back.
import { describe, expect, it } from 'vitest'
import { apply } from '../../../internal/extensions/kit/css.js'
import * as json from '../../../internal/extensions/builtin/design/doc/json.js'
import { diff, patch } from '../../../internal/extensions/kit/patch.js'

const BOARD = `{
  "forge_design_board": 1,
  "name": "Shop",
  "frames": [
    { "id": "home", "title": "Home", "x": 0, "y": -1.5e2 },
    { "id": "cart", "title": "The \\"cart\\"", "x": 510, "y": 0 }
  ]
}
`

describe('json', () => {
  const change = (text, edits) => {
    const now = apply(text, edits)
    JSON.parse(now)
    return now
  }
  it('sets one value and leaves the rest as it is written', () => {
    expect(change(BOARD, json.set(BOARD, ['frames', 1, 'x'], 640))).toBe(BOARD.replace('510', '640'))
    expect(json.set(BOARD, ['name'], 'Shop')).toEqual([])
    expect(change(BOARD, json.set(BOARD, ['frames', 0, 'note'], 'First'))).toBe(BOARD.replace('-1.5e2 }', '-1.5e2, "note": "First" }'))
    expect(change(BOARD, json.set(BOARD, ['start'], 'home'))).toBe(BOARD.replace('\n  ]\n', '\n  ],\n  "start": "home"\n'))
    expect(change('{}', json.set('{}', ['a'], [1, { b: null }]))).toBe('{ "a": [1, { "b": null }] }')
  })
  it('puts items in and takes them out', () => {
    expect(change(BOARD, json.insert(BOARD, ['frames'], 1, { id: 'new', x: 1 }))).toBe(BOARD.replace('    { "id": "cart"', '    { "id": "new", "x": 1 },\n    { "id": "cart"'))
    expect(change(BOARD, json.insert(BOARD, ['frames'], 9, { id: 'new' }))).toBe(BOARD.replace('"y": 0 }\n', '"y": 0 },\n    { "id": "new" }\n'))
    expect(change('{ "frames": [] }', json.insert('{ "frames": [] }', ['frames'], 0, { id: 'a' }))).toBe('{ "frames": [\n  { "id": "a" }\n] }')
    const one = change(BOARD, json.remove(BOARD, ['frames', 0]))
    expect(JSON.parse(one).frames.map((f) => f.id)).toEqual(['cart'])
    expect(JSON.parse(change(one, json.remove(one, ['frames', 0]))).frames).toEqual([])
    expect(change('{ "a": 1, "b": 2 }', json.remove('{ "a": 1, "b": 2 }', ['b']))).toBe('{ "a": 1 }')
  })
  it('writes an item over lines where the others are', () => {
    const text = JSON.stringify({ comments: [{ id: 'a', text: 'x' }] }, null, 2)
    expect(change(text, json.insert(text, ['comments'], 1, { id: 'b', text: 'y' }))).toBe(JSON.stringify({ comments: [{ id: 'a', text: 'x' }, { id: 'b', text: 'y' }] }, null, 2))
  })
  it('says no to what is not JSON', () => {
    for (const text of ['', '{', '{"a" 1}', '[1 2]', '{"a":1} x']) expect(() => json.parse(text), text).toThrow(SyntaxError)
  })
})

describe('diff and patch', () => {
  const A = ['one', 'two', 'three', 'four', 'five', 'six', 'seven'].map((w) => `  <li class="row">${w}</li>\n`).join('')
  const B = A.replace('two', 'zwei').replace('six', 'sechs').replace('  <li class="row">four</li>\n', '')
  it('goes there and back', () => {
    const d = diff(A, B)
    expect(d.map((h) => [h.old, h.now])).toEqual([['two', 'zwei'], ['  <li class="row">four</li>\n', ''], ['six', 'sechs']])
    expect(patch(A, d)).toBe(B)
    expect(patch(B, d, true)).toBe(A)
    expect(diff(A, A)).toEqual([])
    expect(patch('', diff('', 'x'))).toBe('x')
  })
  it('goes there and back where places near one another changed', () => {
    const [was, is] = ['#   Welcome\n\nAmy:   One.\n\n\n\n[pause 400ms]\n\nTwo.\n', '# Welcome\n\nAmy: One.\n\nJack: Two.\n']
    expect(patch(was, diff(was, is))).toBe(is)
    expect(patch(is, diff(was, is), true)).toBe(was)
    // Every other row of a list whose rows look alike, with somebody's row above it since.
    const rows = (n) => Array.from({ length: 12 }, (_, i) => (i % 2 ? `<i>${i * n}</i>\n` : '<b/>\n')).join('')
    const d = diff(rows(1), rows(7))
    expect(patch(rows(7), d, true)).toBe(rows(1))
    expect(patch(`<!-- mine -->\n${rows(1)}`, d)).toBe(`<!-- mine -->\n${rows(7)}`)
  })
  it('works where the text changed elsewhere since', () => {
    const d = diff(A, B)
    const later = `<ul>\n${B.replace('one', 'the first of them')}</ul>\n`
    expect(patch(later, d, true)).toBe(`<ul>\n${A.replace('one', 'the first of them')}</ul>\n`)
  })
  it('gives up where what it changed is gone', () => {
    expect(patch(B.replace('zwei', 'deux'), diff(A, B), true)).toBeNull()
  })
})
