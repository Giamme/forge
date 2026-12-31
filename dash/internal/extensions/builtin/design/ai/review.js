// review.js: the check as an AI has it: the same that the pane shows a person (view/check.js, doc/health.js), with a name for each
// thing that it finds, by which mend sees to it; what a change on one frame does to others; and what of an AI's writing is no CSS
// or none of the board's system.
import { rgba } from '../~kit/controls.js'
import { whole } from '../doc/bits.js'
import { componentsOf, copiesOf, fileOf, nameIn } from '../doc/components.js'
import { linkOf, locksOf, outerOf, refOf } from '../doc/edit.js'
import { folded, goesAlong, isMendable, mendAll, titleOf, together } from '../doc/found.js'
import { health, usersOf } from '../doc/health.js'
import { parse, value, walk } from '../doc/markup.js'
import { isOnly, strays } from '../doc/only.js'
import { originOf } from '../doc/project.js'
import { goes, saysSlip, slipsIn, tokenSlip, without } from '../doc/slips.js'
import { checkBoard, checkFrame, DRAWN, hasDark, reviewing } from '../view/check.js'
import { spareView } from '../view/spare.js'
import { clip, count, problemsSay } from './words.js'

let spare = null

// thingsOf are the frames to look at, or those that a name means, and for the whole board the components that have none. Two frames
// of one page and size say the same, but where they show it in other modes.
function thingsOf(sheet, name) {
  if (name) return [sheet.frame(name)]
  const { board } = sheet
  const seen = new Set()
  const frames = board.frames.filter(({ file, width, height, modes }) => {
    const same = `${file} ${width} ${height} ${JSON.stringify(modes ?? {})}`
    return !seen.has(same) && seen.add(same)
  })
  const others = componentsOf(board).filter((one) => !one.system && !frames.some(({ file }) => file === one.file))
  return [...frames, ...others.map((one) => sheet.frame(`component:${one.name}`))]
}

// reviewed looks over a frame, or the whole board and its design system. It answers {found, pages, score}: pages are the drawn ones
// by their frames. see is told of what was found on each while that one is still drawn.
export async function reviewed(sheet, name = null, see = () => {}) {
  const { board } = sheet
  const isHeld = await isOnly(sheet.call, board)
  const found = []
  const pages = new Map()
  let score = null
  const take = (some) => {
    found.push(...some)
    see(some)
  }
  if (!name) take(checkBoard(board, { isHeld }))
  for (const one of thingsOf(sheet, name)) {
    const view = board.page(one.file) ? await sheet.draw(one) : { page: null }
    if (view.page) pages.set(one.id, view.page)
    take(whole(reviewing(board, one, view, (spare ??= spareView()))))
  }
  if (!name) {
    const ofCode = new Set(Object.keys((await originOf(sheet.call, board.name))?.said ?? {}))
    const system = health(board, { strict: isHeld, work: rgba, users: board.isSystem ? await usersOf(sheet.call) : [], ofCode: () => ofCode })
    take(system.findings)
    ;({ score } = system)
  }
  return { found: folded(found), pages, score, isHeld }
}

// inAll is what reviewed finds on a whole board as plain data, for whoever has no app: {drawn, system_only, score, findings}, the
// grave ones first, each once with all the frames that it is on, and with the selectors of what it is about.
export async function inAll(sheet) {
  const { board } = sheet
  const { found, pages, score, isHeld } = await reviewed(sheet)
  const plain = ({ id, kind, title, text, grave, frame, frames = frame ? [frame] : [], keys = [], at = [], as, mend }) => {
    const page = pages.get(frames[0])
    const nodes = keys.map((key) => page?.node(key)).filter(Boolean)
    const file = page?.path ?? at[0]?.file ?? board.frame(frames[0])?.file
    return { id, kind, title, text, grave: !!grave, frames, file, at: [...new Set(nodes.length ? nodes.map((node) => refOf(page, node)) : at.map(({ selector }) => selector).filter(Boolean))], as, mend: mend?.title }
  }
  return { drawn: pages.size, system_only: isHeld, score: score && { word: score.word, text: score.text }, findings: together(found).sort((a, b) => b.grave - a.grave).map(plain) }
}

// reviewSay tells what reviewed found, on one frame or on all.
export function reviewSay(sheet, name, { found, pages, score, isHeld }) {
  const system = score ? `The design system: ${score.word.toLowerCase()}. ${score.text}${isHeld ? ' The board is held to it: what it does not have is named.' : ''}` : ''
  const lines = found.length
    ? [`${count(together(found).length, 'thing')} to see to:`, problemsSay(found, pages, name ? { more: 'mend these first' } : {}), system, mendsSay(found)]
    : [`Nothing to see to: the contrast${hasDark(sheet.board) ? ', in the dark as well' : ''}, the states, the names, sizes, fields, links and pictures are right.`, system]
  return lines.filter(Boolean).join('\n')
}

