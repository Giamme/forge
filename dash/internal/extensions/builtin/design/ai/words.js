// words.js: a board as an AI reads it: what is on it, what a frame holds, what dresses an element and what the
// check finds. Each line begins with what to call the thing by in the next tool call.
import { rgba } from '../~kit/controls.js'
import { SYSTEM } from '../doc/board.js'
import { flowOf } from '../doc/box.js'
import { componentsOf, copiesOf, nameIn } from '../doc/components.js'
import { contractOf } from '../doc/contract.js'
import { labelOf, linksOf, locksOf, nameOf, refOf, within as pathFrom } from '../doc/edit.js'
import { facesSay, fontsOf, looseFonts } from '../doc/fonts.js'
import { columnsOf, gridOf } from '../doc/grid.js'
import { guidesOf } from '../doc/guides.js'
import { componentOf, rootOf } from '../doc/home.js'
import { ownOf, turnOf } from '../doc/lean.js'
import { classes, decode, elements, isText, texts, value } from '../doc/markup.js'
import { notesOf } from '../doc/notes.js'
import { framesIn, on, pageOf, pagesOf, sectionsOf } from '../doc/leaves.js'
import { saysMotion } from '../doc/motion.js'
import { calledLost } from '../doc/says.js'
import { sourceOf } from '../doc/source.js'
import { partOf, rulesOf, selectorOf } from '../doc/style.js'
import { tokensOf, usesOf } from '../doc/tokens.js'
import { alikes, catalogue } from '../doc/utility.js'
import { spelled } from '../doc/values.js'
import { variantRules } from '../doc/variants.js'
import { elsewhere, whenSays } from '../doc/within.js'
import { missing } from '../view/fonts.js'
import { leadsTo } from '../view/frame.js'
import { copySay, guiseSay, variantsSay } from './variants.js'
import { pageSay, whenSay } from './widths.js'

export const clip = (text, most) => (text.length > most ? `${text.slice(0, most - 1).trimEnd()}…` : text)
const round = Math.round
const tidy = (text) => text.replace(/\s+/g, ' ').trim()
export const quoted = (text, most = 60) => `"${clip(tidy(text), most)}"`
// few names the first of some things, and says how many more there are.
export const few = (names, most = 12) => `${names.slice(0, most).join(', ')}${names.length > most ? ` and ${names.length - most} more` : ''}`
export const count = (n, one, more = `${one}s`) => `${n} ${n === 1 ? one : more}`

// lostSay tells what a copy said that has no place in the component name, which it became a copy of (doc/swap.js).
const SORTS = { picture: 'a picture', field: 'a field', icon: 'an icon' }
export function lostSay(name, lost) {
  const said = [...new Set(lost.map(({ sort, said: html }) => (sort === 'words' ? quoted(decode(html.replace(/<[^>]*>/g, ''))) : SORTS[sort])))]
  return said.length ? `${name} has no place for ${said.slice(0, 8).join(', ')}${said.length > 8 ? ` and ${said.length - 8} more` : ''}, so that is gone from there. history with do "undo" takes it back.` : ''
}

// goneSay tells what copies said of their own that their component has no place for since it changed (doc/keeping.js).
// away is the same on the project's other boards, of a component of the design system.
export function goneSay(board, { lost = [], away = [] }) {
  const there = away.map(({ title, lost: all }) => `${[...new Set(all.map(calledLost))].slice(0, 8).join(', ')} on the board ${title}`).join('; ')
  if (!lost.length) return there && `The component has no place any more for what copies of it said on other boards: ${there}. Undo does not bring that back there: tell the user.`
  const frames = (file) => board.frames.filter((frame) => frame.file === file).map(({ id }) => id).join(' and ') || file
  const said = [...Map.groupBy(lost, ({ file }) => file)].map(([file, all]) => `${[...new Set(all.map(calledLost))].slice(0, 8).join(', ')} on ${frames(file)}`)
  return `The component has no place any more for what copies of it said: ${said.join('; ')}. That is gone from there: history with do "undo" takes it back.${there ? ` On other boards, too, where that does not bring it back: ${there}.` : ''}`
}

