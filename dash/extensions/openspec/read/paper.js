// paper.js: a Markdown file of OpenSpec's as lines: which of them are code, and where its headings are. OpenSpec reads its
// files line by line and not as a page draws them. This does it the same way, so that both see the same in a file.

// linesOf are the lines of a text, however they end. Line n of the file is the one at n - 1.
export const linesOf = (text) => text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').split('\n')

// bare is the text of a heading without the marks that may close it: "Purpose" of "## Purpose ##".
export const bare = (title) => title.replace(/[ \t]+#+[ \t]*$/, '').trim()

// codeIn says of each line whether it is in a block of code, or one of its fences.
export function codeIn(lines) {
  let fence = ''
  return lines.map((line) => {
    if (fence) {
      if (/^\s*(`{3,}|~{3,})\s*$/.exec(line)?.[1].startsWith(fence)) fence = ''
      return true
    }
    const [, marks = '', rest] = /^\s*(`{3,}|~{3,})(.*)/.exec(line) ?? []
    if (marks && !(marks[0] === '`' && rest.includes('`'))) fence = marks
    return !!fence
  })
}

// paperOf is a file as this extension reads it: its lines, which of them are code, and its headings, each with the line it
// is on and the last one that belongs to it: {depth, title, line, end}.
export function paperOf(text) {
  const lines = linesOf(text)
  const code = codeIn(lines)
  const heads = []
  lines.forEach((line, i) => {
    const [, marks, title] = (!code[i] && /^(#{1,6})\s+(.+)$/.exec(line)) || []
    if (marks) heads.push({ depth: marks.length, title: bare(title), line: i + 1, end: lines.length })
  })
  const open = []
  for (const one of heads) {
    while (open.length && open.at(-1).depth >= one.depth) open.pop().end = one.line - 1
    open.push(one)
  }
  return { lines, code, heads }
}

// between is the text from one line to another, both in it, without empty ones around it.
export const between = ({ lines }, from, to) => lines.slice(from - 1, to).join('\n').replace(/^(?:[ \t]*\n)+/, '').trimEnd()

// partOf is what stands under the first heading of a name, or '' where there is none.
export function partOf(paper, name) {
  const head = paper.heads.find(({ title }) => title.toLowerCase() === name)
  return head ? between(paper, head.line + 1, head.end) : ''
}
