// writer.js: the model at work: it looks at the picture, and then writes the drawing, one token after the other. What it has
// in mind of all that was before stays on the graphics card from one to the next.
import { ASKED, END, PIECE, PIECES, ROOM, SIDE } from './about.js'
import { Told } from './wrong.js'

const AT_ONCE = 256 // so many tokens of what it is asked it reads at a time: each costs a number for every word it knows
const FLOOR = 0.02 // with some freedom it takes a token that is at least so likely, next to the likeliest

const arrayOf = (type) => ({ float32: Float32Array, float16: globalThis.Float16Array })[type]
const about = (list) => new Map(list.map((one) => [one.name, one]))
const drop = (tensors) => {
  for (const tensor of tensors) tensor?.dispose()
}

// pick is the token that comes next: the likeliest, or with freedom any that is not far behind it, by chance.
export function pick(scores, freedom = 0, random = Math.random) {
  let best = 0
  for (let i = 1; i < scores.length; i++) if (scores[i] > scores[best]) best = i
  if (Number.isNaN(scores[best])) throw new Told('This graphics card does not work the model out right. The tracer and your AI draw the picture without it.')
  if (!freedom) return best
  const least = scores[best] + Math.log(FLOOR) * freedom
  const near = []
  let sum = 0
  for (let i = 0; i < scores.length; i++) {
    if (scores[i] < least) continue
    const share = Math.exp((scores[i] - scores[best]) / freedom)
    sum += share
    near.push([i, share])
  }
  let at = random() * sum
  return near.find(([, share]) => (at -= share) <= 0)?.[0] ?? best
}

// look answers what the model sees of a picture, as numbers for each of its pieces. ort is ONNX Runtime, see the session of
// the part that sees.
export async function look(ort, see, picture) {
  const seen = Object.values(await see.run({ pixel_values: new ort.Tensor('float32', picture, [1, 3, SIDE, SIDE]) }))
  try {
    return await seen[0].getData()
  } finally {
    drop(seen)
  }
}

export class Writer {
  // parts are the sessions of the two others: {know, write}.
  constructor(ort, parts) {
    this.ort = ort
    this.parts = parts
    this.takes = about(parts.write.inputMetadata)
    this.pasts = parts.write.inputNames.filter((name) => name.startsWith('past_key_values.'))
    this.ones = new BigInt64Array(ROOM).fill(1n)
  }

  ids(tokens) {
    return new this.ort.Tensor('int64', BigInt64Array.from(tokens, BigInt), [1, tokens.length])
  }

  // rows are tokens as the model has them in mind: a row of numbers for each.
  async rows(tokens) {
    const [rows] = Object.values(await this.parts.know.run({ input_ids: this.ids(tokens) }))
    return rows
  }

  // question is what it is asked, the rows of the picture's pieces from what it saw.
  async question(pieces) {
    const { takes } = this
    const rows = await this.rows(ASKED)
    try {
      const wide = rows.dims.at(-1)
      if (pieces.length !== PIECES * wide) throw new Error(`The model sees the picture in ${pieces.length / wide} pieces, not in ${PIECES}`)
      const { type } = takes.get('inputs_embeds')
      const all = new (arrayOf(type))(ASKED.length * wide)
      all.set(await rows.getData())
      all.set(pieces, ASKED.indexOf(PIECE) * wide)
      return { all, wide, type }
    } finally {
      drop([rows])
    }
  }

  // nothing is what it has in mind before it read anything.
  nothing() {
    const { ort, takes, pasts } = this
    return Object.fromEntries(
      pasts.map((name) => {
        const { type, shape } = takes.get(name)
        // [1, heads, tokens so far, numbers]: the two that change have a name in place of a number.
        const dims = shape.map((n, i) => (i === 0 ? 1 : i === 2 ? 0 : n))
        return [name, new ort.Tensor(type, new (arrayOf(type))(0), dims)]
      }),
    )
  }

  // read has it read n more tokens, given as their rows; it answers what it has in mind then, and, when that is asked for,
  // how likely each token is to come next.
  async read(rows, n, { past, before }, asked) {
    const { ort, parts, takes, pasts } = this
    const { write } = parts
    const now = pasts.map((name) => name.replace('past_key_values', 'present'))
    const whole = before + n
    const feeds = { ...past, inputs_embeds: rows, attention_mask: new ort.Tensor('int64', this.ones.subarray(0, whole), [1, whole]) }
    if (takes.has('position_ids')) feeds.position_ids = new ort.Tensor('int64', BigInt64Array.from({ length: n }, (_, i) => BigInt(before + i)), [1, n])
    if (takes.has('num_logits_to_keep')) feeds.num_logits_to_keep = new ort.Tensor('int64', [1n], [])
    const out = await write.run(feeds, asked ? ['logits', ...now] : now)
    drop([...Object.values(past), rows])
    const scores = asked ? await out.logits.getData() : null
    out.logits?.dispose()
    return { past: Object.fromEntries(pasts.map((name, i) => [name, out[now[i]]])), before: whole, scores }
  }

  // write yields the tokens of a drawing, until it is done or nobody wants more. pieces are what the model saw, and said the
  // tokens that it goes on from, where it has begun before.
  async *write(pieces, { freedom = 0, random, said = [] } = {}) {
    const { ort } = this
    const { all, wide, type } = await this.question(pieces)
    const asked = ASKED.length
    let mind = { past: this.nothing(), before: 0 }
    try {
      // It reads the question and what it said. What would come after the last token of that is the drawing's next.
      const last = asked + said.length - 1
      for (let from = 0; from <= last; ) {
        const end = from < asked && said.length ? asked : last
        const to = from === last ? from + 1 : Math.min(from + AT_ONCE, end)
        const rows = from < asked ? new ort.Tensor(type, all.slice(from * wide, to * wide), [1, to - from, wide]) : await this.rows(said.slice(from - asked, to - asked))
        mind = await this.read(rows, to - from, mind, from === last)
        from = to
      }
      while (mind.before < ROOM) {
        const token = pick(mind.scores, freedom, random)
        if (token === END) return
        yield token
        mind = await this.read(await this.rows([token]), 1, mind, true)
      }
    } finally {
      drop(Object.values(mind.past))
    }
  }
}
