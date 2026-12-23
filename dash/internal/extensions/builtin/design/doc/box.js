// box.js: where an element stands and how large it is: what its page says of that in the words of a canvas
// (free or in the flow; fixed, filling or hugging), and the changes of it. hold reads an element from a drawn
// frame (view/frame.js) once: a drag changes the page many times, each time from what was held at its start.
import { elements, value, walk } from './markup.js'
import { rulesOf, said, setStyle } from './style.js'

const AXES = {
  x: { size: 'width', sides: ['Left', 'Right'], least: 'min-width', most: 'max-width', near: 'left', far: 'right', self: 'justify-self' },
  y: { size: 'height', sides: ['Top', 'Bottom'], least: 'min-height', most: 'max-height', near: 'top', far: 'bottom', self: 'align-self' },
}
// What of the browser's style is held.
const HELD = `position display float direction boxSizing width height minWidth minHeight maxWidth maxHeight left top right bottom
  flexGrow flexShrink flexBasis alignSelf justifySelf marginLeft marginRight marginTop marginBottom
  paddingLeft paddingRight paddingTop paddingBottom borderLeftWidth borderRightWidth borderTopWidth borderBottomWidth`.split(/\s+/)

const px = (n) => `${Math.round(n * 100) / 100}px`
const num = (text) => parseFloat(text) || 0

