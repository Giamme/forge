// check.js: what somebody who reviews a design would say of a board before it is built: words that are hard to
// read on their ground, things that stick out or are too small to press, pictures and pages that are not
// there. The board's pane shows it, and an AI asks for it.
import { isTorn } from '../doc/board.js'
import { componentsOf, nameIn } from '../doc/components.js'
import { componentOf, copyIn, shownOn } from '../doc/home.js'
import { labelled, labelOf, linksOf, nameOf, within } from '../doc/edit.js'
import { gather, linesIn } from '../doc/faces.js'
import { isSqueezed, isTooLong, outermost, roomFor } from '../doc/fitting.js'
import { calledProp, calledValue } from '../doc/guise.js'
import { attr, find, inside, isText, parse, texts, value, walk } from '../doc/markup.js'
import { edgesIn, widthOf, wordsIn } from '../doc/measure.js'
import { waySaid } from '../doc/room.js'
import { sheetOf } from '../doc/sizes.js'
import { isApart, settle } from '../doc/style.js'
import { apart, clip } from '../doc/text.js'
import { rawColors, tokensOf } from '../doc/tokens.js'
import { lostOn, wear } from '../doc/variants.js'
import { covered } from './cover.js'
import { rootedIn } from './frame.js'
import { missing } from './fonts.js'
import { give } from './giving.js'
import { colour, decorates, isShown, once, says, solid, still, strips } from './shows.js'
import { each, whole } from './soon.js'

const TARGET = 24 // px a thing to press is at least, each way (WCAG 2.2, 2.5.8)
const TINY = 11 // px under which type is hard to read

const round = (n) => Math.round(n * 10) / 10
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

