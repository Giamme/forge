// SVG Studio: the file of the model's part that sees, made anew. The one here is of its kind, for a picture of 5 × 5 pieces
// and with two blocks: one looks within windows of 3 × 3 of them, the other at the whole picture. The test computes it by
// itself, as it comes and as it is changed.
import { describe, expect, it } from 'vitest'
import { exact, read, write } from '../../../internal/extensions/builtin/svg/model/graph.js'

const [FLOAT, INT64, HALF] = [1, 7, 10]
const [SIDE, WINDOW, HEADS, DEPTH, WIDE] = [5, 3, 2, 4, 7]
const SIZE = HEADS * DEPTH
const text = (bytes) => new TextDecoder().decode(bytes)
const all = (message, field) => message.filter(([one]) => one === field).map(([, what]) => what)
const product = (sizes) => sizes.reduce((a, b) => a * b, 1)
// The numbers with a point that the file itself has, and the upper one of their two bytes. 0.625 stands for the root of a half.
const HALVES = { 0.5: 0x38, 0.625: 0x39, 1: 0x3c }

// The file. Its weights lie in another one: `weights` has them, by where they are in it.
const weights = {}
const tensor = (name, type, sizes, holds) => [...sizes.map((size) => [1, size]), [2, type], [8, name], ...holds]
const whole = (values) => tensor('', INT64, [values.length], [[9, new Uint8Array(BigInt64Array.from(values, BigInt).buffer)]])
function weight(name, sizes) {
  weights[name] = Array.from({ length: product(sizes) }, (_, i) => Math.sin(i * 7 + name.length) / 2)
  return tensor(name, HALF, sizes, [[13, [[1, 'location'], [2, name]]], [14, 1]])
}
const node = (op, inputs, output, ...attributes) => [...inputs.map((name) => [1, name]), [2, output], [3, `the node of ${output}`], [4, op], ...attributes.map((one) => [5, one])]
const number = (name, value) => [[1, name], [3, value], [20, 2]]
const numbers = (name, values) => [[1, name], ...values.map((value) => [8, value]), [20, 7]]
const held = (output, what) => node('Constant', [], output, [[1, 'value'], [5, what], [20, 4]])
// The last axis is -1 in the file, which takes ten bytes.
const last = new Uint8Array([...write([[1, 'axis']]), 24, ...Array(9).fill(255), 1, ...write([[20, 2]])])

