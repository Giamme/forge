// since.js: what is another on a page of a board than when it was taken from the app, in words for whoever changes the app
// (changes.js). imported/ has the page as it came, and its CSS.
import { pageChanges, rulesIn, turns } from './changes.js'
import { sheetsFor } from './links.js'

const isAddress = (value) => /url\(/.test(value) // another one from another file, that says the same
// inSheets says what is another in the rules of a page that stand in a sheet: a line for each, and the tokens by their names. A sheet
// has the rules of other pages too: what this one did not come with is no change of it, and neither is a custom property, for a page
// comes with those alone that it uses.
function inSheets(was, sheets) {
  const [before, after] = [rulesIn(was), rulesIn(sheets.join('\n'))]
  return [...after].flatMap(([name, says]) => {
    const had = before.get(name)
    if (!had) return []
    const kept = new Map([...says].filter(([one, value]) => (had.has(one) || !one.startsWith('--')) && !isAddress(value)))
    const lines = turns(new Map([...had].filter(([one]) => kept.has(one))), kept)
    return lines.length ? [/^(:root|html)$/.test(name) ? lines.join(', ') : `${name}: ${lines.join(', ')}`] : []
  })
}

// sinceOf says what is another on a page now than when it came, was being {html, css} as they were: a list of lines, none where all
// is as it was.
export function sinceOf(board, file, was) {
  const sheets = sheetsFor(board, file).filter(({ path }) => path !== null).map(({ text }) => text)
  return [...pageChanges(was.html, board.text(file) ?? ''), ...(was.css === null ? [] : inSheets(was.css, sheets))]
}

// cameAs is a page of a board as it was taken from the app, {html, css, path}, path being its file: null for one that nobody took.
export async function cameAs(board, file, id) {
  const read = (path) => Promise.resolve(board.readAside(path)).catch(() => null)
  const about = await read('imported/about.json')
  let base = null
  try {
    base = JSON.parse(about ?? '{}').pages?.[file]?.base
  } catch {
    // Written by somebody else, it may be no JSON: the names of the pages say it as well.
  }
  for (const name of new Set([base, id, file.slice(file.lastIndexOf('/') + 1).replace(/\.html$/, '')].filter((one) => typeof one === 'string' && one))) {
    const html = await read(`imported/${name}.html`)
    if (html !== null) return { html, css: await read(`imported/${name}.css`), path: `imported/${name}.html` }
  }
  return null
}
