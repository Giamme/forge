// ids.js: an id names one element of a page alone. A copy goes without the one it had, but where something needs it: a rule
// that dresses it by that, or what is in the copy and points at it, such as the paint of a drawing or the label of a field.
// There it gets one of its own.
import * as css from './css.js'
import { sheetsFor } from './links.js'
import { Page, setAttr, value, walk } from './markup.js'

// These attributes name others by their ids; in any other it takes a #.
const NAMING = /^(for|form|list|headers|popovertarget|commandfor|aria-(labelledby|describedby|controls|owns|details|errormessage|activedescendant|flowto))$/
const WITH = /(^#|url\(\s*["']?#)([^\s"')]+)/g
// pointed are the ids that an attribute names, and pointing is what it says with others in their places.
export const pointed = ({ name, value: text }) => (NAMING.test(name) ? text.split(/\s+/) : [...text.matchAll(WITH)].map(([, , id]) => id))
export const pointing = ({ name, value: text }, names) => (NAMING.test(name) ? text.replace(/\S+/g, (id) => names.get(id) ?? id) : text.replace(WITH, (whole, before, id) => (names.has(id) ? before + names.get(id) : whole)))

// asked goes over the ids that a selector asks for.
const asked = (selector, work) => selector.replace(/\[[^\]]*\]|#([\w-]+)/g, (whole, id) => (id ? `#${work(id)}` : whole))
function idsIn(selector) {
  const list = []
  asked(selector, (id) => (list.push(id), id))
  return list
}

// after is the next name of a row that nobody has: hero-2 after hero, step-4 after step-3.
function after(id, taken) {
  const [, name, last] = /^(.+)-(\d+)$/.exec(id) ?? [null, id, 1]
  for (let n = Number(last) + 1; ; n++) if (!taken.has(`${name}-${n}`)) return `${name}-${n}`
}

const elementsOf = (page) => [...walk(page.root)].filter((node) => node.type === 'element')
const idOf = (node) => value(node, 'id')

// ownIds gives the HTML of a copy as it can stand on a page beside what it is a copy of.
export function ownIds(draft, file, html) {
  const page = Page.of(html)
  const nodes = elementsOf(page)
  const taken = new Set(elementsOf(draft.page(file)).map(idOf).filter(Boolean))
  const twice = nodes.map(idOf).filter((id) => taken.has(id))
  if (!twice.length) return html
  const sheets = sheetsFor(draft, file).map((sheet) => ({ ...sheet, rules: [...css.walk(sheet.items)].filter((item) => item.kind === 'rule' && idsIn(item.selector).some((id) => twice.includes(id))) }))
  const needed = new Set([...sheets.flatMap(({ rules }) => rules.flatMap((rule) => idsIn(rule.selector))), ...nodes.flatMap((node) => node.attrs.filter((one) => one.value).flatMap(pointed))])
  const names = new Map()
  for (const id of twice) {
    if (!needed.has(id)) continue
    names.set(id, after(id, taken))
    taken.add(names.get(id))
  }
  for (const { path, node, rules } of sheets) {
    const edits = rules.flatMap((rule) => {
      const parts = css.split(rule.selector)
      const more = parts.filter((part) => idsIn(part).some((id) => names.has(id))).map((part) => asked(part, (id) => names.get(id) ?? id))
      return more.length ? [{ start: rule.start, end: rule.to, text: [...parts, ...more].join(', ') }] : []
    })
    if (edits.length) (path ? draft.sheet(path) : draft.sheet(file, node)).edit(edits)
  }
  const edits = nodes.flatMap((node) =>
    node.attrs.flatMap((one) => {
      if (one.name === 'id') return twice.includes(one.value) ? setAttr(html, node, 'id', names.get(one.value) ?? null) : []
      const to = one.value ? pointing(one, names) : one.value
      return to === one.value ? [] : setAttr(html, node, one.name, to)
    }),
  )
  return edits.length ? page.edit(edits).text : html
}
