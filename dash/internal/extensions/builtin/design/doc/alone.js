// alone.js: a frame, or some elements of one, said so that it stands alone: a page with all that dresses it and the pictures in it,
// the CSS of one element, a drawing with its colours written on its shapes.
import * as css from './css.js'
import { filesOf, packPage, unpackPage } from './abroad.js'
import { inCss, inHtml, leads } from './addresses.js'
import { Board } from './board.js'
import { pack, unpack } from './carry.js'
import { within } from './edit.js'
import { elements, escapeText, value, walk } from './markup.js'
import { rulesOf, said } from './style.js'
import { resolve, tokensOf } from './tokens.js'

const FILE = 'frames/alone.html'
const blank = (title) => `<!doctype html>
<html lang="en">
  <head>
    <meta charset="utf-8" />
    <meta name="viewport" content="width=device-width, initial-scale=1" />
    <title>${escapeText(title)}</title>
    <link rel="stylesheet" href="../tokens.css" />
    <style>
    </style>
  </head>
  <body>
  </body>
</html>
`

// alone is a drawn page, or the elements of it that keys name, as an HTML file that needs no other: what the board's stylesheets
// say of it and the tokens it uses are in it, and its pictures and fonts as data(path) gives them. A link to another frame leads
// nowhere.
export async function alone(view, keys, { title, data }) {
  const { board, file } = view
  // Another board takes them in, one that says nothing itself: they keep the look they have here.
  const other = new Board(board.bridge, `${board.name} alone`)
  Object.assign(other, { texts: new Map(Object.entries({ 'board.json': '{}', 'tokens.css': '', [FILE]: blank(title) })), assets: board.assets })
  const draft = other.draft()
  const packed = keys ? pack(view, keys) : packPage(board, file)
  if (keys) unpack(draft, FILE, draft.page(FILE).body.key, 0, packed)
  else unpackPage(draft, FILE, packed)
  const files = new Map(await Promise.all(filesOf(packed).map(async (path) => [path, await data(path)])))
  const page = draft.page(FILE)
  const edits = [...walk(page.root)].filter((node) => node.type === 'element' && node.tag === 'link').map((node) => {
    const path = within(FILE, value(node, 'href') ?? '')
    const text = path && draft.text(path)?.trim()
    return { start: node.start, end: node.end, text: text ? `<style>\n${inCss(text, leads(path, FILE))}\n</style>` : '' }
  })
  return inHtml(css.apply(page.text, edits), (address) => {
    const path = within(FILE, address)
    return path === null ? address : (files.get(path) ?? '#')
  })
}

// cssOf is what dresses an element, as its declarations: the strongest of each, a token with what it comes to beside it.
export function cssOf(view, key) {
  const rules = rulesOf(view, key)
  const names = [...new Set(rules.flatMap(({ rule }) => rule.items.filter((item) => item.kind === 'decl').map(({ name }) => name)))]
  const tokens = tokensOf(view.board)
  return names
    .map((name) => {
      const { value: to } = said(rules, name) ?? {}
      if (!to) return ''
      const is = /var\(/.test(to) ? resolve(tokens, to, 'light') : to
      return `${name}: ${to};${is !== to && !/var\(/.test(is) ? ` /* ${is} */` : ''}`
    })
    .filter(Boolean)
    .join('\n')
}

// HANDED are the looks of a drawing that go from a group to what is in it, with what they are where nobody says; the others are
// each shape's own.
const HANDED = { fill: 'rgb(0, 0, 0)', stroke: 'none', 'stroke-width': '1px', 'stroke-linecap': 'butt', 'stroke-linejoin': 'miter', 'stroke-miterlimit': '4', 'stroke-dasharray': 'none', 'stroke-dashoffset': '0px', 'fill-rule': 'nonzero', 'fill-opacity': '1', 'stroke-opacity': '1', 'font-family': '', 'font-size': '', 'font-weight': '400', 'font-style': 'normal', 'letter-spacing': 'normal', 'text-anchor': 'start', visibility: 'visible' }
const OWN = { opacity: '1', 'stop-color': 'rgb(0, 0, 0)', 'stop-opacity': '1', 'clip-rule': 'nonzero', 'mix-blend-mode': 'normal' }
const LEFT = /^(class|style|data-.*|tabindex|part|focusable)$/

// drawingOf is a drawing that shows on a page as an SVG file of its own, with its shapes as they are: what the page's CSS says of
// their colours and lines is written on them.
export function drawingOf(el) {
  const copy = el.cloneNode(true)
  const pairs = (one, twin) => [[one, twin], ...[...one.children].flatMap((kid, i) => pairs(kid, twin.children[i]))]
  const looks = new Map()
  for (const [one, twin] of pairs(el, copy)) {
    const style = getComputedStyle(one)
    const around = one === el ? null : looks.get(one.parentElement)
    const now = Object.fromEntries(Object.keys(HANDED).map((name) => [name, style.getPropertyValue(name)]))
    looks.set(one, now)
    for (const { name } of [...twin.attributes]) if (LEFT.test(name)) twin.removeAttribute(name)
    const say = (name, to, usual) => {
      if (to && to !== usual) twin.setAttribute(name, to.replace(/^([\d.]+)px$/, '$1'))
      else twin.removeAttribute(name)
    }
    for (const [name, to] of Object.entries(now)) say(name, to, around ? around[name] : HANDED[name])
    for (const [name, usual] of Object.entries(OWN)) say(name, style.getPropertyValue(name), usual)
  }
  // Without words in it, its type says nothing.
  if (!copy.querySelector('text')) for (const one of [copy, ...copy.querySelectorAll('*')]) for (const name of Object.keys(HANDED)) if (/^(font|letter|text)-/.test(name)) one.removeAttribute(name)
  const { width, height } = el.getBoundingClientRect()
  if (!copy.hasAttribute('width')) copy.setAttribute('width', Math.round(width))
  if (!copy.hasAttribute('height')) copy.setAttribute('height', Math.round(height))
  if (/xlink:/.test(copy.outerHTML)) copy.setAttributeNS('http://www.w3.org/2000/xmlns/', 'xmlns:xlink', 'http://www.w3.org/1999/xlink')
  return `${new XMLSerializer().serializeToString(copy)}\n`
}

export const isDrawing = (node) => node.type === 'element' && node.tag === 'svg' && elements(node).length > 0
