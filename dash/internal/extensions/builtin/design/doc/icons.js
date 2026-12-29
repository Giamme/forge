// icons.js: icons that a page calls by their names. <svg data-icon="truck"> says which drawing of the library it shows:
// its layer goes by that name, an AI puts one in without its lines, and another can take its place.
import { iconHtml } from '../~kit/lucide.js'
import { apply } from '../~kit/css.js'
import { elements, escapeAttr, outer, parse, value, walk } from './markup.js'

const NAME = 'data-icon'
const asked = (node) => (node.type === 'element' && /^(svg|i|span)$/.test(node.tag) ? value(node, NAME) || value(node, 'data-lucide') : null)
const tagOf = (html) => elements(parse(html))[0]
const SPOKEN = ['aria-label', 'aria-labelledby', 'role', 'aria-hidden']

// iconOf is a drawing of the library as an element of a page. own are the attributes of the one it takes the place of.
export function iconOf(name, drawing, own = []) {
  const all = new Map([[NAME, [NAME, name]]])
  for (const one of tagOf(iconHtml('')).attrs) if (one.name !== 'aria-hidden' || !own.some((a) => SPOKEN.includes(a.name))) all.set(one.name, [one.source, one.value])
  for (const one of own) if (!/^(data-icon|data-lucide|viewbox|xmlns)$/.test(one.name)) all.set(one.name, [one.source, one.value])
  return `<svg ${[...all.values()].map(([word, to]) => `${word}="${escapeAttr(to)}"`).join(' ')}>${drawing}</svg>`
}

// drawIcons puts the drawing into every icon that some HTML only names. lost are the names the library, all, does not have.
export function drawIcons(html, all) {
  const lost = []
  const edits = []
  for (const node of walk(parse(html))) {
    const name = asked(node)
    if (!name || elements(node).length) continue
    const icon = all.get(name)
    if (icon) edits.push({ start: node.start, end: node.end, text: iconOf(name, icon[1], node.attrs) })
    else lost.push(name)
  }
  return { html: apply(html, edits), lost: [...new Set(lost)] }
}
export const asksIcons = (html) => /\bdata-(icon|lucide)\b/.test(html)

// shortIcons leaves out the lines of the icons that show just what the library has under their name: written back, they
// are drawn again.
export function shortIcons(html, all) {
  const usual = new Map(tagOf(iconHtml('')).attrs.map((one) => [one.name, one.value]))
  const edits = []
  for (const node of walk(parse(html))) {
    const name = node.type === 'element' && node.tag === 'svg' && value(node, NAME)
    if (!name || !elements(node).length || html.slice(node.open, node.close).trim() !== all.get(name)?.[1]) continue
    const own = node.attrs.filter((one) => usual.get(one.name) !== one.value)
    edits.push({ start: node.start, end: node.end, text: `<svg ${own.map((one) => outer(html, one)).join(' ')}></svg>` })
  }
  return apply(html, edits)
}

const KIN = 21 // icons that are like one
// kinOf lists the icons of the library that are for the same things as one of them, the closest first.
export function kinOf(all, name) {
  if (!all.has(name)) return []
  const wordsOf = (one) => new Set([...one.split('-').filter((word) => /[a-z]{3}/.test(word)), ...all.get(one)[0].split(', ')])
  const own = wordsOf(name)
  const near = (one) => [...wordsOf(one)].filter((word) => own.has(word)).length + (one.startsWith(`${name}-`) || name.startsWith(`${one}-`) ? 2 : 0)
  return [...all.keys()]
    .map((one) => ({ one, n: one === name ? Infinity : near(one) }))
    .filter(({ n }) => n > 0)
    .sort((a, b) => b.n - a.n || a.one.length - b.one.length)
    .slice(0, KIN)
    .map(({ one }) => one)
}