// mendsSay says how to have what was found mended, '' where nothing of it can be.
function mendsSay(found) {
  const n = (isMeant) => new Set(found.filter(isMeant).map(({ id }) => id)).size
  const [along, alone] = [n(goesAlong), n((one) => isMendable(one) && !goesAlong(one))]
  if (!along && !alone) return ''
  const all = along ? `, or to ${along > 1 ? `all ${along}` : 'the one'} that can go without asking with ids "all"` : ''
  const named = alone > 1 ? ` ${alone} mends that take something away are only done by name.` : alone ? ' A mend that takes something away is only done by name.' : ''
  return `mend sees to those with a mend, by their names in brackets${all}.${named}`
}

// isKept says that the user locked something of what a mend would change.
const isKept = (page, { keys }) => keys?.some((key) => page?.node(key) && locksOf(page.node(key)).length)

// mended has the board mended of what ids names, or of all that can be without asking, as one step. It answers what an AI is told.
export async function mended(sheet, { frame = null, ids, title }) {
  const { board } = sheet
  const draft = board.draft()
  const [seen, touched] = [new Set(), []]
  const [done, left] = [[], []]
  const asked = ids === 'all' ? null : [ids].flat().map((id) => String(id).replace(/[[\]\s]/g, ''))
  const isMeant = asked ? ({ id }) => asked.includes(id) : goesAlong
  const see = (some) => {
    for (const one of some.filter(isMeant)) {
      const page = one.frame && board.page(board.frame(one.frame)?.file ?? fileOf(nameOf(one.frame)))
      if (!isMendable(one)) left.push({ ...one, why: 'it has no mend: do it by hand' })
      else if (isKept(page, one)) left.push({ ...one, why: 'the user locked it' })
      else {
        const got = mendAll(draft, [one], { seen, isNamed: !!asked })
        done.push(...got.done)
        left.push(...got.left)
        if (one.frame && board.frame(one.frame)) touched.push({ frame: { id: one.frame }, keys: one.keys })
      }
    }
  }
  const before = await reviewed(sheet, frame, see)
  const gone = (asked ?? []).filter((id) => !before.found.some((one) => one.id === id))
  const lines = [gone.length ? `Nothing is called ${gone.join(', ')} any more: what check found then is seen to, or stands elsewhere.` : '']
  if (done.length && !(await sheet.commit(draft, title ?? titleOf(done), touched))) return [...lines, 'Nothing changed: it was so already.'].filter(Boolean).join('\n')
  const after = await reviewed(sheet, frame)
  const names = new Set(after.found.map(({ id }) => id))
  const known = new Set(before.found.map(({ id }) => id))
  const [good, still] = [done.filter(({ id }) => !names.has(id)), done.filter(({ id }) => names.has(id))]
  const fresh = after.found.filter(({ id }) => !known.has(id))
  const those = (list) => [...new Set(list.map((one) => `${one.id} ${one.title}${one.mend ? ` (${one.mend.title})` : ''}`))]
  const said = (list, most = 20) => `${list.slice(0, most).join('; ')}${list.length > most ? `; and ${list.length - most} more` : ''}`
  lines.push(
    good.length ? `Mended, as one step: ${said(those(good))}.` : done.length ? '' : 'Nothing was mended.',
    still.length ? `Still so after its mend: ${said(those(still))}.` : '',
    left.length ? `Not mended: ${said([...new Set(left.map(({ id, title: what, why }) => `${id} ${what}, for ${why}`))])}.` : '',
    fresh.length ? `New since then:\n${problemsSay(fresh, after.pages, { most: 12, more: 'check lists them all' })}` : '',
    after.found.length ? `${together(after.found).length} left: check lists them.` : 'Nothing is left to see to.',
  )
  return lines.filter(Boolean).join('\n')
}
const nameOf = (id) => id.replace(/^component:/, '')

// ---- what a change does beyond its frame

const MOST = 8 // frames looked at beside the one that was changed
// besides looks at the other frames that a change of one reaches, before it is made: those of the same page, and of a component those
// that have a copy. It answers a function that says, once it is made, what is wrong there since, but for what the frame itself has
// as well: told are the names of that.
export async function besides(sheet, { id, file }) {
  const { board } = sheet
  const own = nameIn(file)
  const files = new Set(own ? copiesOf(board, own).map((copy) => copy.file) : [file])
  const frames = board.frames.filter((one) => one.id !== id && files.has(one.file)).slice(0, MOST)
  const look = async (one) => checkFrame(sheet.board, one, await sheet.draw(one), DRAWN)
  const was = new Map()
  for (const one of frames) if (board.page(one.file)) was.set(one.id, new Map((await look(one)).map((found) => [found.id, found.keys])))
  return async (told = new Set()) => {
    const [fresh, pages] = [[], new Map()]
    for (const one of frames) {
      const now = sheet.board.frame(one.id)
      if (!was.has(one.id) || !now || !sheet.board.page(now.file)) continue
      const found = (await look(now)).filter(({ id: name }) => !told.has(name)).flatMap((what) => {
        const before = was.get(one.id).get(what.id)
        const more = before ? what.keys.filter((key) => !before.includes(key)) : what.keys
        return !before || (what.keys.length > before.length && more.length) ? [{ ...what, keys: more }] : []
      })
      if (found.length) pages.set(one.id, sheet.board.page(now.file))
      fresh.push(...found)
    }
    if (!fresh.length) return ''
    const where = [...pages.keys()]
    return `This change makes trouble on ${where.join(', ')}, which ${own ? `${where.length > 1 ? 'have' : 'has'} a copy of ${own}` : `${where.length > 1 ? 'show' : 'shows'} the same page`}:\n${problemsSay(fresh, pages, { most: 8, more: 'check, with frame, lists them all' })}`
  }
}

