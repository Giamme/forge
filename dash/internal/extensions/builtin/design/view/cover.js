// cover.js: where one thing on a page lies over the words of another, as easily happens to what is placed freely: whoever reads
// the page misses what is under it. What lies over a page for a reason, as a dialog, a menu or a bar that stays where it is, is
// left alone.
import { ownOf } from '../doc/lean.js'
import { inside, texts, value } from '../doc/markup.js'
import { colour, decorates, isShown, once, says, solid, strips } from './shows.js'
import { sift } from './soon.js'

// ---- what is painted over what

// What an element holds is painted in this order: what is placed under it, the grounds of its blocks, what floats, its words and
// what stands among them or in a row, what is placed, and what is placed higher still.
const [GROUND, FLOAT, LINE, PLACED] = [0, 1, 2, 3]
const PICTURE = /^(img|video|canvas|iframe|svg)$/

const does = (style, name, not = 'none') => (style[name] ?? not) !== not
const ALONE = ['transform', 'rotate', 'scale', 'translate', 'filter', 'backdropFilter', 'perspective', 'clipPath', 'maskImage']
const isAlone = (style) => solid(style) < 1 || ALONE.some((name) => does(style, name)) || does(style, 'mixBlendMode', 'normal') || style.isolation === 'isolate'

// turnsOf tells when something is painted, as the steps from the page down to it: each [when in its layer, which on the page].
function turnsOf(view, nodes) {
  const number = new Map(nodes.map((node, i) => [node, i]))
  // A layer is painted as one thing. One that is `alone` holds what is placed in it as well: else that is the page's.
  const layer = once((node) => {
    const { alone, here } = number.has(node.parent) ? layer(node.parent) : { alone: [], here: [] }
    const [style, n] = [view.style(node.key), number.get(node)]
    const isPlaced = style.position !== 'static'
    const stands = /flex|grid/.test(view.style(node.parent.key)?.display ?? '')
    const z = isPlaced || stands ? parseInt(style.zIndex, 10) : NaN
    if (Number.isFinite(z) || /^(fixed|sticky)$/.test(style.position) || isAlone(style)) {
      const own = [...alone, [z < 0 ? z : PLACED + (z || 0), n]]
      return { alone: own, here: own, own }
    }
    const own = isPlaced ? [...alone, [PLACED, n]] : does(style, 'float') ? [...here, [FLOAT, n]] : stands || /^inline-/.test(style.display) ? [...here, [LINE, n]] : null
    return { alone, here: own ?? here, own }
  })
  const isInLine = (node) => PICTURE.test(node.tag) || view.style(node.key).display === 'inline'
  return {
    ground: once((node) => layer(node).own ?? [...layer(node).here, [isInLine(node) ? LINE : GROUND, number.get(node)]]),
    words: once((node) => [...layer(node).here, [LINE, number.get(node)]]),
  }
}

function isAbove(a, b) {
  for (const [i, [when, which]] of a.entries()) {
    if (!b[i]) return true // b is the ground that a stands on
    const by = when - b[i][0] || which - b[i][1]
    if (by) return by > 0
  }
  return false
}

// ---- where something shows

const px = (said, of) => (/%$/.test(said) ? (parseFloat(said) / 100) * of : parseFloat(said)) || 0

const within = ({ x, y, width, height }, edge = 0) => (at) => at.x > x + edge && at.x < x + width - edge && at.y > y + edge && at.y < y + height - edge

