// each.js: what the readers of all languages share: running a pattern over a text, how far what begins on a line goes,
// and addresses put together from where a router stands and what it answers there.

// each runs over every match of a pattern: work(match, line).
export function each(text, lines, pattern, work) {
  for (const match of text.matchAll(pattern)) work(match, lines.at(match.index + (match[0].length - match[0].trimStart().length)))
}

// A file another program runs, named in a string.
export const NAMED = /(['"`])((?:[\w.-]+\/)*[\w-]+\.(?:py|sh|bash|rb|pl|ps1))\1/g

// address joins steps to one address: '/api', 'users/' and '' is /api/users.
export const address = (...steps) => `/${steps.join('/')}`.replace(/\/{2,}/g, '/').replace(/(.)\/$/, '$1')
// answers says a verb and where it is answered, as offers are written.
export const answers = (verb, ...steps) => `${/^(all|any)$/i.test(verb) ? 'ANY' : verb.toUpperCase()} ${address(...steps)}`

// extents tells how far what begins on a line goes, by how far the lines are set in: up to the next line that is set
// in no further, with the bracket or the word that closes it. It holds for every language and needs no understanding
// of what stands between, so also for code that is broken.
export function extents(text) {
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
        if (/^(\{|\)|\]|=>|->|:|where\b|then\b|throws\b)/.test(said)) {
          last = i + 1
          if (/^\{.*\}\s*;?$/.test(said)) break
          continue
        }
        if (/^#\s*(if|ifdef|ifndef|else|elif|endif|define|undef|pragma|region|endregion)\b/.test(said)) continue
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