const PIXELS = /^(-?[\d.]+)px$/
const px = (value) => (PIXELS.test(value) ? String(round(parseFloat(value) * 10) / 10) : value)
const sides = (style, name) => {
  const [top, right, bottom, left] = ['Top', 'Right', 'Bottom', 'Left'].map((side) => px(style[`${name}${side}`]))
  if (top === bottom && left === right) return top === left ? top : `${top} ${left}`
  return [top, right, bottom, left].join(' ')
}

// ---- a frame

// boxOf is an element's size and place on its frame, before anything turns it.
export function boxOf(view, key) {
  const box = ownOf(view, key)
  if (!box) return 'not shown'
  const own = turnOf(view.style(key))
  const turned = own ? `, turned ${own}°` : box.turn ? `, turned ${round(box.turn)}° with what it is in` : ''
  return `${round(box.width)}×${round(box.height)} at ${round(box.x)},${round(box.y)}${turned}`
}

// layoutOf says how an element lays out what it holds, in the words of CSS.
function layoutOf(view, key) {
  const style = view.style(key)
  const words = []
  if (/^(absolute|fixed|sticky)$/.test(style.position)) words.push(style.position)
  const flow = flowOf(view, key)
  if (flow.kind !== 'block') {
    if (flow.kind === 'flex') words.push(`flex ${style.flexDirection}${flow.wrap ? ' wrap' : ''}`)
    else words.push(`grid of ${count(style.gridTemplateColumns.split(/\s+(?![^(]*\))/).length, 'column')}`)
    const gap = [style.rowGap, style.columnGap].map((one) => (one === 'normal' ? '0' : px(one)))
    if (gap.some((one) => one !== '0')) words.push(`gap ${gap[0] === gap[1] ? gap[0] : gap.join(' ')}`)
    if (!/^(normal|flex-start|start|stretch)$/.test(style.justifyContent)) words.push(`justify ${style.justifyContent}`)
    if (!/^(normal|stretch)$/.test(style.alignItems)) words.push(`align ${style.alignItems}`)
  }
  const pad = sides(style, 'padding')
  if (pad !== '0') words.push(`padding ${pad}`)
  return words
}

// saysOf is what an element says by itself: its words, or what stands for them.
function saysOf(page, node) {
  if (isText(page.text, node)) return quoted(texts(page.text, node))
  if (node.tag === 'img') return `${value(node, 'src') ?? 'no src'}${value(node, 'alt') ? ` ${quoted(value(node, 'alt'))}` : ''}`
  if (/^(input|select|textarea)$/.test(node.tag)) {
    const label = labelOf(page, node)
    return [value(node, 'type'), label && quoted(nameOf(page, node)), value(node, 'placeholder') && `placeholder ${quoted(value(node, 'placeholder'))}`].filter(Boolean).join(' ')
  }
  if (node.tag === 'svg') return value(node, 'data-icon') ? `the icon ${value(node, 'data-icon')}` : ''
  // Words beside an icon and the like, with a mark where others stand among them that have a line of their own.
  const own = tidy(node.children.map((child) => (child.type === 'text' ? page.text.slice(child.start, child.end) : child.type === 'element' && tidy(texts(page.text, child)) ? '…' : ' ')).join(''))
  return /[^\s…]/.test(own) ? quoted(decode(own)) : ''
}

// refIn is what to call an element by, without what the element it stands in was called (within).
function refIn(page, node, within) {
  const ref = refOf(page, node)
  return within && ref.startsWith(`${within} > `) ? ref.slice(within.length + 1) : ref
}

