// change.js: what an AI says a frame should be, as changes of a draft (doc/board.js): HTML and CSS put into a
// page, and the style, words and attributes of elements found by a selector.
import * as css from '../doc/css.js'
import { slug } from '../doc/board.js'
import { added, addressOf, clean, does, insertHtml, linkTo, nameOf, rename, replaceWith, setAttribute, setHtml } from '../doc/edit.js'
import { find, lasting } from '../doc/dress.js'
import { iconOf } from '../doc/icons.js'
import { linkSheet } from '../doc/links.js'
import { cut, elements, escapeText, insert, isText, parse, takes, walk } from '../doc/markup.js'
import { addCss, addRule, onElement, ownRule, rulesOf, said, setStyle } from '../doc/style.js'
import { tokensOf } from '../doc/tokens.js'

const plain = (text) => text.replace(/\s+/g, ' ').trim()

// partsOf takes apart what an AI wrote: the HTML for the page and the CSS that came with it in <style> tags.
// whole says that it is a page of its own.
export function partsOf(html = '', sheet = '') {
  const whole = /^\s*(<!doctype|<html\b)/i.test(html)
  if (whole) return { whole, html, css: sheet }
  let text = html
  const styles = []
  for (;;) {
    const style = [...walk(parse(text))].find((n) => n.type === 'element' && n.tag === 'style' && !n.svg)
    if (!style) return { whole, html: clean(text), css: [...styles, sheet].filter((one) => one.trim()).join('\n') }
    styles.push(text.slice(style.open, style.close))
    for (const edit of cut(text, style)) text = text.slice(0, edit.start) + edit.text + text.slice(edit.end)
  }
}

// place puts HTML at a place of a page and answers the keys of what it brought. where counts from an element:
// 'inside' it at its end, 'first' in it, 'before' or 'after' it, or 'replace' it. key null is the page's body.
export function place(draft, file, key, where, html) {
  const page = draft.page(file)
  const node = key ? page.node(key) : page.body
  if (where === 'replace') {
    if (node !== page.body) {
      replaceWith(draft, file, key, html)
      const next = draft.page(file)
      return [next.node(key) ? key : null, ...added(page, next)].filter(Boolean)
    }
    // Without a body in the file, the page's own tags stay and the rest goes.
    if (node === page.root) for (const kid of elements(node).reverse()) draft.edit(file, cut(draft.page(file).text, draft.page(file).node(kid.key)))
    else draft.edit(file, [{ start: node.open, end: node.close, text: '\n' }])
    return insertHtml(draft, file, draft.page(file).body.key, Infinity, html)
  }
  if (where === 'before' || where === 'after') {
    if (node === page.body) throw new Error('Nothing goes beside the page itself: leave element out to put it in the page.')
    return insertHtml(draft, file, node.parent.key, elements(node.parent).indexOf(node) + (where === 'after' ? 1 : 0), html)
  }
  if (node !== page.body && !takes(page.text, node) && !(isText(page.text, node) || !node.children.length)) throw new Error(`Nothing can be put in <${node.tag}>: use where "after" or "replace".`)
  if (node.alone || node.svg) throw new Error(`Nothing can be put in <${node.tag}>: use where "after" or "replace".`)
  if (isText(page.text, node)) return does(draft, file, insert(page.text, node, where === 'first' ? 0 : Infinity, html))
  return insertHtml(draft, file, node.key, where === 'first' ? 0 : Infinity, html)
}