// ---- what an AI wrote

// tidied is some CSS without what no browser takes of it, and says what that was. isLined is for CSS that stands as it was given:
// then the lines are those that were written.
export function tidied(css, { isLined = true } = {}) {
  const slips = css ? slipsIn(css) : []
  if (!slips.length) return { css, says: [] }
  const said = (list) => list.slice(0, 12).map((slip) => `- ${saysSlip(slip, { isLined })}`).join('\n') + (list.length > 12 ? `\n- and ${list.length - 12} more` : '')
  const [out, put, kept] = [slips.filter(goes), slips.filter((slip) => slip.put), slips.filter((slip) => !goes(slip) && !slip.put)]
  return {
    css: without(css, slips),
    says: [
      out.length ? `Not CSS, so left out; the rest is done:\n${said(out)}` : '',
      put.length ? `Something was missing, and is there now:\n${said(put)}` : '',
      kept.length ? `This browser does not know these. They stay as you wrote them, and do nothing here:\n${said(kept)}` : '',
    ].filter(Boolean),
  }
}

// tidiedTokens are values for tokens without those that no browser takes, and what is to be said of them. was finds the token that a
// word means, and nameOf its name.
export function tidiedTokens(wanted, was, nameOf) {
  const set = {}
  const slips = []
  for (const [word, to] of Object.entries(wanted)) {
    const said = typeof to === 'object' && to ? to : { value: to }
    const token = was(word)
    // What a token is for, and what stands in its place, are words.
    const isNone = (mode) => {
      const slip = !['value', 'dark'].includes(mode) || said[mode] === undefined ? null : tokenSlip(nameOf(word), said[mode], (mode === 'dark' && token?.dark) || token?.shows)
      if (slip) slips.push(`- ${saysSlip(slip, { isLined: false })}${mode === 'dark' ? ', in the dark' : ''}`)
      return !!slip
    }
    const left = Object.entries(said).filter(([mode]) => !isNone(mode))
    if (left.length || !Object.keys(said).length) set[word] = Object.fromEntries(left)
  }
  return { set, says: slips.length ? `Not CSS, so left out:\n${slips.join('\n')}` : '' }
}

// inTags says what is no CSS in the style attributes of some HTML, which stays as it was written.
export function inTags(html) {
  const slips = html ? [...walk(parse(html))].flatMap((node) => (node.type === 'element' && value(node, 'style') ? slipsIn(value(node, 'style'), { isInline: true }).map((slip) => `<${node.tag}> ${saysSlip(slip, { isLined: false })}`) : [])) : []
  return slips.length ? [`Not CSS, in a style attribute, and passed over: ${slips.slice(0, 8).join('; ')}${slips.length > 8 ? `; and ${slips.length - 8} more` : ''}.`] : []
}

// ofSystem says what of an AI's writing is not of the board's system, where the board is held to it: the declaration to write
// instead, and the component to take. It never refuses anything.
export async function ofSystem(sheet, writing) {
  if (!(await isOnly(sheet.call, sheet.board))) return []
  const { values, drawn } = strays(sheet.board, writing, rgba)
  if (!values.length && !drawn.length) return []
  const at = (selector) => (selector ? `${clip(selector.replace(/\s+/g, ' '), 60)}: ` : '')
  const foreign = (list) => list.map(({ said, token, says }) => `no token says ${said}${token ? `; the nearest is ${token} (${says})` : ''}`).join('; ')
  const lines = [
    ...values.map(({ selector, name, was, to, foreign: none }) => `- ${at(selector)}${name}: ${clip(was, 80)}${to ? ` → ${name}: ${to}` : ''}${none.length ? `${to ? ', and ' : ': '}${foreign(none)}` : ''}`),
    ...drawn.map(({ name, node, page }) => `- ${tagOf(page, node)}: the component ${name} does this: write with component "${name}" in its place${linkOf(node) ? ', and leads_to for its link' : ''}`),
  ]
  const most = 14
  return [`Our system only: this board is held to its design system. It is written as you said it; put these right with change:\n${lines.slice(0, most).join('\n')}${lines.length > most ? `\n- and ${lines.length - most} more: check lists them` : ''}`]
}
const tagOf = (page, node) => {
  const html = outerOf(page, node).replace(/\s+/g, ' ')
  const open = page.text.slice(node.start, node.open).replace(/\s+/g, ' ')
  return html.length <= 60 ? html : clip(open, 60)
}

