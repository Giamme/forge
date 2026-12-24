// export.js: a drawing as code for where it is used, and out of code again.
import * as css from '../~kit/css.js'
import { evenScale, isEven } from '../geo/matrix.js'
import { number } from '../geo/number.js'
import { transform, write } from '../geo/path.js'
import { read as readColor, write as writeColor } from './color.js'
import { Change, Draft, Drawing } from './drawing.js'
import { detach } from './edit.js'
import { gradientOf, lineOf, stopsOf } from './gradient.js'
import { loose } from './lock.js'
import { insideOf, isGroup, isShape, kindOf, pathOf, viewOf } from './measure.js'
import { stylesOf } from './style.js'
import { layout, tidy } from './tidy.js'
import { attr, isElement, plainly, quoted, walk } from './xml.js'

// nameOf is a file's name as a component is called: ArrowLeft of arrow-left.svg.
export function nameOf(path) {
  const words = path.split('/').at(-1).replace(/\.svg$/i, '').split(/[^\p{L}\p{N}]+/u).filter(Boolean)
  const name = words.map((word) => word[0].toUpperCase() + word.slice(1)).join('')
  return /^\p{L}/u.test(name) ? name : `Icon${name}`
}
// idOf is the same as an id or a class: arrow-left.
export const idOf = (path) => path.split('/').at(-1).replace(/\.svg$/i, '').replace(/[^\p{L}\p{N}_-]+/gu, '-').replace(/^-+|-+$/g, '').replace(/^(\d)/, 'i$1') || 'drawing'

