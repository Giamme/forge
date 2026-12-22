// papers.js: what a project's own papers say in plain words: the first sentence of a README, and what a README, an
// ARCHITECTURE.md or the notes for an AI say of the folders and files they name, in a list, a table, under a heading or
// beside a drawn tree.

const LONG = 300 // letters of what is said of one thing
const MOST = 400 // things one paper says something of

// A program or a style in a paper says nothing of the project.
const CODE = /<(script|style)\b[^>]*>[\s\S]*?(?:<\/\1>|$)/gi
// plain takes the marks out of a piece of Markdown; what stands in code marks stays as it is.
const plain = (text) =>
  text
    .replace(/!\[[^\]]*\](\([^)]*\)|\[[^\]]*\])/g, '')
    .replace(/\[([^\]]*)\](\([^)]*\)|\[[^\]]*\])/g, '$1')
    .split(/(`[^`]*`)/)
    .map((piece, i) => (i % 2 ? piece.slice(1, -1) : piece.replace(/\*\*|__|`/g, '').replace(CODE, ' ').replace(/<\/?\w[^>]*>/g, ' ')))
    .join('')
    .replace(/\s+/g, ' ')
    .trim()
// first is the first sentence of a text, or all of it where that is short.
function first(text) {
  const said = /^.{20,280}?[.!?](?=\s|$)/.exec(text)?.[0] ?? text
  return said.length > LONG ? `${said.slice(0, LONG - 3)}...` : said
}

// readme is the first thing a README says in plain words.
export function readme(text) {
  const clean = text
    .replace(/<!--[\s\S]*?-->/g, '')
    .replace(/^(```|~~~)[\s\S]*?^\1/gm, '')
    .replace(CODE, ' ')
    .replace(/<\/?\w[^>]*>/g, ' ')
  for (const block of clean.split(/\n\s*\n/)) {
    const said = block
      .replace(/!\[[^\]]*\](\([^)]*\)|\[[^\]]*\])/g, '')
      .replace(/\[([^\]]*)\](\([^)]*\)|\[[^\]]*\])/g, '$1')
      .replace(/^\s*(=+|-{3,}|\*{3,})\s*$/gm, '')
      .replace(/^\s*#{1,6}\s.*$/gm, '')
      .trim()
    if (!said || /^([-*+]\s|[>|]|\d+\.\s)/.test(said) || said.split(/\s+/).length < 4) continue
    return first(plain(said))
  }
  return ''
}

const PATH = String.raw`\.?/?[\w.@()[\]-]+(?:/[\w.@()[\]-]+)*/?`
const ONLY = new RegExp(`^${PATH}$`)
const ROW = new RegExp(String.raw`^(${PATH})\s*(?::|–|—|-|=)\s+(\S.*)$`)
const ITEM = /^\s*(?:[-*+]|\d+[.)])\s+/
// In a drawn tree the branches stand before a name, and what it is for after a sign or a wide space.
const BRANCH = new RegExp(String.raw`^([\s│├└─┬|\`+-]*)(${PATH})(?:\s+(?:#+|//|<?--?>?|—|–|←|:|=)\s*(\S.*?)|\s{2,}(\S.*?))?\s*$`)

// A single word may be anything: it counts where it is set off as a name, and is not a kind of commit, of which the
// rules of many projects have a list.
const COMMITS = /^(feat|fix|docs?|style|refactor|perf|tests?|build|ci|chore|revert|deps)$/i
const sure = (name, row) => /\/|\.\w{1,6}$/.test(name) || /^\W*\[/.test(row) || (/^(\*\*|__|`)/.test(row) && !COMMITS.test(name))
const clean = (name) => name.replace(/^\.?\/+|\/+$/g, '')
const told = (text) => first(text).replace(/^[a-z]+(?=[\s,])/, (word) => word[0].toUpperCase() + word.slice(1))

// listed answers {path: [line, text]} for the folders and files a paper names: the paths as they stand there. Whether
// there is such a one, who asks has to see.
export function listed(text) {
  const out = {}
  let count = 0
  const say = (name, line, words) => {
    const [path, said] = [clean(name), told(words)]
    if (!path || !/\w/.test(path) || said.split(' ').length < 2 || path in out || count >= MOST) return
    out[path] = [line, said]
    count++
  }
  const lines = text.split(/\r?\n/)
  let fence = ''
  let tree = []
  let beside = null // what stands beside a name in a tree, and goes on under it
  const drawn = () => {
    if (beside) say(beside.path, beside.line, beside.words.replaceAll('`', '').replace(/\s+/g, ' ').trim())
    beside = null
  }
  let under = null // the folder a heading names, until its first words come
  for (let i = 0; i < lines.length; i++) {
    const line = lines[i]
    const mark = /^\s*(```|~~~)/.exec(line)?.[1]
    if (mark && (!fence || fence === mark)) {
      drawn()
      fence = fence ? '' : mark
      tree = []
      continue
    }
    if (fence) {
      if (beside && /^[\s│|]*[#/]*\s*/.exec(line)[0].length >= beside.at && line.trim()) {
        beside.words += ` ${line.replace(/^[\s│|]*[#/]*\s*/, '')}`
        continue
      }
      drawn()
      const [, before, name, one, two] = BRANCH.exec(line) ?? []
      if (!name) continue
      while (tree.length && tree.at(-1).at >= before.length) tree.pop()
      tree.push({ at: before.length, name: clean(name) })
      const words = one ?? two
      if (words) beside = { path: tree.map((folder) => folder.name).join('/'), line: i + 1, words, at: line.lastIndexOf(words) }
      continue
    }
    if (!line.trim()) continue
    const heading = /^#{1,6}\s+(.*?)[\s#]*$/.exec(line)
    if (heading) {
      const name = plain(heading[1])
      under = ONLY.test(name) && sure(name, heading[1]) ? { name, line: i + 1 } : null
      continue
    }
    if (/^\s*\|/.test(line)) {
      const [, name = '', words = ''] = line.split(/(?<!\\)\|/).map((cell) => cell.trim())
      if (ONLY.test(plain(name)) && sure(plain(name), name)) say(plain(name), i + 1, plain(words))
      continue
    }
    // What an item or a paragraph says goes on over the lines after it.
    const item = ITEM.exec(line)?.[0]
    const from = i
    let words = line.slice(item?.length ?? 0)
    while (i + 1 < lines.length && lines[i + 1].trim() && !ITEM.test(lines[i + 1]) && !/^\s*(#{1,6}\s|\||```|~~~)/.test(lines[i + 1])) words += ` ${lines[++i].trim()}`
    if (item !== undefined) {
      const [, name, rest] = ROW.exec(plain(words)) ?? []
      if (name && sure(name, words)) say(name, from + 1, rest)
    } else if (under) say(under.name, under.line, plain(words))
    under = null
  }
  drawn()
  return out
}