// shapeOf tells of a point whether it is on an element, which may be turned, have round corners or go over several lines.
function shapeOf(view, { key, tag }) {
  const style = view.style(key)
  if (style.display === 'inline' && !PICTURE.test(tag)) {
    const pieces = view.pieces(key).map((box) => within(box, 1))
    return (at) => pieces.some((isIn) => isIn(at))
  }
  const { x, y, width, height, turn = 0 } = ownOf(view, key)
  const [cos, sin] = [Math.cos((turn * Math.PI) / 180), Math.sin((turn * Math.PI) / 180)]
  const corner = (name) => {
    const [across, down = across] = (style[`border${name}Radius`] ?? '').split(' ')
    const [a, b] = [px(across, width), px(down, height)]
    const fits = Math.min(1, width / (2 * a || 1), height / (2 * b || 1))
    return [a * fits, b * fits]
  }
  const corners = ['TopLeft', 'TopRight', 'BottomLeft', 'BottomRight'].map(corner)
  return (at) => {
    const [dx, dy] = [at.x - x - width / 2, at.y - y - height / 2]
    const [right, down] = [dx * cos + dy * sin, dy * cos - dx * sin]
    const [a, b] = corners[(down < 0 ? 0 : 2) + (right < 0 ? 0 : 1)]
    const [out, low] = [Math.abs(right) - width / 2 + a, Math.abs(down) - height / 2 + b] // from where the corner begins to be round
    if (out > a - 1 || low > b - 1) return false
    return out <= 0 || low <= 0 || (out / a) ** 2 + (low / b) ** 2 <= 1
  }
}

// inkOf tells the same of a drawing: an icon is in the way as a whole, of a larger one what is filled is. by leads from the frame's
// own pixels to those of a shape, so that it makes no difference where the canvas has gone since. For a shape that is scaled to
// nothing there is no such way, and it is nowhere.
const isIcon = (view, { key, tag }) => tag === 'svg' && Math.max(view.box(key).width, view.box(key).height) <= 64
function inkOf(view, { key, tag }) {
  const box = view.box(key)
  if (isIcon(view, { key, tag })) return within(box, 0.1 * Math.min(box.width, box.height))
  const [[left, top], [right]] = [view.onScreen({ x: 0, y: 0 }), view.onScreen({ x: 1, y: 0 })]
  const onScreen = new DOMMatrix([right - left, 0, 0, right - left, left, top])
  const parts = [...view.el(key).querySelectorAll('path, rect, circle, ellipse, polygon')].slice(0, 100).flatMap((el) => {
    const { fill, fillOpacity, visibility } = getComputedStyle(el)
    const isFilled = /^url/.test(fill) || (colour(fill)?.[3] ?? 0) * (parseFloat(fillOpacity) || 0) >= HALF
    const isSeen = isFilled && visibility === 'visible' && !el.closest('defs, clipPath, mask, symbol, pattern, marker')
    const at = isSeen && el.isPointInFill && el.getScreenCTM()
    return at ? [{ el, by: DOMMatrix.fromMatrix(at).inverse().multiply(onScreen) }] : []
  })
  return ({ x, y }) => parts.some(({ el, by }) => el.isPointInFill(new DOMPoint(x, y).matrixTransform(by)))
}

// cutsOf are the things that cut off what of an element is outside of them. What is placed only heeds those that it stands by.
function cutsOf(view, page, node) {
  const cuts = []
  let { position } = view.style(node.key)
  for (let up = node.parent; up?.type === 'element' && up !== page.body; up = up.parent) {
    const style = view.style(up.key)
    if (/^(absolute|fixed)$/.test(position) && style.position === 'static' && !isAlone(style)) continue
    if (style.overflowX !== 'visible') cuts.push(up)
    ;({ position } = style)
  }
  return cuts
}

// lettersOf are the boxes of the letters of a text, line by line. A line is higher than they are: what only touches it hides nothing.
const lettersOf = (view, { key }) => view.lines(key).map(({ x, y, width, height }) => ({ x, y: y + 0.2 * height, width, height: 0.6 * height }))

// spots are points spread over some boxes, each for as much of them as any other of its box.
const spots = (boxes) =>
  boxes.flatMap(({ x, y, width, height }) => {
    const n = Math.min(Math.max(Math.round(width / 2), 1), 400)
    return [1, 3, 5].flatMap((down) => Array.from({ length: n }, (_, i) => ({ x: x + ((i + 0.5) * width) / n, y: y + (down * height) / 6, wide: width / n, high: height / 3 })))
  })