function file() {
  const nodes = [node('Cast', ['picture'], 'pieces', number('to', HALF))]
  const tensors = []
  // has makes a node, and answers the name of what it gives. What is named in the file as the model's code names it has that.
  const has = (op, inputs, output = `${nodes.length}`, ...attributes) => (nodes.push(node(op, inputs, output, ...attributes)), output)
  const constant = (what, name = `${nodes.length}`) => (nodes.push(held(name, what)), name)
  const lists = (...values) => constant(whole(values))
  const half = (value) => constant(tensor('', HALF, [], [[9, Uint8Array.of(0, HALVES[value])]]))
  const shaped = (what, ...sizes) => has('Reshape', [what, lists(...sizes)])
  const turned = (what, ...perm) => has('Transpose', [what], undefined, numbers('perm', perm))
  const block = (name, from, reach) => {
    const of = (what) => `${name}${what}_output_0`
    const its = (what, ...sizes) => (tensors.push(weight(`${name}${what}`, sizes)), `${name}${what}`)
    const norm = (what, pieces) => has('LayerNormalization', [pieces, its(`${what}.weight`, SIZE), its(`${what}.bias`, SIZE)], of(`${what}/LayerNormalization`), last)
    const layer = (what, pieces, takes, gives) => has('Add', [its(`${what}.bias`, gives), has('MatMul', [pieces, its(`${what}.weight`, takes, gives)], of(`${what}/MatMul`))], of(`${what}/Add`))
    const many = Math.ceil(SIDE / reach)
    const [windows, each] = [many * many, reach * reach]
    let pieces = norm('norm1', from)
    if (reach < SIDE) {
      const more = many * reach - SIDE
      pieces = has('Pad', [pieces, lists(0, 0, 0, 0, 0, more, more, 0), ''])
      pieces = shaped(turned(shaped(pieces, 1, many, reach, many, reach, SIZE), 0, 1, 3, 2, 4, 5), windows, reach, reach, SIZE)
    }
    const asks = turned(shaped(layer('attn/qkv', pieces, SIZE, 3 * SIZE), windows, each, 3, HEADS, DEPTH), 2, 0, 3, 1, 4)
    const [questions, keys, values] = [0, 1, 2].map((i) => shaped(has('Slice', [asks, lists(i), lists(i + 1), lists(0)]), windows, HEADS, each, DEPTH))
    const grid = shaped(questions, windows * HEADS, reach, reach, DEPTH)
    const down = turned(has('MatMul', [turned(grid, 1, 0, 2, 3), its('down', reach, 1, DEPTH, reach)], of('attn/MatMul')), 1, 0, 2, 3)
    const across = turned(has('MatMul', [turned(grid, 2, 0, 1, 3), its('across', reach, 1, DEPTH, reach)], of('attn/MatMul_1')), 1, 2, 0, 3)
    const like = has('MatMul', [has('Mul', [questions, half(DEPTH ** -0.5)]), turned(keys, 0, 1, 3, 2)])
    const near = has('Add', [shaped(like, windows, HEADS, each, reach, reach), shaped(down, windows, HEADS, each, reach, 1)])
    const sums = has('Add', [near, shaped(across, windows, HEADS, each, 1, reach)])
    const taken = has('MatMul', [has('Softmax', [shaped(sums, windows, HEADS, each, each)], undefined, last), values])
    let looked = layer('attn/proj', shaped(turned(taken, 0, 2, 1, 3), windows, reach, reach, SIZE), SIZE, SIZE)
    if (reach < SIDE) {
      looked = shaped(turned(shaped(looked, 1, many, many, reach, reach, SIZE), 0, 1, 3, 2, 4, 5), 1, many * reach, many * reach, SIZE)
      looked = has('Slice', [looked, lists(0, 0), lists(SIDE, SIDE), lists(1, 2)])
    }
    const now = has('Add', [from, looked])
    const wide = layer('mlp/lin1', norm('norm2', now), SIZE, WIDE)
    const share = has('Add', [has('Erf', [has('Mul', [wide, half(0.625)])]), half(1)])
    return has('Add', [now, layer('mlp/lin2', has('Mul', [has('Mul', [wide, share]), half(0.5)]), WIDE, SIZE)])
  }
  const seen = block('/blocks.1/', block('/blocks.0/', 'pieces', WINDOW), SIDE)
  nodes.push(node('Cast', [seen], 'answer', number('to', FLOAT)))
  const graph = [...nodes.map((one) => [1, one]), [2, 'the part that sees'], ...tensors.map((one) => [5, one]), [11, [[1, 'picture']]], [12, [[1, 'answer']]], [13, [[1, seen], [2, [[1, [[1, HALF]]]]]]]]
  return write([[1, 8], [2, 'a test'], [7, graph], [8, [[1, ''], [2, 18]]]])
}

