// linking.js: where an element leads. A link gets its address, and a button becomes a link, since that is what it then is.
// Anything else goes into a link that has no box of its own, and so does a button that would look another way as a link.
// A copy of a component leads where it did when the component changes (components.js).
import * as css from './css.js'
import { linkOf } from './edit.js'
import { attr, elements, escapeAttr, Page, setAttr, setTag, unwrap, value, walk, wrap } from './markup.js'
import { lasting } from './selector.js'
import { matches, onElement, rulesOf, said, selectorOf } from './style.js'

// asPress makes a button a link that leads somewhere.
const asPress = (text, node, address) => [...setAttr(text, node, 'type', null), ...setAttr(text, node, 'href', address), ...setTag(text, node, 'a')]
// A browser would have what is in it blue, and underlined.
const around = (address) => `<a${address === null ? '' : ` href="${escapeAttr(address)}"`} style="display: contents; color: inherit; text-decoration: none">`
// isAround says that an element is such a link without a box, around what leads there.
export const isAround = (node) => node.tag === 'a' && /display:\s*contents/.test(value(node, 'style') ?? '') && elements(node).length === 1
// through is what an element is without the link around it.
export const through = (node) => (isAround(node) ? elements(node)[0] : node)

// linkTo has an element of a drawn page lead to an address; null takes the link away.
export function linkTo(draft, view, key, address) {
  const { file } = view
  const page = draft.page(file)
  const node = page.node(key)
  const link = linkOf(node)
  if (!address) {
    if (!link) return
    if (link !== node && isAround(link)) draft.edit(file, unwrap(page.text, link))
    else draft.edit(file, setAttr(page.text, link, 'href', '#'))
    return
  }
  const words = !link && node.tag === 'button' ? asLink(view, key) : null
  if (!words) return leadFrom(draft, file, key, address)
  draft.edit(file, asPress(page.text, node, address))
  onElement(draft, file, key, words)
}

// leadFrom has an element lead to an address by the link that it is or stands in, or else by one around it.
export function leadFrom(draft, file, key, address) {
  const node = draft.page(file).node(key)
  const link = linkOf(node)
  if (link) return draft.edit(file, setAttr(draft.page(file).text, link, 'href', address))
  // A button of a form sends it, whatever link it stands in.
  if (node.tag === 'button' && !/^button$/i.test(value(node, 'type') ?? '')) draft.edit(file, setAttr(draft.page(file).text, node, 'type', 'button'))
  const page = draft.page(file)
  draft.edit(file, wrap(page.text, [page.node(key)], around(address), '</a>'))
}

// ---- a button as a link

// What a browser says of a button and of a link by themselves, by the property that says it. That the pointer is a hand over a
// link is as it should be.
const ANY = ['color', 'display', 'box-sizing']
const TYPE = ['text-decoration-line', 'text-align', 'text-transform', 'text-indent', 'text-shadow', 'white-space', 'letter-spacing', 'word-spacing', 'line-height', 'font-family', 'font-size', 'font-style', 'font-weight']
const SIDES = ['top', 'right', 'bottom', 'left']
const BOX = ['background-color', 'background-image', 'box-shadow', 'opacity', ...SIDES.flatMap((side) => [`padding-${side}`, `margin-${side}`]), ...['top-left', 'top-right', 'bottom-right', 'bottom-left'].map((corner) => `border-${corner}-radius`)]

// measured is how an element looks: what it says of those names, its box, and where it and what is in it stand.
function measured(el, names) {
  const style = getComputedStyle(el)
  const read = (list) => list.map((name) => style.getPropertyValue(name))
  const edges = SIDES.map((side) => (parseFloat(style.getPropertyValue(`border-${side}-width`)) ? read(['width', 'style', 'color'].map((part) => `border-${side}-${part}`)).join(' ') : ''))
  const range = document.createRange()
  range.selectNodeContents(el)
  const places = [el, range].map((one) => one.getBoundingClientRect?.()).map((rect) => (rect ? [rect.x, rect.y, rect.width, rect.height] : []))
  return { says: read(names), box: [...read(BOX), ...edges].join('|'), places: places.flat() }
}
const same = (a, b) => a.says.join('|') === b.says.join('|') && a.box === b.box && a.places.every((n, i) => Math.abs(n - b.places[i]) < 0.5)

