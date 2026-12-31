// told.js: what every tool that writes on a board does around its change: what an AI wrote is taken apart and made ready, and
// once it is there the AI is told what is there now, how far that goes, and what of its writing came to nothing.
import { findIcons, icons } from '../~kit/lucide.js'
import { inCss, inHtml } from '../doc/addresses.js'
import { isShared, placeOf } from '../doc/board.js'
import { contentHeight } from '../doc/box.js'
import { listed } from '../doc/called.js'
import { copiesOf, nameIn } from '../doc/components.js'
import { inOrder } from '../doc/edit.js'
import { isHome, ownSize } from '../doc/framing.js'
import { isPlain, isWorn, sameGuise } from '../doc/guise.js'
import { componentOf } from '../doc/home.js'
import { asksIcons, drawIcons, shortIcons } from '../doc/icons.js'
import { SHEET, sheetsFor } from '../doc/links.js'
import { inside } from '../doc/markup.js'
import { sheetOf } from '../doc/sizes.js'
import { guisesOf } from '../doc/variants.js'
import { checkFrame } from '../view/check.js'
import { idleRules, leftOut, mindRules, partsOf, strayRules, unknownTokens } from './change.js'
import { inTags, tidied } from './review.js'
import { guiseSay, variantsSay, wantedGuise } from './variants.js'
import { count, goneSay, lineOf, problemsSay } from './words.js'

const MOST = 60_000 // characters of one answer
export const cut = (text, how) => (text.length > MOST ? `${text.slice(0, MOST)}\n… cut here, ${text.length - MOST} characters more. ${how}` : text)
export const said = (...lines) => lines.flat(2).filter(Boolean).join('\n')

// foundSay is what the check says of a frame in an answer about something else.
export const foundSay = (found, pages, head = 'The check says:', most = 12) => (found.length ? `${head}\n${problemsSay(found, pages, { most, more: 'check lists them all' })}` : '')

// tell answers a change: what is there now, and what the check says of it. done is what commit answered, each has what stands in
// another one told as well, and beside says what the change does on other frames (review.js).
export async function tell(sheet, frame, keys, done, { more = [], each = false, beside = null, most = 12 } = {}) {
  const view = await sheet.draw(frame)
  const nodes = each ? keys.map((key) => view.page.node(key)).filter(Boolean).sort((a, b) => a.start - b.start) : inOrder(view.page, keys)
  const lines = nodes.slice(0, most).map((node) => lineOf(view, node, { board: sheet.board }))
  if (nodes.length > most) lines.push(`… and ${nodes.length - most} more`)
  const isMine = (key) => nodes.some((node) => view.page.node(key) && inside(view.page.node(key), node))
  const mine = checkFrame(sheet.board, frame, view).flatMap((one) => {
    const own = one.keys.filter(isMine)
    return own.length || one.under?.some(isMine) ? [{ ...one, keys: own.length ? own : one.keys }] : []
  })
  return said(lines, foundSay(mine, new Map([[frame.id, view.page]])), sizeSay(sheet, view, frame, done), goneSay(sheet.board, done ?? {}), beside ? await beside(new Set(mine.map(({ id }) => id))) : '', more)
}

// sizeSay says that a frame grew with its page, or shows only a part of it.
export function sizeSay({ board }, view, { id }, done = null) {
  const frame = board.frame(id)
  if (!frame) return '' // a component's own page
  if (done?.grown.includes(id)) return `The frame is ${frame.height} px high now, to show all of its page.`
  const height = isHome(frame) ? (ownSize(frame, view)?.height ?? 0) : contentHeight(view)
  // Of a slide the check says so.
  return height > frame.height && !sheetOf(frame) ? `The page is ${height} px high and the frame shows ${frame.height} of it: set_frame with height "fit" shows it all.` : ''
}

// framesOf is what the frames that show a page are called.
export const framesOf = ({ board }, file) => (nameIn(file) ? `component:${nameIn(file)}` : board.frames.filter((one) => one.file === file).map(({ id }) => id).join(' and ') || file)

// before is what a change of a page is told against: the variants that a component had, and what the board's sheets said.
export const before = ({ board }, { file }) => ({ guises: nameIn(file) ? guisesOf(board, nameIn(file)) : [], sheets: [...board.texts.keys()].filter((path) => path.endsWith('.css')).map((path) => [path, board.text(path)]) })