// lineOf says one element in a line: what to call it by, its tag, its words, its size and place, and how it lays
// out what it holds. within is what the element it stands in was called: the line says only what comes after it.
export function lineOf(view, node, { board = null, within = null } = {}) {
  const { page } = view
  const ref = refOf(page, node)
  const words = [refIn(page, node, within)]
  if (!new RegExp(`(^|[\\s>])${node.tag}([:.#\\s]|$)`).test(ref.split('>').at(-1))) words.push(node.tag)
  const own = value(node, 'data-component')
  const name = value(node, 'data-name')
  const says = saysOf(page, node)
  if (says) words.push(says)
  const more = [boxOf(view, node.key)]
  if (own) {
    const as = componentOf(view.board, own) ? copySay(view.board, own, node) : ''
    more.push(`a copy of the component ${own}${as ? ` (${as})` : ''}`)
  }
  if (name && name !== own) more.push(`called ${quoted(name)}`)
  // What stands in a locked element is told so only where the line of that one does not come before.
  const locks = locksOf(node)
  if (locks[0] === node || (locks.length && !within)) more.push('locked')
  const style = view.style(node.key)
  if (style && style.display !== 'none') {
    if (!node.svg) more.push(...layoutOf(view, node.key))
    if (isText(page.text, node) && tidy(texts(page.text, node))) more.push(`type ${px(style.fontSize)}/${style.fontWeight}`)
  }
  const to = value(node, { a: 'href', form: 'action' }[node.tag])
  if (to && !to.startsWith('#')) more.push(`leads to ${(board && leadsTo(board, view, to)?.id) ?? (pathFrom(view.file, to) === view.file ? 'its own page' : to)}${node.tag === 'form' ? ' once it is sent' : ''}${saysMotion(node) && `, ${saysMotion(node)}`}`)
  return `${words.join(' ')} · ${more.join(', ')}`
}

// SHORT is how to read the selectors of an outline.
export const SHORT = 'A selector that begins with > goes on from that of the line it stands under: ".list" and "> li:nth-of-type(2)" are ".list > li:nth-of-type(2)".'

// shapeOf is an element without its words: what it is, and what it holds.
const shapeOf = (node) => `${node.tag}.${classes(node).join('.')}(${elements(node).map(shapeOf).join(' ')})`

// outline says what an element holds, a line each, down to depth, most lines at most. Of a row of things alike
// the first two are told whole, and of the rest only what they say.
export function outline(view, node, { board = null, depth = Infinity, most = 250 } = {}) {
  const { page } = view
  const lines = []
  let left = 0
  const look = (one, level, within, again) => {
    if (/^(script|style|link|meta|title|template|noscript)$/.test(one.tag)) return
    if (lines.length >= most) {
      left++
      return
    }
    const room = '  '.repeat(level)
    const kids = one.tag === 'svg' ? [] : elements(one)
    if (again && kids.length) {
      lines.push(`${room}${refIn(page, one, within)} ${quoted(texts(page.text, one))} · ${boxOf(view, one.key)}, like those before it`)
      return
    }
    // Links and the like among words are of the line that says the words, unless that is what was asked for.
    const shut = kids.length > 0 && (level >= depth || (level > 0 && isText(page.text, one)))
    lines.push(`${room}${lineOf(view, one, { board, within })}${shut ? `, holds ${count(kids.length, 'element')}` : ''}`)
    if (shut) return
    const ref = refOf(page, one)
    let [shape, times] = [null, 0]
    for (const kid of kids) {
      const now = shapeOf(kid)
      times = now === shape ? times + 1 : 1
      shape = now
      look(kid, level + 1, ref, times > 2)
    }
  }
  look(node, 0, null, false)
  if (left) lines.push(`… and ${left} more: read one of the elements above, by element.`)
  if (lines.some((line) => /^ +> /.test(line))) lines.unshift(SHORT)
  return lines.join('\n')
}

// ---- what dresses an element

// What an element comes to, where it is not what an element has anyway.
const LOOK = ['display', 'position', 'flex-direction', 'flex-wrap', 'grid-template-columns', 'justify-content', 'align-items', 'align-self', 'flex', 'gap', 'padding', 'margin', 'font-family', 'font-size', 'font-weight', 'line-height', 'letter-spacing', 'text-align', 'text-transform', 'color', 'background-color', 'background-image', 'border', 'border-radius', 'box-shadow', 'opacity', 'overflow', 'transform', 'z-index', 'object-fit', 'aspect-ratio']
const USUAL = /^(none|normal|auto|static|visible|0px|0|1|start|row|nowrap|rgba\(0, 0, 0, 0\)|0 1 auto|fill|stretch|0px none .*|repeat|baseline)$/