// eye sees the words of the elements of a view: seen(key, color) is [their colour as it shows, the one behind them],
// with how faint an element and those around it are. It is null when a picture is behind them, or something that lies
// under them without holding them, and when they do not show at all.
function eye(view) {
  const boxOf = once((el) => (view.keyOf(el) ? view.box(view.keyOf(el)) : null))
  const isFaint = once((el) => !!el && el !== view.view && (solid(getComputedStyle(el)) < 1 || isFaint(el.parentElement)))
  const beside = once((el) => strips([...el.children].filter(boxOf), boxOf))
  const order = once((el) => new Map([...el.children].map((kid, i) => [kid, i])))
  const floats = (el, box) => {
    if (/^(absolute|fixed)$/.test(getComputedStyle(el).position)) return true
    const place = order(el.parentElement)
    return beside(el.parentElement)(box).some((under) => holds(boxOf(under), box) && place.get(under) < place.get(el))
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
      const faint = solid(getComputedStyle(el))
      if (faint < 1) [ink, ground, shows] = [[...ink.slice(0, 3), ink[3] * faint], [...ground.slice(0, 3), ground[3] * faint], shows * faint]
      if (ground[3] < 1 && floats(el, box)) return null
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

const isOff = (node) => value(node, 'disabled') !== null || value(node, 'aria-disabled') === 'true'
// isEmptyField says that a field shows its hint.
const isEmptyField = (page, node) => /^(input|textarea)$/.test(node.tag) && !!value(node, 'placeholder')?.trim() && !value(node, 'value') && !says(page, node)

// joinedIn finds two pieces of a text in a row that touch, though its page has a space between them: [the last word of the
// one, the first of the other].
function joinedIn(view, page, node) {
  const el = view.el(node.key)
  const words = (child) => page.text.slice(child.start, child.end)
  const drawn = (child) => (child.type === 'text' ? [...el.childNodes].filter((one) => one.nodeType === Node.TEXT_NODE)[node.children.filter(({ type }) => type === 'text').indexOf(child)] : view.el(child.key))
  const boxes = (child) => {
    const range = document.createRange()
    range.selectNodeContents(drawn(child))
    return [...range.getClientRects()]
  }
  for (const line of linesIn(page, node)) {
    const pieces = line.filter((child) => /\S/.test(words(child)))
    for (const [i, next] of pieces.slice(1).entries()) {
      const one = pieces[i]
      if (!/\s$/.test(words(one)) && !/\s/.test(page.text.slice(one.end, next.start)) && !/^\s/.test(words(next))) continue
      const [a, b] = [boxes(one).at(-1), boxes(next)[0]]
      const scale = el.getBoundingClientRect().width / view.box(node.key).width || 1
      if (!a || !b || a.bottom <= b.top || b.bottom <= a.top || b.left < a.left || (b.left - a.right) / scale >= 1) continue
      return [texts(words(one), parse(words(one))).split(' ').at(-1), texts(words(next), parse(words(next))).split(' ')[0]]
    }
  }
  return null
}

// isPut says that something, or what it stands in, was put where it is: it is placed freely, or moved.
const isPut = (view, node) =>
  node?.type === 'element' && node.key !== view.page.body.key && (/^(absolute|fixed)$/.test(view.style(node.key).position) || !!movedBy(view.style(node.key)) || isPut(view, node.parent))
const movedBy = ({ transform, translate }) => [transform, translate].some((one) => one && one !== 'none')

// WHERE is how there is room for what a row squeezes, by the way in which the row gives way.
const WHERE = { wrap: 'On more lines', closer: 'Closer together', hug: 'With columns as wide as what is in them', scroll: 'In a row that scrolls', fill: 'In a row no wider than the page' }

// The checks of one page as it is drawn: each gives {key, title, text, grave, same}, one after the other; same puts what is the
// same thing over and over together. A null among them is where a check may be interrupted: on a long page it takes its time.
const CHECKS = {
  words({ view, page, nodes }) {
    const seen = eye(view)
    return each(nodes, (node) => {
      const hint = isEmptyField(page, node)
      if ((!hint && !says(page, node)) || !isShown(view, node.key) || isOff(node) || (node.parent && isOff(node.parent))) return []
      const style = hint ? view.hint(node.key) : view.style(node.key)
      const size = parseFloat(style.fontSize)
      const found = size < TINY ? [{ key: node.key, title: `Type of ${round(size)} px`, text: `Under ${TINY} px it is hard to read.`, same: `size ${size}` }] : []
      const color = colour(style.color)
      const [ink, ground] = (color?.[3] && seen(node.key, color)) || []
      if (!ground) return found
      const got = contrast(ink, ground)
      const least = size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700) ? 3 : 4.5
      const what = hint ? 'The hint in it: the contrast' : 'The contrast'
      return got < least ? [...found, { key: node.key, title: 'Hard to read', text: `${what} with its ground is ${round(got)} to 1; ${least} to 1 is the least.`, grave: got < 3, same: `${hint} ${[...ink, ...ground].map(Math.round)}` }] : found
    })
  },

  size({ board, view, live, page, frame, nodes }) {
    const done = []
    return each(nodes, (node) => {
      if (node.svg && node.tag !== 'svg') return []
      if (done.some((other) => inside(node, other)) || !isShown(view, node.key)) return []
      const box = view.box(node.key)
      // The words of a line that may not break, or a long address, go past a box that does not.
      const words = says(page, node) && isTooLong(view, node) ? wordsIn(view, node.key) + edgesIn(view, node.key, ['paddingLeft', 'borderLeftWidth']) : 0
      const [left, right] = [-box.x, box.x + Math.max(box.width, words) - frame.width]
      const far = Math.max(left, right)
      // What was put wholly beside the page waits there to come in; what a box cuts off can be scrolled to.
      if (far <= 1 || (box.x >= frame.width && isPut(view, node)) || box.x + box.width <= 0 || isCut(view, node)) return []
      done.push(node)
      const [way] = right > left ? roomFor(view, [node.key]) : []
      return [{ key: node.key, title: 'Sticks out', text: `${words > box.width ? 'What it says goes' : 'It goes'} ${Math.round(far)} px past the ${right > left ? 'right' : 'left'} edge of a page ${frame.width} px wide.`, grave: true, ...(way && { same: way.how === 'fill' ? 'wide' : `row ${way.key}`, mend: giving(board, live, way) }) }]
    })
  },

  // A row with too little room squeezes what is in it.
  tight({ board, view, live, nodes }) {
    return each(nodes, (node) => {
      if (node.svg || !isSqueezed(view, node.key) || !isShown(view, node.key)) return []
      const { width } = view.box(node.key)
      const [way] = roomFor(view, [node.key])
      const where = { ...WHERE, columns: `In ${way.n} columns` }[way.how] ?? 'One under another'
      return [{ key: node.key, title: 'Squeezed', text: `It says that it is ${Math.round(widthOf(view, node.key))} px wide, and its row has ${Math.round(width)} left for it. ${where} there is room.`, grave: width < 48, same: `row ${way.key}`, mend: giving(board, live, way) }]
    })
  },

  // What is placed freely may lie over the words of something else, or they over it.
  *covers({ view, page, frame, nodes }) {
    for (const { node, how, parts } of yield* covered({ view, page, frame, nodes })) {
      const [{ node: under, share, width, height }, ...more] = parts.sort((a, b) => b.share - a.share)
      const words = `“${clip(texts(page.text, under), 40)}”`
      const size = `${Math.round(width)} × ${Math.round(height)} px`
      const others = more.length && (more.length === 1 ? 'another text' : `${more.length} other texts`)
      const [title, text] = {
        hides: ['Covers words', `It hides ${share > 0.95 ? 'all' : size} of ${words}${others ? `, and some of ${others}` : ''}.`],
        words: ['Words over words', `Its words and ${words}${others ? `, and ${others},` : ''} are written over each other, for ${size}.`],
        under: ['Words over an icon', `${words}${others ? ` and ${others} are` : ' is'} written over it, for ${size}.`],
      }[how]
      yield { key: node.key, title, text, grave: true, under: parts.map((one) => one.node.key), same: value(node, 'class') && `${how} ${value(node, 'class')}` }
    }
  },

  // A page on a screen scrolls; a slide, a picture and a sheet of paper end at their lower edge.
  low({ view, page, frame, nodes }) {
    if (!sheetOf(frame)) return []
    const past = ({ key }) => view.box(key).y + view.box(key).height - frame.height
    const out = nodes.filter((node) => (node.svg ? node.tag === 'svg' : says(page, node) || node.tag === 'img') && !decorates(node) && isShown(view, node.key) && past(node) > 1)
    const far = Math.round(Math.max(...out.map(past)))
    return out.map((node) => ({ key: node.key, title: 'Does not fit', text: `What is on it goes ${far} px past its lower edge, ${frame.height} px down.`, grave: true, same: 'low' }))
  },

  cut({ view, page, nodes }) {
    return each(nodes, (node) => {
      const el = view.el(node.key)
      if (!isText(page.text, node) || !isShown(view, node.key)) return []
      // A dot of words is not for the eye: a page says them to somebody who has it read aloud.
      if (Math.min(view.box(node.key).width, view.box(node.key).height) <= 2) return []
      const style = view.style(node.key)
      const across = style.overflowX === 'hidden' && el.scrollWidth > el.clientWidth + 1 && style.textOverflow !== 'ellipsis'
      const down = style.overflowY === 'hidden' && el.scrollHeight > el.clientHeight + 4 && style.webkitLineClamp === 'none'
      return across || down ? [{ key: node.key, title: 'Words are cut off', text: `${Math.round(across ? el.scrollWidth - el.clientWidth : el.scrollHeight - el.clientHeight)} px of them do not show.`, same: 'cut' }] : []
    })
  },

  // In a row the words before a <b> are one thing and the <b> is another: the space between them goes.
  joined({ view, page, file, nodes }) {
    return each(nodes, (node) => {
      if (node.svg || !/flex|grid/.test(view.style(node.key)?.display ?? '') || !isShown(view, node.key)) return []
      const [left, right] = joinedIn(view, page, node) ?? []
      const text = `No space shows between “${left}” and “${right}”. What is in this <${node.tag}> stands in a row, and each of the two is a thing of that row: put the words into one <span>.`
      return left ? [{ key: node.key, title: 'Words run together', text, grave: true, mend: { title: 'Put them together', work: (draft, keys) => keys.forEach((key) => gather(draft, file, key)) } }] : []
    })
  },

  press({ view, page, nodes }) {
    return each(nodes, (node) => {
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
    return each(nodes, (node) => {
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
    for (const { key, address, isSheet } of rootedIn(page)) found.push({ key, title: isSheet ? 'A stylesheet from the root of a site' : 'A picture from the root of a site', text: `${clip(address, 80)} counts from where the product is served, and the board is a folder: keep the file in it, and say its path from this page.`, grave: true, ...(!isSheet && { same: 'root' }) })
    if (/@import\s+(url\()?["']?https?:|src:\s*url\(["']?https?:/i.test(page.text)) found.push({ key: null, title: 'A font from elsewhere', text: 'Fonts load only from the board’s folder.', grave: true })
    return found
  },

  copies({ board, file, nodes }) {
    return each(nodes, (node) => {
      const name = value(node, 'data-component')
      if (!name) return []
      if (!componentOf(board, name)) return [{ key: node.key, title: 'A copy of nothing', text: `The board has no component ${name}, so this one follows none.`, same: `gone ${name}` }]
      return lostOn(board, file, node).map(({ attribute, to, others }) => {
        const near = others.find((other) => apart(other.toLowerCase(), to.toLowerCase()) < Math.min(3, to.length / 2))
        const may = others.length ? ` ${calledProp(attribute)} may be ${others.join(' or ')}.` : ''
        return {
          key: node.key,
          title: 'No such variant',
          text: `Nothing answers to ${attribute}="${to}", so this copy of ${name} looks as it does without.${may}`,
          same: `${name} ${attribute} ${to}`,
          mend: near && { title: `Make it ${calledValue(near).toLowerCase()}`, work: (draft, keys) => keys.forEach((key) => wear(draft, file, key, [attribute, near])) },
        }
      })
    })
  },

  page({ page, file, nodes }) {
    const things = nodes.filter((node) => node !== page.body && !/^(script|style|template|noscript|link|meta)$/.test(node.tag))
    const shows = things.some((node) => says(page, node) || /^(img|svg|video|canvas|input|select|textarea|button|hr)$/.test(node.tag))
    const scripts = [...walk(page.root)].some((node) => node.type === 'element' && node.tag === 'script')
    if (!shows && scripts) return [{ key: null, title: 'Drawn by a script', text: 'The canvas runs no scripts: write what the page shows as HTML.', grave: true }]
    if (!things.length) return [{ key: null, title: 'Nothing on it yet', text: 'The page is empty.', blank: true }]
    if (nameIn(file)) return []
    const html = find(page.root, (node) => node.tag === 'html')
    return html && !value(html, 'lang') ? [{ key: null, title: 'No language', text: 'Say it on <html lang="en">, so that the page is read aloud right.' }] : []
  },
}

// giving is how a row gives way: for the width of its frame alone, and what stands in a copy in its component (giving.js).
const giving = (board, view, way) => {
  const copy = view.reach && !view.reach.wide ? copyIn(view.page.node(way.key)) : null
  const isTheirs = copy && componentOf(board, value(copy, 'data-component'))
  return { title: `${waySaid(way)}${isTheirs ? ', in the component' : ''}`, work: (draft, keys) => give(draft, board, view, outermost(view, roomFor(view, keys))) }
}

function isCut(view, node) {
  for (let up = node.parent; up?.type === 'element' && up.tag !== 'html' && up.tag !== 'body'; up = up.parent) {
    const style = view.style(up.key)
    if (style && style.overflowX !== 'visible') return true
  }
  return false
}

// checking goes through a frame as it is drawn, and yields where it may be interrupted (bitByBit). It answers
// [{frame, key, keys, kind, title, text, grave, name, under, mend}], name what the element is called, under the keys of what it is
// in the way of, and mend a step that sees to it, {title, work(draft, keys)}. kinds are the checks to make.
export function* checking(board, frame, view, kinds = Object.keys(CHECKS)) {
  const { page } = view
  if (!page) return [{ frame: frame.id, key: null, keys: [], kind: 'files', title: 'Its page is not there', text: `${frame.file} is not in the board’s folder.`, grave: true, name: '' }]
  const nodes = [...walk(page.body)].filter((node) => node.type === 'element')
  // A mend works later, on the page as it is then: for it the view goes along as it lives.
  const at = { board, frame, file: frame.file, view: still(view), live: view, page, nodes }
  const found = []
  for (const kind of kinds) {
    for (const one of CHECKS[kind](at)) {
      if (!one) {
        yield
        continue
      }
      const { same = null, key, grave = false, title, text, under = null, mend = null, blank = false } = one
      const other = same && found.find((earlier) => earlier.same === `${kind} ${same}`)
      if (other) {
        other.keys.push(key)
        if (under) other.under.push(...under)
      }
      else found.push({ frame: frame.id, key, keys: key ? [key] : [], kind, title, text, grave, name: key ? nameOf(page, page.node(key)) : '', same: same && `${kind} ${same}`, ...(under && { under }), ...(mend && { mend }), ...(blank && { blank }) })
    }
  }
  return found.map(({ same: _, ...one }) => one)
}
// checkFrame has it done at once.
export const checkFrame = (board, frame, view, kinds) => whole(checking(board, frame, view, kinds))

// hasDark says that a board has colours of its own for the dark.
export const hasDark = (board) => !!tokensOf(board).dark || [...board.texts].some(([path, text]) => /\.(css|html)$/.test(path) && /prefers-color-scheme:\s*dark/.test(text))

// checkingOther goes through a frame for what shows only in the scheme that it was not checked in, where view has it: words that
// are hard to read there. checkOther has it done at once.
export function* checkingOther(board, frame, view) {
  if (!view.page) return []
  const found = yield* checking(board, frame, view, ['words'])
  return found.filter((one) => one.title === 'Hard to read').map((one) => ({ ...one, title: `Hard to read in the ${view.scheme}`, scheme: view.scheme }))
}
export const checkOther = (board, frame, view) => whole(checkingOther(board, frame, view))

// checkBoard is what there is to say of the board as a whole, in the same way.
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
  for (const { name, file, page } of componentsOf(board)) {
    if (shownOn(page).length > 1) say('A component of two things', `${file} holds more than one element: only the first is the component.`)
    if (isApart(board, file)) say(`The copies of ${name} look different`, `${file} dresses it in a <style> of its own, which no copy reads. It belongs in components.css.`, { grave: true, mend: { title: 'Move it there', work: (draft) => settle(draft, file) } })
  }
  return found
}
