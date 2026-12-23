// check.js: what somebody who reviews a design would say of a board before it is built: words that are hard to
// read on their ground, things that stick out or are too small to press, pictures and pages that are not
// there. The board's pane shows it, and an AI asks for it.
import { rgba } from '../~kit/controls.js'
import { isTorn } from '../doc/board.js'
import { componentsOf, nameIn } from '../doc/components.js'
import { labelled, labelOf, linksOf, nameOf, within } from '../doc/edit.js'
import { attr, elements, find, inside, isText, value, walk } from '../doc/markup.js'
import { rawColors, tokensOf } from '../doc/tokens.js'
import { missing } from './fonts.js'

const TARGET = 24 // px a thing to press is at least, each way (WCAG 2.2, 2.5.8)
const TINY = 11 // px under which type is hard to read

const round = (n) => Math.round(n * 10) / 10
// once has some work done one time for each thing it is asked about: in a long list every row asks about all before it.
const once = (work, done = new Map()) => (of) => {
  if (!done.has(of)) done.set(of, work(of))
  return done.get(of)
}
const colour = once(rgba)
// over is one colour laid on another, each as [red, green, blue, how solid it is].
function over(top, under) {
  const solid = top[3] + under[3] * (1 - top[3])
  return solid ? [...[0, 1, 2].map((i) => (top[i] * top[3] + under[i] * under[3] * (1 - top[3])) / solid), solid] : [0, 0, 0, 0]
}
const light = (rgb) => {
  const [r, g, b] = rgb.map((c) => (c / 255 <= 0.04045 ? c / 255 / 12.92 : ((c / 255 + 0.055) / 1.055) ** 2.4))
  return 0.2126 * r + 0.7152 * g + 0.0722 * b
}
// contrast is how far apart two colours are, from 1 to 21.
export function contrast(a, b) {
  const [x, y] = [light(a), light(b)]
  return (Math.max(x, y) + 0.05) / (Math.min(x, y) + 0.05)
}

const holds = (a, b) => a.x <= b.x + 1 && a.y <= b.y + 1 && a.x + a.width >= b.x + b.width - 1 && a.y + a.height >= b.y + b.height - 1

const solid = (el) => {
  const said = parseFloat(getComputedStyle(el).opacity)
  return Number.isFinite(said) ? said : 1
}

// eye sees the words of the elements of a view: seen(key, color) is [their colour as it shows, the one behind them],
// with how faint an element and those around it are. It is null when a picture is behind them, or something that lies
// under them without holding them, and when they do not show at all.
function eye(view) {
  const boxOf = once((el) => (view.keyOf(el) ? view.box(view.keyOf(el)) : null))
  const isFaint = once((el) => !!el && el !== view.view && (solid(el) < 1 || isFaint(el.parentElement)))
  const covered = (el, box) => {
    if (/^(absolute|fixed)$/.test(getComputedStyle(el).position)) return true
    for (let other = el.previousElementSibling; other; other = other.previousElementSibling) {
      const under = boxOf(other)
      if (under && holds(under, box)) return true
    }
    return false
  }
  return (key, color) => {
    const box = view.box(key)
    let [ink, ground, shows] = [color, [0, 0, 0, 0], 1]
    const lie = (paint) => paint?.[3] && ([ink, ground] = [over(ink, paint), over(ground, paint)])
    for (let el = view.el(key); el && el !== view.view; el = el.parentElement) {
      if (ground[3] < 1) {
        const style = getComputedStyle(el)
        if (style.backgroundImage !== 'none') return null
        lie(colour(style.backgroundColor))
      }
      const faint = solid(el)
      if (faint < 1) [ink, ground, shows] = [[...ink.slice(0, 3), ink[3] * faint], [...ground.slice(0, 3), ground[3] * faint], shows * faint]
      if (ground[3] < 1 && covered(el, box)) return null
      if (ground[3] === 1 && !isFaint(el.parentElement)) break
    }
    if (shows < 0.05) return null
    if (ground[3] < 1) {
      const paint = getComputedStyle(view.paint)
      if (paint.backgroundImage !== 'none') return null
      for (const one of [colour(paint.backgroundColor), colour(getComputedStyle(view.ground).backgroundColor), [255, 255, 255, 1]]) lie(one)
    }
    return [ink, ground]
  }
}

