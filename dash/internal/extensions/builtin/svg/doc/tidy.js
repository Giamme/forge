// tidy.js: a drawing with nothing in it that says nothing: what editors leave behind, what is so anyway, numbers finer
// than anybody sees. It looks the same, and stays one that a person can read and change.
import * as css from '../~kit/css.js'
import * as matrix from '../geo/matrix.js'
import { length, number } from '../geo/number.js'
import { read as readPath, write as writePath } from '../geo/path.js'
import { pointsOf } from '../geo/shapes.js'
import { clean } from '../geo/simple.js'
import { read as readColor, write as writeColor } from './color.js'
import { PAINTS } from './colors.js'
import { decimalsOf, namedIn } from './decimals.js'
import { Change, Draft, Drawing, unitOf } from './drawing.js'
import { inNumbers, thicken, tied, ungroup } from './edit.js'
import { drawnKids, isGroup, isShape, kindOf, pathOf, targetOf, wordsOf } from './measure.js'
import { INITIAL, inherits, isProperty, stylesOf } from './style.js'
import { attr, isElement, localName, walk } from './xml.js'

const NAMESPACES = { 'http://www.w3.org/2000/svg': 'svg', 'http://www.w3.org/1999/xlink': 'xlink', 'http://www.w3.org/XML/1998/namespace': 'xml', 'http://www.w3.org/1999/xhtml': 'html' }

// everything goes through all nodes below one, comments and words too; fn answers false to go no deeper.
function everything(node, fn) {
  for (const kid of node.kids ?? []) if (fn(kid) !== false) everything(kid, fn)
}