// linkTokens has a page that uses the board's tokens link them.
export function linkTokens(draft, file) {
  const path = draft.board.tokensPath ?? (draft.text('tokens.css') === null ? null : 'tokens.css')
  if (path && /var\(\s*--/.test(draft.text(file) ?? '')) linkSheet(draft, file, path)
}

// ---- one element, or all that a selector finds

const LEFT_ALONE = /^(on.*|style|srcdoc)$/i

// change makes one of the changes an AI lists, of the elements with these keys, which selector found. icons is the
// library, where one of them asks for another icon.
export function change(draft, view, frame, keys, one, board, icons) {
  const { file } = view
  const { element: selector, style, state = null, text, attributes, name, leads_to: to } = one
  if (style) dress(draft, view, keys, selector, valuesOf(style), state)
  for (const key of keys) {
    if (text !== undefined) say(draft, file, key, text)
    for (const [attribute, said] of Object.entries(attributes ?? {})) {
      if (/^data-locked$/i.test(attribute)) throw new Error('Only the user locks and unlocks an element.')
      if (attribute === 'data-icon' && said) {
        swapIcon(draft, file, key, String(said), icons)
        continue
      }
      if (LEFT_ALONE.test(attribute)) throw new Error(attribute.toLowerCase() === 'style' ? 'Say style in style, not in attributes.' : `A board's page takes no ${attribute}: nothing runs on the canvas.`)
      setAttribute(draft, file, key, attribute, said === null || said === false ? null : said === true ? '' : String(said))
    }
    if (name !== undefined) rename(draft, file, key, name ?? '')
    if (to !== undefined) linkTo(draft, file, key, to === null ? null : addressOf(file, board.frame(to).file))
  }
}

// swapIcon has an <svg> show another drawing of the library.
function swapIcon(draft, file, key, name, icons) {
  const node = draft.page(file).node(key)
  if (node.tag !== 'svg') throw new Error(`<${node.tag}> shows no icon: data-icon is for an <svg>.`)
  if (!icons.has(name)) throw new Error(`No icon is called ${name}: icons finds one.`)
  replaceWith(draft, file, key, iconOf(name, icons.get(name)[1], node.attrs))
}

// valuesOf reads a style as an AI writes one: names as CSS has them, a number of px where a length is meant, and a value
// that is no CSS refused.
export function valuesOf(style) {
  const values = {}
  const wrong = []
  for (const [name, to] of Object.entries(style)) {
    const own = name.startsWith('--') ? name : name.replace(/[A-Z]/g, (letter) => `-${letter.toLowerCase()}`)
    let value = to === null ? null : plain(String(to)).replace(/;$/, '').replace(/\s*!important$/, '')
    if (typeof to === 'number' && !own.startsWith('--') && !CSS.supports(own, value) && CSS.supports(own, `${value}px`)) value += 'px'
    if (value !== null && !own.startsWith('--') && !CSS.supports(own, value)) wrong.push(`${own}: ${value}`)
    values[own] = value
  }
  if (wrong.length) throw new Error(`Not CSS: ${wrong.join('; ')}. Nothing was changed.`)
  return values
}

// dress changes how elements look. A selector that a rule has by name means that rule; one element is changed
// where its style is said; several get one rule for them all where that holds, and each its own word where not.
function dress(draft, view, keys, selector, values, state) {
  const { file } = view
  const rules = keys.map((key) => rulesOf(view, key))
  if (state) {
    const written = Object.fromEntries(Object.entries(values).filter(([, to]) => to !== null))
    const full = `${selector}:${state === 'focus' ? 'focus-visible' : state}`
    if (rules[0].some((entry) => !entry.inline && plain(entry.selector) === plain(selector)) || keys.length > 1) return addCss(draft, file, css.ruleText(full, written), sheetOf(rules[0], selector))
    const { page } = view
    return void ownRule(draft, view, keys[0], written, { name: slug(nameOf(page, page.node(keys[0])), 24) || page.node(keys[0]).tag, state })
  }
  const named = (list) => list.findLast((entry) => !entry.inline && !entry.state && plain(entry.selector) === plain(selector))
  if (named(rules[0])) return keys.forEach((key, i) => setStyle(draft, view, key, values, named(rules[i]) ?? named(rules[0]), rules[i]))
  if (keys.length === 1) return setStyle(draft, view, keys[0], values, null, rules[0])
  const written = Object.entries(values).filter(([, to]) => to !== null)
  const wins = rules.every((list) => written.every(([name]) => {
    const now = said(list, name)
    return !now || now.entry.inline || (!now.decl.important && css.weight(selector) >= now.entry.weight)
  }))
  if (!wins || written.length < Object.keys(values).length) return keys.forEach((key, i) => setStyle(draft, view, key, values, null, rules[i]))
  addRule(draft, file, selector, Object.fromEntries(written))
  // A word of an element's own would hide the rule.
  for (const key of keys) onElement(draft, file, key, Object.fromEntries(written.map(([name]) => [name, null])))
  return undefined
}

const sheetOf = (rules, selector) => rules.findLast((entry) => !entry.inline && plain(entry.selector) === plain(selector))?.sheet.path ?? null

// say gives an element its words. One that holds other elements keeps them, when only one piece of it is words.
function say(draft, file, key, text) {
  const page = draft.page(file)
  const node = page.node(key)
  const html = escapeText(text).replace(/\n/g, '<br />')
  if (/^(input|textarea|select|img)$/.test(node.tag)) throw new Error(`<${node.tag}> has no words of its own: use attributes (${node.tag === 'img' ? 'alt' : 'value, placeholder'}).`)
  if (isText(page.text, node) || !node.children.some((child) => child.type === 'element')) return setHtml(draft, file, key, html)
  const words = node.children.filter((child) => child.type === 'text' && /\S/.test(page.text.slice(child.start, child.end)))
  if (words.length !== 1) throw new Error(`${node.tag} holds other elements: give the words to the one that says them, or replace it with write.`)
  const [{ start, end }] = words
  const [, before, after] = /^(\s*)[\s\S]*?(\s*)$/.exec(page.text.slice(start, end))
  return draft.edit(file, [{ start: start + before.length, end: end - after.length, text: html }])
}

// ---- what an AI is told of what it wrote

// mindRules refuses CSS that says something of nothing.
export function mindRules(text) {
  if (!text?.trim()) return
  const { items } = css.parse(text)
  const loose = items.find((item) => item.kind === 'decl')
  if (loose) throw new Error(`${loose.name}: ${loose.value} is said of nothing. css takes rules, such as .total { ${loose.name}: ${loose.value} }.`)
  if (!items.length && /[^\s]/.test(text.replace(/\/\*[\s\S]*?\*\//g, ''))) throw new Error('There is no rule in css: it takes rules, such as .total { font-weight: 600 }.')
}

// idleRules are the selectors of some CSS that nothing on a page fits, whatever its state.
export function idleRules(view, text) {
  const moving = (item) => !!item && (item.name === 'keyframes' || item.kind === 'rule' || moving(item.parent))
  const rules = [...css.walk(css.parse(text).items)].filter((item) => item.kind === 'rule' && !moving(item.parent))
  const all = [...new Set(rules.flatMap((rule) => css.split(rule.selector)).map(plain))]
  return all.filter((one) => !/^(:root|html|body|\*)/.test(one) && !find(view.root, lasting(one).text).length)
}

// unknown are the tokens a text uses that no file of the board, nor the text, gives a value.
export function unknownTokens(board, text) {
  const has = new Set(tokensOf(board).list.map((token) => token.name))
  const all = [text, ...[...board.texts].filter(([path]) => /\.(css|html)$/.test(path)).map(([, one]) => one)].join('\n')
  const used = new Set([...text.matchAll(/var\(\s*(--[\w-]+)\s*([,)])/g)].filter((m) => m[2] === ')').map((m) => m[1]))
  return [...used].filter((name) => !has.has(name) && !new RegExp(`(^|[^\\w-])${name}\\s*:`).test(all))
}

// leftOut says what of an AI's HTML the board did not take.
export function leftOut(html) {
  const found = [...walk(parse(html))].filter((n) => n.type === 'element')
  const words = []
  if (found.some((n) => n.tag === 'script')) words.push('scripts')
  if (found.some((n) => n.attrs.some((a) => /^on/.test(a.name)))) words.push('event handlers')
  if (found.some((n) => n.tag === 'link' || n.tag === 'base')) words.push('links to stylesheets')
  return words
}