const isShown = (view, key) => {
  const box = view.box(key)
  return !!box && box.width > 0 && box.height > 0 && view.style(key).visibility === 'visible'
}
const says = (page, node) => node.children.some((child) => child.type === 'text' && /[\p{L}\p{N}]/u.test(page.text.slice(child.start, child.end)))
const isOff = (node) => value(node, 'disabled') !== null || value(node, 'aria-disabled') === 'true'
// isEmptyField says that a field shows its hint.
const isEmptyField = (page, node) => /^(input|textarea)$/.test(node.tag) && !!value(node, 'placeholder')?.trim() && !value(node, 'value') && !says(page, node)

// The checks of one page as it is drawn: each answers [{key, title, text, grave, same}]; same puts what is the
// same thing over and over together.
const CHECKS = {
  words({ view, page, nodes }) {
    const found = []
    const seen = eye(view)
    for (const node of nodes) {
      const hint = isEmptyField(page, node)
      if ((!hint && !says(page, node)) || !isShown(view, node.key) || isOff(node) || (node.parent && isOff(node.parent))) continue
      const style = hint ? view.hint(node.key) : view.style(node.key)
      const size = parseFloat(style.fontSize)
      if (size < TINY) found.push({ key: node.key, title: `Type of ${round(size)} px`, text: `Under ${TINY} px it is hard to read.`, same: `size ${size}` })
      const color = colour(style.color)
      const [ink, ground] = (color?.[3] && seen(node.key, color)) || []
      if (!ground) continue
      const got = contrast(ink, ground)
      const least = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700) ? 3 : 4.5
      const what = hint ? 'The hint in it: the contrast' : 'The contrast'
      if (got < least) found.push({ key: node.key, title: 'Hard to read', text: `${what} with its ground is ${round(got)} to 1; ${least} to 1 is the least.`, grave: got < 3, same: `${hint} ${[...ink, ...ground].map(Math.round)}` })
    }
    return found
  },

  size({ view, frame, nodes }) {
    const found = []
    const done = []
    for (const node of nodes) {
      if (node.svg && node.tag !== 'svg') continue
      if (done.some((other) => inside(node, other)) || !isShown(view, node.key)) continue
      const box = view.box(node.key)
      const [left, right] = [-box.x, box.x + box.width - frame.width]
      const far = Math.max(left, right)
      // What is wholly beside the page waits there to come in; what a box cuts off can be scrolled to.
      if (far <= 1 || box.x >= frame.width || box.x + box.width <= 0 || isCut(view, node)) continue
      done.push(node)
      found.push({ key: node.key, title: 'Sticks out', text: `It goes ${Math.round(far)} px past the ${right > left ? 'right' : 'left'} edge of a page ${frame.width} px wide.`, grave: true })
    }
    return found
  },

  cut({ view, page, nodes }) {
    return nodes.flatMap((node) => {
      const el = view.el(node.key)
      if (!isText(page.text, node) || !isShown(view, node.key)) return []
      const style = view.style(node.key)
      const across = style.overflowX === 'hidden' && el.scrollWidth > el.clientWidth + 1 && style.textOverflow !== 'ellipsis'
      const down = style.overflowY === 'hidden' && el.scrollHeight > el.clientHeight + 4 && style.webkitLineClamp === 'none'
      return across || down ? [{ key: node.key, title: 'Words are cut off', text: `${Math.round(across ? el.scrollWidth - el.clientWidth : el.scrollHeight - el.clientHeight)} px of them do not show.`, same: 'cut' }] : []
    })
  },

  press({ view, page, nodes }) {
    return nodes.flatMap((node) => {
      if (!/^(a|button|input|select|textarea|summary)$/.test(node.tag) && !/^(button|link|checkbox|switch|tab|menuitem)$/.test(value(node, 'role') ?? '')) return []
      if (value(node, 'type') === 'hidden' || !isShown(view, node.key)) return []
      // A link among words is as high as they are.
      if (/^inline$/.test(view.style(node.key).display) && node.parent && (says(page, node.parent) || view.style(node.parent.key)?.display === 'inline')) return []
      // A field is pressed on its label too, around it or beside it: the larger of the two counts.
      const label = labelOf(page, node)
      const boxes = [node, label].filter((one) => one && isShown(view, one.key)).map((one) => view.box(one.key))
      const box = boxes.reduce((a, b) => (Math.min(b.width, b.height) > Math.min(a.width, a.height) ? b : a))
      const small = Math.min(box.width, box.height)
      return small < TARGET - 0.5 ? [{ key: node.key, title: 'Small to press', text: `It is ${round(box.width)} × ${round(box.height)} px; ${TARGET} px each way is the least.`, same: `press ${node.tag} ${Math.round(box.width)} ${Math.round(box.height)}` }] : []
    })
  },

  fields({ page, nodes }) {
    return nodes.flatMap((node) => {
      if (node.tag === 'img' && !attr(node, 'alt')) return [{ key: node.key, title: 'A picture without words', text: 'Say in alt what it shows, or leave alt empty when it only decorates.', same: 'alt' }]
      if (!/^(input|select|textarea)$/.test(node.tag) || /^(hidden|submit|button|reset|image)$/.test(value(node, 'type') ?? '')) return []
      const named = ['aria-label', 'aria-labelledby', 'title'].some((name) => value(node, name)) || labelled(page, node)
      return named ? [] : [{ key: node.key, title: 'A field without a label', text: 'A hint in it is no label: it goes when somebody types.', same: 'label' }]
    })
  },

  files({ board, page, file, nodes }) {
    const found = []
    const has = (path) => board.text(path) !== null || board.assets.some((asset) => asset.path === path)
    for (const node of nodes) {
      const src = /^(img|source|video|audio)$/.test(node.tag) ? value(node, 'src') : null
      const path = src && within(file, src)
      if (path && !has(path)) found.push({ key: node.key, title: 'Its picture is not there', text: `${path} is not in the board’s folder.`, grave: true })
      if (src && /^(https?:)?\/\//.test(src)) found.push({ key: node.key, title: 'A picture from elsewhere', text: 'The board shows only what is in its folder: keep the picture there.', grave: true, same: 'far' })
    }
    for (const { key, address } of linksOf(page)) {
      const path = within(file, address)
      if (path && !has(path)) found.push({ key, title: 'Leads nowhere', text: `${path} is not on the board.`, grave: true })
    }
    for (const node of walk(page.root)) {
      if (node.type !== 'element' || node.tag !== 'link' || !/stylesheet/i.test(value(node, 'rel') ?? '')) continue
      const href = value(node, 'href') ?? ''
      const path = within(file, href)
      if (path && !has(path)) found.push({ key: null, title: 'A stylesheet is not there', text: `The page links ${path}.`, grave: true })
      if (/^(https?:)?\/\//.test(href)) found.push({ key: null, title: 'A stylesheet from elsewhere', text: `${href.slice(0, 80)} does not load here: keep what it says in the board’s folder.`, grave: true })
    }
    if (/@import\s+(url\()?["']?https?:|src:\s*url\(["']?https?:/i.test(page.text)) found.push({ key: null, title: 'A font from elsewhere', text: 'Fonts load only from the board’s folder.', grave: true })
    return found
  },

  page({ page, file, nodes }) {
    const things = nodes.filter((node) => node !== page.body && !/^(script|style|template|noscript|link|meta)$/.test(node.tag))
    const shows = things.some((node) => says(page, node) || /^(img|svg|video|canvas|input|select|textarea|button|hr)$/.test(node.tag))
    const scripts = [...walk(page.root)].some((node) => node.type === 'element' && node.tag === 'script')
    if (!shows && scripts) return [{ key: null, title: 'Drawn by a script', text: 'The canvas runs no scripts: write what the page shows as HTML.', grave: true }]
    if (!things.length) return [{ key: null, title: 'Nothing on it yet', text: 'The page is empty.' }]
    if (nameIn(file)) return []
    const html = find(page.root, (node) => node.tag === 'html')
    return html && !value(html, 'lang') ? [{ key: null, title: 'No language', text: 'Say it on <html lang="en">, so that the page is read aloud right.' }] : []
  },
}

function isCut(view, node) {
  for (let up = node.parent; up?.type === 'element' && up.tag !== 'html' && up.tag !== 'body'; up = up.parent) {
    const style = view.style(up.key)
    if (style && style.overflowX !== 'visible') return true
  }
  return false
}

// checkFrame checks a frame as it is drawn: [{frame, key, keys, kind, title, text, grave, name}], name what the
// element is called. kinds are the checks to make.
export function checkFrame(board, frame, view, kinds = Object.keys(CHECKS)) {
  const { page } = view
  if (!page) return [{ frame: frame.id, key: null, keys: [], kind: 'files', title: 'Its page is not there', text: `${frame.file} is not in the board’s folder.`, grave: true, name: '' }]
  const nodes = [...walk(page.body)].filter((node) => node.type === 'element')
  const at = { board, frame, file: frame.file, view, page, nodes }
  const found = []
  for (const kind of kinds) {
    for (const { same = null, key, grave = false, title, text } of CHECKS[kind](at)) {
      const other = same && found.find((one) => one.same === `${kind} ${same}`)
      if (other) other.keys.push(key)
      else found.push({ frame: frame.id, key, keys: key ? [key] : [], kind, title, text, grave, name: key ? nameOf(page, page.node(key)) : '', same: same && `${kind} ${same}` })
    }
  }
  return found.map(({ same: _, ...one }) => one)
}

// hasDark says that a board has colours of its own for the dark.
export const hasDark = (board) => !!tokensOf(board).dark || [...board.texts].some(([path, text]) => /\.(css|html)$/.test(path) && /prefers-color-scheme:\s*dark/.test(text))

// checkOther is what shows only in the scheme that a frame was not checked in, where view has it: words that
// are hard to read there.
export const checkOther = (board, frame, view) =>
  view.page
    ? checkFrame(board, frame, view, ['words'])
        .filter((one) => one.title === 'Hard to read')
        .map((one) => ({ ...one, title: `Hard to read in the ${view.scheme}`, scheme: view.scheme }))
    : []

// checkBoard is what there is to say of the board as a whole.
export function checkBoard(board) {
  const found = []
  const say = (title, text, more = {}) => found.push({ frame: null, key: null, keys: [], kind: 'board', title, text, grave: false, name: '', ...more })
  if (board.problem) say('board.json does not read right', board.problem, { grave: true })
  for (const [path, text] of board.texts) if (path !== 'board.json' && isTorn(text)) say('A merge conflict', `Git left both versions of a place in ${path}, between <<<<<<< and >>>>>>>. Keep one of them.`, { grave: true, frame: board.frames.find(({ file }) => file === path)?.id ?? null })
  const { path } = tokensOf(board)
  const raw = rawColors(board)
  const times = raw.reduce((sum, one) => sum + one.n, 0)
  if (path && times) say('Colours without a name', `Written out although the board has tokens: ${raw.slice(0, 4).map(({ color, n }) => `${color}${n > 1 ? ` (${n} times)` : ''}`).join(', ')}${raw.length > 4 ? ` and ${raw.length - 4} more` : ''}.`, { tab: 'tokens' })
  if (!path && times > 3) say('No tokens', 'Give the colours and sizes names, and a change of one changes every screen.', { tab: 'tokens' })
  for (const { family, shows, file } of missing(board)) say(`${family} is not here`, `${file ? `${file} is not in the board’s folder` : 'Neither the board nor this computer has this typeface'}: its words show in ${shows ?? 'another'} instead. The board needs its font file.`, { tab: 'assets' })
  const { frames } = board
  const over = frames.find((a, i) => frames.some((b, j) => j > i && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height))
  if (over) say('Frames lie over each other', `Move ${over.title || over.id} apart from the ones it covers.`, { frame: over.id })
  const start = board.data.start
  if (start && !board.frame(start)) say('The prototype starts nowhere', `start says ${start}, which is no frame of the board.`)
  for (const { name, page } of componentsOf(board)) if (elements(page.body).length > 1) say('A component of two things', `components/${name}.html holds more than one element: only the first is the component.`)
  return found
}
