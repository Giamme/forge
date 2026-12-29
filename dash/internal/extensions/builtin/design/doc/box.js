// box.js: where an element stands and how large it is: what its page says of that in the words of a canvas
// (free or in the flow; fixed, filling or hugging), and the changes of it. hold reads an element from a drawn
// frame (view/frame.js) once: a drag changes the page many times, each time from what was held at its start.
import { around, inside, leanOf, ownOf, stepsTo } from './lean.js'
import { elements, value } from './markup.js'
import { rulesOf, said, setStyle, unsaid } from './style.js'

const AXES = {
  x: { size: 'width', sides: ['Left', 'Right'], least: 'min-width', most: 'max-width', near: 'left', far: 'right', self: 'justify-self' },
  y: { size: 'height', sides: ['Top', 'Bottom'], least: 'min-height', most: 'max-height', near: 'top', far: 'bottom', self: 'align-self' },
}
// These are as large as they are by themselves, whichever sides hold them: one that is to reach from side to side says so.
const OWN = /^(img|svg|video|canvas|iframe|embed|object|table|progress|meter|dialog)$/
// What of the browser's style is held.
const HELD = `position display float direction boxSizing width height minWidth minHeight maxWidth maxHeight left top right bottom
  flexGrow flexShrink flexBasis alignSelf justifySelf marginLeft marginRight marginTop marginBottom
  paddingLeft paddingRight paddingTop paddingBottom borderLeftWidth borderRightWidth borderTopWidth borderBottomWidth
  rotate scale transform transformOrigin lineHeight backgroundColor`.split(/\s+/)

// fine is a length to a hundredth of a pixel. A rest of a sixtieth is only how the browser counts, Firefox in such parts and
// Chrome in 64ths: nobody put the thing there, so it is whole.
const fine = (n) => (Math.abs(n - Math.round(n)) < 0.02 ? Math.round(n) : Math.round(n * 100) / 100)
export const px = (n) => `${fine(n)}px`
const num = (text) => parseFloat(text) || 0

// moved is a place so many pixels on, in the words it was said in: a share of the box around stays one.
const SHARE = /^(?:calc\(\s*)?(-?[\d.]+)%(?:\s*([+-])\s*([\d.]+)px\s*\))?$/
function moved(says, now, by) {
  const [, share, sign, more] = SHARE.exec(says ?? '') ?? []
  if (!share) return px(num(now) + by)
  const n = fine(Number(`${sign ?? ''}${more ?? 0}`) + by)
  return n ? `calc(${share}% ${n < 0 ? '-' : '+'} ${Math.abs(n)}px)` : `${share}%`
}

// contentHeight is how far down a page goes, whatever its frame shows of it. What a box cuts off shows nowhere; with loose off,
// what stands free does not count: that may go past an edge, and is meant to.
export function contentHeight(view, { loose = true } = {}) {
  const { body } = view.page
  let bottom = 0
  const go = (node) => {
    for (const child of elements(node)) {
      if (child.svg) continue
      const [box, style] = [view.box(child.key), view.style(child.key)]
      if (!loose && free(style)) continue
      if (box?.height) bottom = Math.max(bottom, box.y + box.height)
      if (!/^(hidden|clip|auto|scroll)$/.test(style?.overflowY ?? '')) go(child)
    }
  }
  go(body)
  return Math.max(40, Math.ceil(bottom + (parseFloat(view.style(body.key)?.paddingBottom) || 0)))
}

// holderOf is what lays an element out: the element it stands in, past those with no box of their own.
export function holderOf(view, key) {
  let node = view.page.node(key)?.parent
  while (node?.type === 'element' && view.style(node.key)?.display === 'contents') node = node.parent
  return node?.type === 'element' ? node.key : null
}

const free = (style) => /^(absolute|fixed)$/.test(style?.position ?? '')
export const isFree = (view, key) => free(view.style(key))

