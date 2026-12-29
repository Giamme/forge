// graph.js: the part of the model that sees, made anew as its file is read: so it sees right, and takes less of the card.
//
// As it comes it computes in numbers of 16 bits, and a graphics card then adds up in them too. Where a piece of the picture
// looks at all 16,384 of them, what most of them add is lost beside the sum so far: what the model saw was like what it is
// to see to 84 %, in every browser. So it computes in 32 bits here. Its weights stay on the card as they are, and are
// widened where they are used.
//
// Each of its first twelve blocks also took more of the card than all its weights. They are written anew (Block): they do
// the same as before, for a few rows of the picture at a time.
const ROWS = 16 // of pieces: so many a block works on at a time
const TABLE = 128 * 12 * 16384 // numbers of 32 bits: the largest table of who looks at whom, here of 128 pieces at a time

const [FLOAT, INT64, HALF] = [1, 7, 10] // kinds of numbers, by ONNX's names
const MORE = 'com.microsoft' // the name of what ONNX Runtime can do besides

// An ONNX file holds messages of protobuf: each a list of [field, what], where what is a number, bytes, a text, or such a
// list. These are the fields that matter here (https://github.com/onnx/onnx/blob/main/onnx/onnx.proto).
const MODEL = { graph: 7, uses: 8 }
const GRAPH = { node: 1, tensor: 5, output: 12, about: 13 }
const NODE = { input: 1, output: 2, name: 3, op: 4, attribute: 5, from: 7 }
const ATTRIBUTE = { name: 1, number: 3, tensor: 5, numbers: 8, kind: 20 }
const [NUMBER, NUMBERS] = [2, 7] // kinds of attributes
const TENSOR = { size: 1, type: 2, name: 8, bytes: 9 }

// read lists what a message holds. It knows whole numbers and bytes, which is all that is asked for here.
export function read(bytes) {
  const message = []
  let at = 0
  const number = () => {
    let value = 0
    for (let unit = 1; at < bytes.length; unit *= 128) {
      const byte = bytes[at++]
      value += (byte % 128) * unit
      if (byte < 128) break
    }
    return value
  }
  while (at < bytes.length) {
    const key = number()
    let what = number()
    if (key % 8 === 2) what = bytes.subarray(at, (at += what))
    message.push([Math.floor(key / 8), what])
  }
  return message
}

// write is the other way round.
export function write(message) {
  const parts = []
  const number = (value) => {
    const bytes = []
    for (; value > 127; value = Math.floor(value / 128)) bytes.push((value % 128) + 128)
    parts.push([...bytes, value])
  }
  for (const [field, what] of message) {
    if (typeof what === 'number') {
      number(field * 8)
      number(what)
      continue
    }
    const bytes = typeof what === 'string' ? new TextEncoder().encode(what) : Array.isArray(what) ? write(what) : what
    number(field * 8 + 2)
    number(bytes.length)
    parts.push(bytes)
  }
  const whole = new Uint8Array(parts.reduce((all, { length }) => all + length, 0))
  let at = 0
  for (const part of parts) {
    whole.set(part, at)
    at += part.length
  }
  return whole
}

const text = (what) => (typeof what === 'string' ? what : new TextDecoder().decode(what))
const all = (message, field) => message.filter(([one]) => one === field).map(([, what]) => what)
const texts = (message, field) => all(message, field).map(text)
const change = (message, field, by) => message.map(([one, what]) => [one, one === field ? by(what) : what])
const nameOf = (tensor) => texts(tensor, TENSOR.name)[0]

// A node of the graph is {op, inputs, outputs, bytes} here.
function nodeOf(bytes) {
  const message = read(bytes)
  return { op: texts(message, NODE.op)[0], inputs: texts(message, NODE.input), outputs: texts(message, NODE.output), bytes }
}

// node makes one. rest is what else its message holds, above all its attributes.
function node(op, inputs, output, rest = []) {
  const bytes = write([...inputs.map((name) => [NODE.input, name]), [NODE.output, output], [NODE.name, output], [NODE.op, op], ...rest])
  return { op, inputs, outputs: [output], bytes }
}