// compute works a file out for a picture. It answers what comes of it, and what was done: {op, type, size} of each result, in
// the order of the file.
function compute(bytes, picture) {
  const valueOf = (message) => {
    const [sizes, [type], [raw]] = [all(message, 1), all(message, 2), all(message, 9)]
    const [place] = all(message, 13).map((one) => text(all(read(one), 2)[0]))
    const holds = { [INT64]: () => [...new BigInt64Array(raw.slice().buffer)].map(Number), [FLOAT]: () => [...new Float32Array(raw.slice().buffer)], [HALF]: () => [Number(Object.keys(HALVES).find((one) => HALVES[one] === raw[1]))] }
    return { type, sizes, values: place ? weights[place] : holds[type]() }
  }
  const placeOf = (i, sizes) => sizes.map((size, axis) => Math.floor(i / product(sizes.slice(axis + 1))) % size)
  const at = ({ sizes, values }, place) => values[sizes.reduce((sum, size, i) => sum * size + (size === 1 ? 0 : place[place.length - sizes.length + i]), 0)]
  const make = (type, sizes, by) => ({ type, sizes, values: Array.from({ length: product(sizes) }, (_, i) => by(placeOf(i, sizes))) })
  const alike = (...some) => (expect(new Set(some.map(({ type }) => type)).size).toBe(1), some[0].type)
  const larger = (a, b) => {
    const many = Math.max(a.length, b.length)
    return Array.from({ length: many }, (_, i) => Math.max(a.at(i - many) ?? 1, b.at(i - many) ?? 1))
  }
  const both = (a, b, by) => make(alike(a, b), larger(a.sizes, b.sizes), (place) => by(at(a, place), at(b, place)))
  const each = (a, by) => ({ ...a, values: a.values.map(by) })
  const sum = (many, by) => Array.from({ length: many }, (_, i) => by(i)).reduce((x, y) => x + y)
  const rowsOf = (a, by) => {
    const rows = Array.from({ length: a.values.length / a.sizes.at(-1) }, (_, i) => by(a.values.slice(i * a.sizes.at(-1), (i + 1) * a.sizes.at(-1))))
    return { ...a, values: rows.flat() }
  }
  const erf = (x) => {
    let [term, all] = [x, x]
    for (let n = 1; n < 60; n++) all += (term *= (-x * x) / n) / (2 * n + 1)
    return (2 / Math.sqrt(Math.PI)) * all
  }
  const does = {
    Constant: (_, { value }) => valueOf(read(value)),
    Cast: ([a], { to }) => ({ ...a, type: to }),
    Add: ([a, b]) => both(a, b, (x, y) => x + y),
    Mul: ([a, b]) => both(a, b, (x, y) => x * y),
    Erf: ([a]) => each(a, erf),
    Gelu: ([a]) => each(a, (x) => 0.5 * x * (1 + erf(x * 0.625))),
    MatMul: ([a, b]) => make(alike(a, b), [...larger(a.sizes.slice(0, -2), b.sizes.slice(0, -2)), a.sizes.at(-2), b.sizes.at(-1)], (place) => {
      const [row, column, rest] = [place.at(-2), place.at(-1), place.slice(0, -2)]
      return sum(a.sizes.at(-1), (i) => at(a, [...rest, row, i]) * at(b, [...rest, i, column]))
    }),
    Softmax: ([a]) => rowsOf(a, (row) => row.map((one) => Math.exp(one) / sum(row.length, (i) => Math.exp(row[i])))),
    LayerNormalization: ([a, scale, bias]) => (alike(a, scale, bias), rowsOf(a, (row) => {
      const mean = sum(SIZE, (i) => row[i]) / SIZE
      const spread = Math.sqrt(sum(SIZE, (i) => (row[i] - mean) ** 2) / SIZE + 1e-5)
      return row.map((one, i) => ((one - mean) / spread) * scale.values[i] + bias.values[i])
    })),
    Reshape: ([a, { values: sizes }]) => (expect(product(sizes)).toBe(a.values.length), { ...a, sizes }),
    Transpose: ([a], { perm }) => make(a.type, perm.map((axis) => a.sizes[axis]), (place) => at(a, perm.map((_, axis) => place[perm.indexOf(axis)]))),
    Slice: ([a, from, to, axes]) => {
      const begins = a.sizes.map((_, axis) => from.values[axes.values.indexOf(axis)] ?? 0)
      const ends = a.sizes.map((size, axis) => to.values[axes.values.indexOf(axis)] ?? size)
      return make(a.type, ends.map((end, axis) => end - begins[axis]), (place) => at(a, place.map((one, axis) => one + begins[axis])))
    },
    Pad: ([a, { values: by }]) => {
      const many = a.sizes.length
      const place = (one) => one.map((where, axis) => where - by[axis])
      return make(a.type, a.sizes.map((size, axis) => size + by[axis] + by[axis + many]), (one) => (place(one).every((where, axis) => where >= 0 && where < a.sizes[axis]) ? at(a, place(one)) : 0))
    },
    Concat: (some, { axis }) => {
      const sizes = some[0].sizes.map((size, i) => (i === axis ? some.reduce((all, one) => all + one.sizes[axis], 0) : size))
      return make(alike(...some), sizes, (place) => {
        let [i, where] = [0, place[axis]]
        while (where >= some[i].sizes[axis]) where -= some[i++].sizes[axis]
        return at(some[i], place.with(axis, where))
      })
    },
  }
  const graph = read(all(read(bytes), 7)[0])
  const there = { picture, ...Object.fromEntries(all(graph, 5).map((one) => read(one)).map((one) => [text(all(one, 8)[0]), valueOf(one)])) }
  const done = []
  for (const message of all(graph, 1).map((one) => read(one))) {
    const [op] = all(message, 4).map(text)
    const attributes = Object.fromEntries(all(message, 5).filter(() => !['Softmax', 'LayerNormalization'].includes(op)).map((one) => read(one)).map((one) => [text(all(one, 1)[0]), all(one, 5)[0] ?? (all(one, 8).length ? all(one, 8) : all(one, 3)[0])]))
    const [output] = all(message, 2).map(text)
    there[output] = does[op](all(message, 1).map((name) => there[text(name)]), attributes)
    done.push({ op, type: there[output].type, size: there[output].values.length })
  }
  return { answer: there.answer, done, about: all(graph, 13).length, uses: all(read(bytes), 8).map((one) => text(all(read(one), 1)[0])) }
}

