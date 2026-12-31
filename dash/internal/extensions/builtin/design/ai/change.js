// change.js: what an AI says a frame should be, as changes of a draft (doc/board.js): HTML and CSS put into a
// page, and the style, words and attributes of elements found by a selector.
import { layersOf } from '../doc/cascade.js'
import * as css from '../doc/css.js'
import { added, addressOf, classFor, clean, does, insertHtml, rename, replaceWith, setAttribute, setHtml } from '../doc/edit.js'
import { find } from '../doc/dress.js'
import { asks, isPlain } from '../doc/guise.js'
import { componentOf, componentsOf, markIn } from '../doc/home.js'
import { leadFrom, linkTo } from '../doc/linking.js'
import { linkSheet, linkSystem } from '../doc/links.js'
import { classes, cut, elements, escapeText, insert, isText, parse, takes, value, walk } from '../doc/markup.js'
import { senderOf, setMotion } from '../doc/motion.js'
import { classesIn, classText, compounds, isGround, lasting } from '../doc/selector.js'
import { nearProperty, nearValue } from '../doc/slips.js'
import { addCss, addRule, envOf, ofPart, onElement, ownRule, rulesOf, said, setClasses, setState, setStyle } from '../doc/style.js'
import { wordsIn } from '../doc/says.js'
import { swapCopy, swapIcon } from '../doc/swap.js'
import { tokensOf } from '../doc/tokens.js'
import { alikes, catalogue, offered } from '../doc/utility.js'
import { plainOf } from '../doc/variants.js'
import { wear } from '../doc/wearing.js'
import { widened } from '../doc/within.js'
import { become, wanted, wantedComponent } from './variants.js'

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

// linkTokens has a page that uses the board's tokens link them, and those of the design system before them.
export function linkTokens(draft, file) {
  if (!/var\(\s*--/.test(draft.text(file) ?? '')) return
  linkSystem(draft, file)
  const path = draft.board.tokensPath ?? (draft.text('tokens.css') === null ? null : 'tokens.css')
  if (path) linkSheet(draft, file, path)
}

// ---- one element, or all that a selector finds

const LEFT_ALONE = /^(on.*|style|srcdoc)$/i

// partIn takes the part of an element that a selector is about, ::before or ::after, off it: {selector, part}.
export function partIn(selector) {
  const found = /^(.*[^:\s>+~]):{1,2}(before|after)\s*$/s.exec(selector)
  return found ? { selector: found[1], part: `::${found[2]}` } : { selector, part: null }
}

// change makes one of the changes an AI lists, of the elements with these keys, which selector found. icons is the
// library, where one of them asks for another icon. What a copy said that has no place in the component it becomes is told
// to lost.
export function change(draft, view, frame, keys, one, board, icons, lost = () => {}) {
  const { file } = view
  const { style, state = null, text, attributes, name, leads_to: to, goes, variant, component, classes: worn } = one
  const { selector, part } = partIn(one.element)
  if (part && [text, attributes, name, to, goes, variant, component, worn].some((other) => other !== undefined)) throw new Error(`${part} of ${selector} is drawn by CSS alone: it takes style, and its words are the content of that.`)
  if (component !== undefined) {
    if (style) throw new Error('A copy of a component looks as that does. Give it a style of its own in another call, once it is one.')
    const { name: other } = wantedComponent(draft, component)
    for (const key of keys) {
      const own = value(draft.page(file).node(key), 'data-component')
      if (!own) throw new Error(`${selector} is no copy of a component. write with component "${other}" and where "replace" puts one in its place.`)
      if (own !== other) lost(other, swapCopy(draft, file, key, other))
    }
  }
  if (style) dress(draft, part ? ofPart(view, keys, part) : view, keys, { selector, part }, valuesOf(style), state)
  for (const key of keys) {
    if (worn) reclass(draft, view, key, worn)
    if (variant !== undefined) {
      const node = draft.page(file).node(key)
      const own = value(node, 'data-component')
      if (!own || !componentOf(draft, own)) throw new Error(`${selector} is no copy of a component, so it has no variants.`)
      become(draft, file, key, wanted(draft, own, variant))
    }
    if (text !== undefined) say(draft, file, key, text)
    for (const [attribute, said] of Object.entries(attributes ?? {})) {
      if (/^data-locked$/i.test(attribute)) throw new Error('Only the user locks and unlocks an element.')
      if (attribute === 'data-icon' && said) {
        swapIcon(draft, file, key, String(said), icons)
        continue
      }
      // To take all of its own style away is no way around the one way to say one.
      const isOff = said === null && attribute.toLowerCase() === 'style'
      if (LEFT_ALONE.test(attribute) && !isOff) throw new Error(attribute.toLowerCase() === 'style' ? 'Say style in style, not in attributes.' : `A board's page takes no ${attribute}: nothing runs on the canvas.`)
      setAttribute(draft, file, key, attribute, said === null || said === false ? null : said === true ? '' : String(said))
    }
    if (name !== undefined) rename(draft, file, key, name ?? '')
    if (to !== undefined) {
      const address = to === null ? null : addressOf(file, board.frame(to).file)
      // The page as it is drawn does not have the new copy yet.
      if (component === undefined) linkTo(draft, view, key, address)
      else leadFrom(draft, file, key, address)
    }
    if (goes !== undefined) go(draft, file, key, goes, selector)
  }
}

// go has a link, or a form, say how it goes. What leads back has to be no link.
function go(draft, file, key, goes, selector) {
  const page = draft.page(file)
  const link = senderOf(page, page.node(key)) ?? (goes === null || goes.back ? page.node(key) : null)
  if (!link) throw new Error(`${selector} leads nowhere: say leads_to as well.`)
  if (goes === null) return setMotion(draft, file, link.key, { way: '', time: '', ease: '', opens: '', back: false, scroll: '' })
  const { way, opens, back, time, ease, keep_scroll: keeps } = goes
  const said = { way: way && (way === 'none' ? '' : way), opens: opens && (opens === 'none' ? '' : opens), back, time, ease, scroll: keeps === undefined ? undefined : keeps ? 'keep' : '' }
  return setMotion(draft, file, link.key, Object.fromEntries(Object.entries(said).filter(([, to]) => to !== undefined)))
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
    if (value !== null && !own.startsWith('--') && !CSS.supports(own, value)) wrong.push({ said: `${own}: ${value}`, near: meant(own, value) })
    values[own] = value
  }
  if (wrong.length) throw new Error(`Not CSS: ${wrong.map(({ said }) => said).join('; ')}. Nothing was changed.${wrong.some(({ near }) => near) ? ` Meant: ${wrong.map(({ near }) => near).filter(Boolean).join('; ')}?` : ''}`)
  return values
}

