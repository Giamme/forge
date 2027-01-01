// lines.js: a text on its way into a file that is there already: it keeps the line ends of that file, and its first mark.

// asIn gives a text the line ends that a file has, and one line end after its last words.
export function asIn(file, text) {
  const own = `${text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').trimEnd()}\n`
  return (file?.startsWith('\ufeff') ? '\ufeff' : '') + (/\r\n/.test(file ?? '') ? own.replace(/\n/g, '\r\n') : own)
}

// rawOf are the lines of a file with their ends.
export const rawOf = (text) => text.match(/[^\r\n]*(?:\r\n|\r|\n)|[^\r\n]+$/g) ?? []
// whole puts such lines together: each that has others after it ends, as the file ends its lines.
export const whole = (raw, eol) => raw.map((line, i) => (i < raw.length - 1 && !/[\r\n]$/.test(line) ? line + eol : line)).join('')
export const eolOf = (file) => (/\r\n/.test(file) ? '\r\n' : '\n')

// spared is a text on its way into a file of which it changes one place: the lines before that and after it stay as they are, to
// the byte, also where they end in one way and another.
export function spared(file, text) {
  if (!file.trim()) return asIn(null, text)
  const raw = rawOf(file)
  const was = raw.map((line) => line.replace(/^\ufeff|[\r\n]+$/g, ''))
  const own = text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').replace(/\n$/, '').split('\n')
  const most = Math.min(was.length, own.length)
  let top = 0
  while (top < most && was[top] === own[top]) top++
  let foot = 0
  while (foot < most - top && was.at(-1 - foot) === own.at(-1 - foot)) foot++
  const eol = eolOf(file)
  const now = whole([...raw.slice(0, top), ...own.slice(top, own.length - foot).map((line) => line + eol), ...raw.slice(raw.length - foot)], eol)
  return file.startsWith('\ufeff') && !now.startsWith('\ufeff') ? `\ufeff${now}` : now
}

// laid puts some lines in the place of others, from the line n to another, both counted from 1, with one empty line around
// them. Lines that end before they begin are a place between two.
export function laid(lines, from, to, own) {
  const before = lines.slice(0, from - 1)
  const after = lines.slice(to)
  while (before.length && !before.at(-1).trim()) before.pop()
  while (after.length && !after[0].trim()) after.shift()
  return [before, own, after].filter(({ length }) => length).flatMap((part, i) => (i ? ['', ...part] : part))
}
