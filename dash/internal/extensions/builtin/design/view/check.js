// check.js: what somebody who reviews a design would say of a board before it is built: words that are hard to
// read on their ground, things that stick out or are too small to press, pictures and pages that are not
// there. The board's pane shows it, and an AI asks for it. What takes no more than the files stands in doc/
// (spoken.js, pages.js, health.js); here is what has to be drawn for it.
import { rgba } from '../~kit/controls.js'
import { whole } from '../doc/bits.js'
import { isTorn } from '../doc/board.js'
import { componentsOf, nameIn } from '../doc/components.js'
import { labelOf, nameOf, refOf, spotFor } from '../doc/edit.js'
import { gather, linesIn } from '../doc/faces.js'
import { isSqueezed, isTooLong, outermost, roomFor } from '../doc/fitting.js'
import { idOf } from '../doc/found.js'
import { calledGuise } from '../doc/guise.js'
import { componentOf, copyIn, shownOn } from '../doc/home.js'
import { contrast, far, over } from '../doc/hues.js'
import { inside, isText, parse, texts, value, walk } from '../doc/markup.js'
import { edgesIn, widthOf, wordsIn } from '../doc/measure.js'
import { pageOf } from '../doc/leaves.js'
import { PAGES, slipped } from '../doc/pages.js'
import { waySaid } from '../doc/room.js'
import { selectorOf, said, inRule, isApart, rulesOf, setStyle, settle } from '../doc/style.js'
import { sheetOf } from '../doc/sizes.js'
import { slipsIn } from '../doc/slips.js'
import { SPOKEN } from '../doc/spoken.js'
import { SAYS } from '../doc/states.js'
import { clip } from '../doc/text.js'
import { tokensOf } from '../doc/tokens.js'
import { held, pathsOf, scaleOf } from '../doc/values.js'
import { guisesOf } from '../doc/variants.js'
import { isAnyones } from '../doc/within.js'
import * as css from '../doc/css.js'
import { covered } from './cover.js'
import { missing } from './fonts.js'
import { give } from './giving.js'
import { colour, decorates, isShown, once, says, solid, still, strips } from './shows.js'
import { each } from './soon.js'
import { inStates, unseen } from './states.js'

export { contrast }

const TARGET = 24 // px a thing to press is at least, each way (WCAG 2.2, 2.5.8)
const TINY = 11 // px under which type is hard to read
const SMALL = 12 // px that small type is made at least

const round = (n) => Math.round(n * 10) / 10
const holds = (a, b) => a.x <= b.x + 1 && a.y <= b.y + 1 && a.x + a.width >= b.x + b.width - 1 && a.y + a.height >= b.y + b.height - 1

// eye sees the words of the elements of a view: seen(key, color) is [their colour as it shows, the one behind them, how solid they
// are], with how faint an element and those around it are. It is null when a picture is behind them, or something that lies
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
    return [ink, ground, shows]
  }
}

const isOff = (node) => value(node, 'disabled') !== null || value(node, 'aria-disabled') === 'true'
// isEmptyField says that a field shows its hint.
const isEmptyField = (page, node) => /^(input|textarea)$/.test(node.tag) && !!value(node, 'placeholder')?.trim() && !value(node, 'value') && !says(page, node)

const OFF = 2 // to 1: what is off need not be as easy to read, but it is to be seen
// judging answers a function that says of an element how well its words are read: {got, least, ink, ground, solid, hint, size}, null
// where nobody can tell, or there are none.
function judging(view) {
  const seen = eye(view)
  return (key) => {
    const { page } = view
    const node = page.node(key)
    const hint = isEmptyField(page, node)
    if ((!hint && !says(page, node)) || !isShown(view, key)) return null
    const style = hint ? view.hint(key) : view.style(key)
    const size = parseFloat(style.fontSize)
    const color = colour(style.color)
    const [ink, ground, solid = 1] = (color?.[3] && seen(key, color)) || []
    const isDead = isOff(node) || (node.parent && isOff(node.parent)) || view.el(key).matches?.(':disabled, :disabled *')
    const least = isDead ? OFF : size >= 24 || (size >= 18.66 && Number(style.fontWeight) >= 700) ? 3 : 4.5
    return { hint, size, isDead, least, ink, ground, solid, got: ground ? contrast(ink, ground) : Infinity }
  }
}