// own gives every id in a drawing, and all that names one, a word before it: two drawings in one page keep apart.
export function own(drawing, before) {
  const ids = new Set([...drawing.elements.values()].map((node) => attr(node, 'id')).filter(Boolean))
  if (!ids.size) return drawing
  const change = new Change(drawing)
  const to = (id) => (ids.has(id) ? `${before}-${id}` : id)
  const named = (text) => text.replace(/(url\(\s*["']?#)([^"')\s]+)/g, (_, head, id) => head + to(id))
  for (const node of drawing.elements.values()) {
    for (const { name, value } of node.attrs) {
      const next = name === 'id' ? to(value) : /^(xlink:)?href$/.test(name) && value.startsWith('#') ? `#${to(value.slice(1))}` : /^aria-(labelledby|describedby)$/.test(name) ? value.split(/\s+/).map(to).join(' ') : /^(begin|end)$/.test(name) ? value.replace(/([\w-]+)(?=\.(begin|end|click))/g, to) : named(value)
      if (next !== value) change.set(node, name, next)
    }
  }
  for (const { node, text, items } of stylesOf(drawing).sheets) {
    const edits = []
    for (const item of css.walk(items)) {
      if (item.kind === 'rule') for (const found of item.selector.matchAll(/#([\w-]+)/g)) edits.push([item.start + found.index + 1, found[1], to(found[1])])
    }
    let next = text
    for (const [at, id, now] of edits.sort((a, b) => b[0] - a[0])) if (next.startsWith(id, at)) next = next.slice(0, at) + now + next.slice(at + id.length)
    change.words(node, named(next))
  }
  return change.done()
}

// plainOf is a drawing as others take it: tidied, with no names of its own for texts, and with no size of its own where it
// has a viewBox.
function plainOf(drawing, { size = false } = {}) {
  const text = loose(plainly(drawing.text))
  const { drawing: next } = tidy(text === drawing.text ? drawing : new Drawing(text))
  if (size || !viewOf(next).said) return next
  const change = new Change(next)
  for (const name of ['width', 'height']) change.set(next.root, name, null)
  return change.done()
}

// ---- as code

const camel = (name) => name.replace(/[-:]([a-z])/g, (_, c) => c.toUpperCase())
const REACT = { class: 'className', 'xlink:href': 'href', for: 'htmlFor', tabindex: 'tabIndex' }
const inReact = (name) => REACT[name] ?? (/^(data|aria)-/.test(name) ? name : camel(name))

// markup writes a drawing's elements one below the other, each with the attributes that say makes of its own.
function markup(drawing, { attributes, words = (text) => text, root = [], indent = '' }) {
  const go = (node, depth) => {
    const pad = indent + '  '.repeat(depth)
    const said = [...attributes(node), ...(node === drawing.root ? root : [])]
    const tag = `${pad}<${node.name}${said.map((one) => ` ${one}`).join('')}`
    const kids = node.kids.filter((kid) => isElement(kid) || (/^(text|cdata)$/.test(kid.kind) && kid.text.trim()))
    if (!kids.length) return `${tag} />`
    if (kids.some((kid) => !isElement(kid))) return `${tag}>${node.kids.map((kid) => (isElement(kid) ? go(kid, 0).trim() : words(kid.text, node))).join('')}</${node.name}>`
    return `${tag}>\n${kids.map((kid) => go(kid, depth + 1)).join('\n')}\n${pad}</${node.name}>`
  }
  return go(drawing.root, 0)
}
const asWritten = (node) => node.attrs.map(({ name, value }) => `${name}="${quoted(value)}"`)
const inJsx = (text) => (/[{}<>]/.test(text) ? `{${JSON.stringify(text)}}` : text)

function jsx(node) {
  return node.attrs
    .filter(({ name }) => !name.startsWith('xmlns:'))
    .map(({ name, value }) => {
      if (name !== 'style') return `${inReact(name)}=${/["&{}\n]/.test(value) ? `{${JSON.stringify(value)}}` : `"${value}"`}`
      const decls = css.inline(value).items.filter((item) => item.kind === 'decl')
      return `style={{ ${decls.map((decl) => `${/^--/.test(decl.name) ? JSON.stringify(decl.name) : camel(decl.name)}: ${JSON.stringify(decl.value)}`).join(', ')} }}`
    })
}

function react(drawing, path, typed) {
  const name = nameOf(path)
  const body = markup(own(plainOf(drawing), idOf(path)), { attributes: jsx, words: (text, node) => (kindOf(node) === 'style' ? `{${JSON.stringify(text)}}` : inJsx(text)), root: ['{...props}'], indent: '    ' })
  return `${typed ? "import type { SVGProps } from 'react'\n\n" : ''}export function ${name}(props${typed ? ': SVGProps<SVGSVGElement>' : ''}) {\n  return (\n${body}\n  )\n}\n`
}
const vue = (drawing, path) => `<template>\n${markup(own(plainOf(drawing), idOf(path)), { attributes: asWritten, indent: '  ' })}\n</template>\n`
const svelte = (drawing, path) => `<script>\n  let props = $props()\n</script>\n\n${markup(own(plainOf(drawing), idOf(path)), { attributes: asWritten, root: ['{...props}'], words: (text) => text.replace(/[{}]/g, (c) => `{'${c}'}`) })}\n`

// address is a drawing as the address of a picture, as short as it goes and still one to read. Its quotes turn round, so
// that it stands between double ones; those it had inside a value stay as an entity.
export const address = (text) =>
  `data:image/svg+xml,${text
    .replace(/\s*\n\s*/g, ' ')
    .replace(/> </g, '><')
    .trim()
    .replace(/'/g, '&#39;')
    .replace(/"/g, "'")
    .replace(/[%#<>{}|\\^`]|[^\x20-\x7e]/gu, (c) => encodeURIComponent(c))}`

const forAddress = (drawing) => address(layout(plainOf(drawing), { lines: false }))

function styleSheet(drawing, path) {
  const mask = [...drawing.elements.values()].some((node) => node.attrs.some(({ value }) => /currentcolor/i.test(value)))
  const { width, height } = viewOf(drawing)
  const url = `url("${forAddress(drawing)}")`
  const size = `  width: 1em;\n  aspect-ratio: ${number(width, 2)} / ${number(height, 2)};\n`
  return mask ? `.${idOf(path)} {\n${size}  background: currentColor;\n  mask: ${url} center / contain no-repeat;\n}\n` : `.${idOf(path)} {\n${size}  background: ${url} center / contain no-repeat;\n}\n`
}

// ---- for Android

// unfolded has elements of their own where a drawing shows one again: Android knows no copies.
function unfolded(drawing) {
  const draft = new Draft(drawing)
  for (let round = 0; round < 5; round++) {
    const keys = []
    walk(draft.drawing.root, (node) => {
      if (kindOf(node) === 'use' && draft.drawing.byId(idAt(node))) keys.push(node.key)
      return node === draft.drawing.root || isGroup(node)
    })
    if (!keys.length) break
    detach(draft, keys)
  }
  return draft.drawing
}
const idAt = (node) => (attr(node, 'href') ?? attr(node, 'xlink:href') ?? '').slice(1)

const long = (color) => writeColor(color).replace(/^#(.)(.)(.)$/, '#$1$1$2$2$3$3').toUpperCase()
const clearOf = (share) => Math.round(share * 255).toString(16).padStart(2, '0').toUpperCase()

// android is a drawing as Android takes one: paths only, and their paint. What it cannot say is listed in left.
export function android(whole) {
  const drawing = unfolded(whole)
  const styles = stylesOf(drawing)
  const { x, y, width, height } = viewOf(drawing)
  const left = new Set()
  const lines = []
  const n = (v) => number(v, 3).replace(/^(-?)\./, '$10.')
  // paint is a colour, or the gradient that takes its place: {color} or {gradient: [lines]}.
  const paint = (node, name, m) => {
    const value = styles.get(node, name)
    if (value === 'none' || value === 'transparent') return null
    const home = gradientOf(drawing, value)
    const stops = home ? stopsOf(drawing, home) : []
    const line = stops.length > 1 ? lineOf(drawing, home, node, { around: m }) : null
    if (line) return { gradient: gradient(home, stops, line) }
    if (/^url\(/.test(value) && !stops.length) left.add('patterns')
    const said = stops.at(-1)?.color ?? value
    const color = readColor(/^currentcolor$/i.test(said) ? '#000' : said)
    return { color: color ? long(color) : '#000000' }
  }
  const gradient = (home, stops, { from, to, side }) => {
    const far = Math.hypot(to[0] - from[0], to[1] - from[1])
    if (side && Math.abs(Math.hypot(side[0] - from[0], side[1] - from[1]) - far) > far * 0.02) left.add('gradients that are ovals')
    const places = side ? { type: 'radial', centerX: from[0], centerY: from[1], gradientRadius: far } : { type: 'linear', startX: from[0], startY: from[1], endX: to[0], endY: to[1] }
    const mode = { reflect: 'mirror', repeat: 'repeat' }[attr(home, 'spreadMethod')]
    const says = [...Object.entries(places).map(([name, value]) => `android:${name}="${typeof value === 'number' ? n(value) : value}"`), ...(mode ? [`android:tileMode="${mode}"`] : [])]
    const items = stops.map(({ at, color, opacity }) => {
      const read = readColor(/^currentcolor$/i.test(color) ? '#000' : color) ?? [0, 0, 0, 1]
      return `                <item android:offset="${n(at)}" android:color="#${clearOf(read[3] * opacity)}${long(read).slice(1)}" />`
    })
    return [`            <gradient ${says.join(' ')}>`, ...items, '            </gradient>']
  }
  walk(drawing.root, (node) => {
    const kind = kindOf(node)
    for (const [name, what] of [['clip-path', 'clip paths'], ['mask', 'masks'], ['filter', 'filters']]) if (!/^(none)?$/.test(styles.get(node, name) ?? '')) left.add(what)
    if (isShape(node)) {
      const inside = insideOf(drawing, node)
      const m = [...inside.slice(0, 4), inside[4] - x, inside[5] - y]
      const said = [`android:pathData="${write(transform(pathOf(drawing, node) ?? [], m), 3)}"`]
      const [fill, stroke] = [kind === 'line' ? null : paint(node, 'fill', m), paint(node, 'stroke', m)]
      if (!fill && !stroke) return
      const clear = styles.number(node, 'opacity') ?? 1
      if (fill) {
        if (fill.color) said.push(`android:fillColor="${fill.color}"`)
        const alpha = clear * (styles.number(node, 'fill-opacity') ?? 1)
        if (alpha < 1) said.push(`android:fillAlpha="${n(Math.round(alpha * 100) / 100)}"`)
        if (styles.get(node, 'fill-rule') === 'evenodd') said.push('android:fillType="evenOdd"')
      }
      if (stroke) {
        if (!isEven(m)) left.add('stretched lines')
        if (stroke.color) said.push(`android:strokeColor="${stroke.color}"`)
        said.push(`android:strokeWidth="${n((Number.parseFloat(styles.get(node, 'stroke-width')) || 1) * evenScale(m))}"`)
        const alpha = clear * (styles.number(node, 'stroke-opacity') ?? 1)
        if (alpha < 1) said.push(`android:strokeAlpha="${n(Math.round(alpha * 100) / 100)}"`)
        for (const [name, to, plain] of [['stroke-linecap', 'strokeLineCap', 'butt'], ['stroke-linejoin', 'strokeLineJoin', 'miter']]) if ((styles.get(node, name) ?? plain) !== plain) said.push(`android:${to}="${styles.get(node, name)}"`)
        if ((styles.get(node, 'stroke-dasharray') ?? 'none') !== 'none') left.add('dashes')
      }
      const inner = [[fill, 'fillColor'], [stroke, 'strokeColor']].filter(([one]) => one?.gradient).flatMap(([one, name]) => [`        <aapt:attr name="android:${name}">`, ...one.gradient, '        </aapt:attr>'])
      lines.push(`    <path\n${said.map((one) => `        ${one}`).join('\n')}${inner.length ? `>\n${inner.join('\n')}\n    </path>` : ' />'}`)
    } else if (/^(text|image|use|foreignObject)$/.test(kind)) left.add({ text: 'words', image: 'pictures', use: 'copies', foreignObject: 'pages' }[kind])
    return node === drawing.root || isGroup(node)
  })
  const faded = lines.some((line) => line.includes('<aapt:attr'))
  const without = [...left]
  return {
    text: `${without.length ? `<!-- Without its ${without.join(', ')}: Android draws none in a vector -->\n` : ''}<vector xmlns:android="http://schemas.android.com/apk/res/android"${faded ? '\n    xmlns:aapt="http://schemas.android.com/aapt"' : ''}\n    android:width="${n(width)}dp"\n    android:height="${n(height)}dp"\n    android:viewportWidth="${n(width)}"\n    android:viewportHeight="${n(height)}">\n${lines.join('\n')}\n</vector>\n`,
    left: without,
  }
}

// CODES are the ways to have a drawing as text: {id, title, about, ending (of its file), write(drawing, path), left(drawing):
// what cannot be said there}.
export const CODES = [
  { id: 'svg', title: 'SVG', about: 'tidied, in one line', ending: 'svg', write: (drawing) => layout(plainOf(drawing), { lines: false }) },
  { id: 'react', title: 'React', about: 'a component in TypeScript', ending: 'tsx', write: (drawing, path) => react(drawing, path, true) },
  { id: 'jsx', title: 'JSX', about: 'a component in JavaScript', ending: 'jsx', write: (drawing, path) => react(drawing, path, false) },
  { id: 'vue', title: 'Vue', about: 'a single-file component', ending: 'vue', write: vue },
  { id: 'svelte', title: 'Svelte', about: 'a component that takes any attribute', ending: 'svelte', write: svelte },
  { id: 'css', title: 'CSS', about: 'a class; an icon takes the text’s colour', ending: 'css', write: styleSheet },
  { id: 'address', title: 'Data address', about: 'for src and url()', ending: 'txt', write: forAddress },
  { id: 'android', title: 'Android vector', about: 'a drawable in XML', ending: 'xml', write: (drawing) => android(tidy(drawing).drawing).text, left: (drawing) => android(drawing).left },
]

// sprite is many drawings in one file, each a symbol with its name: <use href="sprite.svg#arrow-left"/> draws one.
export function sprite(files) {
  const names = new Set()
  const symbols = files.map(({ path, drawing }) => {
    let id = idOf(path)
    for (let n = 2; names.has(id); n++) id = `${idOf(path)}-${n}`
    names.add(id)
    const next = own(plainOf(drawing), id)
    const { x, y, width, height } = viewOf(next)
    // What the drawing says of all in it, its symbol says.
    const kept = next.root.attrs.filter(({ name }) => !/^(xmlns.*|width|height|viewBox|id|role|x|y|version)$/.test(name)).map(({ name, value }) => ` ${name}="${quoted(value)}"`)
    const inside = layout(next, { lines: false })
    return `  <symbol id="${id}" viewBox="${[x, y, width, height].map((v) => number(v, 3)).join(' ')}"${kept.join('')}>${inside.slice(inside.indexOf('>') + 1, inside.lastIndexOf('</'))}</symbol>`
  })
  return `<svg xmlns="http://www.w3.org/2000/svg">\n${symbols.join('\n')}\n</svg>\n`
}

// ---- out of code

const KEPT = new Set('viewBox preserveAspectRatio gradientUnits gradientTransform spreadMethod clipPathUnits maskUnits maskContentUnits patternUnits patternContentUnits patternTransform markerWidth markerHeight markerUnits refX refY textLength lengthAdjust startOffset pathLength stdDeviation baseFrequency numOctaves stitchTiles tableValues filterUnits primitiveUnits edgeMode kernelMatrix targetX targetY preserveAlpha surfaceScale diffuseConstant specularConstant specularExponent xChannelSelector yChannelSelector attributeName attributeType repeatCount repeatDur calcMode keyTimes keySplines keyPoints zoomAndPan'.split(' '))
const kebab = (name) => name.replace(/[A-Z]/g, (c) => `-${c.toLowerCase()}`)

// closing is where the brace that opens at a place closes; -1 when it does not. Braces in quotes are none.
function closing(text, at) {
  let [depth, quote] = [0, '']
  for (let i = at; i < text.length; i++) {
    const c = text[i]
    if (quote) {
      if (c === '\\') i++
      else if (c === quote) quote = ''
    } else if (/["'`]/.test(c)) quote = c
    else if (c === '{') depth++
    else if (c === '}' && --depth === 0) return i
  }
  return -1
}

