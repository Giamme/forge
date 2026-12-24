// json.js: changes a JSON file in place, so that moving a frame is one number changed in board.json and not
// a file written anew. set, remove and insert say what to replace (edits, as markup.js has them).

const SPACE = /[\s]*/y
const VALUE = /"(?:\\.|[^"\\])*"|-?\d+(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null/y

// parse reads the text into nodes that know where they are: {type: 'object', members: [{key, start, value}]},
// {type: 'array', items} or {type: 'value', value}, each with start and end.
export function parse(text) {
  let i = 0
  const space = () => {
    SPACE.lastIndex = i
    SPACE.exec(text)
    i = SPACE.lastIndex
  }
  const fail = () => {
    throw new SyntaxError(`it is not JSON at character ${i}`)
  }
  const word = () => {
    VALUE.lastIndex = i
    const m = VALUE.exec(text)
    if (!m) fail()
    i = VALUE.lastIndex
    return JSON.parse(m[0])
  }
  const list = (close, read) => {
    i++
    space()
    while (text[i] !== close) {
      read()
      space()
      if (text[i] === ',') {
        i++
        space()
      } else if (text[i] !== close) fail()
    }
    i++
  }
  const read = () => {
    space()
    const start = i
    if (text[i] === '{') {
      const members = []
      list('}', () => {
        const at = i
        const key = word()
        space()
        if (text[i++] !== ':') fail()
        members.push({ key, start: at, value: read() })
      })
      return { type: 'object', members, start, end: i }
    }
    if (text[i] === '[') {
      const items = []
      list(']', () => items.push(read()))
      return { type: 'array', items, start, end: i }
    }
    return { type: 'value', value: word(), start, end: i }
  }
  const node = read()
  space()
  if (i < text.length) fail()
  return node
}

const step = (node, key) => (node?.type === 'object' ? node.members.findLast((m) => m.key === key)?.value : node?.items?.[key])
const at = (text, path) => path.reduce(step, parse(text))
const indentAt = (text, place) => /^[ \t]*/.exec(text.slice(text.lastIndexOf('\n', place - 1) + 1))[0]

// line writes a value on one line, as people write a small object.
export function line(value) {
  if (Array.isArray(value)) return `[${value.map(line).join(', ')}]`
  if (value && typeof value === 'object') {
    const members = Object.entries(value).filter(([, v]) => v !== undefined)
    return members.length ? `{ ${members.map(([k, v]) => `${JSON.stringify(k)}: ${line(v)}`).join(', ')} }` : '{}'
  }
  return JSON.stringify(value)
}

// written writes a value as the ones beside it are written: like is one of them.
function written(text, value, like, indent) {
  if (!like || !text.slice(like.start, like.end).includes('\n')) return line(value)
  return JSON.stringify(value, null, 2).replace(/\n/g, `\n${indent}`)
}

export function set(text, path, value) {
  const node = at(text, path)
  if (value === undefined) return node ? remove(text, path) : []
  if (node) {
    if (node.type === 'value' && node.value === value) return []
    return [{ start: node.start, end: node.end, text: written(text, value, node, indentAt(text, node.start)) }]
  }
  const parent = at(text, path.slice(0, -1))
  if (parent?.type !== 'object') throw new Error(`there is no ${path.slice(0, -1).join('/')} to write in`)
  const key = JSON.stringify(path.at(-1))
  const last = parent.members.at(-1)
  if (!last) return [{ start: parent.start, end: parent.end, text: `{ ${key}: ${line(value)} }` }]
  const lines = text.slice(parent.start, last.start).includes('\n')
  return [{ start: last.value.end, end: last.value.end, text: `,${lines ? `\n${indentAt(text, last.start)}` : ' '}${key}: ${line(value)}` }]
}

// gone takes one of a list of parts out, with the comma and the space that went with it.
function gone(parts, i, start, end) {
  if (i + 1 < parts.length) return [{ start: start(parts[i]), end: start(parts[i + 1]), text: '' }]
  if (i > 0) return [{ start: end(parts[i - 1]), end: end(parts[i]), text: '' }]
  return null
}

export function remove(text, path) {
  const parent = at(text, path.slice(0, -1))
  if (!parent) return []
  if (parent.type === 'object') {
    const i = parent.members.findLastIndex((m) => m.key === path.at(-1))
    if (i < 0) return []
    return gone(parent.members, i, (m) => m.start, (m) => m.value.end) ?? [{ start: parent.start, end: parent.end, text: '{}' }]
  }
  const i = path.at(-1)
  if (!parent.items[i]) return []
  return gone(parent.items, i, (n) => n.start, (n) => n.end) ?? [{ start: parent.start, end: parent.end, text: '[]' }]
}

export function insert(text, path, index, value) {
  const parent = at(text, path)
  if (parent?.type !== 'array') throw new Error(`there is no list ${path.join('/')} to write in`)
  const like = parent.items[0]
  if (!like) {
    const indent = indentAt(text, parent.start)
    return [{ start: parent.start, end: parent.end, text: `[\n${indent}  ${line(value)}\n${indent}]` }]
  }
  const own = /\n[ \t]*$/.test(text.slice(0, like.start))
  const indent = indentAt(text, like.start)
  const piece = written(text, value, like, indent)
  const next = parent.items[index]
  if (next) return [{ start: next.start, end: next.start, text: `${piece},${own ? `\n${indent}` : ' '}` }]
  const last = parent.items.at(-1)
  return [{ start: last.end, end: last.end, text: `,${own ? `\n${indent}` : ' '}${piece}` }]
}
