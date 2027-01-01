// line.js: the lines that a terminal gets typed in, for the person to send: with their own git, in their own files. They
// have to do in a shell of Windows as in any other, so two commands stand behind each other with a semicolon.

const MOST = 1000 // letters of a line that the app types

const SAFE = /^[\w./@:+=,-]+$/
const typed = (word) => (SAFE.test(word) ? word : /["$`\\!%\n]/.test(word) ? null : `"${word}"`)
// said is a text that can stand between double quotes in any shell.
const said = (text) => text.replace(/["$`\\!%]+/g, '').replace(/\s+/g, ' ').trim()

// heapsOf puts the files of openspec/ that are not committed together by what they belong to: a change, one of the archive,
// or a spec.
export const heapsOf = (left) => [...new Set([...left].map((path) => /^changes\/archive\/[^/]+|^changes\/[^/]+|^specs\/.+(?=\/[^/]+$)|^[^/]+/.exec(path)[0]))].sort()

// commitLine commits some of them with a message, or has git say what there is, where a name does not fit into a line.
export function commitLine(left, message) {
  const paths = heapsOf(left).map((heap) => typed(`openspec/${heap}`))
  const line = `git add -- ${paths.join(' ')}; git commit -m "${said(message)}" -- ${paths.join(' ')}`
  if (paths.length && !paths.includes(null) && line.length <= MOST) return line
  const all = `git add -- openspec; git commit -m "${said(message)}" -- openspec`
  return paths.length && all.length <= MOST ? all : 'git status openspec'
}

export const switchLine = (branch) => (typed(branch) ? `git switch ${typed(branch)}` : 'git branch')
