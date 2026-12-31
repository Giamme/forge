// foreign.js: what other programs put on the clipboard, as HTML and CSS that a board can hold: a piece of a web page as a browser
// copies it, a drawing, the CSS that a design tool gives. Nothing on a board loads from the web, so pictures of a page stay there.
import * as css from './css.js'
import { clean } from './edit.js'

// Figma puts the things themselves into the HTML as data that only Figma reads.
export const isFigma = (html) => /\(figmeta\)|data-buffer="?<!--\(figma\)/.test(html ?? '')

// A browser writes on each element all that it computed. This is what most of it says where nobody said it.
const USUAL = {
  'font-style': /^normal$/,
  'font-weight': /^(400|normal)$/,
  'letter-spacing': /^normal$/,
  'word-spacing': /^(0px|normal)$/,
  'text-align': /^(start|left)$/,
  'text-indent': /^0px$/,
  'text-transform': /^none$/,
  'white-space': /^normal$/,
  'white-space-collapse': /^collapse$/,
  'text-wrap': /^wrap$/,
  'text-wrap-mode': /^wrap$/,
  'text-decoration': /^none( solid .*)?$/,
  'background-color': /^(transparent|rgba\(0, 0, 0, 0\))$/,
  background: /^(none|transparent|rgba\(0, 0, 0, 0\))( .*)?$/,
  float: /^none$/,
  display: /^inline$/,
  opacity: /^1$/,
}
const NEVER = /^(-webkit-|-moz-|-ms-|mso-|--|orphans$|widows$|font-variant|font-feature|font-kerning|font-optical|font-stretch$|font-size-adjust$|text-decoration-(style|color|thickness)$|caret-color$|tab-size$|zoom$|page-|user-select$|cursor$|animation|transition)/
const DROPPED = 'script, style, meta, link, base, title, object, embed, iframe, noscript, template, o\\:p'

const plain = (style) =>
  css
    .inline(style)
    .items.filter((item) => item.kind === 'decl' && !NEVER.test(item.name) && !USUAL[item.name]?.test(item.value.trim()))
    .map(({ name, value }) => `${name}: ${value.trim()}`)
    .join('; ')

// webHtml is a piece of a web page as a browser copied it: {html, left}, with left how many pictures stayed behind. bare leaves out
// how it looks: then it looks as the board has such things.
export function webHtml(said, { bare = false } = {}) {
  const doc = new DOMParser().parseFromString(/<!--StartFragment-->([\s\S]*?)<!--EndFragment-->/.exec(said)?.[1] ?? said, 'text/html')
  for (const el of doc.querySelectorAll(DROPPED)) el.remove()
  let left = 0
  for (const el of doc.body.querySelectorAll('*')) {
    const style = bare ? '' : plain(el.getAttribute('style') ?? '')
    for (const { name } of [...el.attributes]) if (/^(class|id|style|srcset|sizes|loading|decoding|contenteditable|nonce|role|dir|target|rel|tabindex|jsname|aria-(?!label$|hidden$).*|data-.*|on.*)$/i.test(name)) el.removeAttribute(name)
    if (style) el.setAttribute('style', style)
    if (el.localName === 'a' && /^[a-z]+:/i.test(el.getAttribute('href') ?? '')) el.setAttribute('href', '#')
    const src = el.localName === 'img' && (el.getAttribute('src') ?? '')
    if (src !== false && !/^data:image\//i.test(src)) {
      el.replaceWith(placeOf(el, doc))
      left += 1
    }
  }
  // What only held a look that is gone holds nothing now.
  for (const el of [...doc.body.querySelectorAll('span, font, b[id^="docs-internal"]')].reverse()) if (!el.attributes.length) el.replaceWith(...el.childNodes)
  return { html: clean(doc.body.innerHTML.replaceAll('&nbsp;', ' ').trim()), left }
}

// placeOf holds the place of a picture that stayed behind, in its size and under its name.
function placeOf(img, doc) {
  const box = doc.createElement('div')
  const size = (name) => parseFloat(img.getAttribute(name) ?? img.style[name]) || (name === 'width' ? 160 : 120)
  box.setAttribute('style', `width: ${size('width')}px; max-width: 100%; height: ${size('height')}px; background: color-mix(in srgb, currentColor 12%, transparent)`)
  box.setAttribute('role', 'img')
  box.setAttribute('aria-label', img.getAttribute('alt') || 'A picture')
  return box
}

// isPiece says that some HTML has more to it than the words that came with it: an editor gives its own colours along with code,
// and that is no piece of a page.
export function isPiece(html, text) {
  if (!html || isFigma(html) || /vscode|<pre\b|font-family:[^;"]*(monospace|Menlo|Consolas|Monaco)/i.test(html)) return false
  return /<(p|div|h[1-6]|ul|ol|li|table|tr|td|button|a|img|section|article|header|footer|nav|form|input|figure|blockquote|svg|span|b|i|strong|em)\b/i.test(html) && !text.trim().startsWith('<')
}

// svgIn is a drawing said as code, without what stands before it in a file.
export const svgIn = (text) => (/^\s*(<\?xml|<!--|<!doctype svg|<svg\b)/i.test(text) ? (/<svg\b[\s\S]*<\/svg>/i.exec(text)?.[0] ?? null) : null)

const PLACE = /^(position|left|top|right|bottom|flex|order|align-self|flex-grow|flex-shrink)$/
// cssIn reads text that is nothing but declarations, as a design tool or a browser copies them: {name: value}; null for any other.
// Where the thing stood there is no part of its look.
export function cssIn(text) {
  const said = text.replace(/\/\*[\s\S]*?\*\//g, '').trim()
  if (!/^[a-z-]+\s*:\s*[^:;{}<>]+(;|$)/i.test(said) || /[{}<>]/.test(said)) return null
  const lines = said.split(/;\s*/).filter((line) => line.trim())
  if (!lines.every((line) => /^\s*-{0,2}[a-z][\w-]*\s*:\s*\S/i.test(line)) || (lines.length === 1 && !said.endsWith(';'))) return null
  const values = Object.fromEntries(css.inline(said).items.filter((item) => item.kind === 'decl' && !PLACE.test(item.name) && !item.name.startsWith('--')).map(({ name, value }) => [name, value.trim()]))
  return Object.keys(values).length ? values : null
}
