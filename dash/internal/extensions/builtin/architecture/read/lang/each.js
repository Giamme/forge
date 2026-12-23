// each.js: what the readers of all languages share: running a pattern over a text, how far what begins on a line goes,
// and addresses put together from where a router stands and what it answers there.

// each runs over every match of a pattern: work(match, line). hint is a simpler one that fits wherever the pattern
// does: most files have neither, and that is quickly seen.
export function each(text, lines, pattern, work, hint = null) {
  if (hint && !hint.test(text)) return
  for (const match of text.matchAll(pattern)) work(match, lines.at(match.index + (match[0].length - match[0].trimStart().length)))
}

// A file another program runs, named in a string.
export const NAMED = /(['"`])((?:[\w.-]+\/)*[\w-]+\.(?:py|sh|bash|rb|pl|ps1))\1/g

// address joins steps to one address: '/api', 'users/' and '' is /api/users.
export const address = (...steps) => `/${steps.join('/')}`.replace(/\/{2,}/g, '/').replace(/(.)\/$/, '$1')
// answers says a verb and where it is answered, as offers are written.
export const answers = (verb, ...steps) => `${/^(all|any)$/i.test(verb) ? 'ANY' : verb.toUpperCase()} ${address(...steps)}`

// closing is where the bracket that opens at a place is closed, -1 when it is not. What stands in quotes does not count.
export function closing(text, from, most = 4000) {
  const ends = { '(': ')', '{': '}', '[': ']' }
  const open = []
  for (let i = from; i < Math.min(text.length, from + most); i++) {
    const c = text[i]
    if (c === '"' || c === "'" || c === '`') {
      const end = text.indexOf(c, i + 1)
      // A quote that is not closed on its line is none: an apostrophe, or a lifetime.
      if (end > 0 && !text.slice(i, end).includes('\n')) i = end
    } else if (ends[c]) open.push(ends[c])
    else if (c === open.at(-1)) {
      open.pop()
      if (!open.length) return i
    }
  }
  return -1
}

// pieces are the places between the commas of a list, but for those of the lists in it: [[from, to]]; null where a bracket
// in it is not closed.
export function pieces(text, from, to) {
  const out = []
  let start = from
  for (let i = from; i < to; i++) {
    if (text[i] === '"' || text[i] === "'") {
      const end = text.indexOf(text[i], i + 1)
      if (end > 0 && end < to && !text.slice(i, end).includes('\n')) i = end
    } else if ('({['.includes(text[i])) {
      const end = closing(text, i, to - i + 1)
      if (end < 0) return null
      i = end
    } else if (text[i] === ',') {
      out.push([start, i])
      start = i + 1
    }
  }
  return [...out, [start, to]].filter(([a, b]) => text.slice(a, b).trim())
}

// bodyOf is where the body begins of what is called with the brackets at a place, -1 when it has none: in C a line that
// only tells that there is such a function looks the same.
export function bodyOf(text, from) {
  let set = false // after a colon a maker sets its fields: a(1), b(2)
  for (let i = closing(text, from) + 1; i > 0 && i < Math.min(text.length, from + 4000); i++) {
    const c = text[i]
    if (c === '{') return i
    if (c === ':') set = true
    if (c === '(' && (i = closing(text, i)) < 0) return -1
    if (set || !/[\w;=),#]/.test(text[i]) || c === '(') continue
    const [word] = /^\w*/.exec(text.slice(i, i + 40))
    if (!/^(const|noexcept|override|final|volatile|throw|requires|__\w+)$/.test(word)) return -1
    i += word.length - 1
  }
  return -1
}
// extents tells how far what begins on a line goes, by how far the lines are set in: up to the next line that is set
// in no further, with the bracket or the word that closes it. It holds for every language and needs no understanding
// of what stands between, so also for code that is broken. labels: a language whose labels, such as done: or public:,
// stand further out than what they belong to.
export function extents(text, { labels = false } = {}) {
  const all = text.split('\n')
  const deep = (line) => {
    const at = line.search(/\S/)
    return at < 0 ? Infinity : line.slice(0, at).replaceAll('\t', '    ').length
  }
  const ins = all.map(deep)
  return {
    lines: all,
    deep: (line) => ins[line - 1] ?? Infinity,
    // end is the last line of what begins on one, both counted from 1.
    end(line) {
      const base = ins[line - 1]
      let last = line
      for (let i = line; i < all.length; i++) {
        if (ins[i] === Infinity) continue
        if (ins[i] > base) {
          last = i + 1
          continue
        }
        const said = all[i].trimStart()
        if (ins[i] < base) break
        // What only goes on with the first line: the end of its words in brackets, or the brace it opens.
        if (/^(\{|\)|\]|=>|->|:|where\b|then\b|throws\b)|^\}.*[{([<|&=]\s*$|^\}?>/.test(said)) {
          last = i + 1
          if (/^\{.*\}\s*;?$/.test(said)) break
          continue
        }
        if (/^#\s*(if|ifdef|ifndef|else|elif|endif|define|undef|pragma|region|endregion)\b/.test(said) || (labels && /^\w+(\s+\w+)?\s*:(?!:)\s*$/.test(said))) continue
        if (/^(\}|end\b)/.test(said)) last = i + 1
        break
      }
      return last
    },
  }
}

// under tells what stands before an address on a line: each opener is the line where a prefix begins to hold and the
// prefix; it holds to the end of what that line opens.
export function under(text, openers) {
  if (!openers.length) return () => ''
  const { end } = extents(text)
  const all = openers.map(([line, prefix]) => ({ line, last: end(line), prefix }))
  return (line) =>
    all
      .filter((one) => line > one.line && line <= one.last)
      .map((one) => one.prefix)
      .join('/')
}