// around is how much room some spots take.
function around(list) {
  const span = (at, size) => Math.max(...list.map((one) => one[at] + one[size] / 2)) - Math.min(...list.map((one) => one[at] - one[size] / 2))
  return { width: span('x', 'wide'), height: span('y', 'high') }
}

// ---- what lies over words

const HALF = 0.5 // how solid something is that hides what is under it
const FAINT = 0.2 // and words that are there to be read
const LETTER = 0.28 // of the square of the letters' height: less than half of one
const BAR = 120 // px that a bar along an edge of the page is high at most

// What lies over a page for a reason says so in its role, or is called so.
const ROLES = /\b(dialog|alertdialog|menu|listbox|tooltip|status|alert)\b/
const NAMES = /\b(dialog|modal|menu|popover|popup|dropdown|tooltip|toast|snackbar|drawer|sheet)\b/i
const isRaised = (view, node) =>
  node.tag === 'dialog' || value(node, 'popover') !== null || ROLES.test(value(node, 'role') ?? '') || ['class', 'id', 'data-name'].some((name) => NAMES.test(value(node, name) ?? '')) || /^(fixed|sticky)$/.test(view.style(node.key).position)

const isOver = (a, b) => Math.min(a.x + a.width, b.x + b.width) - Math.max(a.x, b.x) > 1.5 && Math.min(a.y + a.height, b.y + b.height) - Math.max(a.y, b.y) > 1.5