// readable is the colour for words among a board's tokens that can be read on a ground, the nearest to the one they have: {name,
// use, got, by}. A colour that means something, as danger does, is none for them.
const MEANS = /danger|error|warn|success|alert|negative|positive|info/
function readable(board, view) {
  const colours = once(() => {
    const all = scaleOf(board, rgba, view.modes).colours.filter(({ name }) => !MEANS.test(name)).map((one) => ({ ...one, is: view.scheme === 'dark' ? one.dark : one.light })).filter(({ is }) => is[3] === 1)
    const own = all.filter(({ role }) => role === 'text')
    return own.length ? own : all.filter(({ role }) => role === null)
  })
  return ({ ink, ground, least, solid }) =>
    colours(null)
      .map(({ is, ...one }) => ({ ...one, is: over([...is.slice(0, 3), solid], ground) }))
      .map(({ name, use, is }) => ({ name, use, got: contrast(is, ground), by: far(is, ink) }))
      .filter(({ got }) => got >= least)
      .sort((a, b) => a.by - b.by)[0] ?? null
}
const ALIKE = 0.3 // apart: another shade of a colour, and not another colour

// sayAlike gives some things of a page a style: in the rule that says it of them, where that finds nothing else and is no class for
// whatever wears it, and else each by itself.
function sayAlike(draft, view, keys, values) {
  const left = new Set(keys)
  for (const key of keys) {
    if (!left.has(key)) continue
    const rules = rulesOf(view, key)
    const entries = Object.keys(values).map((name) => said(rules, name)?.entry)
    const found = entries.every((entry) => entry && !entry.inline && !isAnyones(view, entry.selector) && entry.at?.every((is) => is) !== false) && entries.map((entry) => view.find(css.scopedSelector(selectorOf(entry.rule))))
    const mine = found && found.every((list) => list.every((one) => keys.includes(one))) ? found[0] : null
    if (mine && (!view.reach || view.reach.wide)) Object.entries(values).forEach(([name, to], i) => inRule(draft, view, entries[i], name, to))
    else setStyle(draft, view, key, values, null, rules)
    for (const one of mine ?? [key]) left.delete(one)
  }
}