const PICTURE = { type: FLOAT, sizes: [1, SIDE, SIDE, SIZE], values: Array.from({ length: SIDE * SIDE * SIZE }, (_, i) => Math.cos(i * i)) }
const most = (done, op) => Math.max(...done.filter((one) => one.op === op).map(({ size }) => size))

describe('what an ONNX file holds', () => {
  // These are the examples of https://protobuf.dev/programming-guides/encoding.
  it('is read and written as protobuf has it', () => {
    const bytes = [[[1, 150]], [[2, 'testing']], [[3, [[1, 150]]]]].map((one) => Buffer.from(write(one)).toString('hex'))
    expect(bytes).toEqual(['089601', '120774657374696e67', '1a03089601'])
    expect(read(write([[1, 150], [16, 2 ** 40 + 5]]))).toEqual([[1, 150], [16, 2 ** 40 + 5]])
    expect(read(write([[2, 'testing']])).map(([field, what]) => [field, text(what)])).toEqual([[2, 'testing']])
  })

  it('ends where the bytes do, also in the middle of a number', () => {
    expect(read(Uint8Array.of(8, 150))).toEqual([[1, 22]])
  })
})

describe('the part that sees', () => {
  const TABLE = HEADS * 4 * SIDE ** 2 // four pieces that look at the whole picture
  const before = compute(file(), PICTURE)
  const after = compute(exact(file(), { rows: 2, table: TABLE }), PICTURE)

  it('answers the same, and computes it in 32 bits', () => {
    expect(before.done.filter(({ op }) => op === 'MatMul').every(({ type }) => type === HALF)).toBe(true)
    expect(after.done.every(({ op, type }) => type !== HALF || op === 'Constant')).toBe(true)
    expect(after.answer).toMatchObject({ type: FLOAT, sizes: before.answer.sizes })
    after.answer.values.forEach((value, i) => expect(value).toBeCloseTo(before.answer.values[i], 6))
    expect(Math.max(...before.answer.values) - Math.min(...before.answer.values)).toBeGreaterThan(1)
  })

  it('does a few rows of the picture at a time, and looks for a few pieces of these', () => {
    expect([before, after].map(({ done }) => most(done, 'Softmax'))).toEqual([HEADS * SIDE ** 4, TABLE])
    expect(after.done.filter(({ op }) => op === 'Gelu').map(({ size }) => size / SIDE / WIDE)).toEqual([3, 2, 2, 2, 1])
  })

  it('has its weights widened by what stands first in the file, and nothing in it that is not needed', () => {
    const many = Object.keys(weights).length
    expect(after.done.slice(0, many + 1).map(({ op }) => op)).toEqual([...Array(many + 1).fill('Cast')]) // with that of the picture
    expect(after.done[many + 1].op).not.toBe('Cast')
    expect(after.done.filter(({ op }) => op === 'Erf' || op === 'Constant')).toEqual([])
    expect(after.about).toBe(0)
    expect(after.uses).toEqual(['', 'com.microsoft'])
  })
})