// contentHeight is how far down a page goes, whatever its frame shows of it.
export function contentHeight(view) {
  const { body } = view.page
  const bottom = [...walk(body)].reduce((most, node) => {
    const box = node.type === 'element' && !node.svg && view.box(node.key)
    return box && box.height ? Math.max(most, box.y + box.height) : most
  }, 0)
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

// hold reads what the changes below need to know of an element.
export function hold(view, key) {
  const now = view.style(key)
  const style = Object.fromEntries(HELD.map((name) => [name, now[name]]))
  const holder = holderOf(view, key)
  const node = view.page.node(key)
  return { view, key, tag: node.tag, given: given(node), rules: rulesOf(view, key), style, box: view.box(key), free: free(style), flow: holder ? flowOf(view, holder) : { kind: 'block', along: 'y' } }
}

const write = (draft, held, values, target) => setStyle(draft, held.view, held.key, values, target, held.rules)
const goesAlong = ({ free, flow }, axis) => !free && flow.kind === 'flex' && flow.along === axis

// sizing says how an axis of an element gets its size: 'fixed', 'fill' (as large as there is room) or 'hug'
// (as large as what it holds), with the value its page says, when it does.
export function sizing(held, axis) {
  const { size, near, far, self } = AXES[axis]
  const { rules, style, flow } = held
  const now = said(rules, size)?.value ?? held.given[axis]
  const written = now && !/^(auto|initial|unset|inherit)$/.test(now) ? now : null
  if (written && /^(fit-content|max-content|min-content)$/.test(written)) return { mode: 'hug', value: written }
  if (written && /^(100%|stretch|-webkit-fill-available)$/.test(written)) return { mode: 'fill', value: written }
  if (goesAlong(held, axis)) {
    if (num(style.flexGrow) > 0) return { mode: 'fill', value: written }
    if (!/^(auto|content|fit-content|max-content|min-content)?$/.test(style.flexBasis)) return { mode: 'fixed', value: style.flexBasis }
  }
  if (written) return { mode: 'fixed', value: written }
  const mode = (fills) => ({ mode: fills ? 'fill' : 'hug', value: null })
  if (held.free) return mode(anchor(rules, near) && anchor(rules, far))
  if (goesAlong(held, axis)) return mode(false)
  if (flow.kind !== 'block') {
    const own = style[self === 'align-self' || flow.kind === 'flex' ? 'alignSelf' : 'justifySelf']
    return mode(/^(normal|stretch|legacy)$/.test(own === 'auto' ? flow.align[axis] : own) && !/^(img|video|canvas|input|button)$/.test(held.tag))
  }
  return mode(axis === 'x' && !/^(inline|table)/.test(style.display) && style.float === 'none')
}

// inner is the width or height to write for an element to be so large on the canvas.
function inner({ style }, axis, length) {
  const around = style.boxSizing === 'border-box' ? 0 : AXES[axis].sides.reduce((sum, side) => sum + num(style[`padding${side}`]) + num(style[`border${side}Width`]), 0)
  return Math.max(0, length - around)
}

// unsay takes a property away from an element; where a rule it shares with others says one, it says the
// first value over it.
function unsay(rules, name, first) {
  const now = said(rules, name)
  return now && !now.entry.own ? first : null
}

// setSizing has an axis of an element be 'fixed' at so many pixels on the canvas (or a value such as 50%),
// 'fill' or 'hug'.
export function setSizing(draft, held, axis, mode, to = null, target = null) {
  const { size, least, most, self, sides } = AXES[axis]
  const { rules, style, flow } = held
  const main = goesAlong(held, axis)
  const auto = held.given[axis] ? 'auto' : unsay(rules, size, 'auto')
  if (mode === 'fixed') {
    const length = typeof to === 'string' ? to : inner(held, axis, to ?? held.box[size])
    const values = { [size]: typeof length === 'string' ? length : px(length) }
    // What would stretch it, squeeze it or hold it back gives way.
    if (main && (num(style.flexGrow) || num(style.flexShrink) || style.flexBasis !== 'auto')) values.flex = 'none'
    const bound = (name) => style[`${name}${size === 'width' ? 'Width' : 'Height'}`]
    if (length > num(bound('max')) && /px$/.test(bound('max'))) values[most] = 'none'
    if (length < num(bound('min')) && /px$/.test(bound('min'))) values[least] = '0'
    write(draft, held, values, target)
  } else if (mode === 'fill') {
    if (held.free) write(draft, held, { [size]: '100%' }, target)
    else if (main) write(draft, held, { [size]: auto, flex: '1 1 0', [least]: '0' }, target)
    else if (flow.kind !== 'block') write(draft, held, { [size]: auto, [flow.kind === 'flex' ? 'align-self' : self]: 'stretch' }, target)
    else write(draft, held, { [size]: axis === 'x' && !/^(inline|table)/.test(style.display) ? auto : '100%' }, target)
  } else if (main) write(draft, held, { [size]: auto, flex: num(style.flexGrow) ? 'none' : null }, target)
  else write(draft, held, { [size]: sides[0] === 'Top' && flow.kind === 'block' ? auto : 'fit-content' }, target)
}

const anchor = (rules, side) => !/^(auto)?$/.test(said(rules, side)?.value ?? '')

// shift moves a free element by some pixels, by the sides it is held by.
export function shift(draft, held, by, target = null) {
  const values = {}
  for (const axis of ['x', 'y']) {
    if (!by[axis]) continue
    const { near, far } = AXES[axis]
    if (anchor(held.rules, near) || !anchor(held.rules, far)) values[near] = px(num(held.style[near]) + by[axis])
    if (anchor(held.rules, far)) values[far] = px(num(held.style[far]) - by[axis])
  }
  write(draft, held, values, target)
}

// resize gives an element another box, in the frame's pixels. A free one stands where the box does.
export function resize(draft, held, to, target = null) {
  const { box, style, rules } = held
  for (const axis of ['x', 'y']) {
    const { size, near, far } = AXES[axis]
    if (Math.abs(to[size] - box[size]) < 0.01) continue
    setSizing(draft, held, axis, 'fixed', to[size], target)
    if (!held.free) continue
    const values = {}
    if (anchor(rules, near) || !anchor(rules, far)) {
      if (Math.abs(to[axis] - box[axis]) > 0.01) values[near] = px(num(style[near]) + to[axis] - box[axis])
      if (anchor(rules, far)) values[far] = unsay(rules, far, 'auto')
    } else values[far] = px(num(style[far]) - (to[axis] + to[size] - box[axis] - box[size]))
    write(draft, held, values, target)
  }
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
  })
}
export function settle(draft, view, key, to, { whole = false } = {}) {
  const held = hold(view, key)
  if (!held.box || !to) return
  const by = (axis) => {
    const now = num(held.style[AXES[axis].near])
    const far = to[axis] - held.box[axis]
    return whole ? Math.round(now + far) - now : far
  }
  shift(draft, held, { x: by('x'), y: by('y') })
}

// corner is where the place of a free element is counted from: the nearest box around it that holds such, or
// the frame.
export function corner(view, key) {
  for (let node = view.page.node(key)?.parent; node?.type === 'element'; node = node.parent) {
    const style = view.style(node.key)
    const box = style && (style.position !== 'static' || !/^(none)?$/.test(style.transform ?? '')) && view.box(node.key)
    if (box) return { x: box.x + num(style.borderLeftWidth), y: box.y + num(style.borderTopWidth) }
  }
  return { x: 0, y: 0 }
}

// drop puts a free element back in the flow.
export function drop(draft, held) {
  const first = { position: 'static', left: 'auto', top: 'auto', right: 'auto', bottom: 'auto', inset: 'auto' }
  write(draft, held, Object.fromEntries(Object.entries(first).map(([name, value]) => [name, unsay(held.rules, name, value)])))
}