// reachSay says how far a change goes beyond its frame: to the other pages that a sheet dresses, or to the copies of a
// component, and which variants that has since.
export function reachSay({ board }, { file }, { guises, sheets }) {
  const own = nameIn(file)
  const changed = sheets.filter(([path, text]) => board.text(path) !== text).map(([path]) => path)
  if (!own || !componentOf(board, own)) {
    return changed.map((path) => {
      if (path === SHEET) return `This is said in ${SHEET}, so it holds for every copy on the board.`
      if (isShared(path)) return `This is said in the design system (${placeOf(board.name, path)}), so it holds on every board that uses it.`
      const others = board.frames.filter((one) => one.file !== file && sheetsFor(board, one.file).some((sheet) => sheet.path === path)).map(({ id }) => id)
      return others.length ? `This is said in ${path}, so it holds on ${listed(others.length > 6 ? [...others.slice(0, 5), `${others.length - 5} more`] : others)} too.` : ''
    })
  }
  const at = [...Map.groupBy(copiesOf(board, own), (copy) => copy.file)]
  const n = at.reduce((sum, [, all]) => sum + all.length, 0)
  const fresh = guisesOf(board, own).filter((guise) => !guises.some((one) => sameGuise(one, guise)))
  return [
    n ? `Its ${count(n, 'copy', 'copies')} ${n > 1 ? 'follow' : 'follows'}: ${at.map(([path, all]) => `${all.length} in ${framesOf({ board }, path)}`).join(', ')}.` : `It has no copy yet: write, with component "${own}", puts one.`,
    fresh.length ? `New ${fresh.length > 1 ? 'variants' : 'variant'}: ${fresh.map(guiseSay).join('; ')}. write takes component "${own}" with variant "${guiseSay(fresh[0])}" for a copy that is one, and change takes variant for a copy that is there.` : '',
  ]
}

// variantIn is the variant of a component that an AI names to delete it or to call it something else, and how many copies
// are it.
export function variantIn({ board }, own, variant) {
  if (!own) throw new Error('A variant is of a component: say component:<name> in frame.')
  const guise = wantedGuise(board, own, variant)
  if (isPlain(guise)) throw new Error(`Say which variant of ${own}: ${variantsSay(board, own) || 'it has none'}.`)
  return { guise, worn: copiesOf(board, own).filter(({ file, key }) => isWorn(board.page(file).node(key), guise)).length }
}

// ---- what an AI wrote

// warnings say what of an AI's HTML and CSS came to nothing. text is all that it wrote, html what the page may not have
// taken whole, and lost the icons there are none of.
export async function warnings(sheet, frame, { text, html = '', css = '', lost = [] }) {
  const names = unknownTokens(sheet.board, text)
  const left = leftOut(html)
  const own = nameIn(frame.file)
  const stray = css && !own ? strayRules(sheet.board, css) : []
  const idle = css ? idleRules(await sheet.draw(frame), css, own && componentOf(sheet.board, own)).filter((part) => !stray.some((one) => one.part === part)) : []
  const near = lost.length ? await icons() : null
  return [
    names.length ? `No token is called ${names.join(', ')}: set_tokens makes it.` : '',
    idle.length ? `Nothing on the page fits ${idle.slice(0, 8).join(', ')}${idle.length > 8 ? ` and ${idle.length - 8} more` : ''}: a slip, or for later?` : '',
    stray.length ? `${stray.slice(0, 4).map(({ part }) => part).join(', ')} ${stray.length > 1 ? 'speak' : 'speaks'} of the component ${stray[0].name}, on ${frame.id} alone. Say it to component:${stray[0].name}, and every copy follows.` : '',
    ...lost.map((name) => `No icon is called ${name}, so its place is empty. ${findIcons(near, name).length ? `Near it are ${findIcons(near, name).slice(0, 5).join(', ')}` : 'find, with icons, looks for one'}: change takes attributes {"data-icon": "<name>"}.`),
    left.length ? `Left out: ${left.join(' and ')}. A frame runs nothing and links only the board's own files.` : '',
  ]
}

// brought is what an AI wrote for a page, taken apart, with the project's pictures and typefaces that it names copied into the
// board, and without what is no CSS in it. says has what is to be told of that.
export async function brought(sheet, file, html, sheetText) {
  const parts = partsOf(html, sheetText)
  mindRules(parts.css)
  const { css, says: slips } = tidied(parts.css, { isLined: !/<style\b/i.test(html) })
  const { said: own, says } = await sheet.bring(file, (lead) => ({ html: inHtml(parts.html, lead), css: inCss(css, lead) }))
  return { parts: { ...parts, ...own }, says: [...slips, ...inTags(parts.html), ...says] }
}

// drawn is HTML with the icons that it only names.
export async function drawn(html = '') {
  // The slot of a web component shows nothing on a page.
  if (/<slot[\s/>]/i.test(html)) throw new Error('A page shows nothing for <slot>. Write what stands there by itself, such as <button class="button">Save</button>: each copy says its own words. What copies fill with other HTML is a part with data-slot="content".')
  return asksIcons(html) ? drawIcons(html, await icons()) : { html, lost: [] }
}
// sourceOf is an element's HTML for an AI, without the lines of icons that have a name.
export const sourceOf = async (html) => (asksIcons(html) ? shortIcons(html, await icons()) : html)