const declsOf = (rule) => rule.items.filter((item) => item.kind === 'decl').map((d) => `${d.name}: ${d.value}${d.important ? ' !important' : ''}`).join('; ')
const ruleSay = (path, when, selector, text) => `  ${path ?? 'the page'}${when ? `, ${when}` : ''}: ${tidy(selector)} { ${clip(text, 600)} }`

// rulesSay are the lines of what dresses an element: its rules, those of other widths, and for a component's own page its variants.
function rulesSay(view, node) {
  const rules = rulesOf(view, node.key).map((entry) => {
    if (entry.inline) return `  its style attribute { ${declsOf(entry.rule)} }`
    const when = [whenSay(entry.rule), ...whenSays(entry)].filter(Boolean).join(', ')
    return `${ruleSay(entry.sheet.path, when, selectorOf(entry.rule), declsOf(entry.rule))}${entry.count > 1 ? `, for ${entry.count} elements` : ''}`
  })
  const away = elsewhere(view, node.key).map(({ rule, sheet }) => ruleSay(sheet.path, whenSay(rule), selectorOf(rule), declsOf(rule)))
  const own = nameIn(view.file)
  const variants = own && rootOf(view.page) === node ? variantRules(view.board, own).map(({ guise, path, selector, text }) => `  ${guiseSay(guise)}:${ruleSay(path, '', selector, text).slice(1)}`) : []
  return [
    '', 'The rules that dress it, the strongest last:', ...(rules.length ? rules : ['  none of its own']),
    ...(away.length ? ['', 'At other widths:', ...away] : []),
    ...(variants.length ? ['', 'The rules of its variants:', ...variants] : []),
  ]
}

export function dressOf(view, node, { board = null } = {}) {
  const part = partOf(view, node.key)
  const shown = part ? [] : (view.drawnParts?.(node.key) ?? [])
  const small = part ? [] : classes(node).filter((name) => catalogue(view).get(name)?.isUtility)
  const kin = small.map((name) => [name, alikes(view, name).filter((other) => other !== name)]).filter(([, list]) => list.length)
  const comes = LOOK.map((name) => [name, view.shows(node.key, name)]).filter(([name, to]) => to && !USUAL.test(to) && !(name === 'display' && to === 'block') && !(name === 'border' && /^0px/.test(to)))
  return [
    `${part ? `${part} of ` : ''}${lineOf(view, node, { board })}`,
    ...(small.length ? [`Dressed by utility classes: ${classes(node).join(' ')}`] : []),
    ...(kin.length ? [`Others of a kind: ${kin.slice(0, 8).map(([name, list]) => `${name} → ${list.slice(0, 8).join(' ')}`).join('; ')}`] : []),
    ...(shown.length ? [`${shown.join(' and ')} ${shown.length > 1 ? 'show' : 'shows'} too: read element "…${shown[0]}" for its styles.`] : []),
    ...rulesSay(view, node),
    ...(view.style(node.key) ? ['', `It comes to: ${comes.map(([name, to]) => `${name}: ${clip(to, 160)}`).join('; ')}`] : []),
  ].join('\n')
}

// ---- a board

const KINDS = { color: 'colours', gradient: 'gradients and pictures', font: 'typefaces', size: 'text sizes', weight: 'weights', line: 'line heights', space: 'spacing', radius: 'corners', shadow: 'shadows', length: 'lengths', number: 'numbers', time: 'times', ease: 'easings', type: 'text styles, used as font: var(--name)', tracking: 'letter spacing', case: 'capitals', border: 'lines', other: 'others' }

const HOW = `How to work on it:
- Take colours, type, space and corners from the tokens, as var(--name). set_tokens adds what is missing.
- Write plain HTML with real words, and dress it by class in css. No scripts, and nothing from the network.
- An icon is <svg data-icon="truck"></svg>, by its name in Lucide: its lines are drawn for you.
- What comes back on more than one screen is a component: component with do "make", then write with component, and rows for several with their words. Its variants, such as a quiet button, are rules of its page: .button[data-kind="quiet"] { … }; write and change take variant.
- Lay out with flex and grid, with gap: absolute positions only for what lies over something else.
- After a change, look at the frame. When you are done, check says what is left to see to.`