// covered finds what is in the way of the words of something else on a page as it is drawn, nodes its elements in their order:
// [{node, how, parts}]. node is what somebody would move, how what it does: it `hides` them, has `words` of its own there or lies
// `under` them as an icon, and parts are the texts, {node, share, width, height} with how much of each is concerned. It yields
// where it may be interrupted (soon.js).
const HOWS = ['hides', 'words', 'under']
export function* covered({ view, page, frame, nodes }) {
  const boxOf = (node) => view.box(node.key)
  const styleOf = (node) => view.style(node.key)
  const strength = once((node) => (node.type === 'element' && node !== page.body ? solid(styleOf(node)) * strength(node.parent) : 1))
  // ground is how solid an element is that hides what is under it: a colour, or a picture that does not only decorate.
  const ground = once((node) => {
    const { backgroundColor, backgroundImage: image = 'none' } = styleOf(node)
    const isPicture = PICTURE.test(node.tag) && (node.tag === 'svg' || !decorates(node))
    const isPainted = /url\(/.test(image) || (/gradient\(/.test(image) && !/rgba\(|transparent| \/ /.test(image))
    return strength(node) * (isPicture || isPainted ? 1 : (colour(backgroundColor)?.[3] ?? 0))
  })
  const things = yield* sift(nodes, (node) => node !== page.body && (!node.svg || node.tag === 'svg') && isShown(view, node.key))
  const grounds = yield* sift(things, (node) => ground(node) > 0)
  const written = yield* sift(things, (node) => !node.svg && says(page, node) && !decorates(node) && strength(node) * (colour(styleOf(node).color)?.[3] ?? 1) > FAINT)
  if (!written.length || grounds.length + written.length < 2) return []

  const turns = turnsOf(view, nodes)
  const shape = once((node) => (node.tag === 'svg' && !(colour(styleOf(node).backgroundColor)?.[3] >= HALF) ? inkOf : shapeOf)(view, node))
  const shapes = once((node) => [node, ...cutsOf(view, page, node)].map(shape))
  const isTurned = once((node) => !!ownOf(view, node.key).turn)
  // What covers a page and lets it through is the shade under something that lies on top of it, as a dialog does.
  const shades = grounds.filter((node) => ground(node) < 1 && !node.svg && boxOf(node).width > frame.width * 0.9 && boxOf(node).height > frame.height * 0.6)
  const isBar = ({ x, y, width, height }) => x < 24 && x + width > frame.width - 24 && height <= BAR && (y < 24 || y + height > frame.height - 24)
  const isMeant = (node, under) => {
    for (let up = node; !inside(under, up); up = up.parent) if (isRaised(view, up) || (boxOf(up) && isBar(boxOf(up)))) return true
    return shades.some((one) => isAbove(turns.ground(one), turns.words(under)) && (inside(node, one) || isAbove(turns.ground(node), turns.ground(one))))
  }
  // An icon under words is in their way too, where nothing solid is between the two. A number may stand in one, as in a bag.
  const isUnder = (icon, words) => {
    if (!isIcon(view, icon) || texts(page.text, words).length < 4) return false
    for (let up = words; !inside(icon, up); up = up.parent) if (ground(up) >= HALF && isAbove(turns.ground(up), turns.ground(icon))) return false
    return true
  }
  const howOf = (node, isText, under) => (isText ? isAbove(turns.words(node), turns.words(under)) && 'words' : isAbove(turns.ground(node), turns.words(under)) ? 'hides' : isUnder(node, under) && 'under')
  // placed is what somebody would move to have an element away from another one.
  const placed = (node, other) => {
    for (let up = node; !inside(other, up); up = up.parent) if (styleOf(up).position !== 'static') return up
    return null
  }
  // Words of one paragraph stand beside each other, whatever the boxes around them say.
  const paragraph = once((node) => (styleOf(node).display === 'inline' && !PICTURE.test(node.tag) && node.parent !== page.body ? paragraph(node.parent) : node))

  const found = new Map()
  const [groundsAt, writtenAt] = [strips(grounds.filter((node) => ground(node) >= HALF), boxOf), strips(written, boxOf)]
  for (const under of written) {
    yield null
    const box = boxOf(under)
    const near = [...groundsAt(box).filter((node) => !inside(under, node)).map((node) => [node, false]), ...writtenAt(box).map((node) => [node, true])].filter(([node]) => isOver(boxOf(node), box) && paragraph(node) !== paragraph(under))
    if (!near.length) continue
    // What costs more is only asked of what is over the letters themselves.
    const letters = lettersOf(view, under)
    const ways = near.filter(([node]) => letters.some((one) => isOver(one, boxOf(node)))).map(([node, isText]) => ({ node, how: howOf(node, isText, under) }))
    const over = ways.filter(({ node, how }) => how && !isMeant(node, under) && !(how === 'words' && isTurned(node)))
    if (!over.length || isTurned(under)) continue

    const cuts = [...(styleOf(under).overflowX === 'visible' ? [] : [under]), ...cutsOf(view, page, under)].map(shape)
    let left = spots(letters).filter((at) => at.x > 0 && at.x < frame.width && at.y > 0 && cuts.every((isIn) => isIn(at)))
    const all = left.length
    const least = LETTER * Math.max(...letters.map(({ height }) => height)) ** 2
    for (const { node, how } of over) {
      const own = how === 'words' ? lettersOf(view, node).map((one) => within(one)) : null
      const isIn = own ? (at) => own.some((one) => one(at)) : (at) => shapes(node).every((one) => one(at))
      const there = left.filter(isIn)
      if (there.reduce((sum, { wide, high }) => sum + wide * high, 0) < least) continue
      left = left.filter((at) => !isIn(at))
      const mine = placed(node, under)
      const other = !mine && how !== 'hides' && placed(under, node)
      const one = found.get(other || mine || node) ?? { node: other || mine || node, how, parts: [] }
      found.set(one.node, one)
      if (HOWS.indexOf(how) < HOWS.indexOf(one.how)) one.how = how
      one.parts.push({ node: other ? node : under, share: there.length / all, ...around(there) })
    }
  }
  return [...found.values()]
}
