// bare.js: a file's text with its comments blanked out, so that an import in a comment is not taken for one. What
// is left stands where it stood: a place in the bare text is the same place in the file. Strings stay, but for
// those that run over several lines, which hold text and not code.

const blank = (text) => text.replace(/[^\n]/g, ' ')

// A string is matched too, so that what looks like a comment inside one is not taken for one.
const QUOTED = String.raw`"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'`
const COMMENTS = String.raw`\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)`
const KINDS = {
  slashes: new RegExp(String.raw`${QUOTED}|${'`'}(?:\\[\s\S]|[^${'`'}\\])*${'`'}|${COMMENTS}`, 'g'),
  // Java, Kotlin, C# and Swift write a long text between three marks.
  blocks: new RegExp(String.raw`"""[\s\S]*?(?:"""|$)|${QUOTED}|${COMMENTS}`, 'g'),
  // In Rust a single mark also begins a lifetime.
  rust: new RegExp(String.raw`r(#*)"[\s\S]*?(?:"\1|$)|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[^\n']{1,10}|[^'\\\n])'|${COMMENTS}`, 'g'),
  hash: new RegExp(String.raw`"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|${QUOTED}|#[^\n]*`, 'g'),
  shell: new RegExp(String.raw`"(?:\\[\s\S]|[^"\\])*"|'[^']*'|(?<=^|[\s;(])#[^\n]*`, 'gm'),
  dashes: new RegExp(String.raw`${QUOTED}|--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|\{-[\s\S]*?(?:-\}|$)`, 'g'),
  markup: /<!--[\s\S]*?(?:-->|$)/g,
  // PHP has all of them.
  mixed: new RegExp(String.raw`${QUOTED}|#(?!\[)[^\n]*|${COMMENTS}`, 'g'),
}

const isComment = { slashes: /^\//, blocks: /^\//, rust: /^\//, hash: /^#/, shell: /^#/, dashes: /^(--|\/\*|\{-)/, markup: /^</, mixed: /^(\/|#)/ }

// found lists the comments and strings of a text, in order: {at, words, comment}.
export function* found(text, kind) {
  if (!KINDS[kind]) return
  for (const match of text.matchAll(KINDS[kind])) yield { at: match.index, words: match[0], comment: isComment[kind].test(match[0]) }
}

export function bare(text, kind) {
  const comments = isComment[kind]
  if (!comments) return text
  return text.replace(KINDS[kind], (found) => {
    if (comments.test(found)) return blank(found)
    // The words of a long text: a shell's strings hold its commands and stay.
    return kind !== 'shell' && found.includes('\n') ? blank(found) : found
  })
}

// linesOf answers which line of a text a place is on, for places asked in any order.
export function linesOf(text) {
  const starts = [0]
  for (let at = text.indexOf('\n'); at >= 0; at = text.indexOf('\n', at + 1)) starts.push(at + 1)
  return {
    count: text === '' ? 0 : starts.length - (text.endsWith('\n') ? 1 : 0),
    at(place) {
      let low = 0
      let high = starts.length - 1
      while (low < high) {
        const middle = (low + high + 1) >> 1
        if (starts[middle] <= place) low = middle
        else high = middle - 1
      }
      return low + 1
    },
  }
}