// flowOf says how an element lays out what it holds: {kind: 'flex' | 'grid' | 'block', along, back, wrap,
// align}, with how it aligns its children across the way it goes (and along it in a grid).
export function flowOf(view, key) {
  const style = view.style(key)
  if (!style) return { kind: 'block', along: 'y', back: false, wrap: false }
  const rtl = style.direction === 'rtl'
  const align = { x: style.justifyItems, y: style.alignItems }
  if (/flex$/.test(style.display)) {
    const along = /^column/.test(style.flexDirection) ? 'y' : 'x'
    const turned = /reverse$/.test(style.flexDirection)
    return { kind: 'flex', along, back: along === 'x' ? turned !== rtl : turned, wrap: style.flexWrap !== 'nowrap', align: { x: style.alignItems, y: style.alignItems } }
  }
  if (/grid$/.test(style.display)) {
    const one = style.gridTemplateColumns.split(/\s+(?![^(]*\))/).length < 2
    const down = /^column/.test(style.gridAutoFlow)
    return { kind: 'grid', along: down || one ? 'y' : 'x', back: !down && !one && rtl, wrap: !one, align }
  }
  const kids = elements(view.page.node(key))
    .map((kid) => view.style(kid.key))
    .filter((s) => s && s.display !== 'none' && !free(s))
  const inline = kids.length > 0 && kids.every((s) => /^inline/.test(s.display) || s.float !== 'none')
  return { kind: 'block', along: inline ? 'x' : 'y', back: inline && rtl, wrap: inline, align }
}

// given are the sizes the tag itself says: <img width="320" height="200">.
const SIZED = /^(svg|img|video|canvas|iframe|embed|object)$/
const given = (node) => ({ x: (SIZED.test(node.tag) && value(node, 'width')) || null, y: (SIZED.test(node.tag) && value(node, 'height')) || null })

// hold reads what the changes below need to know of an element. Its box is its own, however it leans (lean.js).
export function hold(view, key) {
  const now = view.style(key)
  const style = Object.fromEntries(HELD.map((name) => [name, now[name]]))
  const holder = holderOf(view, key)
  const node = view.page.node(key)
  const lean = leanOf(view, key)
  return { view, key, tag: node.tag, given: given(node), rules: rulesOf(view, key), style, box: ownOf(view, key, lean), lean, free: free(style), flow: holder ? flowOf(view, holder) : { kind: 'block', along: 'y' } }
}

const write = (draft, held, values, target) => setStyle(draft, held.view, held.key, values, target, held.rules)
const goesAlong = ({ free, flow }, axis) => !free && flow.kind === 'flex' && flow.along === axis

// sizing says how an axis of an element gets its size: 'fixed', 'fill' (as large as there is room) or 'hug'
// (as large as what it holds), with the value its page says, when it does.
export function sizing(held, axis) {
  const { size, self } = AXES[axis]
  const { rules, style, flow } = held
  const now = said(rules, size)?.value ?? held.given[axis]
  const written = now && !/^(auto|initial|unset|inherit)$/.test(now) ? now : null
  if (held.free && isBetween(held, axis)) return { mode: 'fill', value: written }
  if (written && /^(fit-content|max-content|min-content)$/.test(written)) return { mode: 'hug', value: written }
  if (written && /^(100%|stretch|-webkit-fill-available)$/.test(written)) return { mode: 'fill', value: written }
  if (goesAlong(held, axis)) {
    if (num(style.flexGrow) > 0) return { mode: 'fill', value: written }
    if (!/^(auto|content|fit-content|max-content|min-content)?$/.test(style.flexBasis)) return { mode: 'fixed', value: style.flexBasis }
  }
  if (written) return { mode: 'fixed', value: written }
  const mode = (fills) => ({ mode: fills ? 'fill' : 'hug', value: null })
  if (held.free) return mode(false)
  if (goesAlong(held, axis)) return mode(false)
  if (flow.kind !== 'block') {
    const own = style[self === 'align-self' || flow.kind === 'flex' ? 'alignSelf' : 'justifySelf']
    return mode(/^(normal|stretch|legacy)$/.test(own === 'auto' ? flow.align[axis] : own) && !/^(img|video|canvas|input|button)$/.test(held.tag))
  }
  return mode(axis === 'x' && !/^(inline|table)/.test(style.display) && style.float === 'none')
}

// scaled is a length on the canvas in the pixels of an element that is drawn larger than it says, and inner the width or height
// for it to be so large there.
const scaled = ({ lean }, axis, length) => length / (lean?.grows[axis] ?? 1)
const inner = (held, axis, length) => Math.max(0, scaled(held, axis, length) - around(held.style, AXES[axis].size))