// meant is what somebody may have meant by a declaration that is no CSS, or null.
function meant(name, value) {
  const own = CSS.supports(name, 'initial') ? name : nearProperty(name)
  if (!own) return null
  const to = CSS.supports(own, value) ? value : nearValue(own, value)
  return to || own !== name ? `${own}: ${to ?? value}` : null
}

// reclass gives an element other classes: worn is {add, remove}, lists of names.
function reclass(draft, view, key, { add = [], remove = [] }) {
  const { file } = view
  const had = classes(draft.page(file).node(key))
  const words = (list) => [list].flat().flatMap((one) => String(one).trim().split(/\s+/)).filter(Boolean)
  const [come, go] = [words(add), words(remove)]
  const strange = go.filter((name) => !had.includes(name))
  if (strange.length) throw new Error(`It does not wear ${strange.join(', ')}. Its classes are ${had.join(' ') || 'none'}.`)
  // One that comes stands where the one of its kind stood that goes.
  const next = [...had]
  for (const name of go) {
    const kin = alikes(view, name)
    const one = come.find((other) => kin.includes(other) && !next.includes(other))
    next.splice(next.indexOf(name), 1, ...(one ? [one] : []))
  }
  setClasses(draft, file, key, [...new Set([...next, ...come])])
}

// unknownClasses are the utility classes that an AI had elements wear and that no sheet of their page has: [{name, near}]. A page
// that is dressed by names of its own knows none, and a name there is for a rule to come.
export function unknownClasses(view, names) {
  const all = catalogue(view)
  if (![...all.values()].some(({ isUtility }) => isUtility)) return []
  return names.filter((name) => !all.has(name) && !all.asides.has(name)).map((name) => ({ name, near: offered(view, name.replace(/-?[^-]*$/, ''), { most: 6 }).map((one) => one.name) }))
}

// dressInClasses has elements say a style by the classes of their page's framework, and what these cannot say by a rule. It answers
// whether any of it went that way.
function dressInClasses(draft, view, keys, values, { rules, state }) {
  const left = keys.map((key, i) => wear(draft, view, key, values, { rules: rules[i], state }))
  if (left.every((one) => one === values)) return false
  for (const [i, key] of keys.entries()) {
    if (!Object.keys(left[i]).length) continue
    if (state) setState(draft, view, key, left[i], state, { name: classFor(view.page, view.page.node(key)), rules: rules[i] })
    else setStyle(draft, view, key, left[i], null, rules[i])
  }
  return true
}

// dressState changes how elements look in a state. named is the rule that is meant by its own name.
function dressState(draft, view, keys, values, { state, part, plainly, named }) {
  const { file, page, reach } = view
  const isHere = reach && !reach.wide
  const written = Object.fromEntries(Object.entries(values).filter(([, to]) => to !== null))
  if (!named && keys.length === 1) return void ownRule(draft, view, keys[0], written, { name: classFor(page, page.node(keys[0])), state })
  const text = css.ruleText(`${plainly}:${state === 'focus' ? 'focus-visible' : state}${part ?? ''}`, written)
  if (isHere) draft.reach = reach
  return addCss(draft, file, isHere ? `@media ${reach.query} {\n${text}\n}` : text, named?.sheet.path ?? null)
}

