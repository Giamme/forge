// starters.js: what a board can start with instead of an empty frame, or be given later: screens of a common kind, and a whole
// board to look around in. They are files in ../starter: plain pages that name nothing but the starter's tokens, so that they
// look as the board does that takes them.
import { inHtml, leads } from './addresses.js'
import { bring } from './abroad.js'
import { at, Draft } from './board.js'
import { addFrame, GAP, spotFor } from './edit.js'
import { suiting } from './suits.js'
import { namesIn, tokensIn, tokensOf } from './tokens.js'

const here = import.meta.url
const text = async (name) => {
  const answer = await fetch(new URL(`../starter/${name}`, here))
  if (answer.ok === false) throw new Error(`${name} of the starting points does not load`)
  return answer.text()
}

// lower is a title within a sentence.
export const lower = (title) => title.replace(/^./, (letter) => letter.toLowerCase())

// points are the starting points: {id, title, about, frames: [{title, file, width, height}]}.
let read = null
export const points = () => (read ??= text('points/points.json').then(JSON.parse, (error) => ((read = null), Promise.reject(error))))

// pointOf is one with its pages and the starter's tokens, as addPoint takes it.
export async function pointOf(id) {
  const point = (await points()).find((one) => one.id === id)
  if (!point) throw new Error(`There is no starting point ${id}`)
  const files = [...new Set(point.frames.map(({ file }) => file))]
  const [tokens, ...pages] = await Promise.all([text('tokens.css'), ...files.map((file) => text(`points/${file}`))])
  return { ...point, tokens, pages: new Map(files.map((file, i) => [file, pages[i]])) }
}

const STYLE = /<style>[\s\S]*?<\/style>/
const BODY = /<body>[\s\S]*<\/body>/

// addPoint puts the frames of one on a board, in a row where there is room, and answers their ids. Each page links the sheets
// that a new page here links. They say the board's own tokens, also where those have other names (suits.js), and one that the board
// has not comes along; a page that leads to a screen that does not leads nowhere.
export function addPoint(draft, { frames, pages, tokens }, { beside = null } = {}) {
  const size = { width: frames.reduce((sum, { width }) => sum + width + GAP, -GAP), height: Math.max(...frames.map(({ height }) => height)) }
  let { x, y } = spotFor(draft, size, beside)
  const files = new Map() // a page of the starting point -> the one here
  const ids = frames.map(({ title, file, width, height }) => {
    const id = addFrame(draft, { title, width, height, x, y, ...(files.has(file) && { file: files.get(file) }) })
    x += width + GAP
    if (!files.has(file)) files.set(file, draft.data.frames.find((frame) => frame.id === id).file)
    return id
  })
  // On a board that is the same in the dark, theirs are too: half of a page would be dark otherwise.
  const { list: mine } = tokensOf(draft)
  const isSame = mine.length > 0 && !mine.some(({ dark }) => dark)
  const starter = tokensIn(new Draft({ texts: new Map([['board.json', '{}'], ['tokens.css', tokens]]), assets: [], pageOf: () => null }), 'tokens.css').list.map((token) => (isSame ? { ...token, dark: null } : token))
  const { says, tokens: fresh } = suiting(tokensOf(draft), starter)
  const inTheirs = (words) => words.replace(/var\((--[\w-]+)\)/g, (whole, name) => says.get(name) ?? whole)
  // What a page needs of the sheet that all of them link, on a board whose own says nothing of a page.
  const base = dressed(draft) ? '' : inTheirs(`\n${tokens.slice(tokens.indexOf('\n* {')).trim()}\n`)
  const names = new Map([...files].map(([from, to]) => [`frames/${from}`, to]))
  for (const [from, file] of files) {
    const lead = leads(`frames/${from}`, file, names)
    const page = inHtml(inTheirs(pages.get(from)), (address) => (/^[\w-]+\.html$/.test(address) && !files.has(address) ? '#' : lead(address)))
    const [style] = STYLE.exec(page)
    const [body] = BODY.exec(page)
    draft.write(file, draft.text(file).replace(STYLE, () => style.replace('>', () => `>${base.replace(/\n(?=.)/g, '\n      ')}`)).replace(BODY, () => body))
    const has = new Set(tokensOf(draft).list.map(({ name }) => name))
    const wanted = new Set(namesIn(style + base))
    bring(draft, file, { tokens: fresh.filter(({ name }) => wanted.has(name) && !has.has(name)), fonts: [] })
  }
  return ids
}
const dressed = (draft) => (draft.tokenSheets ?? draft.board.tokenSheets ?? []).some(({ path }) => /(^|[\s,}])body\b[^{]*\{/.test(draft.text(path) ?? ''))

// ---- a board to look around in

export const SAMPLE = {
  title: 'Tea shop',
  about: 'A finished board to look around in and to try things on: seven screens, wide and phone, with components, tokens, notes and links for Play',
  files: ['tokens.css', 'components.css', 'comments.json', ...['shelf', 'tea', 'bag', 'checkout', 'thanks'].map((name) => `frames/${name}.html`), ...['site-header', 'tea', 'quantity', 'button'].map((name) => `components/${name}.html`), 'board.json'],
}

// addSample writes it as a board of that name, whose folder is there to take it.
export async function addSample(files, name, title) {
  const texts = await Promise.all(SAMPLE.files.map((path) => text(`tea-shop/${path}`)))
  for (const [i, path] of SAMPLE.files.entries()) await files.write({ ...at(name, path), text: path === 'board.json' ? texts[i].replace(/("name": )"[^"]*"/, (_, key) => key + JSON.stringify(title)) : texts[i] })
}