// setSizing has an axis of an element be 'fixed' at so many pixels on the canvas (or a value such as 50%),
// 'fill' or 'hug'.
export function setSizing(draft, held, axis, mode, to = null, target = null) {
  const { size, least, most, self, far, sides } = AXES[axis]
  const { style, flow } = held
  const main = goesAlong(held, axis)
  const auto = held.given[axis] ? 'auto' : unsaid(held, size, 'auto')
  // What reaches from side to side goes on to when its length is typed: its end goes. With a size of its own one side holds it.
  const reaches = held.free && isBetween(held, axis)
  const lets = reaches ? { [far]: unsaid(held, far, 'auto') } : null
  if (reaches && mode === 'fixed' && typeof to === 'number') write(draft, held, stretched(held, axis, 0, scaled(held, axis, to - held.box[size])), target)
  else if (mode === 'fixed') {
    const length = typeof to === 'string' ? to : inner(held, axis, to ?? held.box[size])
    const values = { [size]: typeof length === 'string' ? length : px(length), ...lets }
    // What would stretch it, squeeze it or hold it back gives way.
    if (main && (num(style.flexGrow) || num(style.flexShrink) || style.flexBasis !== 'auto')) values.flex = 'none'
    const bound = (name) => style[`${name}${size === 'width' ? 'Width' : 'Height'}`]
    if (length > num(bound('max')) && /px$/.test(bound('max'))) values[most] = 'none'
    if (length < num(bound('min')) && /px$/.test(bound('min'))) values[least] = '0'
    write(draft, held, values, target)
  } else if (mode === 'fill') {
    if (held.free) write(draft, held, { ...between(held, axis, '0', '0', 0), ...still(held, [axis]) }, target)
    else if (main) write(draft, held, { [size]: auto, flex: '1 1 0', [least]: '0' }, target)
    else if (flow.kind !== 'block') write(draft, held, { [size]: auto, [flow.kind === 'flex' ? 'align-self' : self]: 'stretch' }, target)
    else write(draft, held, { [size]: axis === 'x' && !/^(inline|table)/.test(style.display) ? auto : '100%' }, target)
  } else if (main) write(draft, held, { [size]: auto, flex: num(style.flexGrow) ? 'none' : null }, target)
  else write(draft, held, { [size]: sides[0] === 'Top' && flow.kind === 'block' ? auto : 'fit-content', ...lets }, target)
}

// ---- what stands free

const anchor = (rules, side) => !/^(auto)?$/.test(said(rules, side)?.value ?? '')

// isBetween says that a free element reaches from one side of its box to the other, and is as large as that leaves it.
function isBetween({ rules, tag, given }, axis) {
  const { size, near, far } = AXES[axis]
  if (!anchor(rules, near) || !anchor(rules, far)) return false
  const says = said(rules, size)?.value ?? given[axis] ?? 'auto'
  return (OWN.test(tag) ? /^(100%|calc\(100% - [\d.]+px\))$/ : /^(auto|initial|unset|stretch)$/).test(says)
}

// between is what a free element says to be so: how far from each side, in words, and what of the box that leaves out.
function between(held, axis, before, after, out) {
  const { size, near, far } = AXES[axis]
  return { [near]: before, [far]: after, [size]: !OWN.test(held.tag) ? unsaid(held, size, 'auto') : out ? `calc(100% - ${px(out)})` : '100%' }
}

// stretched is what it says once its start has gone by so many pixels, and it is so many larger.
function stretched(held, axis, by, more) {
  const { near, far } = AXES[axis]
  const { rules, style } = held
  const [from, to] = [num(style[near]), num(style[far])]
  return between(held, axis, moved(said(rules, near)?.value, from, by), moved(said(rules, far)?.value, to, -by - more), from + to - more)
}

// pinOf says from what of its box a free element keeps its distance along an axis: 'near' (the left or the top), 'far', 'both',
// or 'middle'.
export function pinOf(held, axis) {
  const { rules } = held
  const { near, far, sides } = AXES[axis]
  if (isBetween(held, axis)) return 'both'
  const [a, b] = [near, far].map((side) => anchor(rules, side))
  if (!a) return b ? 'far' : 'near'
  if (!b) return Number(SHARE.exec(said(rules, near).value)?.[1]) === 50 ? 'middle' : 'near'
  // With a size of its own, its margins say where it is between the two.
  const [before, after] = sides.map((side) => said(rules, `margin-${side.toLowerCase()}`)?.value === 'auto')
  return before ? (after ? 'middle' : 'far') : 'near'
}