// dress changes how elements look. A selector that a rule has by name means that rule; one element is changed
// where its style is said; several get one rule for them all where that holds, and each its own word where not. On a page that is
// dressed by utility classes an element says by them what they have (doc/wearing.js).
function dress(draft, view, keys, { selector: plainly, part }, values, state) {
  const { file, reach } = view
  const isHere = reach && !reach.wide // the style holds only at widths like that of the frame
  const rules = keys.map((key) => rulesOf(view, key))
  const selector = `${plainly}${part ?? ''}`
  // body is the page of this frame, and not what the board's tokens.css says of every page. What a utility class says is for all
  // that wear it, whoever is named by it here.
  const isNamed = (entry) => !entry.inline && plain(entry.selector) === plain(selector) && !(entry.sheet.path && isGround(selector)) && !isUtilityOf(view, selector)
  if (!part && !rules[0].some(isNamed) && dressInClasses(draft, view, keys, values, { rules, state })) return undefined
  if (state) return dressState(draft, view, keys, values, { state, part, plainly, named: rules[0].findLast(isNamed) })
  const named = (list) => list.findLast((entry) => !entry.state && isNamed(entry))
  if (named(rules[0])) return keys.forEach((key, i) => setStyle(draft, view, key, values, named(rules[i]) ?? named(rules[0]), rules[i]))
  if (keys.length === 1) return setStyle(draft, view, keys[0], values, null, rules[0])
  if (isHere) {
    const all = /,/.test(selector) ? null : plain(selector)
    const alike = Object.create(view, { reach: { value: { ...reach, all } } })
    return keys.forEach((key, i) => setStyle(draft, alike, key, values, null, rules[i]))
  }
  if (reach) keys.forEach((_, i) => (rules[i] = widened(draft, view, Object.keys(values), null, rules[i]).rules))
  // A part that shows nothing yet gets an empty text, or it would go on showing nothing.
  const isBare = part && !('content' in values) && !rules.every((list) => said(list, 'content'))
  const written = Object.entries({ ...(isBare && { content: '""' }), ...values }).filter(([, to]) => to !== null)
  const { top } = layersOf(view.sheets, envOf(view)) // the page's own rules stand in no layer
  const wins = rules.every((list) => written.every(([name]) => {
    const now = said(list, name)
    return !now || now.entry.inline || (!now.decl.important && (now.entry.rank < top || css.weight(selector) >= now.entry.weight))
  }))
  if (!wins || written.length < Object.keys(values).length + (isBare ? 1 : 0)) return keys.forEach((key, i) => setStyle(draft, view, key, values, null, rules[i]))
  addRule(draft, file, selector, Object.fromEntries(written))
  // A word of an element's own would hide the rule.
  if (!part) for (const key of keys) onElement(draft, file, key, Object.fromEntries(written.map(([name]) => [name, null])))
  return undefined
}
const isUtilityOf = (view, selector) => [...catalogue(view).values()].some(({ name, isUtility }) => isUtility && classText(name) === selector.trim())

// say gives an element its words. One that holds other elements keeps them, when only one piece of it is words.
function say(draft, file, key, text) {
  const page = draft.page(file)
  const node = page.node(key)
  const html = escapeText(text).replace(/\n/g, '<br />')
  if (/^(input|textarea|select|img)$/.test(node.tag)) throw new Error(`<${node.tag}> has no words of its own: use attributes (${node.tag === 'img' ? 'alt' : 'value, placeholder'}).`)
  if (isText(page.text, node) || !node.children.some((child) => child.type === 'element')) return setHtml(draft, file, key, html)
  const words = wordsIn(page, node)
  if (words.length !== 1) throw new Error(`${node.tag} holds other elements: give the words to the one that says them, or replace it with write.`)
  const [{ start, end }] = words
  return draft.edit(file, [{ start, end, text: html }])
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

// selectorsOf are those of the rules in some CSS, each once.
function selectorsOf(text) {
  const moving = (item) => !!item && (item.name === 'keyframes' || item.kind === 'rule' || moving(item.parent))
  const rules = [...css.walk(css.parse(text).items)].filter((item) => item.kind === 'rule' && !moving(item.parent))
  return [...new Set(rules.flatMap((rule) => css.split(rule.selector)).map(plain))]
}

// idleRules are the selectors of some CSS that nothing on a page fits, whatever its state. On the page of a component, one,
// also as any of its variants.
export function idleRules(view, text, one = null) {
  const fits = (part) => find(view.root, lasting(part).text).length > 0
  const guised = (part) => {
    const guise = one && asks(part, one)
    return !isPlain(guise) && fits(plainOf(part, guise))
  }
  return selectorsOf(text).filter((part) => !/^(:root|html|body|\*)/.test(part) && !fits(part) && !guised(part))
}

// strayRules are the selectors of some CSS for a frame that speak of a component by its name alone, .button or
// .button[data-kind="quiet"]: they hold on that frame, and no copy elsewhere follows. It answers {part, name}.
export function strayRules(from, text) {
  const all = componentsOf(from).map((one) => ({ ...one, mark: markIn(from, one.name) }))
  return selectorsOf(text).flatMap((part) => {
    const [first] = compounds(part)
    const one = all.find(({ mark }) => classesIn(first).includes(mark))
    return one ? [{ part, name: one.name }] : []
  })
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
