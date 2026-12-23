// yaml.js: reads the YAML that workflow files are written in: maps and lists by their indent, texts in quotes and in
// blocks, lists and maps in brackets, anchors. What it cannot read it says with the number of the line.

const indentOf = (row) => row.length - row.trimStart().length
const isBlank = (row) => /^\s*(?:#.*)?$/.test(row)
const ITEM = /^\s*-(?:\s|$)/

// bare is a text without the remark at its end.
const bare = (text) => text.replace(/(?:^|\s)#.*$/, '').trim()

function typed(text) {
  if (/^(?:~|null|Null|NULL|)$/.test(text)) return null
  if (/^(?:true|True|TRUE)$/.test(text)) return true
  if (/^(?:false|False|FALSE)$/.test(text)) return false
  return /^[-+]?(?:\d+(?:\.\d*)?|\.\d+)(?:[eE][-+]?\d+)?$/.test(text) ? Number(text) : text
}

const ESCAPED = { n: '\n', t: '\t', r: '\r', '0': '\0', b: '\b', e: '\u001b', '\n': '' }

// quoted reads a text in quotes from the start of words: [the text, what follows], or null when it does not end.
function quoted(words) {
  const [mark] = words
  let text = ''
  for (let i = 1; i < words.length; i++) {
    const c = words[i]
    if (c === mark) {
      if (mark === "'" && words[i + 1] === "'") {
        text += c
        i++
      } else return [text.replace(/ *\n[ \n]*/g, (gap) => '\n'.repeat(gap.split('\n').length - 2) || ' '), words.slice(i + 1)]
    } else if (c === '\\' && mark === '"') {
      const [, code] = /^(?:x([0-9a-fA-F]{2})|u([0-9a-fA-F]{4}))/.exec(words.slice(i + 1))?.filter(Boolean) ?? []
      text += code ? String.fromCharCode(Number.parseInt(code, 16)) : (ESCAPED[words[i + 1]] ?? words[i + 1] ?? '')
      i += code ? code.length + 1 : 1
    } else text += c
  }
  return null
}

// keyIn splits "key: the rest", or answers null where a line holds no key.
function keyIn(words) {
  if (/^["']/.test(words)) {
    const [key, rest] = quoted(words) ?? []
    return rest !== undefined && /^\s*:(?:\s|$)/.test(rest) ? [key, rest.replace(/^\s*:\s*/, '')] : null
  }
  if (/^[[{#|>]/.test(words)) return null
  const i = words.search(/:(?:\s|$)/)
  return i > 0 && !/\s#/.test(words.slice(0, i)) ? [words.slice(0, i).trim(), words.slice(i + 1).trim()] : null
}

class Reader {
  constructor(text) {
    this.rows = text.replace(/^\uFEFF/, '').split(/\r?\n/)
    this.at = 0
    this.anchors = new Map()
  }

  fail(words) {
    throw new Error(`line ${Math.min(this.at + 1, this.rows.length)}: ${words}`)
  }

  // next goes to the next line that says something, and answers its indent, -1 at the end.
  next() {
    while (this.at < this.rows.length && (isBlank(this.rows[this.at]) || /^---(?:\s|$)|^%/.test(this.rows[this.at]))) this.at++
    if (this.at >= this.rows.length || /^\.\.\.\s*$/.test(this.rows[this.at])) return -1
    if (/^ *\t/.test(this.rows[this.at])) this.fail('a tab where spaces have to be')
    return indentOf(this.rows[this.at])
  }

  // block reads what stands at an indent of at least least.
  block(least) {
    const indent = this.next()
    if (indent < least) return null
    if (ITEM.test(this.rows[this.at])) return this.list(indent)
    const words = this.rows[this.at].trim()
    if (keyIn(words)) return this.map(indent)
    this.at++
    return this.value(words, indent - 1)
  }

  list(indent) {
    const items = []
    while (this.next() === indent && ITEM.test(this.rows[this.at])) {
      const row = this.rows[this.at]
      const rest = row.slice(indent + 1)
      if (isBlank(rest)) {
        this.at++
        items.push(this.block(indent + 1))
      } else if (ITEM.test(rest) || keyIn(rest.trim())) {
        this.rows[this.at] = ' '.repeat(indent + 1) + rest // what follows the dash stands as if on a line of its own
        items.push(this.block(indent + 1))
      } else {
        this.at++
        items.push(this.value(rest.trim(), indent))
      }
    }
    if (this.next() > indent) this.fail('its indent fits nothing above it')
    return items
  }

  map(indent) {
    const map = {}
    while (this.next() === indent) {
      const [key, rest] = keyIn(this.rows[this.at].trim()) ?? this.fail('a name and a colon belong here')
      this.at++
      const value = this.value(rest, indent, true)
      if (key !== '<<') Object.defineProperty(map, key, { value, enumerable: true, configurable: true, writable: true })
      else for (const one of [value].flat()) for (const [name, own] of Object.entries(one ?? {})) if (!Object.hasOwn(map, name)) map[name] = own
    }
    if (this.next() > indent) this.fail('its indent fits nothing above it')
    return map
  }

  // value reads what follows a colon or a dash: words are the rest of that line, and at is already after it.
  value(words, indent, ofKey = false) {
    const [mark, name] = /^&([^\s,[\]{}]+)\s*/.exec(words) ?? []
    if (name) {
      const value = this.value(words.slice(mark.length), indent, ofKey)
      this.anchors.set(name, value)
      return value
    }
    if (/^!\S*/.test(words)) return this.value(words.replace(/^!\S*\s*/, ''), indent, ofKey)
    if (/^\*/.test(words)) return this.named(bare(words).slice(1))
    if (!bare(words)) {
      const next = this.next()
      // A list may stand as far left as the name it belongs to.
      return next > indent ? this.block(indent + 1) : ofKey && next === indent && ITEM.test(this.rows[this.at]) ? this.list(indent) : null
    }
    if (/^[|>]/.test(words)) return this.text(words, indent)
    if (/^["']/.test(words)) {
      let all = words
      for (;;) {
        const [text, rest] = quoted(all) ?? []
        if (rest !== undefined) return bare(rest) ? this.fail('something follows the closing quote') : text
        if (this.at >= this.rows.length) this.fail('a quote is not closed')
        all += `\n${this.rows[this.at++].trim()}`
      }
    }
    if (/^[[{]/.test(words)) return this.brackets(words)
    // A plain text goes on over the lines that are indented further.
    const parts = [bare(words)]
    while (!/\s#/.test(words) && this.next() > indent && !keyIn(this.rows[this.at].trim())) parts.push(bare(this.rows[this.at++]))
    return parts.length > 1 ? parts.join(' ') : typed(parts[0])
  }

  named(name) {
    return this.anchors.has(name) ? this.anchors.get(name) : this.fail(`nothing is called &${name}`)
  }

  // text is a text in a block: | keeps its lines, > joins them.
  text(words, indent) {
    const [, kind, by, end = ''] = /^([|>])(?:(\d)|([-+])|(?=\s|$))*/.exec(words)
    const rows = []
    while (this.at < this.rows.length && (!this.rows[this.at].trim() || indentOf(this.rows[this.at]) > indent)) rows.push(this.rows[this.at++])
    const inner = by ? indent + Number(by) : indentOf(rows.find((row) => row.trim()) ?? '')
    const lines = rows.map((row) => row.slice(inner))
    let text = lines.join('\n')
    // Lines that are indented further than the others keep their ends, and an empty line is one end.
    if (kind === '>') text = text.replace(/(?<=(?:^|\n)\S[^\n]*)\n(\n*)(?=\S)/g, (_all, empty) => empty || ' ')
    return end === '+' ? `${text}\n` : text.replace(/\s+$/, '') + (end === '-' || !text.trim() ? '' : '\n')
  }

  // brackets reads a list or a map in brackets, which may go over several lines.
  brackets(words) {
    let rest = words
    const more = () => {
      rest = rest.replace(/^\s+/, '').replace(/^#.*$/, '')
      while (!rest) {
        if (this.at >= this.rows.length) this.fail('a bracket is not closed')
        rest = this.rows[this.at++].trim().replace(/^#.*$/, '')
      }
      return rest[0]
    }
    const plain = (stop) => {
      const [text] = stop.exec(rest) ?? ['']
      rest = rest.slice(text.length)
      return text.trim()
    }
    const one = () => {
      const c = more()
      if (c === '[' || c === '{') {
        rest = rest.slice(1)
        const list = []
        const map = {}
        for (;;) {
          const next = more()
          if (next === (c === '[' ? ']' : '}')) {
            rest = rest.slice(1)
            return c === '[' ? list : map
          }
          if (next === ',') rest = rest.slice(1)
          else if (c === '[') list.push(one())
          else {
            const key = /^["']/.test(rest) ? one() : plain(/^[^:,}]+/)
            const has = more() === ':'
            if (has) rest = rest.slice(1)
            map[key] = has && !/[,}]/.test(more()) ? one() : null
          }
        }
      }
      if (c === '"' || c === "'") {
        const [text, after] = quoted(rest) ?? this.fail('a quote is not closed')
        rest = after
        return text
      }
      if (c === '*') return this.named(plain(/^[^,\]}\s]+/).slice(1))
      const text = plain(/^(?:\$\{\{.*?\}\}|[^,\]}#]|(?<=\S)#)+/)
      return text ? typed(text) : this.fail('this bracket cannot be read')
    }
    const value = one()
    if (bare(rest)) this.fail('something follows the closing bracket')
    return value
  }
}

export function parseYaml(text) {
  const reader = new Reader(text)
  const value = reader.block(0)
  if (reader.next() >= 0) reader.fail('it does not belong to what stands above')
  return value
}