const literal = (text) => /^\s*(?:"([^"]*)"|'([^']*)'|`([^`$]*)`|(-?[\d.]+))\s*$/.exec(text)?.slice(1).find((one) => one !== undefined)

// outOfJsx writes a component's drawing as a file does. What it is given from outside is not known here, and goes.
function outOfJsx(text) {
  let [out, tag] = ['', false]
  for (let i = 0; i < text.length; i++) {
    const c = text[i]
    if (tag && (c === '"' || c === "'")) {
      const end = text.indexOf(c, i + 1)
      if (end < 0) return text
      out += text.slice(i, end + 1)
      i = end
    } else if (c === '{') {
      const end = closing(text, i)
      if (end < 0) return text
      const inside = text.slice(i + 1, end)
      const value = literal(inside)
      const name = tag ? /\s+([\w:-]+)=$/.exec(out) : null
      if (!tag) out += value === undefined ? '' : value.replace(/&/g, '&amp;').replace(/</g, '&lt;')
      else if (name) {
        const style = name[1] === 'style' ? [...inside.matchAll(/["']?([\w-]+)["']?\s*:\s*(?:"([^"]*)"|'([^']*)'|(-?[\d.]+))/g)].map(([, key, a, b, d]) => `${key.startsWith('--') ? key : kebab(key)}:${a ?? b ?? d}`).join(';') : undefined
        const said = style || value
        out = said === undefined ? out.slice(0, name.index) : `${out}"${quoted(said)}"`
      }
      i = end
    } else {
      if (c === '<') tag = true
      else if (c === '>') tag = false
      out += c
    }
  }
  const back = (name) => (name === 'className' ? 'class' : name === 'xlinkHref' ? 'xlink:href' : name === 'xmlnsXlink' ? 'xmlns:xlink' : name === 'xmlSpace' ? 'xml:space' : KEPT.has(name) ? name : kebab(name))
  return out.replace(/<[a-zA-Z](?:"[^"]*"|'[^']*'|[^"'>])*>/g, (one) => one.replace(/(\s)([a-z]+[A-Z][\w]*)(=)|("[^"]*"|'[^']*')/g, (whole, blank, name, is) => (name ? blank + back(name) + is : whole)).replace(/\s+(\/?>)$/, '$1'))
}

// svgIn finds the first drawing in a text, whatever is around it: a page, a component, an answer with words. What JSX
// writes another way is written back. null when there is none.
export function svgIn(said) {
  const text = plainly(said)
  const start = /<svg(?=[\s>])/i.exec(text)
  if (!start) return null
  const rest = text.slice(start.index)
  let [depth, end] = [0, -1]
  for (const found of rest.matchAll(/<svg(?=[\s/>])(?:"[^"]*"|'[^']*'|[^"'>])*>|<\/svg\s*>/gi)) {
    if (/\/>$/.test(found[0]) && !/=>$/.test(found[0])) {
      if (depth) continue
    } else depth += found[0][1] === '/' ? -1 : 1
    if (depth === 0) {
      end = found.index + found[0].length
      break
    }
  }
  if (end < 0) return null
  let svg = rest.slice(0, end)
  if (/=\{|\{\s*\.\.\.|\s(strokeWidth|className|strokeLinecap|fillRule|xlinkHref)=/.test(svg)) svg = outOfJsx(svg)
  if (!/\sxmlns=/.test(svg.slice(0, svg.indexOf('>')))) svg = svg.replace(/^<svg/i, '<svg xmlns="http://www.w3.org/2000/svg"')
  if (/\sxlink:/.test(svg) && !/xmlns:xlink=/.test(svg)) svg = svg.replace(/^<svg/i, '<svg xmlns:xlink="http://www.w3.org/1999/xlink"')
  return new Drawing(svg).problem ? null : svg
}