// guidesSay tells what a frame has for things to stand on, its columns and its guides, or nothing.
export function guidesSay(frame) {
  const said = Object.entries(guidesOf(frame)).filter(([, list]) => list.length)
  const all = columnsOf(frame)
  return [
    all.length && `${count(all.length, 'column')} of ${round(all[0].width)} px, ${gridOf(frame).gap} apart, from x ${round(all[0].x)} to ${round(all.at(-1).x + all.at(-1).width)}`,
    said.length && `guides at ${said.map(([way, list]) => `${way} ${list.join(', ')}`).join(' and ')}`,
  ].filter(Boolean).join(', ')
}

// fontsSay tells the typefaces a board brings, and the font files that no page can use yet.
function fontsSay(board) {
  const [loose, gone] = [looseFonts(board), missing(board)]
  const here = fontsOf(board).filter(({ family }) => !gone.some((one) => one.family === family))
  return [
    here.length ? `Its own typefaces: ${here.map((font) => `${font.family} (${facesSay(font)})`).join(', ')}` : '',
    loose.length ? `Font files that no page can use yet: ${loose.flatMap(({ faces }) => faces.map(({ path }) => path)).join(', ')}. set_tokens, with fonts, makes typefaces of them.` : '',
    ...gone.map(({ family, shows }) => `${family} is not here: its words show in ${shows ?? 'another typeface'} instead. Put its font file into assets/ and name it in set_tokens, with fonts, or choose a typeface that is here.`),
  ].filter(Boolean)
}

// librarySay tells the pictures and typefaces that the project has beside its boards: those that a design most often
// needs by their paths, the rest by their folders.
const FIRST = /(^|[^a-z])(logo|logotype|wordmark|mark|brand|hero|cover)/i
export function librarySay({ pictures, fonts }) {
  const most = 24
  const some = pictures.length > most ? pictures.filter(({ path }) => FIRST.test(path)).slice(0, most) : pictures
  const folders = Map.groupBy(pictures.filter((one) => !some.includes(one)), ({ path }) => path.slice(0, path.lastIndexOf('/') + 1) || './')
  const rest = [...folders].sort(([, a], [, b]) => b.length - a.length).slice(0, 12).map(([folder, all]) => `${all.length} in ${folder}`)
  return [
    pictures.length ? `The project's own pictures, which are not on the board: ${[...some.map((one) => one.path), ...rest].join(', ')}. Say one's path where an address goes, as in <img src="${(some[0] ?? pictures[0]).path}" alt="">, and it is copied to the board.` : '',
    fonts.length ? `The project's own font files: ${fonts.slice(0, 24).map((one) => one.path).join(', ')}. set_tokens, with fonts, makes typefaces of them.` : '',
  ].filter(Boolean)
}

const codeSay = (board, { id }) => {
  const files = sourceOf(board, id)?.files ?? []
  return files.length ? `, in the code ${files[0]}${files.length > 1 ? ` and ${count(files.length - 1, 'other')}` : ''}` : ''
}