// having is attributes for a node, {name: a number or a list of them}.
const having = (attributes) =>
  Object.entries(attributes).map(([name, value]) => {
    const holds = Array.isArray(value) ? [...value.map((one) => [ATTRIBUTE.numbers, one]), [ATTRIBUTE.kind, NUMBERS]] : [[ATTRIBUTE.number, value], [ATTRIBUTE.kind, NUMBER]]
    return [NODE.attribute, [[ATTRIBUTE.name, name], ...holds]]
  })

// widened has everything computed in 32 bits: what there is with 16 gets another name, and its old name what is made of it
// with 32. For the weights that stands before all else: of what a node needs, ONNX Runtime computes first what stands last
// in the file. Behind the others all weights would be widened before anything else, and lie on the card so.
function widened(nodes, tensors) {
  const narrow = (name) => `${name} 16`
  const widen = (name) => node('Cast', [narrow(name)], name, having({ to: FLOAT }))
  const isHalf = (tensor) => all(tensor, TENSOR.type)[0] === HALF
  const here = nodes.flatMap((one) => {
    if (!['Cast', 'Constant'].includes(one.op)) return [one]
    const [name] = one.outputs
    const attribute = read(all(read(one.bytes), NODE.attribute)[0])
    if (one.op === 'Cast') return [all(attribute, ATTRIBUTE.number)[0] === HALF ? node('Cast', one.inputs, name, having({ to: FLOAT })) : one]
    if (!isHalf(read(all(attribute, ATTRIBUTE.tensor)[0]))) return [one]
    return [nodeOf(write(change(read(one.bytes), NODE.output, () => narrow(name)))), widen(name)]
  })
  return [
    [...tensors.filter(isHalf).map((tensor) => widen(nameOf(tensor))), ...here],
    tensors.map((tensor) => (isHalf(tensor) ? change(tensor, TENSOR.name, (name) => narrow(text(name))) : tensor)),
  ]
}

// Nodes makes new ones, one after the other. Each of its ways answers the name of what its node gives.
class Nodes {
  constructor() {
    this.all = []
    this.numbers = new Map() // what they need of numbers that are always the same: name -> tensor
  }

  make(op, inputs, rest) {
    const output = `made ${this.all.length}`
    this.all.push(node(op, inputs, output, rest))
    return output
  }

  add = (one, other) => this.make('Add', [one, other])
  times = (one, other) => this.make('Mul', [one, other])
  product = (one, other) => this.make('MatMul', [one, other])
  gelu = (what) => this.make('Gelu', [what], [[NODE.from, MORE]])
  softmax = (what, axis) => this.make('Softmax', [what], having({ axis }))
  shaped = (what, ...sizes) => this.make('Reshape', [what, this.whole(...sizes)])
  turned = (what, ...perm) => this.make('Transpose', [what], having({ perm }))
  padded = (what, ...by) => this.make('Pad', [what, this.whole(...by)])
  joined = (parts, axis) => (parts.length > 1 ? this.make('Concat', parts, having({ axis })) : parts[0])

  // cut answers what lies between two places on some axes, {axis: [from, to]}.
  cut(what, places) {
    const list = (of) => this.whole(...Object.entries(places).map(of))
    return this.make('Slice', [what, list(([, [from]]) => from), list(([, [, to]]) => to), list(([axis]) => Number(axis))])
  }

  // number answers one with a point, whole a list of whole ones.
  number = (value) => this.tensor(`${value}`, FLOAT, [], Float32Array.of(value))
  whole = (...values) => this.tensor(`[${values}]`, INT64, [values.length], BigInt64Array.from(values, BigInt))
  tensor(name, type, sizes, { buffer }) {
    this.numbers.set(name, [...sizes.map((size) => [TENSOR.size, size]), [TENSOR.type, type], [TENSOR.name, name], [TENSOR.bytes, new Uint8Array(buffer)]])
    return name
  }
}

// steps lists where each part of so many begins and ends.
const steps = (whole, many) => Array.from({ length: Math.ceil(whole / many) }, (_, i) => [i * many, Math.min(whole, (i + 1) * many)])

