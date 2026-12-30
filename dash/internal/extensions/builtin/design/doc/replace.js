// replace.js: some words said another way wherever they stand on a board: in what its frames and components say, in the
// titles of their pages, and in the hints, labels and descriptions that the canvas does not show. What the design system says
// is said to all of the project's boards, and stays.
import { isShared } from './board.js'
import { isLocked } from './edit.js'
import { setAttr, walk } from './markup.js'
import { squeeze, typed } from './text.js'

const SAYS = /^(placeholder|alt|title|aria-label|aria-description)$/
const PAGE = /^(frames|components)\/.*\.html$/

const isUp = (letter) => letter !== letter.toLowerCase()

// like has words begin as those do in whose place they come: with a capital where these have one that was not asked for,
// and in capitals where all of these are.
function like(found, asked, words) {
  if (found === asked || !words) return words
  if (found.length > 1 && found === found.toUpperCase() && isUp(found) && asked !== asked.toUpperCase()) return words.toUpperCase()
  const [first] = words
  return (isUp(found[0]) ? first.toUpperCase() : isUp(asked[0]) ? first.toLowerCase() : first) + words.slice(first.length)
}

// wordsOn finds some words on a board, in any letters, where a word begins: "tea" is in "Teas", and not in "steam". It
// answers {n, locked, files}: how often they stand there, how many of them are locked and stay, and what says words
// instead: [{file, n, edits}].
export function wordsOn(board, asked, words = asked) {
  const wanted = asked.trim().replace(/\s+/g, ' ')
  const all = { n: 0, locked: 0, files: [] }
  if (!wanted) return all
  const finder = new RegExp(`${/^[\p{L}\p{N}]/u.test(wanted) ? '(?<![\\p{L}\\p{N}])' : ''}${wanted.replace(/[\\^$.*+?()[\]{}|/-]/g, '\\$&')}`, 'giu')
  for (const file of [...board.texts.keys()].filter((path) => PAGE.test(path) && !isShared(path)).sort()) {
    const { text, root } = board.page(file)
    const one = { file, n: 0, edits: [] }
    const take = (node, said, edit) => {
      const found = [...said.matchAll(finder)]
      if (!found.length) return
      if (isLocked(node)) all.locked += found.length
      else {
        one.n += found.length
        one.edits.push(...edit(found))
      }
    }
    for (const node of walk(root)) {
      if (node.type === 'text' && (!node.raw || node.parent.tag === 'title')) {
        const { said, at } = squeeze(text.slice(node.start, node.end))
        take(node.parent, said, (found) => found.map(({ 0: was, index }) => ({ start: node.start + at[index], end: node.start + at[index + was.length], text: typed(like(was, wanted, words)) })))
      }
      for (const { name, value } of node.type === 'element' ? node.attrs : []) {
        if (SAYS.test(name) && value) take(node, value, () => setAttr(text, node, name, value.replace(finder, (was) => like(was, wanted, words))))
      }
    }
    if (!one.n) continue
    all.n += one.n
    all.files.push(one)
  }
  return all
}

// replaceWords has a draft say words instead of others, and answers what wordsOn does.
export function replaceWords(draft, asked, words, { only = null } = {}) {
  const found = wordsOn(draft.board, asked, words)
  const files = only ? found.files.filter(({ file }) => only.includes(file)) : found.files
  for (const { file, edits } of files) draft.edit(file, edits)
  return { ...found, files, n: files.reduce((sum, { n }) => sum + n, 0) }
}