// keeping has an element look as it did once it has another tag: what a browser gives that tag, and what a rule says of it, it says
// otherwise then.
const keeping = (draft, view) => (key, tag, names) => {
  const el = view.el(key)
  const [was, twin] = [view.style(key), document.createElement(tag)]
  if (!el?.parentNode || !was) return null
  for (const { name, value: to } of el.attributes) if (name !== 'id') twin.setAttribute(name, to)
  el.after(twin)
  const next = getComputedStyle(twin)
  // The room that a browser leaves around a tag goes by its size: it is about the same, and no words are worth it.
  const rules = rulesOf(view, key)
  const now = names.filter((name) => !/^(margin|padding)/.test(name) || said(rules, name)).filter((name) => was.getPropertyValue?.(name) !== next.getPropertyValue(name)).map((name) => [name, was.getPropertyValue(name)])
  twin.remove()
  return () => now.length && setStyle(draft, view, key, Object.fromEntries(now))
}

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
  words({ board, view, hand, nodes }) {
    const judge = judging(view)
    const near = readable(board, view)
    const steps = once(() => scaleOf(board, rgba).steps.size.filter(({ n }) => n >= SMALL))
    return each(nodes, (node) => {
      const is = judge(node.key)
      if (!is) return []
      const { size, hint, got, least, isDead } = is
      const found = []
      if (size < TINY && !isDead) {
        const [step] = steps(null)
        const to = step ? `var(${step.name})` : `${SMALL}px`
        found.push({ key: node.key, title: `Type of ${round(size)} px`, text: `Under ${TINY} px it is hard to read.`, same: `size ${size}`, mend: { title: step ? `Take ${step.name}` : `Make it ${SMALL} px`, work: (draft, keys) => sayAlike(draft, hand, keys, { 'font-size': to }) } })
      }
      if (got >= least) return found
      const what = hint ? 'The hint in it: the contrast' : 'The contrast'
      const other = isDead ? null : near(is)
      const mend = other && !hint && other.by < ALIKE ? { title: `Take ${other.name}`, work: (draft, keys) => sayAlike(draft, hand, keys, { color: other.use }) } : null
      return [...found, { key: node.key, title: 'Hard to read', text: `${what} with its ground is ${round(got)} to 1; ${least} to 1 is the least${isDead ? ', also for what is off' : ''}.${other ? ` ${other.name} has ${round(other.got)}.` : is.solid < 1 && !isDead ? ` It lets ${Math.round((1 - is.solid) * 100)} % of its ground through.` : ''}`, grave: got < 3 && !isDead, same: `${hint} ${[...is.ink, ...is.ground].map(Math.round)}`, ...(mend && { mend }) }]
    })
  },

  // The same under the pointer, with the focus, pressed or off, for what has a rule for that. It stands where it stood.
  *states(at) {
    const near = readable(at.board, at.view)
    const seen = Object.create(at.live, { box: { value: at.view.box } })
    for (const one of inStates(at, () => judging(seen))) {
      if (!one) {
        yield null
        continue
      }
      const { key, keys, state, words, got, least, ink, ground } = one
      const other = state === 'disabled' ? null : near(one)
      yield { key, keys, state, title: 'Hard to read', text: `${words ? `“${words}”: the` : 'The'} contrast with its ground is ${round(got)} to 1 then; ${least} to 1 is the least.${other ? ` ${other.name} has ${round(other.got)}.` : ''}`, grave: got < 3 && state !== 'disabled', same: `${state} ${[...ink, ...ground].map(Math.round)}` }
    }
  },
  focus: (at) => unseen(at),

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

  press({ view, hand, page, nodes }) {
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
      // A dot to tick has the size that a browser gives it.
      const mend = node.tag === 'button' || node.tag === 'a' || node.tag === 'summary' ? { title: `Give it ${TARGET} px`, work: (draft, keys) => keys.forEach((key) => setStyle(draft, hand, key, { 'min-width': `${TARGET}px`, 'min-height': `${TARGET}px` })) } : null
      return small < TARGET - 0.5 ? [{ key: node.key, title: 'Small to press', text: `It is ${round(box.width)} × ${round(box.height)} px; ${TARGET} px each way is the least.`, same: `press ${node.tag} ${Math.round(box.width)} ${Math.round(box.height)}`, ...(mend && { mend }) }] : []
    })
  },

  // What its text alone tells: names, headings and the like for who hears it, and what its files lack.
  ...SPOKEN,
  ...PAGES,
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

// DRAWN are the checks that a page's size and looks have a say in: two frames of one page have all others in common.
export const DRAWN = Object.keys(CHECKS).filter((kind) => !(kind in SPOKEN || kind in PAGES))

const keysOf = ({ key, keys = key ? [key] : [] }) => keys
// told is what one check found on a frame, with its name, what it is called and how it is mended (checking).
function told({ frame, page, hand }, kind, one) {
  const { same = null, key, grave = false, title, text, under, mend, blank, state } = one
  const node = key && page.node(key)
  const [part, copy] = [nameIn(frame.file), node && DRAWN.includes(kind) ? copyIn(node) : null]
  const id = idOf(kind, title.replace(/[\d.]+/g, ''), node ? refOf(page, node) : (same ?? text), state ?? '')
  const work = (draft, keys) => mend.work(draft, keys, { file: frame.file, keep: keeping(draft, hand) })
  return {
    id, frame: frame.id, key, keys: [...keysOf(one)], kind, title, text, grave, name: node ? nameOf(page, node) : '',
    same: same && `${kind} ${same}`,
    once: `${frame.file} ${id}${DRAWN.includes(kind) ? ` ${text}` : ''}`,
    ...(part && { part }), ...(copy && { copyOf: value(copy, 'data-component') }),
    ...(under && { under }), ...(mend && { mend: { ...mend, work } }), ...(blank && { blank }), ...(state && { state, as: SAYS[state] }),
  }
}

