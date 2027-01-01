// lines.js: a text on its way into a file that is there already: it keeps the line ends of that file, and its first mark.

// asIn gives a text the line ends that a file has, and one line end after its last words.
export function asIn(file, text) {
  const own = `${text.replace(/^\ufeff/, '').replace(/\r\n?/g, '\n').trimEnd()}\n`
  return (file?.startsWith('\ufeff') ? '\ufeff' : '') + (/\r\n/.test(file ?? '') ? own.replace(/\n/g, '\r\n') : own)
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
