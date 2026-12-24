// colors.js: the colours of a drawing, each with every place that says it, and one changed wherever it is.
import * as css from '../~kit/css.js'
import { hasInside } from '../geo/path.js'
import { apart, read, write } from './color.js'
import { isShape, kindOf, pathOf } from './measure.js'
import { dress, stylesOf } from './style.js'
import { attr, walk } from './xml.js'

export const PAINTS = ['fill', 'stroke', 'stop-color', 'flood-color', 'lighting-color', 'color']
export const INK = { light: '#16181d', dark: '#f1f2f4' } // what currentColor is on a light and on a dark ground
export const OPACITY = { fill: 'fill-opacity', stroke: 'stroke-opacity', 'stop-color': 'stop-opacity', 'flood-color': 'flood-opacity' }

// colorKey is one name for a colour however it is written: #rrggbb, or currentcolor; null for none and for a gradient.
export function colorKey(text) {
  const said = String(text ?? '').trim().toLowerCase()
  if (said === 'currentcolor') return said
  const found = read(said)
  return found && (found[3] || said !== 'transparent') ? long(write(found)) : null
}
const long = (hex) => (hex.length === 4 ? `#${[...hex.slice(1)].map((c) => c + c).join('')}` : hex)

// isPaint says whether a browser takes a text as a paint: a colour that reads, one that only a page knows, none, or a link
// to a gradient.
export const isPaint = (text) => colorKey(text) !== null || /^(none|transparent|inherit|initial|unset|context-(fill|stroke)|url\(.+|(var|light-dark|color-mix|color|lab|lch)\(.+\))$/i.test(String(text).trim())

// colorsOf lists a drawing's colours, the one used most first: {key, value (as it is written first), uses, count}. A use
// is {node, name, where: 'attribute' | 'style' | 'rule', from, to}, in a rule with its place in the file. Black that
// nobody wrote, on a shape with no fill, is one too: {node, name: 'fill', where: 'nowhere'}.
export function colorsOf(drawing) {
  const found = new Map()
  const add = (value, use) => {
    const key = colorKey(value)
    if (!key) return
    if (!found.has(key)) found.set(key, { key, value: value.trim(), uses: [] })
    found.get(key).uses.push(use)
  }
  if (!drawing.root) return []
  const styles = stylesOf(drawing)
  walk(drawing.root, (node) => {
    const style = attr(node, 'style')
    const inline = style ? css.inline(style) : null
    for (const name of PAINTS) {
      const own = attr(node, name)
      if (own !== undefined) add(own, { node, name, where: 'attribute' })
      const decl = inline && css.declOf(inline, name)
      if (decl) add(decl.value, { node, name, where: 'style' })
    }
    const drawn = isShape(node) || kindOf(node) === 'text'
    if (drawn && !styles.from(node, 'fill') && (!isShape(node) || hasInside(pathOf(drawing, node)))) add('black', { node, name: 'fill', where: 'nowhere' })
    return kindOf(node) !== 'clipPath' && kindOf(node) !== 'mask'
  })
  for (const { node, items } of styles.sheets) {
    for (const item of css.walk(items)) {
      if (item.kind !== 'decl' || !PAINTS.includes(item.name)) continue
      add(item.value, { node, name: item.name, where: 'rule', from: node.head + item.from, to: node.head + item.to })
    }
  }
  return [...found.values()].map((one) => ({ ...one, count: one.uses.length })).sort((a, b) => b.count - a.count)
}

// paint gives an element a colour: its opacity, when the colour has one, is said beside it.
export function paint(change, node, name, value) {
  const colour = read(value)
  if (!colour) return dress(change, node, name, value)
  if (colour[3] < 1 && OPACITY[name]) dress(change, node, OPACITY[name], Math.round(colour[3] * 100) / 100)
  return dress(change, node, name, colour[3] < 1 ? write(colour) : value)
}

// recolor puts one colour in another's place, wherever a drawing says it. Black that nobody wrote is written on the
// drawing itself, where all that say nothing take it from.
export function recolor(change, color, to) {
  const { drawing } = change
  const nowhere = color.uses.filter((use) => use.where === 'nowhere')
  for (const use of color.uses) {
    if (use.where === 'rule') change.swap(use.from, use.to, to)
    else if (use.where === 'attribute') change.set(use.node, use.name, to)
    else if (use.where === 'style') {
      const inline = change.now(use.node, 'style')
      change.set(use.node, 'style', css.apply(inline, css.setDecl(inline, css.inline(inline), use.name, to)))
    }
  }
  if (nowhere.length) change.set(drawing.root, 'fill', to)
  return change
}

// nearest finds the colour of a list that looks most like one: {color, apart}.
export function nearest(value, list) {
  const own = read(value)
  let best = null
  for (const color of list) {
    const other = read(color)
    const by = own && other ? apart(own, other) : Infinity
    if (!best || by < best.apart) best = { color, apart: by }
  }
  return best
}