// setPin has a free element keep its distance from something else, where it is now and as large as it is.
export function setPin(draft, held, axis, to, target = null) {
  const { view, key, rules, style } = held
  const { size, near, far, sides } = AXES[axis]
  const room = roomOf(view, key)[size]
  const long = num(style[size]) + around(style, size)
  // A margin that takes what room there is left is none once a side holds it.
  const [first, last] = sides.map((side) => ({ now: num(style[`margin${side}`]), auto: said(rules, `margin-${side.toLowerCase()}`)?.value === 'auto' }))
  const at = num(style[near]) + first.now
  const pull = to === 'middle' ? 0 : pulled(held, axis) * long
  const before = at + pull - (first.auto ? 0 : first.now)
  const after = room - at - pull - long - (last.auto ? 0 : last.now)
  const values =
    to === 'both'
      ? between(held, axis, px(before), px(after), before + after)
      : to === 'far'
        ? { [near]: unsaid(held, near, 'auto'), [far]: px(after) }
        : { [near]: to === 'middle' ? moved('50%', 0, before - room / 2) : px(before), [far]: unsaid(held, far, 'auto') }
  if (to !== 'both' && isBetween(held, axis)) values[size] = px(num(style[size]))
  write(draft, held, { ...values, ...(to !== 'middle' && still(held, [axis])) }, target)
}

// moves lists how an element is moved by shares of its own size, as what stands in a middle often is: left: 50%;
// transform: translate(-50%, -50%). parts are how far it goes across and down, and as says them in its words.
function moves({ rules }) {
  const own = said(rules, 'translate')?.value ?? 'none'
  const [, only, inside, rest] = /^translate([XY]?)\(([^()]+)\)\s*(.*)$/i.exec(said(rules, 'transform')?.value ?? '') ?? []
  const list = []
  if (own !== 'none') list.push({ name: 'translate', parts: own.split(/\s+/), as: (x, y) => `${x} ${y}` })
  if (inside) list.push({ name: 'transform', parts: [...(/y/i.test(only) ? ['0'] : []), ...inside.split(/\s*,\s*/)], as: (x, y) => `translate(${x}, ${y})${rest && ` ${rest}`}`, rest })
  return list.filter(({ parts }) => parts.some((part) => /%$/.test(part)))
}
const AT = { x: 0, y: 1 }
const pulled = (held, axis) => moves(held).reduce((sum, { parts }) => sum + (/%$/.test(parts[AT[axis]] ?? '') ? parseFloat(parts[AT[axis]]) / 100 : 0), 0)

// still is what it says to be moved so no longer along some axes.
const still = (held, axes) =>
  Object.fromEntries(
    moves(held).map(({ name, parts, as, rest }) => {
      const [x, y] = ['x', 'y'].map((axis) => (axes.includes(axis) ? '0' : (parts[AT[axis]] ?? '0')))
      return [name, x === '0' && y === '0' ? rest || unsaid(held, name, 'none') : as(x, y)]
    }),
  )

// drift is how far the start of a free element goes by itself for each pixel that it gets larger.
function drift(held, axis) {
  const pin = pinOf(held, axis)
  return pulled(held, axis) - (pin === 'far' ? 1 : pin === 'middle' && anchor(held.rules, AXES[axis].far) ? 0.5 : 0)
}

// shift moves a free element by some pixels of the canvas, by the sides it is held by; slide by those of what it stands in.
export const shift = (draft, held, { x = 0, y = 0 }, target = null) => slide(draft, held, inside(held, { x, y }), target)
function slide(draft, held, by, target) {
  const { rules, style } = held
  const values = {}
  for (const axis of ['x', 'y']) {
    if (!by[axis]) continue
    const { near, far } = AXES[axis]
    if (anchor(rules, near) || !anchor(rules, far)) values[near] = moved(said(rules, near)?.value, style[near], by[axis])
    if (anchor(rules, far)) values[far] = moved(said(rules, far)?.value, style[far], -by[axis])
  }
  write(draft, held, values, target)
}

// resize gives an element another box, in the frame's pixels. A free one stands where the box does, and keeps its distance
// from what it did.
export function resize(draft, held, to, target = null) {
  const steps = stepsTo(held, to)
  for (const axis of ['x', 'y']) {
    const [by, more] = [steps.by[axis], steps.more[axis]]
    const goes = (far) => held.free && Math.abs(far) > 0.01 && slide(draft, held, { [axis]: far }, target)
    // One of several that are sized together may only move.
    if (Math.abs(more) < 0.01) goes(by)
    else if (held.free && isBetween(held, axis)) write(draft, held, stretched(held, axis, by, more), target)
    else {
      setSizing(draft, held, axis, 'fixed', to[AXES[axis].size], target)
      goes(by - drift(held, axis) * more)
    }
  }
}