// checking goes through a frame as it is drawn, and yields where it may be interrupted (bitByBit). It answers
// [{id, frame, key, keys, kind, title, text, grave, name, under, state, as, mend}], id the same each time that it is found, name
// what the element is called, under the keys of what it is in the way of, as in which state it is so, and mend a step that sees to
// it, {title, work(draft, keys)}. kinds are the checks to make.
// hand is the view that a mend writes through, where that is not the one that was looked at.
export function* checking(board, frame, view, kinds = Object.keys(CHECKS), hand = view) {
  const { page } = view
  if (!page) return [{ id: idOf('files', frame.file), frame: frame.id, key: null, keys: [], kind: 'files', title: 'Its page is not there', text: `${frame.file} is not in the board’s folder.`, grave: true, name: '' }]
  const nodes = [...walk(page.body)].filter((node) => node.type === 'element')
  // A mend works later, on the page as it is then: for it the view goes along as it lives.
  const at = { board, frame, file: frame.file, view: still(view), live: view, hand, page, nodes }
  // What stands beside something is asked for all at once: each has been measured by then.
  if (kinds.some((kind) => DRAWN.includes(kind))) yield* each(nodes, ({ key }) => (at.view.box(key), []))
  const found = []
  for (const kind of kinds) {
    for (const one of CHECKS[kind](at)) {
      if (!one) {
        yield
        continue
      }
      const other = one.same && found.find((earlier) => earlier.same === `${kind} ${one.same}`)
      if (other) {
        other.keys.push(...keysOf(one))
        if (one.under) other.under.push(...one.under)
        continue
      }
      found.push(told(at, kind, one))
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
export function* checkingOther(board, frame, view, hand = view) {
  if (!view.page) return []
  const found = yield* checking(board, frame, view, ['words', 'states'], hand)
  return found.filter((one) => one.title === 'Hard to read').map((one) => ({ ...one, base: one.id, id: idOf(one.id, view.scheme), once: `${one.once} ${view.scheme}`, title: `Hard to read in the ${view.scheme}`, scheme: view.scheme }))
}
export const checkOther = (board, frame, view) => whole(checkingOther(board, frame, view))

// What a variant of a component may do that the component as it is does not. How wide its frame is, is no matter of the variant.
const GUISED = ['words', 'states', 'covers', 'cut', 'joined', 'press', 'names']
const lower = (words) => words[0].toLowerCase() + words.slice(1)

// reviewing goes through all that there is to say of a frame: as it is drawn (view), in the scheme that it is not drawn in, and
// of a component as each of its variants. spare is a view that nobody sees, to draw the others in. What a variant has in common
// with the component is said once, and what several of them have, with all their names (as).
export function* reviewing(board, frame, view, spare) {
  const found = yield* checking(board, frame, view)
  if (!view.page) return found
  const { width, height, scheme, modes } = view
  const schemes = hasDark(board) ? [scheme, scheme === 'dark' ? 'light' : 'dark'] : [scheme]
  const name = nameIn(frame.file)
  const known = new Map(found.map((one) => [one.id, one]))
  for (const guise of [null, ...(name ? guisesOf(board, name) : [])]) {
    for (const other of schemes) {
      if (!guise && other === scheme) continue
      yield* spare.drawing(board, frame.file, { width, height, scheme: other, modes, guise })
      // What is mended there is said to the variant.
      const hand = guise ? Object.create(view, { guise: { value: { name, ...guise } } }) : view
      const more = yield* other === scheme ? checking(board, frame, spare, GUISED, hand) : checkingOther(board, frame, spare, hand)
      for (const { base = null, ...one } of more) {
        // What cannot be read in either scheme is said once.
        const both = base && known.get(base)
        if (both && (guise ? both.guises?.includes(guise) : !both.guises)) {
          both.text = `${both.text} It is so in the ${other}, too.`
          continue
        }
        const mine = known.get(one.id)
        if (mine && !mine.guises) continue // so it is as it is, too
        const as = guise ? [lower(calledGuise(guise)), one.as].filter(Boolean).join(', ') : one.as
        if (mine) {
          mine.guises.push(guise)
          mine.as = `${mine.as}; ${as}`
          continue
        }
        known.set(one.id, { ...one, ...(as && { as }), ...(guise && { guise, guises: [guise] }) })
      }
    }
  }
  spare.stop()
  return [...known.values()]
}
// saySheets says of the board's stylesheets what of them no browser takes, and which colours have no token.
function saySheets(board, isHeld, say) {
  for (const path of pathsOf(board)) {
    if (!path.endsWith('.css') || isTorn(board.text(path))) continue
    const on = (work) => (draft) => draft.edit(path, [{ start: 0, end: draft.text(path).length, text: work(draft.text(path)) }])
    for (const { title, text, same, mend } of slipped(slipsIn(board.text(path)), on, `in ${path}, `)) say(title, text, { about: `${path} ${same}`, tab: 'tokens', ...(mend && { mend }) })
  }
  const hasTokens = board.tokenSheets.length > 0
  const raw = [...Map.groupBy(whole(held(board, rgba)).filter(({ kind, how }) => kind === 'color' && how === 'none'), ({ said }) => said.toLowerCase())].map(([color, { length: n }]) => ({ color, n })).sort((a, b) => b.n - a.n)
  const times = raw.reduce((sum, one) => sum + one.n, 0)
  if (hasTokens && times && !isHeld) say('Colours without a name', `Written out although the board has tokens: ${raw.slice(0, 4).map(({ color, n }) => `${color}${n > 1 ? ` (${n} times)` : ''}`).join(', ')}${raw.length > 4 ? ` and ${raw.length - 4} more` : ''}.`, { tab: 'tokens' })
  if (!hasTokens && times > 3) say('No tokens', 'Give the colours and sizes names, and a change of one changes every screen.', { tab: 'tokens' })
}

// checkBoard is what there is to say of the board as a whole, in the same way. isHeld says that it is held to its system: then
// each colour that this does not know is told there (doc/health.js).
export function checkBoard(board, { isHeld = false } = {}) {
  const found = []
  const say = (title, text, { about = title, ...more } = {}) => found.push({ id: idOf('board', about), frame: null, key: null, keys: [], kind: 'board', title, text, grave: false, name: '', ...more })
  if (board.problem) say('board.json does not read right', board.problem, { grave: true })
  for (const [path, text] of board.texts) if (path !== 'board.json' && isTorn(text)) say('A merge conflict', `Git left both versions of a place in ${path}, between <<<<<<< and >>>>>>>. Keep one of them.`, { about: `torn ${path}`, grave: true, frame: board.frames.find(({ file }) => file === path)?.id ?? null })
  saySheets(board, isHeld, say)
  for (const { family, shows, file } of missing(board)) say(`${family} is not here`, `${file ? `${file} is not in the board’s folder` : 'Neither the board nor this computer has this typeface'}: its words show in ${shows ?? 'another'} instead. The board needs its font file.`, { tab: 'assets' })
  const { frames } = board
  const covering = frames.find((a, i) => frames.some((b, j) => j > i && pageOf(board, a) === pageOf(board, b) && a.x < b.x + b.width && b.x < a.x + a.width && a.y < b.y + b.height && b.y < a.y + a.height))
  if (covering) say('Frames lie over each other', `Move ${covering.title || covering.id} apart from the ones it covers.`, { frame: covering.id, mend: { title: 'Move it apart', work: (draft) => draft.set(covering.id, spotFor({ data: { ...draft.data, frames: draft.data.frames.filter(({ id }) => id !== covering.id) } }, covering, null, { page: pageOf(draft, covering) })) } })
  const start = board.data.start
  if (start && !board.frame(start)) say('The prototype starts nowhere', `start says ${start}, which is no frame of the board.`, frames.length ? { mend: { title: `Start at ${frames[0].title || frames[0].id}`, work: (draft) => draft.set(null, { start: frames[0].id }) } } : {})
  // Those of the design system are its own matter.
  for (const { name, file, page } of componentsOf(board).filter(({ system }) => !system)) {
    if (shownOn(page).length > 1) say('A component of two things', `${file} holds more than one element: only the first is the component.`, { about: `two ${name}` })
    if (isApart(board, file)) say(`The copies of ${name} look different`, `${file} dresses it in a <style> of its own, which no copy reads. It belongs in components.css.`, { grave: true, mend: { title: 'Move it there', work: (draft) => settle(draft, file) } })
  }
  return found
}