// Block is a block of the picture's encoder, which is that of Segment Anything
// (https://github.com/facebookresearch/segment-anything/blob/main/segment_anything/modeling/image_encoder.py). It takes the
// pieces of the picture, [1, rows, columns, numbers]. Each piece looks at others and takes from them, by how like its
// question is to their keys, and by how far they lie from it, down and across. Eight blocks look within windows of 14 × 14
// pieces, four at the whole picture, which is one window then. After that each piece is worked on by itself.
class Block {
  // In the file its parts have names that begin with `name`. makes is the file's nodes by what they give, sizes how large
  // its weights are.
  constructor(name, { nodes, makes, sizes }) {
    const part = (what) => makes.get(`${name}${what}_output_0`)
    const weight = (what) => part(what).inputs.find((one) => sizes.has(one))
    const layer = (what) => [weight(`${what}/MatMul`), weight(`${what}/Add`)]
    const last = `${name}mlp/lin2/Add_output_0`
    this.norms = ['norm1', 'norm2'].map((what) => part(`${what}/LayerNormalization`))
    this.from = this.norms[0].inputs[0]
    this.to = nodes.find(({ inputs }) => inputs.includes(last)).outputs[0]
    this.asks = layer('attn/qkv') // a piece's question, its key and what it gives, beside each other
    this.far = [weight('attn/MatMul'), weight('attn/MatMul_1')]
    this.takes = layer('attn/proj')
    this.works = [layer('mlp/lin1'), layer('mlp/lin2')]
    ;[this.reach, , this.depth] = sizes.get(this.far[0]) // so many pieces a window has each way, so many numbers a question
    ;[this.size] = sizes.get(this.asks[0]) // and so many a piece
    this.heads = this.size / this.depth // it asks so many questions at once
  }

  // write has these nodes do the block for a picture of side × side pieces, a few rows of it at a time.
  write(nodes, { side, rows, table }) {
    const { reach, size, norms, asks, works, from, to } = this
    const [question, key, value] = steps(3 * size, size).map((part) => [nodes.cut(asks[0], { 1: part }), nodes.cut(asks[1], { 0: part })])
    Object.assign(this, { nodes, table, question, key, value })
    const picture = reach === side && this.seen(this.norm(norms[0], from), 1)
    const done = steps(side, picture ? rows : reach).map((part) => {
      const pieces = nodes.cut(from, { 1: part })
      const even = this.norm(norms[0], pieces)
      const now = nodes.add(pieces, picture ? this.look(even, picture, 1, part) : this.windows(even, part[1] - part[0], side))
      return nodes.add(now, this.layer(works[1], nodes.gelu(this.layer(works[0], this.norm(norms[1], now)))))
    })
    nodes.all.push(node('Concat', done, to, having({ axis: 1 })))
  }

  layer([weight, more], pieces) {
    return this.nodes.add(this.nodes.product(pieces, weight), more)
  }

  // norm does to the pieces what a node of the file does to all of them.
  norm({ op, inputs, bytes }, pieces) {
    const attributes = read(bytes).filter(([field]) => field === NODE.attribute)
    return this.nodes.make(op, [pieces, ...inputs.slice(1)], attributes)
  }

  // seen is what there is to look at in so many windows: the keys of the pieces, and what they give.
  seen(pieces, windows) {
    const { nodes, reach, heads, depth } = this
    const each = (layer) => nodes.shaped(this.layer(layer, pieces), windows, reach * reach, heads, depth)
    return { keys: nodes.turned(each(this.key), 0, 2, 3, 1), values: nodes.turned(each(this.value), 0, 2, 1, 3) }
  }

  // look is what the pieces in these rows of each window take from what they see there.
  look(pieces, { keys, values }, windows, [top, end]) {
    const { nodes, table, reach, heads, depth, size } = this
    const many = (end - top) * reach
    const asked = nodes.turned(nodes.shaped(this.layer(this.question, pieces), windows, many, heads, depth), 0, 2, 1, 3)
    const small = nodes.times(asked, nodes.number(depth ** -0.5))
    const grid = nodes.shaped(asked, windows * heads, end - top, reach, depth)
    const down = nodes.turned(nodes.product(nodes.turned(grid, 1, 0, 2, 3), nodes.cut(this.far[0], { 0: [top, end] })), 1, 0, 2, 3)
    const across = nodes.turned(nodes.product(nodes.turned(grid, 2, 0, 1, 3), this.far[1]), 1, 2, 0, 3)
    const far = [nodes.shaped(down, windows, heads, many, reach, 1), nodes.shaped(across, windows, heads, many, 1, reach)]
    const parts = steps(many, Math.floor(table / (windows * heads * reach * reach)))
    const taken = parts.map((part) => {
      const some = (what) => (parts.length > 1 ? nodes.cut(what, { 2: part }) : what)
      const like = nodes.shaped(nodes.product(some(small), keys), windows, heads, part[1] - part[0], reach, reach)
      const sums = far.reduce((sum, one) => nodes.add(sum, some(one)), like)
      return nodes.product(nodes.softmax(nodes.shaped(sums, windows, heads, part[1] - part[0], reach * reach), 3), values)
    })
    return this.layer(this.takes, nodes.shaped(nodes.turned(nodes.joined(taken, 2), 0, 2, 1, 3), windows, end - top, reach, size))
  }