// isTag says that something in a line of text is seen to be a box, such as a key or a mark. It is as high as its letters
// there, and on its own it would be as high as a line.
export function isTag({ style, box }) {
  if (style.display !== 'inline' || !/px$/.test(style.lineHeight)) return false
  const edge = ['paddingTop', 'paddingBottom', 'borderTopWidth', 'borderBottomWidth'].reduce((sum, name) => sum + num(style[name]), 0)
  const isSeen = edge > 0 || !/^(transparent|rgba\(0, 0, 0, 0\)|)$/.test(style.backgroundColor ?? '')
  return isSeen && box.height - edge < num(style.lineHeight) * 1.5
}

// lift takes an element out of the flow, as large as it is; settle then has it stand where it should, once
// the frame has drawn it: only a drawn page knows what a free element's place is counted from. whole has the
// pixels it stands at be whole.
export function lift(draft, held) {
  write(draft, held, {
    position: 'absolute',
    left: '0',
    top: '0',
    margin: num(held.style.marginLeft) || num(held.style.marginTop) ? '0' : null,
    width: px(inner(held, 'x', held.box.width)),
    height: sizing(held, 'y').mode === 'fixed' ? px(inner(held, 'y', held.box.height)) : null,
    ...(isTag(held) && { 'line-height': 'normal' }),
  })
}
export function settle(draft, view, key, to, { whole = false } = {}) {
  const held = hold(view, key)
  if (!held.box || !to) return
  const far = inside(held, { x: to.x - held.box.x, y: to.y - held.box.y })
  const by = (axis) => {
    const now = num(held.style[AXES[axis].near])
    return whole ? Math.round(now + far[axis]) - now : far[axis]
  }
  slide(draft, held, { x: by('x'), y: by('y') })
}

// hosts says that the places of free elements are counted from an element around them. Those that stand fixed are so only from
// what is moved, turned or blurred.
const MOVED = ['transform', 'rotate', 'scale', 'translate', 'filter', 'backdropFilter']
export const hosts = (style, fixed = false) => !!style && ((!fixed && style.position !== 'static') || MOVED.some((name) => !/^(none)?$/.test(style[name] ?? '')))

// roomOf is the box that the place of a free element is counted in: the nearest one around it that holds such, inside its
// border, or the frame. Its size is in the pixels that are said there.
export function roomOf(view, key) {
  const fixed = view.style(key)?.position === 'fixed'
  for (let node = view.page.node(key)?.parent; node?.type === 'element'; node = node.parent) {
    const style = view.style(node.key)
    const lean = hosts(style, fixed) ? leanOf(view, node.key) : null
    const box = hosts(style, fixed) && ownOf(view, node.key, lean)
    if (!box) continue
    const [top, right, bottom, left] = ['Top', 'Right', 'Bottom', 'Left'].map((side) => num(style[`border${side}Width`]))
    const { x, y } = lean?.grows ?? { x: 1, y: 1 }
    return { x: box.x + left, y: box.y + top, width: box.width / x - left - right, height: box.height / y - top - bottom }
  }
  return { x: 0, y: 0, width: view.width, height: view.height }
}

// guestsOf lists the free elements in an element whose places are counted from it, or would be if it was turned or mirrored: until
// then they may be from something around it.
export function guestsOf(view, key) {
  const found = []
  const go = (node) => {
    for (const kid of elements(node)) {
      const style = kid.svg ? null : view.style(kid.key)
      if (free(style)) found.push(kid.key)
      else if (style && !hosts(style)) go(kid)
    }
  }
  go(view.page.node(key))
  return found
}

// loose is what a free element says to stand in the flow; drop puts it back there. What stands free in it goes on counting its
// place from it.
const FIRST = { position: 'static', left: 'auto', top: 'auto', right: 'auto', bottom: 'auto', inset: 'auto' }
export const loose = (held) => ({
  ...Object.fromEntries(Object.entries(FIRST).map(([name, value]) => [name, unsaid(held, name, value)])),
  ...(held.free && guestsOf(held.view, held.key).length > 0 && { position: 'relative' }),
  ...(held.free && still(held, ['x', 'y'])),
})
export const drop = (draft, held) => write(draft, held, loose(held))