export function overview(board, { open = false, library = null } = {}) {
  const { frames, data } = board
  const lines = [`${board.title} (${board.place})${open ? ', which the user has open in the app' : ''}`]
  if (data.about) lines.push(String(data.about))
  if (board.isSystem) lines.push('This is the project\'s design system: what you change here changes on every board that uses it.')
  if (board.system) lines.push(`It uses the project's design system (${SYSTEM}): the tokens and components from there are said as such below, and a change of one of them changes it on every board.`)
  if (board.problem) lines.push(`Something is wrong: ${board.problem}`)
  lines.push('', frames.length ? `${count(frames.length, 'frame')}, in their order:` : 'No frames yet: add_frame makes one.')
  const [pages, sections] = [pagesOf(board), sectionsOf(board)]
  const inOrder = pages.length ? pages.flatMap(({ id }) => on(board, frames, id)) : frames
  let last = null
  for (const frame of inOrder) {
    const there = pageOf(board, frame)
    if (there !== last) lines.push(`On the page ${quoted(pages.find(({ id }) => id === there).title)}, a canvas of its own:`)
    last = there
    const page = board.page(frame.file)
    const to = page ? [...new Set(linksOf(page).map(({ address }) => leadsTo(board, frame, address)?.id).filter(Boolean))] : []
    const same = pageSay(board, frame)
    lines.push([
      `- ${frame.id} ${quoted(frame.title ?? frame.id)}: ${frame.width}×${frame.height} at ${frame.x},${frame.y}, ${frame.file}`,
      page ? '' : ', which is not there',
      board.start === frame ? ', where the prototype starts' : '',
      same ? `, ${same}` : '',
      to.length ? `, leads to ${to.join(', ')}` : '',
      codeSay(board, frame),
      frame.note ? `. ${clip(tidy(String(frame.note)), 200)}` : '',
    ].join(''))
  }
  const empty = pages.filter(({ id }) => !on(board, frames, id).length)
  if (empty.length) lines.push(`Pages with nothing on them: ${empty.map(({ title }) => quoted(title)).join(', ')}.`)
  if (sections.length) lines.push('', 'Sections, drawn round some of the frames:', ...sections.map((one) => `- ${quoted(one.title)}${pages.length ? ` on ${quoted(pages.find(({ id }) => id === pageOf(board, one)).title)}` : ''}, ${one.width}×${one.height} at ${one.x},${one.y}: ${framesIn(board, one).map(({ id }) => id).join(', ') || 'no frame yet'}${one.note ? `. ${clip(tidy(String(one.note)), 200)}` : ''}`))
  const components = componentsOf(board)
  const about = ({ name }) => {
    const variants = variantsSay(board, name)
    const { about: is, status, instead } = contractOf(board, name)
    const said = [is && clip(tidy(is), 120), status === 'outdated' ? `outdated${instead ? `: use ${instead}` : ''}` : status === 'draft' ? 'a draft' : ''].filter(Boolean)
    return `${count(copiesOf(board, name).length, 'copy', 'copies')}${variants ? `; variants: ${variants}` : ''}${said.map((one) => `; ${one}`).join('')}`
  }
  lines.push('', components.length ? `Components: ${components.map((one) => `${one.name} (${one.system ? 'design system; ' : ''}${about(one)})`).join(', ')}` : 'No components yet.')
  const tokens = tokensOf(board)
  if (tokens.list.length) {
    lines.push(`Tokens, in ${sheetsSay(tokens)}${tokens.dark ? ', some with another value in the dark' : ''}:`)
    for (const [kind, all] of Map.groupBy(tokens.list, (token) => token.kind)) lines.push(`- ${KINDS[kind] ?? kind}: ${all.map((token) => `${token.name} ${clip(token.value, 60)}${token.system ? ' (design system)' : ''}${token.outdated ? ' (outdated)' : ''}`).join('; ')}`)
  } else lines.push('No tokens yet: set_tokens makes them.')
  lines.push(...fontsSay(board))
  const pictures = board.assets.filter(({ path }) => /\.(png|jpe?g|webp|gif|svg|avif)$/i.test(path) && !path.split('/').some((part) => /^\.(?!\.$)/.test(part)))
  if (pictures.length) lines.push(`Pictures in its folder: ${pictures.slice(0, 40).map((one) => one.path).join(', ')}. From a frame: ../${pictures[0].path}`)
  if (library) lines.push(...librarySay(library))
  const notes = notesOf(board).filter((note) => !note.done)
  if (notes.length) lines.push(`${count(notes.length, 'open note')}: the tool notes reads them.`)
  lines.push('', HOW)
  return lines.join('\n')
}

const sheetsSay = ({ sheets }) => sheets.filter(({ path, root }) => path === root).map(({ path, system }) => `${path}${system ? ' (design system)' : ''}`).join(' and ')

