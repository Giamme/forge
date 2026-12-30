// yaml.js: as much of YAML as the front matter of a DESIGN.md is written in (designmd.js): maps in maps by their indent, lists, texts
// with quotes and without, and what stands in brackets on one line. Each value knows where it stands, so that it can be changed there.

const KEY = /^("(?:\\.|[^"\\])*"|'(?:''|[^'])*'|[^\s#:"'[\]{},-][^:#]*?|-[^\s:][^:#]*?)\s*:(?=\s|$)/
const ESCAPES = { n: '\n', t: '\t', r: '\r', 0: '\0' }
const unquoted = (word) => {
  if (word.startsWith('"')) return word.slice(1, -1).replace(/\\(u[\da-f]{4}|x[\da-f]{2}|[\s\S])/gi, (_, one) => (/^[ux]./i.test(one) ? String.fromCharCode(parseInt(one.slice(1), 16)) : (ESCAPES[one] ?? one)))
  if (word.startsWith("'")) return word.slice(1, -1).replace(/''/g, "'")
  return word.trim()
}
const QUOTED = /^(?:"(?:\\.|[^"\\])*"|'(?:''|[^'])*')/

class Yaml {
  constructor(text, from, to) {
    this.text = text
    this.lines = []
    for (let start = from; start < to; ) {
      const found = text.indexOf('\n', start)
      const end = found < 0 || found > to ? to : found
      const line = text.slice(start, end).replace(/\r$/, '')
      if (/^\s*\t/.test(line)) this.fail(start, 'a tab stands where spaces have to')
      if (line.trim() && !/^\s*#/.test(line)) this.lines.push({ start, at: start + /^ */.exec(line)[0].length, indent: /^ */.exec(line)[0].length, end: start + line.length })
      start = end + 1
    }
    this.i = 0
  }
  fail(at, why) {
    throw new Error(`Line ${this.text.slice(0, at).split('\n').length} does not read: ${why}`)
  }

  // block is what stands below with an indent of its own: a map or a list.
  block(indent) {
    const line = this.lines[this.i]
    return /^-(\s|$)/.test(this.text.slice(line.at, line.end)) ? this.list(indent) : this.map(indent)
  }
  map(indent) {
    const node = { kind: 'map', entries: [], indent, start: this.lines[this.i].start, end: 0 }
    for (let line = this.lines[this.i]; line?.indent === indent; line = this.lines[this.i]) {
      const words = this.text.slice(line.at, line.end)
      const key = KEY.exec(words)
      if (!key) this.fail(line.at, `${words.slice(0, 40)} is no key with a value`)
      const name = unquoted(key[1])
      if (node.entries.some((one) => one.key === name)) this.fail(line.at, `${name} stands there twice`)
      this.i++
      const value = this.value(line.at + key[0].length, line, indent)
      node.entries.push({ key: name, value, start: line.start, end: this.lines[this.i - 1].end })
    }
    if (this.lines[this.i]?.indent > indent) this.fail(this.lines[this.i].at, 'it stands too far in')
    node.end = this.lines[this.i - 1].end
    return node
  }
  list(indent) {
    const node = { kind: 'list', items: [], start: this.lines[this.i].start, end: 0 }
    for (let line = this.lines[this.i]; line?.indent === indent && /^-(\s|$)/.test(this.text.slice(line.at, line.end)); line = this.lines[this.i]) {
      const inner = line.at + /^-\s*/.exec(this.text.slice(line.at, line.end))[0].length
      if (KEY.test(this.text.slice(inner, line.end))) {
        // A map may begin right behind the dash.
        Object.assign(line, { at: inner, indent: inner - line.start })
        node.items.push(this.map(line.indent))
      } else {
        this.i++
        node.items.push(this.value(inner, line, indent))
      }
    }
    node.end = this.lines[this.i - 1].end
    return node
  }

  // value is what stands behind a key, on its line or below it.
  value(from, line, indent) {
    const at = from + /^\s*/.exec(this.text.slice(from, line.end))[0].length
    const words = this.text.slice(at, line.end)
    const next = this.lines[this.i]
    if (!words || words.startsWith('#')) {
      const isBelow = next && (next.indent > indent || (next.indent === indent && /^-(\s|$)/.test(this.text.slice(next.at, next.end))))
      return isBelow ? this.block(next.indent) : { kind: 'text', value: '', start: at, end: at, quote: '' }
    }
    if (/^[|>][+-]?\d*\s*(#.*)?$/.test(words)) {
      const start = this.i
      while (this.lines[this.i]?.indent > indent) this.i++
      const all = this.lines.slice(start, this.i)
      const least = Math.min(...all.map((one) => one.indent))
      return { kind: 'text', value: all.map((one) => this.text.slice(one.start + least, one.end)).join(words.startsWith('|') ? '\n' : ' '), start: at, end: all.at(-1)?.end ?? line.end, quote: words[0] }
    }
    if (/^[[{]/.test(words)) {
      const { node, end } = this.flow(at, line.end)
      return { ...node, start: at, end }
    }
    const quoted = QUOTED.exec(words)
    if (quoted) return { kind: 'text', value: unquoted(quoted[0]), start: at, end: at + quoted[0].length, quote: quoted[0][0] }
    if (/^["']/.test(words)) this.fail(at, 'a text has no end')
    const plain = words.replace(/\s+#.*$/, '').trimEnd()
    // A plain text goes on in lines that stand further in.
    let end = at + plain.length
    let value = plain
    while (this.lines[this.i]?.indent > indent && plain === words.trimEnd()) {
      const more = this.lines[this.i++]
      value += ` ${this.text.slice(more.at, more.end).trim()}`
      ;({ end } = more)
    }
    return { kind: 'text', value, start: at, end, quote: '' }
  }

  // flow is a list or a map in brackets, on one line.
  flow(from, to) {
    let at = from
    const { text } = this
    const space = () => {
      while (at < to && /\s/.test(text[at])) at++
    }
    const one = () => {
      space()
      const start = at
      if (text[at] === '[' || text[at] === '{') {
        const isMap = text[at++] === '{'
        const node = isMap ? { kind: 'map', entries: [], start } : { kind: 'list', items: [], start }
        for (space(); at < to && !/[\]}]/.test(text[at]); space()) {
          if (isMap) {
            const key = KEY.exec(text.slice(at, to))
            if (!key) this.fail(at, 'something in brackets has no key')
            at += key[0].length
            node.entries.push({ key: unquoted(key[1]), value: one(), start: at, end: at })
          } else node.items.push(one())
          space()
          if (text[at] === ',') at++
        }
        if (at >= to) this.fail(from, 'a bracket has no end')
        at++
        return { ...node, end: at }
      }
      const word = QUOTED.exec(text.slice(at, to))?.[0] ?? /^[^,\]}]*/.exec(text.slice(at, to))[0]
      at += word.length
      return { kind: 'text', value: unquoted(word), start, end: start + word.trimEnd().length, quote: /^["']/.test(word) ? word[0] : '' }
    }
    return { node: one(), end: at }
  }
}

// readYaml gives the map that a part of a text is: {kind: map, entries: [{key, value, start, end}]}, a value being such a map, a
// {kind: list, items}, or a {kind: text, value, start, end, quote}. It throws where it does not read.
export function readYaml(text, from = 0, to = text.length) {
  const yaml = new Yaml(text, from, to)
  if (!yaml.lines.length) return { kind: 'map', entries: [], indent: 0, start: from, end: from }
  const node = yaml.block(yaml.lines[0].indent)
  if (yaml.i < yaml.lines.length) yaml.fail(yaml.lines[yaml.i].at, 'it stands at no indent of the others')
  return node
}

export const entryOf = (node, key) => (node?.kind === 'map' ? (node.entries.find((one) => one.key === key)?.value ?? null) : null)
export const textIn = (node, key) => {
  const value = entryOf(node, key)
  return value?.kind === 'text' ? value.value : null
}

// asText writes a value so that YAML reads it as that text, in the quotes it had.
export function asText(value, quote = '') {
  const text = String(value)
  if (quote === "'") return `'${text.replace(/'/g, "''")}'`
  const isPlain = /^[A-Za-z0-9_./(+-]/.test(text) && !/: |:$| #|^[-?:] |\n/.test(text) && !/^(true|false|null|yes|no|on|off|~)$/i.test(text) && text.trim() === text
  if (!quote && isPlain) return text
  return `"${text.replace(/[\\"]/g, '\\$&').replace(/\n/g, '\\n')}"`
}