// referred lists the ids that something in a drawing names.
export function referred(drawing) {
  const ids = new Set()
  for (const node of drawing.elements.values()) {
    for (const { name, value } of node.attrs) {
      if (/^aria-(labelledby|describedby)$/.test(name)) for (const id of value.split(/\s+/)) ids.add(id)
      else if (/^(begin|end)$/.test(name)) for (const [, id] of value.matchAll(/([\w-]+)\.(?:begin|end|click)/g)) ids.add(id)
      else for (const id of namedIn(value)) ids.add(id)
    }
  }
  for (const { text, items } of stylesOf(drawing).sheets) {
    for (const [, id] of text.matchAll(/url\(\s*["']?#([^"')\s]+)/g)) ids.add(id)
    for (const item of css.walk(items)) if (item.kind === 'rule') for (const [, id] of item.selector.matchAll(/#([\w-]+)/g)) ids.add(id)
  }
  return ids
}

// unseen says why an element draws nothing, and never will unless somebody changes it: '' when it does draw.
export function unseen(drawing, node) {
  const styles = stylesOf(drawing)
  const kind = kindOf(node)
  if (styles.said(node, 'display')?.value === 'none') return 'hidden'
  if (styles.said(node, 'opacity') && styles.number(node, 'opacity') === 0) return 'clear'
  if (isGroup(node)) return drawnKids(node).length ? '' : 'empty'
  if (kind === 'text') return wordsOf(node).trim() ? '' : 'empty'
  if (kind === 'use') return targetOf(drawing, node) || !attr(node, 'href')?.startsWith('#') ? '' : 'leads nowhere'
  if (!isShape(node)) return ''
  const path = pathOf(drawing, node)
  if (!path?.length) return 'empty'
  const bare = (name) => /^(none|transparent)$/.test(styles.get(node, name)) || styles.number(node, `${name}-opacity`) === 0
  const line = !bare('stroke') && styles.number(node, 'stroke-width') > 0
  if (line || ['marker-start', 'marker-mid', 'marker-end'].some((name) => styles.get(node, name) && styles.get(node, name) !== 'none')) return ''
  return bare('fill') || kind === 'line' ? 'no paint' : ''
}

// ---- the steps: each a change of what the one before left

// A comment that says whose a drawing is stays.
const WHOSE = /^!|licen[cs]e|copyright|©|\(c\) ?\d|@preserve|spdx/i

// leftovers takes out what editors and generators write for themselves.
function leftovers(change) {
  const { drawing } = change
  let n = 0
  const ours = new Set(['', 'xml', 'xlink'])
  const own = new Map()
  for (const { attrs } of drawing.elements.values()) {
    for (const { name, value } of attrs) {
      if (!name.startsWith('xmlns:')) continue
      own.set(name.slice(6), value)
      if (NAMESPACES[value]) ours.add(name.slice(6))
    }
  }
  const prefix = (name) => (name.includes(':') ? name.slice(0, name.indexOf(':')) : '')
  const used = new Set()
  const before = drawing.top.kids.slice(0, drawing.top.kids.indexOf(drawing.root))
  const gone = (node) => {
    n++
    // What stands before the drawing goes with the line's end after it, all else with the one before it.
    if (before.includes(node)) change.swap(node.from, node.to + /^\s*/.exec(drawing.text.slice(node.to))[0].length, '')
    else change.remove(node)
    return false
  }
  const text = [...drawing.elements.values()].some((node) => kindOf(node) === 'text')
  everything(drawing.top, (node) => {
    if (node.kind === 'comment') return WHOSE.test(node.text) ? true : gone(node)
    if (node.kind === 'instruction' || node.kind === 'doctype') return gone(node)
    if (node.kind !== 'element') return true
    if (!ours.has(prefix(node.name)) || localName(node.name) === 'metadata') return gone(node)
    used.add(prefix(node.name))
    for (const { name, value } of node.attrs) {
      if (name.startsWith('xmlns')) continue
      const says = ours.has(prefix(name)) && !/^(version|baseProfile|enable-background|data-name)$/.test(name) && !(name === 'xml:space' && !text) && !(/^(style|class|id)$/.test(name) && !value.trim())
      if (says) used.add(prefix(name))
      else {
        n++
        change.set(node, name, null)
      }
    }
    return true
  })
  for (const node of drawing.elements.values()) {
    for (const { name } of node.attrs) if (name.startsWith('xmlns:') && !used.has(name.slice(6))) change.set(node, name, null)
  }
  return n
}

// plainly says as attributes what a style attribute says, and a rule that is for one element.
function plainly(change) {
  const { drawing } = change
  const styles = stylesOf(drawing)
  let n = 0
  for (const node of drawing.elements.values()) {
    const style = attr(node, 'style')
    if (!style) continue
    const rest = []
    for (const decl of css.inline(style).items) {
      const ruled = styles.hits(node).some(({ rule }) => css.declOf(rule, decl.name))
      if (decl.kind !== 'decl' || !isProperty(decl.name) || ruled || /var\(|calc\(/.test(decl.value)) rest.push(style.slice(decl.start, decl.end))
      else {
        n++
        change.set(node, decl.name, decl.value)
      }
    }
    change.set(node, 'style', rest.join('; ') || null)
  }
  return n
}

// CLASS is a rule for a class that one element has: what Illustrator writes for every shape.
const CLASS = /^\.([\w-]+)$/
function rules(change) {
  const { drawing } = change
  const styles = stylesOf(drawing)
  const nodes = [...drawing.elements.values()]
  const classes = (node) => (attr(node, 'class') ?? '').split(/\s+/).filter(Boolean)
  let n = 0
  for (const sheet of styles.sheets) {
    // Only a sheet of such rules: in another one what they say may hang on their order.
    if (!sheet.items.length || !sheet.items.every((rule) => rule.kind === 'rule' && css.split(rule.selector).every((one) => CLASS.test(one)) && rule.items.every((decl) => decl.kind === 'decl' && isProperty(decl.name) && !decl.important))) continue
    const uses = (name) => nodes.filter((node) => classes(node).includes(name)).length
    const names = [...new Set(sheet.items.flatMap((rule) => css.split(rule.selector).map((one) => one.slice(1))))]
    if (names.some((name) => uses(name) > 1) && sheet.items.length > 0 && nodes.length > 40) continue
    for (const node of nodes) {
      const own = classes(node).filter((name) => names.includes(name))
      if (!own.length) continue
      for (const rule of sheet.items) {
        if (!css.split(rule.selector).some((one) => own.includes(one.slice(1)))) continue
        for (const decl of rule.items) if (!css.declOf(css.inline(attr(node, 'style') ?? ''), decl.name)) change.set(node, decl.name, decl.value)
      }
      change.set(node, 'class', classes(node).filter((name) => !names.includes(name)).join(' ') || null)
      n++
    }
    change.remove(sheet.node)
  }
  return n
}

const ZERO = { rect: ['x', 'y'], image: ['x', 'y'], use: ['x', 'y'], svg: ['x', 'y'], circle: ['cx', 'cy'], ellipse: ['cx', 'cy'], line: ['x1', 'y1', 'x2', 'y2'], text: ['x', 'y'] }

// useless takes out what an element would have without saying it, and what is said of a stroke where there is none.
function useless(change) {
  const { drawing } = change
  const styles = stylesOf(drawing)
  let n = 0
  const drop = (node, name) => {
    n++
    change.set(node, name, null)
  }
  const same = (a, b) => a === b || (readColor(a) && readColor(b) && writeColor(readColor(a)) === writeColor(readColor(b)) && readColor(a)[3] === readColor(b)[3]) || (parseFloat(a) === parseFloat(b) && /^[\d.\s]+(px)?$/.test(a) && /^[\d.\s]+(px)?$/.test(b))
  const cuts = [...drawing.elements.values()].some((node) => kindOf(node) === 'clipPath')
  const words = [...drawing.elements.values()].some((node) => kindOf(node) === 'text')
  const shared = referred(drawing)
  // draws answers which paints anything in an element has: a group's word on strokes is for them.
  const draws = (node, name) => {
    if (shared.has(attr(node, 'id'))) return true
    if (isShape(node) || /^(text|tspan|use)$/.test(kindOf(node))) return kindOf(node) === 'use' || !/^(none|transparent)$/.test(styles.get(node, name))
    return node.kids.some((kid) => isElement(kid) && draws(kid, name))
  }
  const go = (node) => {
    if (kindOf(node) === 'style') return
    const [line, fill] = [draws(node, 'stroke'), draws(node, 'fill')]
    for (const { name, value } of node.attrs) {
      if (/^stroke-/.test(name) && !line) drop(node, name)
      else if (/^fill-(rule|opacity)$/.test(name) && !fill && name !== 'fill-rule') drop(node, name)
      else if (name === 'clip-rule' && !cuts) drop(node, name)
      else if (/^(font-|text-anchor|letter-spacing|word-spacing|writing-mode)/.test(name) && !words) drop(node, name)
      else if (isProperty(name) && name in INITIAL && !styles.hits(node).some(({ rule }) => css.declOf(rule, name))) {
        const without = inherits(name) && node !== drawing.root ? styles.get(node.parent, name) : INITIAL[name]
        // What a <use> brings in is drawn among others than those around it here.
        if (same(value, without) && !(inherits(name) && inShared(node, shared))) drop(node, name)
      } else if (ZERO[kindOf(node)]?.includes(name) && node !== drawing.root && length(value) === 0) drop(node, name)
      else if (kindOf(node) === 'rect' && name === 'ry' && value === attr(node, 'rx')) drop(node, name)
      else if (name === 'transform' && matrix.isNone(matrix.read(value) ?? [2])) drop(node, name)
      else if (name === 'preserveAspectRatio' && /^xMidYMid(\s+meet)?$/.test(value)) drop(node, name)
    }
    for (const kid of node.kids) if (isElement(kid)) go(kid)
  }
  go(drawing.root)
  return n
}
const inShared = (node, shared) => {
  for (let up = node; up?.kind === 'element'; up = up.parent) if (kindOf(up) === 'defs' || kindOf(up) === 'symbol' || shared.has(attr(up, 'id'))) return true
  return false
}

// needless takes out elements that draw nothing, and definitions that nobody uses.
function needless(change) {
  const { drawing } = change
  const used = referred(drawing)
  let n = 0
  const live = (node) => [...node.attrs.map((a) => a.value), ...node.kids.filter(isElement).map((kid) => kindOf(kid))].some((text) => /^(animate|set)/.test(text)) || used.has(attr(node, 'id')) || node.kids.some((kid) => isElement(kid) && live(kid))
  const gone = (node) => {
    n++
    change.remove(node)
  }
  const go = (node, defs) => {
    for (const kid of node.kids.filter(isElement)) {
      const kind = kindOf(kid)
      if (kind === 'defs') {
        if (kid.kids.some(isElement)) go(kid, true)
        else gone(kid)
      } else if (/^(linearGradient|radialGradient|clipPath|mask|pattern|filter|marker|symbol)$/.test(kind) || (defs && kind !== 'style')) {
        // A symbol may be for others: they name it from their page.
        if (!live(kid) && kind !== 'symbol') gone(kid)
      } else if (!defs && (isGroup(kid) || isShape(kid) || /^(text|use)$/.test(kind))) {
        if (unseen(drawing, kid) && !live(kid) && !attr(kid, 'class')) gone(kid)
        else if (isGroup(kid)) go(kid, false)
      }
    }
  }
  go(drawing.root, false)
  return n
}

// loose takes apart the groups that say nothing, or say it of one element.
function loose(draft) {
  let n = 0
  // With one gone, the one around it can be the next.
  for (let round = 0; round < 40; round++) {
    const { drawing } = draft
    const used = referred(drawing)
    const { sheets } = stylesOf(drawing)
    if (sheets.some(({ text }) => /\bg\b|>|\+|~/.test(text))) break
    const named = new Set() // what holds something that is used elsewhere
    for (const node of drawing.elements.values()) if (used.has(attr(node, 'id'))) for (let up = node; up; up = up.parent) named.add(up)
    const found = new Set([...drawing.elements.values()].filter((node) => {
      if (kindOf(node) !== 'g' || node === drawing.root || named.has(node) || attr(node, 'class') || attr(node, 'style')) return false
      if (node.kids.some((kid) => (isElement(kid) && !isGroup(kid) && !isShape(kid) && !/^(text|use|image)$/.test(kindOf(kid))) || kid.kind === 'comment')) return false
      const says = node.attrs.filter((a) => a.name !== 'id')
      if (says.some(({ name }) => name.startsWith('data-') || name === 'xmlns')) return false
      const [only, second] = drawnKids(node)
      if (!says.length) return true
      return !!only && !second && says.every(({ name }) => name === 'transform' || (isProperty(name) && inherits(name))) && !(attr(node, 'id') && attr(only, 'id'))
    }))
    // Those in another one of them wait for the next round: what they hold may say more by then.
    const now = [...found].filter((node) => {
      for (let up = node.parent; up; up = up.parent) if (found.has(up)) return false
      return true
    })
    if (!now.length) break
    // The one that was in a group is what the group was called.
    const called = now.flatMap((node) => {
      const [only, second] = drawnKids(node)
      const id = attr(node, 'id')
      return id && only && !second && !made(id) && !attr(only, 'id') ? [[only.key, id]] : []
    })
    ungroup(draft, now.map((node) => node.key))
    if (called.length) draft.do((change, next) => called.forEach(([key, id]) => change.set(next.get(key), 'id', id)))
    n += now.length
  }
  return n
}

// made says that a program gave an id: Layer_1, path1234, SVGRepo_iconCarrier.
const made = (id) => /^(layer|vector|path|rect|circle|ellipse|line|polygon|polyline|text|tspan|image|g|group|frame|page|svg|shape|capa|calque|ebene|livello|icons?|artboard|oval|combined-shape|stroke|fill|rectangle|union|subtract|intersect|defs|clip|mask|paint|a|b|c|xmlid|svgrepo\w*|bounding[\s_-]?box|outline\w*|id|style|metadata|namedview|perspective|stop|lineargradient|radialgradient|filter|use)?[\s_-]?(x5f_|x3c_)?[\d_\s.-]*(_[\da-z]*)?$/i.test(id)

// names takes out the ids that nobody names and a program made up.
function names(change) {
  const used = referred(change.drawing)
  let n = 0
  for (const node of change.drawing.elements.values()) {
    const id = attr(node, 'id')
    if (id === undefined || used.has(id) || !made(id) || kindOf(node) === 'symbol') continue
    n++
    change.set(node, 'id', null)
  }
  return n
}

// pathIn is a path in as few numbers as it needs. What rounding puts on one line, the next round leaves out.
function pathIn(d, digits) {
  let text = d
  for (let round = 0; round < 4; round++) {
    const path = readPath(text)
    if (!path.whole || !path.length) return d
    const next = writePath(clean(path, 0.5 * 10 ** -digits), digits)
    if (next === text) break
    text = next
  }
  return text
}

const NUMBERS = new Set('x y width height rx ry cx cy r fx fy fr x1 y1 x2 y2 dx dy stroke-width stroke-dashoffset stroke-miterlimit font-size letter-spacing startOffset refX refY markerWidth markerHeight stdDeviation'.split(' '))
const SHARES = new Set('opacity fill-opacity stroke-opacity stop-opacity flood-opacity offset'.split(' '))

// numbers writes every number as short as it can be with nobody seeing a difference, and a transform in the numbers of
// what it moves.
function numbers(draft, digits) {
  let n = 0
  for (const key of [...draft.drawing.elements.keys()]) {
    const node = draft.get(key)
    const said = attr(node, 'transform')
    if (said === undefined || node === draft.drawing.root || !(isShape(node) || isGroup(node))) continue
    const m = matrix.read(said)
    if (!m || kindOf(node) === 'svg') continue
    const change = new Change(draft.drawing)
    const styles = stylesOf(draft.drawing)
    const parts = []
    walk(node, (one) => void parts.push(one))
    const moves = Math.abs(m[0] - 1) < 1e-9 && Math.abs(m[3] - 1) < 1e-9 && !m[1] && !m[2]
    const lines = parts.some((one) => isShape(one) && styles.get(one, 'stroke') !== 'none')
    const fits = moves || (matrix.isEven(m) && (!lines || isShape(node)))
    if (!fits || parts.some((one) => (one !== node && attr(one, 'transform') !== undefined) || attr(one, 'id') !== undefined || tied(draft.drawing, one) || /^(use|animate\w*|set)$/.test(kindOf(one)))) continue
    change.set(node, 'transform', null)
    if (!inNumbers(change, node, m)) continue
    if (lines && !moves) thicken(change, [node], matrix.evenScale(m))
    const next = change.done()
    if (next.text.length > draft.drawing.text.length + 2) continue
    n++
    draft.drawing = next
  }
  draft.do((change, drawing) => {
    for (const node of drawing.elements.values()) {
      const fit = decimalsOf(drawing)
      let changed = false
      const put = (name, value) => {
        if (value === attr(node, name) || value.length > attr(node, name).length) return
        changed = true
        change.set(node, name, value)
      }
      for (const { name, value } of node.attrs) {
        const plain = /^\s*[-+]?[\d.]+(e[-+]?\d+)?(px)?\s*$/i.test(value)
        const fine = digits ?? fit.own(node, name)
        if (name === 'd') put(name, pathIn(value, fine))
        else if (name === 'points') put(name, pointsOf(value).map((p) => p.map((v) => number(v, fine)).join(',')).join(' '))
        else if (/^(transform|gradientTransform|patternTransform)$/.test(name)) {
          const m = matrix.read(value)
          if (m) put(name, matrix.write(m, fine, fit.reach(node, name)))
        } else if (NUMBERS.has(name) && plain && node !== drawing.root) put(name, number(length(value), /^(rx|ry|r|stroke-width|font-size)$/.test(name) ? Math.max(fine, 2) : fine))
        else if (SHARES.has(name)) put(name, number(length(value, 1), 3))
        else if (name === 'stroke-dasharray' && /^[\d.\s,]+$/.test(value)) put(name, value.trim().split(/[\s,]+/).map((v) => number(Number(v), fine)).join(' '))
      }
      if (changed) n++
    }
  })
  return n
}

// shortColors writes every colour as short as it goes.
function shortColors(change) {
  let n = 0
  const short = (value) => {
    const color = readColor(value)
    if (!color || color[3] < 1) return value
    const hex = writeColor(color)
    return hex.length < value.length ? hex : value
  }
  for (const node of change.drawing.elements.values()) {
    for (const name of PAINTS) {
      const value = attr(node, name)
      if (value === undefined || short(value) === value) continue
      n++
      change.set(node, name, short(value))
    }
  }
  return n
}

// layout writes a drawing's elements one below the other, each as far in as it is deep, or all on one line.
export function layout(drawing, { lines = drawing.root.kids.some((kid) => kid.kind === 'text' && kid.text.includes('\n')) } = {}) {
  const unit = unitOf(drawing)
  const write = (node, depth) => {
    const { text } = drawing
    const tag = `<${node.name}${node.attrs.map((a) => ` ${text.slice(a.from, a.to).replace(/\s*=\s*/, '=')}`).join('')}`
    const kids = node.kids.filter((kid) => kid.kind !== 'text' || kid.text.trim())
    if (!kids.length && !(/^(text|tspan|title|desc)$/.test(kindOf(node)) && node.kids.length)) return `${tag}/>`
    // Words keep their spaces, and a sheet its lines.
    if (kids.some((kid) => kid.kind === 'text' || kid.kind === 'cdata') || !kids.length) return `${tag}>${text.slice(node.head, node.tail)}</${node.name}>`
    const line = lines ? `\n${unit.repeat(depth + 1)}` : ''
    return `${tag}>${kids.map((kid) => line + (isElement(kid) ? write(kid, depth + 1) : text.slice(kid.from, kid.to))).join('')}${lines ? `\n${unit.repeat(depth)}` : ''}</${node.name}>`
  }
  const kept = drawing.top.kids.filter((kid) => kid.kind !== 'text' && kid.kind !== 'element')
  return `${kept.map((kid) => `${drawing.text.slice(kid.from, kid.to)}\n`).join('')}${write(drawing.root, 0)}${/\n$/.test(drawing.text) ? '\n' : ''}`
}

const STEPS = [
  ['leftovers', 'Editor data and comments', (draft) => draft.do(leftovers)],
  ['plain', 'Styles said as attributes', (draft) => draft.do(rules) + draft.do(plainly)],
  ['useless', 'Values that are so anyway', (draft) => draft.do(useless)],
  ['needless', 'Parts that draw nothing', (draft) => draft.do(needless) + draft.do(needless)],
  ['groups', 'Groups that say nothing', loose],
  ['ids', 'Ids that nobody uses', (draft) => draft.do(names)],
  ['numbers', 'Numbers finer than anybody sees', (draft, { digits }) => numbers(draft, digits)],
  ['colors', 'Long ways to write a colour', (draft) => draft.do(shortColors)],
]
// PARTS is what a tidy-up does, for a person to pick from: [{id, title}].
export const PARTS = STEPS.map(([id, title]) => ({ id, title }))

// tidy answers the drawing with less in its file: {drawing, saved (characters), did: [{id, title, n}]}. skip leaves out
// some of its parts, digits is how many decimals stay, lines whether every element gets its own line.
export function tidy(drawing, { skip = [], digits = null, lines } = {}) {
  if (drawing.problem) throw new Error(`The file does not read: ${drawing.problem.say}`)
  const draft = new Draft(drawing)
  const done = new Map()
  // What one step does can leave more for another: a group whose move went into the numbers says nothing any more.
  for (let round = 0; round < 4; round++) {
    const before = draft.drawing.text
    for (const [id, , step] of STEPS) if (!skip.includes(id)) done.set(id, (done.get(id) ?? 0) + step(draft, { digits }))
    if (draft.drawing.text === before) break
  }
  const did = PARTS.flatMap(({ id, title }) => (done.get(id) ? [{ id, title, n: done.get(id) }] : []))
  const text = layout(draft.drawing, lines === undefined ? {} : { lines })
  const keys = [...draft.drawing.elements.keys()]
  // Laid out again, the same elements stand in the same order.
  const next = new Drawing(text, (one) => {
    let i = 0
    walk(one.root, (node) => void (node.key = keys[i++]))
  })
  if (next.problem || next.elements.size !== keys.length) throw new Error('The tidied file does not read')
  return { drawing: next, saved: drawing.text.length - text.length, did }
}