// tokensSay lists the tokens with their use, and the colours that have none. With only, it tells those alone.
export function tokensSay(board, only = null) {
  const tokens = tokensOf(board)
  const { list, dark } = tokens
  if (!list.length) return ['The board has no tokens yet: set_tokens makes them.', ...fontsSay(board)].join('\n')
  const uses = usesOf(board)
  const lines = [`${count(list.length, 'token')} in ${sheetsSay(tokens)}${dark ? `; the second value holds in the dark (${dark === 'media' ? 'prefers-color-scheme' : dark})` : ''}`]
  const told = (token) => `- ${token.name}: ${token.value}${token.dark ? ` / ${token.dark}` : ''}${uses.get(token.name) ? `, used ${uses.get(token.name) > 1 ? `${uses.get(token.name)} times` : 'once'}` : ', not used'}${token.system ? ', of the design system' : ''}${Object.entries(token.modes).map(([mode, value]) => `, ${mode}: ${value}`).join('')}${token.about ? `. ${token.about}` : ''}${token.outdated ? `. Outdated${token.instead ? `: use ${token.instead}` : ''}` : ''}`
  if (only) lines.push(...list.filter((token) => only.includes(token.name)).map(told))
  else for (const [kind, all] of Map.groupBy(list, (token) => token.kind)) lines.push('', `${KINDS[kind] ?? kind}:`, ...all.map(told))
  const fonts = fontsSay(board)
  if (fonts.length) lines.push('', ...fonts)
  const raw = spelled(board, rgba)
  const saysRaw = ({ said, n, how, token }) => `${said.join(' = ')} (${n}${how === 'is' ? `, the value of ${token}` : how === 'near' ? `, nearly ${token}` : ''})`
  if (raw.length) lines.push('', `Colours written out where a token should be: ${raw.slice(0, 20).map(saysRaw).join(', ')}${raw.length > 20 ? ` and ${raw.length - 20} more` : ''}. set_tokens names them, with name_colors.`)
  return lines.join('\n')
}

// ---- the check

const ROOM = 7000 // characters that a list of problems takes at most

const some = (names, n = 4) => (names.length > n ? `${names.slice(0, n).join(', ')} and ${names.length - n} more` : names.join(', '))
// aboutWhat calls the things that something was found of: by their selectors on the page as it is drawn, or by their files.
function aboutWhat({ frame, keys, at, as }, pages, frameOf) {
  const page = pages.get(frame)
  const refs = (keys ?? []).map((key) => page?.node(key)).filter(Boolean).map((node) => refOf(page, node))
  const places = (at ?? []).map(({ file, selector }) => `${frameOf.get(file) ?? file}${selector ? ` ${tidy(selector)}` : ''}`)
  return [refs.length ? some(refs) : some([...new Set(places)]), as].filter(Boolean).join(', ')
}
function problemSay(same) {
  const [{ one, what }] = same
  const frames = [...new Set(same.map(({ one: { frame } }) => frame).filter(Boolean))]
  const where = frames.length > 1 ? `${what ? `${what}, ` : ''}on ${some(frames, 6)}` : [frames[0], what].filter(Boolean).join(' ')
  return `- ${where ? `${where}: ` : ''}${one.title}. ${one.text}${one.mend ? ` Mend: ${one.mend.title}.` : ''} [${one.id}]`
}

// problemsSay lists what the check found, the grave ones first, each with its name for mend, pages are the drawn ones by their
// frames. What is the same on several frames is said once, with all of them.
export function problemsSay(found, pages, { most = 40, more = 'ask with frame for those of one frame' } = {}) {
  const frameOf = new Map([...pages].reverse().map(([id, page]) => [page.path, id]))
  const told = found.map((one) => ({ one, what: aboutWhat(one, pages, frameOf) }))
  const list = [...Map.groupBy(told, ({ one, what }) => `${one.id} ${what} ${one.title} ${one.text}`).values()].sort(([a], [b]) => Number(b.one.grave) - Number(a.one.grave))
  const lines = []
  let room = ROOM
  for (const line of list.slice(0, most).map(problemSay)) {
    room -= line.length
    if (room < 0 && lines.length) break
    lines.push(line)
  }
  const left = list.length - lines.length
  if (left > 0) lines.push(`${left} more: ${more}.`)
  return lines.join('\n')
}

// called is what a step says of elements: the only one's name, or how many there are.
export function called(page, keys) {
  const nodes = keys.map((key) => page?.node(key)).filter(Boolean)
  if (nodes.length !== 1) return `${nodes.length} elements`
  return clip(nameOf(page, nodes[0]), 36)
}
