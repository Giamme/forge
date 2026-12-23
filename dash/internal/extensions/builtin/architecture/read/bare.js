// bare.js: a file's text with its comments blanked out, so that an import in a comment is not taken for one. What
// is left stands where it stood: a place in the bare text is the same place in the file. Strings stay, but for
// those that run over several lines, which hold text and not code.

export const blank = (text) => (text.includes('\n') ? text.replace(/[^\n]/g, ' ') : ' '.repeat(text.length))

// A string is matched too, so that what looks like a comment inside one is not taken for one.
const QUOTED = String.raw`"(?:\\.|[^"\\\n])*"|'(?:\\.|[^'\\\n])*'`
const COMMENTS = String.raw`\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)`
const KINDS = {
  slashes: new RegExp(String.raw`${QUOTED}|${'`'}(?:\\[\s\S]|[^${'`'}\\])*${'`'}|${COMMENTS}`, 'g'),
  // In Go a backslash in backticks is no more than that: `C:\`.
  go: new RegExp(String.raw`${QUOTED}|${'`'}[^${'`'}]*${'`'}|${COMMENTS}`, 'g'),
  // Java, Kotlin, C# and Swift write a long text between three marks.
  blocks: new RegExp(String.raw`"""[\s\S]*?(?:"""|$)|${QUOTED}|${COMMENTS}`, 'g'),
  // In Rust a single mark also begins a lifetime.
  rust: new RegExp(String.raw`r(#*)"[\s\S]*?(?:"\1|$)|"(?:\\[\s\S]|[^"\\])*"|'(?:\\[^\n']{1,10}|[^'\\\n])'|${COMMENTS}`, 'g'),
  hash: new RegExp(String.raw`"""[\s\S]*?(?:"""|$)|'''[\s\S]*?(?:'''|$)|${QUOTED}|#[^\n]*`, 'g'),
  shell: new RegExp(String.raw`"(?:\\[\s\S]|[^"\\])*"|'[^']*'|(?<=^|[\s;(])#[^\n]*`, 'gm'),
  dashes: new RegExp(String.raw`${QUOTED}|--[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|\{-[\s\S]*?(?:-\}|$)`, 'g'),
  markup: /<!--[\s\S]*?(?:-->|$)/g,
  // Each way to draw a page has marks of its own beside those of HTML: Rails, Laravel, Handlebars, Django, Twig and Java.
  views: /<!--[\s\S]*?(?:-->|$)|<%#[\s\S]*?(?:%>|$)|<%--[\s\S]*?(?:--%>|$)|\{\{!?--[\s\S]*?(?:--\}\}|$)|\{\{![^}]*\}\}|(?<!\{)\{#[\s\S]*?#\}|\{\{-?\s*\/\*[\s\S]*?\*\/\s*-?\}\}|\{%-?\s*comment\b[\s\S]*?endcomment\s*-?%\}|<#--[\s\S]*?(?:-->|$)/g,
  // Haml, Slim and Pug: such a line, and those under it that stand further in.
  indented: /^([ \t]*)(?:-#|\/)[^\n]*(?:\n\1[ \t]+[^\n]*|\n[ \t]*(?=\n))*/gm,
  // PHP has all of them.
  mixed: new RegExp(String.raw`${QUOTED}|#(?!\[)[^\n]*|${COMMENTS}`, 'g'),
}

const isComment = { slashes: /^\//, go: /^\//, blocks: /^\//, rust: /^\//, hash: /^#/, shell: /^#/, dashes: /^(--|\/\*|\{-)/, markup: /^</, views: /^[<{]/, indented: /^/, mixed: /^(\/|#)/ }

// found lists the comments and strings of a text, in order: {at, words, comment}.
export function* found(text, kind) {
  if (!KINDS[kind]) return
  for (const match of text.matchAll(KINDS[kind])) yield { at: match.index, words: match[0], comment: isComment[kind].test(match[0]) }
}

// With words those texts stay too, as they count when two states of a file are set beside each other. What Python and
// Elixir say of a thing in such a text is a comment all the same.
export function bare(text, kind, { words = false } = {}) {
  const comments = isComment[kind]
  if (!comments) return text
  return text.replace(KINDS[kind], (found, ...more) => {
    if (comments.test(found)) return blank(found)
    if (words) return kind === 'hash' && isAbout(text, more.at(-2), found) ? blank(found) : found
    // The words of a long text: a shell's strings hold its commands and stay.
    if (kind === 'shell' || !found.includes('\n')) return found
    // An address may be put together over some lines: `/orders/${id}${query({ ... })}`.
    const [head] = /^`(?:https?:\/|\$\{\w+\})?\/[^\s`]*/.exec(found) ?? ['']
    return head ? `${head}${blank(found.slice(head.length, -1))}\`` : blank(found)
  })
}

const isAbout = (text, at, found) => {
  const [, head] = /^("""|''')/.exec(found) ?? []
  const before = head && text.slice(Math.max(0, at - 400), at)
  if (!head) return false
  if (/@(?:module|type)?doc\s+$/.test(before)) return true
  // It stands by itself on its line, under the one that begins what it is about, or first in the file.
  const over = before.replace(/#[^\n"']*\n\s*$/, '').trimEnd()
  return /(?:^|\n)[^\S\n]*$/.test(before) && (over.endsWith(':') || (!over && at < 400))
}

// bareScript does the same for JavaScript where the code is read more closely: what a text in backticks fills in,
// `${price(order)}`, is code, however deep such texts stand in each other, and only its words are blanked out. A tag
// that takes such a text, html`...`, is left as what it is, a function that is called: html(...).
const TOKEN = /\/\/[^\n]*|\/\*[\s\S]*?(?:\*\/|$)|"(?:\\[\s\S]|[^"\\\n])*"|'(?:\\[\s\S]|[^'\\\n])*'|(?<=(?:^|[(,=:[!&|?{;\n]|=>|\breturn|\bcase)[ \t]*)\/(?![*/>])(?:\\.|\[(?:\\.|[^\]\\\n])*\]|[^/\\\n[])+\/[a-z]*|[`{}]/g
export function bareScript(text, { words: whole = false } = {}) {
  const hide = whole ? (some) => some : blank
  let out = ''
  let done = 0
  const deep = [] // for each text in backticks that is open: how many braces stand open in what it fills in
  const take = (to, how = (some) => some) => {
    out += how(text.slice(done, to))
    done = to
  }
  // words goes over the words of a text, to where it ends or fills something in, and answers where to read on.
  const words = (from) => {
    let i = from
    while (i < text.length && text[i] !== '`' && !(text[i] === '$' && text[i + 1] === '{')) i += text[i] === '\\' ? 2 : 1
    take(Math.min(i, text.length), hide)
    if (text[i] !== '`') {
      take(i + 2, hide)
      return i + 2
    }
    const { call } = deep.pop()
    out += call ? ')' : ' '
    done = i + 1
    return i + 1
  }
  TOKEN.lastIndex = 0
  for (let match = TOKEN.exec(text); match; match = TOKEN.exec(text)) {
    const [found] = match
    const { index } = match
    if (found === '`') {
      take(index)
      const call = /[\w$)>\]]$/.test(text.slice(Math.max(0, index - 1), index))
      out += call ? '(' : ' '
      done = index + 1
      deep.push({ call, braces: 0 })
      TOKEN.lastIndex = words(done)
    } else if (found === '{') deep.length && deep.at(-1).braces++
    else if (found === '}') {
      if (deep.length && deep.at(-1).braces-- === 0) {
        deep.at(-1).braces = 0
        take(index)
        take(index + 1, hide)
        TOKEN.lastIndex = words(done)
      }
    } else if (found.startsWith('//') || found.startsWith('/*')) {
      take(index)
      take(index + found.length, blank)
    } else if (found[0] === '/') {
      // What a pattern looks for is no code either.
      take(index + 1)
      take(index + found.length, hide)
    }
  }
  take(text.length)
  return out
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