  // windows has the pieces of one row of windows look within these. At the edges of the picture a window reaches over them.
  windows(pieces, height, side) {
    const { nodes, reach, size } = this
    const many = Math.ceil(side / reach)
    const filled = nodes.padded(pieces, 0, 0, 0, 0, 0, reach - height, many * reach - side, 0)
    const each = nodes.turned(nodes.shaped(filled, reach, many, reach, size), 1, 0, 2, 3)
    const taken = nodes.turned(this.look(each, this.seen(each, many), many, [0, reach]), 1, 0, 2, 3)
    return nodes.cut(nodes.shaped(taken, 1, reach, many * reach, size), { 1: [0, height], 2: [0, side] })
  }
}

// inRows has the blocks written anew, where the first of them ends in the file.
function inRows(nodes, tensors, { rows, table }) {
  const makes = new Map(nodes.flatMap((one) => one.outputs.map((name) => [name, one])))
  const sizes = new Map(tensors.map((tensor) => [nameOf(tensor).replace(/ 16$/, ''), all(tensor, TENSOR.size)]))
  const names = new Set([...makes.keys()].flatMap((name) => /^\/blocks\.\d+\//.exec(name) ?? []))
  const blocks = [...names].map((name) => new Block(name, { nodes, makes, sizes }))
  const made = new Nodes()
  const side = Math.max(...blocks.map(({ reach }) => reach))
  for (const block of blocks) block.write(made, { side, rows, table })
  const ends = new Set(blocks.map(({ to }) => to))
  const isEnd = ({ outputs }) => ends.has(outputs[0])
  const at = nodes.findIndex(isEnd)
  return [[...nodes.slice(0, at), ...made.all, ...nodes.slice(at).filter((one) => !isEnd(one))], [...tensors, ...made.numbers.values()]]
}

// needed leaves out what nothing of the answer comes from: a card would compute it all the same.
function needed(nodes, answers) {
  const makes = new Map(nodes.flatMap((one) => one.outputs.map((name) => [name, one])))
  const kept = new Set()
  const want = answers.map((name) => makes.get(name))
  while (want.length) {
    const one = want.pop()
    if (!one || kept.has(one)) continue
    kept.add(one)
    want.push(...one.inputs.map((name) => makes.get(name)))
  }
  return nodes.filter((one) => kept.has(one))
}

// exact answers the file as it is to be computed.
export function exact(file, { rows = ROWS, table = TABLE } = {}) {
  const model = read(file)
  const graph = read(all(model, MODEL.graph)[0])
  const answers = all(graph, GRAPH.output).flatMap((one) => texts(read(one), 1))
  const [every, tensors] = inRows(...widened(all(graph, GRAPH.node).map(nodeOf), all(graph, GRAPH.tensor).map(read)), { rows, table })
  const nodes = needed(every, answers)
  const used = new Set(nodes.flatMap(({ inputs }) => inputs))
  const holds = [
    ...nodes.map(({ bytes }) => [GRAPH.node, bytes]),
    ...tensors.filter((tensor) => used.has(nameOf(tensor))).map((tensor) => [GRAPH.tensor, tensor]),
    ...graph.filter(([field]) => ![GRAPH.node, GRAPH.tensor, GRAPH.about].includes(field)), // what it says about the numbers in between is over
  ]
  return write([...change(model, MODEL.graph, () => holds), [MODEL.uses, [[1, MORE], [2, 1]]]])
}