// passing are the rules that measured does not see: those of an element in some state, such as under the pointer, and those of
// what is in it. Each is said by its place in the sheets and by which of them it dresses.
function passing(view, el) {
  const all = [el, ...el.querySelectorAll('*')]
  const rules = view.sheets.flatMap(({ items }) => [...css.walk(items)].filter((item) => item.kind === 'rule'))
  return rules.flatMap((rule, n) => css.split(selectorOf(rule)).map(lasting).flatMap(({ text, state }, part) => all.flatMap((one, i) => ((state || i) && matches(one, text) ? [`${n} ${part} ${i}`] : []))))
}

// asLink is what a button has to say to look as a link as it does now; null when it would look another way all the same,
// because the page dresses it by its tag, or the browser does.
function asLink(view, key) {
  const el = view.el(key)
  if (!el) return null
  const link = document.createElement('a')
  for (const { name, value: to } of el.attributes) if (name !== 'type') link.setAttribute(name, to)
  link.setAttribute('href', '#')
  link.append(...el.cloneNode(true).childNodes)
  // One that holds only a drawing has no type.
  const names = /\S/.test(el.textContent) ? [...ANY, ...TYPE] : ANY
  const before = measured(el, names)
  const [rules, passed] = [rulesOf(view, key), passing(view, el)]
  el.replaceWith(link)
  try {
    const now = measured(link, names)
    const words = {}
    names.forEach((name, i) => {
      if (now.says[i] !== before.says[i]) words[name.replace(/-line$/, '')] = said(rules, name)?.value ?? (name === 'color' ? 'buttontext' : before.says[i])
    })
    for (const [name, to] of Object.entries(words)) link.style.setProperty(name, to)
    const still = new Set(passing(view, link))
    return same(measured(link, names), before) && passed.every((one) => still.has(one)) ? words : null
  } finally {
    link.replaceWith(el)
  }
}

// ---- the links of a copy

export const AROUND = 'data-around' // where the link around an element leads, while the copy that it is in follows its component
// leads says that an element has an address which only a link can have.
const leads = (node) => node.type === 'element' && !node.svg && !/^(a|area|link|base)$/.test(node.tag) && !!attr(node, 'href')

// unlinked is a copy, as a page of its own, with the links that its component has, whose outer element is theirs: a button
// that is a link in this copy alone is a button again, and what stands in a link is out of it. Each still says where it leads.
export function unlinked(html, theirs) {
  let page = Page.of(html)
  const meet = (key, old) => {
    const mine = page.node(key)
    if (mine.tag !== old.tag && [mine, old].every(({ tag }) => /^(a|button)$/.test(tag))) page = page.edit(setTag(page.text, mine, old.tag))
    const there = elements(old)
    if (elements(page.node(key)).length !== there.length) return
    there.forEach((kid, i) => {
      const one = elements(page.node(key))[i]
      if (isAround(one) === isAround(kid)) return meet(one.key, kid)
      const inner = through(one).key
      if (isAround(one)) {
        page = page.edit(unwrap(page.text, one))
        page = page.edit(setAttr(page.text, page.node(inner), AROUND, value(one, 'href') ?? '#'))
      } else page = page.edit(wrap(page.text, [one], around(null), '</a>'))
      meet(inner, through(kid))
    })
  }
  meet(elements(page.root)[0].key, theirs)
  return page
}

// linked is a page on which everything that has an address is a link, or stands in one.
export function linked(from) {
  let page = from
  for (;;) {
    const node = [...walk(page.root)].find((one) => leads(one) || (one.type === 'element' && attr(one, AROUND)))
    if (!node) return page
    const address = value(node, AROUND) ?? value(node, 'href')
    if (node.tag === 'button' && !attr(node, AROUND)) page = page.edit(asPress(page.text, node, address))
    else {
      page = page.edit(['href', AROUND].flatMap((name) => (node.tag === 'a' && name === 'href' ? [] : setAttr(page.text, node, name, null))))
      page = page.edit(wrap(page.text, [page.node(node.key)], around(address), '</a>'))
    }
  }
}
