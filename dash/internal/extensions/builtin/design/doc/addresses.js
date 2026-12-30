// addresses.js: what the files of a board say of each other, such as a picture in some HTML or a typeface in some CSS,
// said anew where that text goes to another file.
import * as css from './css.js'
import { addressOf, within } from './edit.js'
import { Page, setAttr, walk } from './markup.js'

const URL = /url\(\s*(?:"([^"]*)"|'([^']*)'|([^"')\s]*))\s*\)/g
const LEADS = /^(src|href|xlink:href|poster|action)$/
// LOADS are the attributes by which an element has something loaded, each with the elements that do.
export const LOADS = { src: /^(img|input|source|video|audio|track|image)$/, poster: /^video$/, href: /^(image|use|feimage)$/, 'xlink:href': /^(image|use|feimage)$/ }
const folder = (path) => path.slice(0, path.lastIndexOf('/') + 1)

// leads gives an address in one file of a board as another file has to say it. names are the files that got another
// path there.
export const leads = (from, to, names = new Map()) => (address) => {
  const path = within(from, address)
  if (path === null) return address
  const now = names.get(path) ?? path
  return now === path && folder(from) === folder(to) ? address : `${addressOf(to, now)}${/[?#].*$/.exec(address)?.[0] ?? ''}`
}

// inCss gives some CSS with each address in it as lead(address) says it.
export const inCss = (text, lead) =>
  text.replace(URL, (whole, a, b, c) => {
    const address = a ?? b ?? c
    const to = lead(address)
    return to === address ? whole : `url("${to}")`
  })

// led does it with a change of an element that is said as {attributes, style}.
export function led(change, lead) {
  const each = (values, say) => values && Object.fromEntries(Object.entries(values).map(([name, value]) => [name, typeof value === 'string' ? say(name, value) : value]))
  return { ...change, attributes: each(change.attributes, (name, value) => (LEADS.test(name) ? lead(value) : value)), style: each(change.style, (_, value) => inCss(value, lead)) }
}

// inHtml does the same with HTML: what its elements show and where they lead, and what they say of their looks.
export function inHtml(text, lead) {
  const edits = []
  for (const node of walk(Page.of(text).root)) {
    if (node.type !== 'element') continue
    if (node.tag === 'style') edits.push({ start: node.open, end: node.close, text: inCss(text.slice(node.open, node.close), lead) })
    for (const { name, value } of node.attrs) {
      const to = LEADS.test(name) ? lead(value) : name === 'style' ? inCss(value, lead) : name === 'srcset' ? value.replace(/(^|,\s+)([^\s,]+)/g, (_, before, address) => before + lead(address)) : value
      if (to !== value) edits.push(...setAttr(text, node, name, to))
    }
  }
  return css.apply(text, edits)
}
